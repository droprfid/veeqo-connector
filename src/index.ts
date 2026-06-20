import { loadConfig } from "./config";
import { createDropRfidClient } from "./droprfid/client";
import { logger } from "./logger";
import { createWebhookServer } from "./server";
import { handleSessionCompleted } from "./sync/fulfillment";
import { createVeeqoProvider } from "./wms/veeqo";
import { runSyncOnce, startSyncLoop, type SyncState } from "./worker";

async function main(): Promise<void> {
  const config = loadConfig();

  const drfid = createDropRfidClient({
    baseUrl: config.dropRfid.baseUrl,
    apiKey: config.dropRfid.apiKey,
  });

  const provider = createVeeqoProvider({
    baseUrl: config.veeqo.baseUrl,
    apiKey: config.veeqo.apiKey,
    warehouseId: config.veeqo.warehouseId,
    carrierId: config.veeqo.carrierId,
    openOrderStatus: config.veeqo.openOrderStatus,
    logger,
  });

  const state: SyncState = { skuIdByCode: new Map(), orderLinks: new Map() };
  const syncOptions = { provider, drfid, logger, state };

  if (process.argv.includes("--sync-once")) {
    await runSyncOnce(syncOptions);
    logger.info("one-off sync complete; exiting");
    return;
  }

  if (!config.dropRfid.webhookSecret && !config.dropRfid.allowInsecureWebhooks) {
    throw new Error(
      "DROP_RFID_WEBHOOK_SECRET is required (or set DROP_RFID_ALLOW_INSECURE_WEBHOOKS=true for local tests)",
    );
  }

  // Seed DropRFID with SKUs/orders before any scanning, then keep them fresh.
  await runSyncOnce(syncOptions);
  startSyncLoop(syncOptions, config.syncIntervalMs);

  const webhook = createWebhookServer({
    port: config.port,
    path: config.dropRfid.webhookPath,
    secret: config.dropRfid.webhookSecret,
    toleranceSeconds: config.dropRfid.signatureToleranceSeconds,
    allowInsecure: config.dropRfid.allowInsecureWebhooks,
    logger,
    onEvent: (event) =>
      handleSessionCompleted(event, { drfid, provider, orderLinks: state.orderLinks, logger }),
  });
  webhook.listen();
}

main().catch((error) => {
  logger.error("fatal", { error: String(error) });
  process.exit(1);
});
