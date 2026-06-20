// Normalized, WMS-agnostic shapes. Every provider adapter maps its own API into
// these so the sync logic never depends on a specific WMS.

export interface WmsProduct {
  externalId: string;
  skuCode: string;
  title: string;
  barcode?: string;
  price?: number;
}

export interface WmsOrderLine {
  skuCode: string;
  quantity: number;
}

export interface WmsOrder {
  externalId: string;
  orderNumber: string;
  status: string;
  allocationId?: string;
  lines: WmsOrderLine[];
}

export interface StockUpdate {
  skuCode: string;
  physicalStockLevel: number;
}

export interface FulfillmentRequest {
  order: WmsOrder;
  trackingNumber?: string;
}
