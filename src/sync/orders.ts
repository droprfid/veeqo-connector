import type { DropRfidClient } from "../droprfid/client";
import type { Logger } from "../logger";
import type { WmsProvider } from "../wms/provider";
import type { WmsOrder } from "../wms/types";

export interface OrderLink {
  drfidOrderId: string;
  wmsOrder: WmsOrder;
}

/**
 * Pushes WMS open orders into DropRFID (matched by order_number) so warehouse
 * staff can scan against them. Returns an orderNumber -> link map the
 * fulfillment step uses to find the originating WMS order.
 *
 * The map is in-memory for this example; a production service would persist it
 * (the session->order link otherwise resets on restart).
 */
export async function syncOrders(
  provider: WmsProvider,
  drfid: DropRfidClient,
  skuIdByCode: Map<string, string>,
  logger: Logger,
): Promise<Map<string, OrderLink>> {
  const [orders, existing] = await Promise.all([provider.listOpenOrders(), drfid.listOrders()]);
  const existingByNumber = new Map(existing.map((order) => [order.order_number, order]));
  const links = new Map<string, OrderLink>();

  let created = 0;
  let skipped = 0;
  for (const order of orders) {
    const items = order.lines.flatMap((line) => {
      const skuId = skuIdByCode.get(line.skuCode);
      if (!skuId) {
        logger.warn("order line SKU not synced yet; dropping line", {
          orderNumber: order.orderNumber,
          skuCode: line.skuCode,
        });
        return [];
      }
      return [{ sku_id: skuId, expected_quantity: line.quantity }];
    });

    if (items.length === 0) {
      skipped += 1;
      continue;
    }

    let drfidOrder = existingByNumber.get(order.orderNumber);
    if (!drfidOrder) {
      drfidOrder = await drfid.createOrder({ order_number: order.orderNumber, items });
      created += 1;
    }
    links.set(order.orderNumber, { drfidOrderId: drfidOrder.id, wmsOrder: order });
  }

  logger.info("order sync complete", { orders: orders.length, created, skipped });
  return links;
}
