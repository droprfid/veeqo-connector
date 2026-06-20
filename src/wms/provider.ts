import type { FulfillmentRequest, StockUpdate, WmsOrder, WmsProduct } from "./types";

/**
 * The seam. To integrate a different WMS, implement this interface in a new file
 * under src/wms/ (e.g. shipbob.ts) and swap which provider index.ts constructs.
 * The sync logic in src/sync/ depends only on this interface.
 */
export interface WmsProvider {
  /** Human-readable name for logs. */
  readonly name: string;

  /** All sellable products/variants, normalized to WmsProduct. */
  listProducts(): Promise<WmsProduct[]>;

  /** Orders that are ready to be picked/scanned (open / awaiting fulfillment). */
  listOpenOrders(): Promise<WmsOrder[]>;

  /** Push an authoritative physical stock count for a SKU back to the WMS. */
  updateStock(update: StockUpdate): Promise<void>;

  /** Mark an order shipped/fulfilled in the WMS. */
  fulfillOrder(request: FulfillmentRequest): Promise<void>;
}
