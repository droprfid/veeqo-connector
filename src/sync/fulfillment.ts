import type { DropRfidClient } from "../droprfid/client";
import type { DropRfidWebhookEvent } from "../droprfid/webhook";
import type { Logger } from "../logger";
import type { WmsProvider } from "../wms/provider";
import type { OrderLink } from "./orders";
import { reconcile } from "./reconcile";

// One round-trip that returns the session's scanned tags already resolved to
// their SKUs, alongside the order's expected quantities — the public GraphQL
// endpoint does the EPC -> SKU join server-side.
const RECONCILE_QUERY = `query Reconcile($sessionId: ID!, $orderId: ID!) {
  session(id: $sessionId) {
    id
    status
    rfidCount
    rfids { epc sku { id skuCode productTitle } }
  }
  order(id: $orderId) {
    orderNumber
    status
    items { expectedQuantity sku { id skuCode } }
  }
}`;

interface ReconcileQueryResult {
  session: {
    id: string;
    status: string;
    rfids: Array<{ epc: string; sku: { skuCode: string } | null }>;
  } | null;
  order: {
    orderNumber: string;
    items: Array<{ expectedQuantity: number; sku: { skuCode: string } | null }>;
  } | null;
}

export interface FulfillmentDeps {
  drfid: DropRfidClient;
  provider: WmsProvider;
  orderLinks: Map<string, OrderLink>;
  logger: Logger;
}

/** Reads the order reference the scanning routine captured into session metadata. */
export function orderNumberFromSession(metadata: Record<string, unknown> | undefined): string | undefined {
  for (const key of ["order_number", "orderNumber", "order", "po_number"]) {
    const value = metadata?.[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

export async function handleSessionCompleted(
  event: DropRfidWebhookEvent,
  deps: FulfillmentDeps,
): Promise<void> {
  const { drfid, provider, orderLinks, logger } = deps;

  if (event.event_type !== "session.completed") {
    logger.info("ignoring non-completion event", { event_type: event.event_type, event_id: event.event_id });
    return;
  }

  const orderNumber = orderNumberFromSession(event.session.metadata);
  if (!orderNumber) {
    logger.warn("session has no order reference in metadata; skipping", { session_id: event.session.id });
    return;
  }

  const link = orderLinks.get(orderNumber);
  if (!link) {
    logger.warn("no known WMS order for reference; skipping", { orderNumber });
    return;
  }

  const result = await drfid.graphql<ReconcileQueryResult>(RECONCILE_QUERY, {
    sessionId: event.session.id,
    orderId: link.drfidOrderId,
  });
  if (!result.session || !result.order) {
    logger.warn("reconcile query returned no session/order", { orderNumber, session_id: event.session.id });
    return;
  }

  const scanned = new Map<string, number>();
  for (const entry of result.session.rfids) {
    const code = entry.sku?.skuCode;
    if (code) scanned.set(code, (scanned.get(code) ?? 0) + 1);
  }
  const expected = new Map<string, number>();
  for (const item of result.order.items) {
    const code = item.sku?.skuCode;
    if (code) expected.set(code, (expected.get(code) ?? 0) + item.expectedQuantity);
  }

  const recon = reconcile(scanned, expected);
  logger.info("reconciled session against order", {
    orderNumber,
    matched: recon.matched,
    totalScanned: recon.totalScanned,
    totalExpected: recon.totalExpected,
    missing: recon.missing,
    unexpected: recon.unexpected,
  });

  // Push scanned counts back to the WMS. NOTE: this treats a completed scan as a
  // physical stock count. A production connector should branch on session type
  // (inbound receiving vs outbound pick) and apply a delta instead of an
  // absolute set.
  for (const line of recon.lines) {
    if (line.scanned > 0) {
      await provider.updateStock({ skuCode: line.skuCode, physicalStockLevel: line.scanned });
    }
  }

  if (recon.matched) {
    await provider.fulfillOrder({ order: link.wmsOrder });
    logger.info("order fulfilled in WMS", { orderNumber });
  } else {
    logger.warn("scan did not fully match order; holding fulfillment", { orderNumber, missing: recon.missing });
  }
}
