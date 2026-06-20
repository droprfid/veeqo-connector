import { describe, expect, it } from "vitest";
import { reconcile } from "../src/sync/reconcile";

describe("reconcile", () => {
  it("matches when scanned equals expected for every SKU", () => {
    const result = reconcile(
      new Map([
        ["A", 2],
        ["B", 1],
      ]),
      new Map([
        ["A", 2],
        ["B", 1],
      ]),
    );
    expect(result.matched).toBe(true);
    expect(result.missing).toHaveLength(0);
    expect(result.unexpected).toHaveLength(0);
    expect(result.totalScanned).toBe(3);
    expect(result.totalExpected).toBe(3);
  });

  it("flags short picks as missing", () => {
    const result = reconcile(new Map([["A", 1]]), new Map([["A", 2]]));
    expect(result.matched).toBe(false);
    expect(result.missing).toEqual([{ skuCode: "A", expected: 2, scanned: 1 }]);
  });

  it("flags extra or off-order scans as unexpected", () => {
    const result = reconcile(
      new Map([
        ["A", 2],
        ["X", 1],
      ]),
      new Map([["A", 2]]),
    );
    expect(result.matched).toBe(false);
    expect(result.unexpected).toEqual([{ skuCode: "X", expected: 0, scanned: 1 }]);
  });
});
