# DropRFID × Veeqo Connector (reference example)

An open-source **reference integration** that connects a [Veeqo](https://www.veeqo.com)
warehouse/inventory account to [DropRFID](https://www.droprfid.com) using only the
DropRFID **public API** and signed webhooks. It shows how to wire a real third-party
WMS into RFID-driven scanning and reconciliation.

> This is example code, not a supported product. Veeqo is used because it offers a
> free, self-serve API key — swap in any WMS by implementing one interface (see
> [Use a different WMS](#use-a-different-wms)).

## What it does

```
   VEEQO (x-api-key)            CONNECTOR (this repo)                 DROPRFID (api key + webhook)
   ─────────────────            ─────────────────────                ────────────────────────────
   GET /products      ──(1) catalog sync ───────────────────────▶    POST/PATCH /public/skus
   GET /orders        ──(2) order sync ─────────────────────────▶    POST       /public/orders
   (awaiting_fulfillment)                                             (staff scan tags against the order)
                                webhook receiver  ◀──(3) session.completed (signed)──  outbound delivery
   PUT  stock_entry   ◀── reconcile & push back ──  POST /public/graphql  (scanned EPC→SKU vs expected)
   POST /shipments    ◀── (when matched) ──────────
```

1. **Catalog sync** — Veeqo products/variants → DropRFID SKUs (matched by `sku_code`).
2. **Order sync** — Veeqo open orders → DropRFID orders so staff scan against them.
3. **Fulfillment** — on the `session.completed` webhook, the connector verifies the
   signature, runs one GraphQL query that returns the scanned tags already joined to
   their SKUs next to the order's expected quantities, reconciles them, and pushes
   stock counts (and a shipment, when matched) back to Veeqo.

Steps 1–2 run on an interval; step 3 is event-driven.

## Prerequisites

- Node.js 20+
- A **DropRFID API key** (`drfid_sk_live_...`) for your organization.
- A **Veeqo API key** — Veeqo → Settings → Users → API (`x-api-key`). A free Veeqo
  account works.
- A **DropRFID webhook target** pointing at this connector (see below).

## Setup

```bash
npm install
cp .env.example .env   # then fill in the values
```

Key environment variables (full list in [`.env.example`](.env.example)):

| Variable | Purpose |
| --- | --- |
| `DROP_RFID_API_KEY` | Bearer key for the DropRFID public API |
| `DROP_RFID_WEBHOOK_SECRET` | Shared secret used to verify webhook signatures |
| `VEEQO_API_KEY` | Veeqo `x-api-key` |
| `VEEQO_WAREHOUSE_ID` | Needed to push stock counts back to Veeqo |
| `VEEQO_CARRIER_ID` | Needed to create real shipments on fulfillment |
| `PORT` | Port the webhook receiver listens on (default 3000) |

### Register the DropRFID webhook target (one-time, manual)

The public API does not create webhook targets — a DropRFID admin configures one in
the dashboard:

1. **Integrations → outbound targets →** add a `webhook` target whose URL is this
   connector's public address (e.g. `https://your-host/webhooks/drop-rfid`) and whose
   secret equals `DROP_RFID_WEBHOOK_SECRET`.
2. Attach that target to the scanning **routine's completion action**, and have the
   routine capture the **order number** into session metadata (the connector reads
   `order_number` / `orderNumber` / `order` / `po_number`).

The connector verifies the `X-DRFID-Signature` header
(`t=<ts>,v1=hmac_sha256(secret, "<ts>." + rawBody)`) on every delivery.

## Run

```bash
npm run sync     # run catalog + order sync once and exit
npm start        # run the full service: initial sync, interval sync, webhook receiver
npm run dev      # same, with reload on change
```

Local webhook smoke test (no real DropRFID delivery needed):

```bash
# In .env set DROP_RFID_ALLOW_INSECURE_WEBHOOKS=true for this, or sign the request.
curl -sS -X POST "http://localhost:3000/webhooks/drop-rfid" \
  -H "Content-Type: application/json" \
  --data-binary '{"event_type":"session.completed","event_id":"evt_1","session":{"id":"S","metadata":{"order_number":"WEB-1001"}}}'
```

### Docker

```bash
docker compose up --build
```

## Use a different WMS

The sync logic depends only on the [`WmsProvider`](src/wms/provider.ts) interface:

```ts
export interface WmsProvider {
  readonly name: string;
  listProducts(): Promise<WmsProduct[]>;
  listOpenOrders(): Promise<WmsOrder[]>;
  updateStock(update: StockUpdate): Promise<void>;
  fulfillOrder(request: FulfillmentRequest): Promise<void>;
}
```

To target ShipBob, Zoho Inventory, etc.: add `src/wms/<name>.ts` implementing that
interface (map their API into the normalized [`types`](src/wms/types.ts)), then change
the one line in [`src/index.ts`](src/index.ts) that constructs the provider. Nothing
else changes.

## Project layout

```
src/
  config.ts              env loading + validation
  logger.ts              tiny JSON logger
  droprfid/
    client.ts            typed DropRFID public-API client (REST + GraphQL)
    webhook.ts           X-DRFID-Signature verification + event type
    types.ts             hand-written DropRFID shapes (swap for @droprfid/api-client when published)
  wms/
    provider.ts          WmsProvider interface — the seam
    veeqo.ts             VeeqoProvider implementation
    types.ts             normalized Product/Order/StockUpdate
  sync/
    catalog.ts           products → SKUs
    orders.ts            open orders → DropRFID orders
    reconcile.ts         pure scanned-vs-expected comparison (unit-tested)
    fulfillment.ts       session.completed → reconcile → push to WMS
  server.ts              webhook receiver (verify, dedupe, fast 202, async process)
  worker.ts              interval sync loop
  index.ts              entrypoint
test/                    reconcile + signature unit tests
```

```bash
npm run typecheck
npm test
```

## Caveats (it's an example)

- **State is in-memory.** The order→session link map resets on restart; a production
  build would persist it and de-duplicate webhook event IDs durably.
- **Stock semantics are simplified.** A completed scan is pushed as an absolute
  physical stock count. Real logic should branch on inbound (receiving) vs outbound
  (picking) sessions and apply a delta.
- **Shipments need an allocation + carrier.** `fulfillOrder` only calls Veeqo's
  `POST /shipments` when the order has an `allocation_id` and `VEEQO_CARRIER_ID` is
  set; otherwise it logs and skips.
- Veeqo field mappings follow the [public docs](https://developers.veeqo.com/api);
  verify against your account's data.

## License

MIT — see [LICENSE](LICENSE).
