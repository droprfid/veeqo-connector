import { createHmac, timingSafeEqual } from "node:crypto";

// Shape of the `session.completed` / `session.failed` webhook body delivered by
// a DropRFID `webhook` outbound target. The body is a point-in-time snapshot;
// re-fetch via the public API for authoritative state.
export interface DropRfidWebhookEvent {
  schema_version?: string;
  event_type: string;
  event_id: string;
  emitted_at?: string;
  session: {
    id: string;
    status?: string;
    metadata?: Record<string, unknown>;
    rfids?: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
}

// Parses the "t=<unix>,v1=<hex>" value of the X-DRFID-Signature header.
export function parseSignatureHeader(value: string): { t?: string; v1?: string } {
  const fields: Record<string, string> = {};
  for (const segment of value.split(",")) {
    const separator = segment.indexOf("=");
    if (separator === -1) continue;
    fields[segment.slice(0, separator).trim()] = segment.slice(separator + 1).trim();
  }
  return fields;
}

// Verifies the DropRFID webhook signature:
//   X-DRFID-Signature: t=<unix-seconds>,v1=<hex(hmac_sha256(secret, `${t}.${rawBody}`))>
// The HMAC covers the exact raw request body, so pass the raw bytes (not re-serialized JSON).
export function verifySignature(
  signatureHeader: string | undefined,
  rawBody: string,
  secret: string,
  toleranceSeconds = 300,
): boolean {
  if (!signatureHeader || !secret) {
    return false;
  }

  const { t, v1 } = parseSignatureHeader(signatureHeader);
  if (!t || !v1) {
    return false;
  }

  const timestamp = Number(t);
  if (!Number.isFinite(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) {
    return false;
  }

  const expected = createHmac("sha256", secret).update(`${t}.`).update(rawBody).digest("hex");
  const received = Buffer.from(v1);
  const computed = Buffer.from(expected);
  return received.length === computed.length && timingSafeEqual(received, computed);
}
