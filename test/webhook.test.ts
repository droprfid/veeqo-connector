import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifySignature } from "../src/droprfid/webhook";

const secret = "whsec_test";
const body = '{"event_type":"session.completed","event_id":"evt_1"}';

function sign(payload: string, ts: number, key = secret): string {
  const v1 = createHmac("sha256", key).update(`${ts}.`).update(payload).digest("hex");
  return `t=${ts},v1=${v1}`;
}

function now(): number {
  return Math.floor(Date.now() / 1000);
}

describe("verifySignature", () => {
  it("accepts a valid signature", () => {
    expect(verifySignature(sign(body, now()), body, secret)).toBe(true);
  });

  it("rejects a tampered body", () => {
    expect(verifySignature(sign(body, now()), `${body}x`, secret)).toBe(false);
  });

  it("rejects the wrong secret", () => {
    expect(verifySignature(sign(body, now(), "other-secret"), body, secret)).toBe(false);
  });

  it("rejects a stale timestamp", () => {
    expect(verifySignature(sign(body, now() - 10_000), body, secret)).toBe(false);
  });

  it("rejects a missing or malformed header", () => {
    expect(verifySignature(undefined, body, secret)).toBe(false);
    expect(verifySignature("nonsense", body, secret)).toBe(false);
  });
});
