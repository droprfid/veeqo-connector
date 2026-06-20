import type {
  CreateOrderRequest,
  CreateSkuRequest,
  DropRfidOrder,
  DropRfidSku,
  GraphQLResponse,
  UpdateSkuRequest,
} from "./types";

export interface DropRfidClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
}

export class DropRfidError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(message);
    this.name = "DropRfidError";
  }
}

export interface DropRfidClient {
  listSkus(): Promise<DropRfidSku[]>;
  createSku(input: CreateSkuRequest): Promise<DropRfidSku>;
  updateSku(id: string, patch: UpdateSkuRequest): Promise<DropRfidSku>;
  listOrders(status?: string): Promise<DropRfidOrder[]>;
  createOrder(input: CreateOrderRequest): Promise<DropRfidOrder>;
  graphql<T>(query: string, variables?: Record<string, unknown>): Promise<T>;
}

export function createDropRfidClient(options: DropRfidClientOptions): DropRfidClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = options.baseUrl.replace(/\/+$/, "");

  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${options.apiKey}`,
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });

    const text = await response.text();
    if (!response.ok) {
      throw new DropRfidError(`DropRFID request failed: ${response.status}`, response.status, text);
    }
    return (text ? JSON.parse(text) : null) as T;
  }

  return {
    listSkus: () => call<DropRfidSku[]>("/public/skus"),
    createSku: (input) => call<DropRfidSku>("/public/skus", { method: "POST", body: JSON.stringify(input) }),
    updateSku: (id, patch) =>
      call<DropRfidSku>(`/public/skus/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
    listOrders: (status) =>
      call<DropRfidOrder[]>(`/public/orders${status ? `?status=${encodeURIComponent(status)}` : ""}`),
    createOrder: (input) => call<DropRfidOrder>("/public/orders", { method: "POST", body: JSON.stringify(input) }),
    async graphql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
      const result = await call<GraphQLResponse<T>>("/public/graphql", {
        method: "POST",
        body: JSON.stringify({ query, variables }),
      });
      if (result.errors?.length) {
        throw new Error(`GraphQL errors: ${result.errors.map((e) => e.message).join("; ")}`);
      }
      return result.data as T;
    },
  };
}
