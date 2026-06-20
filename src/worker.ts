import type { DropRfidClient } from "./droprfid/client";
import type { Logger } from "./logger";
import { syncCatalog } from "./sync/catalog";
import { syncOrders, type OrderLink } from "./sync/orders";
import type { WmsProvider } from "./wms/provider";

export interface SyncState {
  skuIdByCode: Map<string, string>;
  // Mutated in place so the webhook handler always sees the latest links.
  orderLinks: Map<string, OrderLink>;
}

export interface SyncLoopOptions {
  provider: WmsProvider;
  drfid: DropRfidClient;
  logger: Logger;
  state: SyncState;
}

export async function runSyncOnce(options: SyncLoopOptions): Promise<void> {
  const { provider, drfid, logger, state } = options;
  try {
    const skuIdByCode = await syncCatalog(provider, drfid, logger);
    state.skuIdByCode = skuIdByCode;
    const links = await syncOrders(provider, drfid, skuIdByCode, logger);
    state.orderLinks.clear();
    for (const [orderNumber, link] of links) {
      state.orderLinks.set(orderNumber, link);
    }
  } catch (error) {
    logger.error("sync run failed", { error: String(error) });
  }
}

export function startSyncLoop(options: SyncLoopOptions, intervalMs: number): { stop: () => void } {
  const timer = setInterval(() => {
    void runSyncOnce(options);
  }, intervalMs);
  timer.unref?.();
  return { stop: () => clearInterval(timer) };
}
