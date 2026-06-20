import type { Logger } from "../logger";
import type { WmsProvider } from "./provider";
import type { FulfillmentRequest, StockUpdate, WmsOrder, WmsProduct } from "./types";

export interface VeeqoProviderOptions {
  baseUrl: string;
  apiKey: string;
  warehouseId?: number;
  carrierId?: number;
  openOrderStatus: string;
  logger: Logger;
  fetchImpl?: typeof fetch;
}

// Partial shapes of the Veeqo REST resources this connector reads.
// See https://developers.veeqo.com/api — only fields we use are typed.
interface VeeqoSellable {
  id: number;
  sku_code?: string;
  upc_code?: string;
  price?: number | string;
  title?: string;
}
interface VeeqoProduct {
  id: number;
  title?: string;
  sellables?: VeeqoSellable[];
}
interface VeeqoLineItem {
  id: number;
  quantity: number;
  sellable?: VeeqoSellable;
  allocation_id?: number;
}
interface VeeqoAllocation {
  id: number;
  warehouse_id?: number;
}
interface VeeqoOrder {
  id: number;
  number?: string;
  status?: string;
  line_items?: VeeqoLineItem[];
  allocations?: VeeqoAllocation[];
}

export function createVeeqoProvider(options: VeeqoProviderOptions): WmsProvider {
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = options.baseUrl.replace(/\/+$/, "");
  const { logger } = options;
  // skuCode -> Veeqo sellable id, populated by listProducts() and used by updateStock().
  const sellableIdBySku = new Map<string, number>();

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: {
        "x-api-key": options.apiKey,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Veeqo request failed ${response.status} ${path}: ${text}`);
    }
    return (text ? JSON.parse(text) : null) as T;
  }

  // Veeqo paginates with page/page_size (max 100) under a leaky-bucket rate
  // limit; pull pages until a short page comes back.
  async function fetchAllPages<T>(path: string): Promise<T[]> {
    const pageSize = 100;
    const all: T[] = [];
    for (let page = 1; ; page += 1) {
      const separator = path.includes("?") ? "&" : "?";
      const batch = await request<T[]>(`${path}${separator}page=${page}&page_size=${pageSize}`);
      if (!Array.isArray(batch) || batch.length === 0) break;
      all.push(...batch);
      if (batch.length < pageSize) break;
    }
    return all;
  }

  function toPrice(value: number | string | undefined): number | undefined {
    if (value === undefined) return undefined;
    const parsed = typeof value === "string" ? Number(value) : value;
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  return {
    name: "veeqo",

    async listProducts(): Promise<WmsProduct[]> {
      const products = await fetchAllPages<VeeqoProduct>("/products");
      const out: WmsProduct[] = [];
      for (const product of products) {
        for (const sellable of product.sellables ?? []) {
          if (!sellable.sku_code) continue;
          sellableIdBySku.set(sellable.sku_code, sellable.id);
          out.push({
            externalId: String(sellable.id),
            skuCode: sellable.sku_code,
            title: product.title ?? sellable.title ?? sellable.sku_code,
            barcode: sellable.upc_code,
            price: toPrice(sellable.price),
          });
        }
      }
      return out;
    },

    async listOpenOrders(): Promise<WmsOrder[]> {
      const orders = await fetchAllPages<VeeqoOrder>(
        `/orders?status=${encodeURIComponent(options.openOrderStatus)}`,
      );
      return orders.map((order) => {
        const lines = (order.line_items ?? [])
          .filter((item): item is VeeqoLineItem & { sellable: VeeqoSellable & { sku_code: string } } =>
            Boolean(item.sellable?.sku_code),
          )
          .map((item) => ({ skuCode: item.sellable.sku_code, quantity: item.quantity }));
        const allocationId =
          order.allocations?.[0]?.id ??
          order.line_items?.find((item) => item.allocation_id !== undefined)?.allocation_id;
        return {
          externalId: String(order.id),
          orderNumber: order.number ?? String(order.id),
          status: order.status ?? "unknown",
          allocationId: allocationId !== undefined ? String(allocationId) : undefined,
          lines,
        };
      });
    },

    async updateStock(update: StockUpdate): Promise<void> {
      if (options.warehouseId === undefined) {
        logger.warn("VEEQO_WAREHOUSE_ID not set; skipping stock update", { skuCode: update.skuCode });
        return;
      }
      const sellableId = sellableIdBySku.get(update.skuCode);
      if (sellableId === undefined) {
        logger.warn("no Veeqo sellable cached for SKU; run catalog sync first", { skuCode: update.skuCode });
        return;
      }
      await request(`/sellables/${sellableId}/warehouses/${options.warehouseId}/stock_entry`, {
        method: "PUT",
        body: JSON.stringify({
          stock_entry: { physical_stock_level: update.physicalStockLevel, infinite: false },
        }),
      });
      logger.info("pushed stock to Veeqo", {
        skuCode: update.skuCode,
        physicalStockLevel: update.physicalStockLevel,
      });
    },

    async fulfillOrder(fulfillment: FulfillmentRequest): Promise<void> {
      const { order, trackingNumber } = fulfillment;
      if (order.allocationId === undefined || options.carrierId === undefined) {
        // A Veeqo shipment needs an allocation_id (order allocated to a warehouse)
        // and a carrier_id. When either is missing we log rather than guess.
        logger.warn("shipment skipped: needs order.allocationId and VEEQO_CARRIER_ID", {
          orderNumber: order.orderNumber,
          hasAllocation: order.allocationId !== undefined,
          hasCarrier: options.carrierId !== undefined,
        });
        return;
      }
      await request("/shipments", {
        method: "POST",
        body: JSON.stringify({
          order_id: Number(order.externalId),
          allocation_id: Number(order.allocationId),
          shipment: {
            carrier_id: options.carrierId,
            notify_customer: false,
            update_remote_order: true,
            ...(trackingNumber ? { tracking_number_attributes: { tracking_number: trackingNumber } } : {}),
          },
        }),
      });
      logger.info("created Veeqo shipment", { orderNumber: order.orderNumber });
    },
  };
}
