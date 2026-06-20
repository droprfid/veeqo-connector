import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { verifySignature, type DropRfidWebhookEvent } from "./droprfid/webhook";
import type { Logger } from "./logger";

export interface WebhookServerOptions {
  port: number;
  path: string;
  secret: string;
  toleranceSeconds: number;
  allowInsecure: boolean;
  logger: Logger;
  onEvent: (event: DropRfidWebhookEvent) => Promise<void>;
}

const MAX_BODY_BYTES = 1024 * 1024;
const DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;

export function createWebhookServer(options: WebhookServerOptions) {
  const { logger } = options;
  const seen = new Map<string, number>();

  function remember(eventId: string): boolean {
    const now = Date.now();
    for (const [id, expiresAt] of seen) {
      if (expiresAt <= now) seen.delete(id);
    }
    if (seen.has(eventId)) return false;
    seen.set(eventId, now + DEDUPE_TTL_MS);
    return true;
  }

  function readBody(req: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      req.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          reject(new Error("request body too large"));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });
  }

  function json(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (url.pathname === "/healthz") {
      json(res, 200, { ok: true });
      return;
    }
    if (url.pathname !== options.path) {
      json(res, 404, { error: "not_found" });
      return;
    }
    if (req.method !== "POST") {
      json(res, 405, { error: "method_not_allowed" });
      return;
    }

    let rawBody: string;
    try {
      rawBody = await readBody(req);
    } catch (error) {
      json(res, 413, { error: "payload_too_large", message: String(error) });
      return;
    }

    // Verify the HMAC over the exact raw body before parsing JSON.
    const header = req.headers["x-drfid-signature"];
    const signature = Array.isArray(header) ? header[0] : header;
    const verified = options.allowInsecure
      ? true
      : verifySignature(signature, rawBody, options.secret, options.toleranceSeconds);
    if (!verified) {
      json(res, 401, { error: "invalid_signature" });
      return;
    }

    let event: DropRfidWebhookEvent;
    try {
      event = JSON.parse(rawBody) as DropRfidWebhookEvent;
    } catch {
      json(res, 400, { error: "invalid_json" });
      return;
    }
    if (!event.event_type || !event.event_id) {
      json(res, 400, { error: "missing_event_fields" });
      return;
    }

    if (!remember(event.event_id)) {
      json(res, 200, { ok: true, duplicate: true });
      return;
    }

    // Acknowledge fast, then process asynchronously so retries don't pile up.
    json(res, 202, { ok: true, event_id: event.event_id });
    setImmediate(() => {
      options.onEvent(event).catch((error) => {
        logger.error("event processing failed", { event_id: event.event_id, error: String(error) });
      });
    });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      logger.error("webhook handler crashed", { error: String(error) });
      if (!res.headersSent) json(res, 500, { error: "internal_error" });
    });
  });

  return {
    listen(): void {
      server.listen(options.port, () => {
        logger.info("webhook receiver listening", { port: options.port, path: options.path });
      });
    },
    close(): Promise<void> {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
