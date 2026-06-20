// Minimal hand-written shapes for the DropRFID public API surface this connector
// uses. When the generated `@droprfid/api-client` package is published, replace
// these with the generated types.

export interface DropRfidSku {
  id: string;
  sku_code: string;
  product_title?: string;
  barcode?: string;
  rfid_count?: number;
}

export interface DropRfidOrderItem {
  sku_id: string;
  sku_code?: string;
  expected_quantity: number;
}

export interface DropRfidOrder {
  id: string;
  order_number: string;
  status: string;
  items?: DropRfidOrderItem[];
}

export interface CreateSkuRequest {
  sku_code: string;
  product_title?: string;
  barcode?: string;
  rfids?: string[];
}

export interface UpdateSkuRequest {
  product_title?: string;
  barcode?: string;
}

export interface CreateOrderRequest {
  order_number: string;
  items: Array<{ sku_id: string; expected_quantity: number }>;
}

export interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}
