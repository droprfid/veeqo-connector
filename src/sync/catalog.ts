import type { DropRfidClient } from "../droprfid/client";
import type { Logger } from "../logger";
import type { WmsProvider } from "../wms/provider";

/**
 * Upserts every WMS product into DropRFID as a SKU (matched by sku_code).
 * Returns a skuCode -> DropRFID sku id map used to build orders.
 *
 * RFID tag binding stays DropRFID-native (tags are bound on the scanner), so we
 * seed SKUs without rfids[].
 */
export async function syncCatalog(
  provider: WmsProvider,
  drfid: DropRfidClient,
  logger: Logger,
): Promise<Map<string, string>> {
  const [products, existing] = await Promise.all([provider.listProducts(), drfid.listSkus()]);
  const existingByCode = new Map(existing.map((sku) => [sku.sku_code, sku]));
  const skuIdByCode = new Map<string, string>();

  let created = 0;
  let updated = 0;
  for (const product of products) {
    const current = existingByCode.get(product.skuCode);
    if (!current) {
      const sku = await drfid.createSku({
        sku_code: product.skuCode,
        product_title: product.title,
        barcode: product.barcode,
      });
      skuIdByCode.set(product.skuCode, sku.id);
      created += 1;
      continue;
    }

    skuIdByCode.set(product.skuCode, current.id);
    const titleChanged = product.title !== undefined && product.title !== current.product_title;
    const barcodeChanged = product.barcode !== undefined && product.barcode !== current.barcode;
    if (titleChanged || barcodeChanged) {
      await drfid.updateSku(current.id, { product_title: product.title, barcode: product.barcode });
      updated += 1;
    }
  }

  logger.info("catalog sync complete", { products: products.length, created, updated });
  return skuIdByCode;
}
