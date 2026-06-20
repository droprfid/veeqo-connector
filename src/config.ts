export interface Config {
  dropRfid: {
    baseUrl: string;
    apiKey: string;
    webhookSecret: string;
    webhookPath: string;
    signatureToleranceSeconds: number;
    allowInsecureWebhooks: boolean;
  };
  veeqo: {
    baseUrl: string;
    apiKey: string;
    warehouseId?: number;
    carrierId?: number;
    openOrderStatus: string;
  };
  port: number;
  syncIntervalMs: number;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

function numberEnv(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined || value === "") {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Env var ${name} must be a number, got: ${value}`);
  }
  return parsed;
}

function optionalNumber(name: string): number | undefined {
  const value = process.env[name];
  return value ? Number(value) : undefined;
}

export function loadConfig(): Config {
  return {
    dropRfid: {
      baseUrl: (process.env.DROP_RFID_API_BASE_URL ?? "https://www.droprfid.com/api/v1").replace(/\/+$/, ""),
      apiKey: required("DROP_RFID_API_KEY"),
      webhookSecret: process.env.DROP_RFID_WEBHOOK_SECRET ?? "",
      webhookPath: process.env.DROP_RFID_WEBHOOK_PATH ?? "/webhooks/drop-rfid",
      signatureToleranceSeconds: numberEnv("DROP_RFID_SIGNATURE_TOLERANCE_SECONDS", 300),
      allowInsecureWebhooks: process.env.DROP_RFID_ALLOW_INSECURE_WEBHOOKS === "true",
    },
    veeqo: {
      baseUrl: (process.env.VEEQO_API_BASE_URL ?? "https://api.veeqo.com").replace(/\/+$/, ""),
      apiKey: required("VEEQO_API_KEY"),
      warehouseId: optionalNumber("VEEQO_WAREHOUSE_ID"),
      carrierId: optionalNumber("VEEQO_CARRIER_ID"),
      openOrderStatus: process.env.VEEQO_ORDER_STATUS ?? "awaiting_fulfillment",
    },
    port: numberEnv("PORT", 3000),
    syncIntervalMs: numberEnv("SYNC_INTERVAL_MS", 5 * 60 * 1000),
  };
}
