export interface ReconcileLine {
  skuCode: string;
  expected: number;
  scanned: number;
}

export interface ReconcileResult {
  lines: ReconcileLine[];
  /** True when every SKU was scanned in exactly the expected quantity. */
  matched: boolean;
  totalExpected: number;
  totalScanned: number;
  /** Lines scanned fewer times than expected (short picks). */
  missing: ReconcileLine[];
  /** Lines scanned more than expected, or not on the order at all. */
  unexpected: ReconcileLine[];
}

/**
 * Pure comparison of scanned tag counts (grouped by SKU) against an order's
 * expected quantities. This is the heart of fulfillment reconciliation and is
 * intentionally dependency-free so it is trivial to unit test.
 */
export function reconcile(
  scannedBySku: Map<string, number>,
  expectedBySku: Map<string, number>,
): ReconcileResult {
  const codes = new Set<string>([...expectedBySku.keys(), ...scannedBySku.keys()]);
  const lines: ReconcileLine[] = [...codes]
    .sort()
    .map((skuCode) => ({
      skuCode,
      expected: expectedBySku.get(skuCode) ?? 0,
      scanned: scannedBySku.get(skuCode) ?? 0,
    }));

  const missing = lines.filter((line) => line.scanned < line.expected);
  const unexpected = lines.filter((line) => line.scanned > line.expected);

  return {
    lines,
    matched: missing.length === 0 && unexpected.length === 0,
    totalExpected: lines.reduce((sum, line) => sum + line.expected, 0),
    totalScanned: lines.reduce((sum, line) => sum + line.scanned, 0),
    missing,
    unexpected,
  };
}
