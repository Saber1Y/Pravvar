import assert from "node:assert/strict";
import test from "node:test";
import type { Hex } from "viem";
import { hashPurchaseIntent, PURCHASE_INTENT_ABI_PARAMS, type PurchaseIntentHashInput } from "../src/purchaseIntent";

const b32 = (byte: string): Hex => `0x${byte.repeat(32)}` as Hex;

const BASE: PurchaseIntentHashInput = {
  orgId: "org_design",
  agentId: "agent_scout",
  merchantDomain: "bhphotovideo.com",
  productUrl: "https://www.bhphotovideo.com/c/product/1234/dell-u2723qe.html",
  category: "hardware",
  taskHash: b32("ab"),
  productHash: b32("cd"),
  policyHash: b32("ef"),
  amountMinor: 37900n,
  maxAmountMinor: 40000n,
  nonce: 1n,
  deadline: 1754064000n,
};

test("hashPurchaseIntent is a stable 32-byte hex", () => {
  const h = hashPurchaseIntent(BASE);
  assert.match(h, /^0x[0-9a-f]{64}$/);
});

test("hashPurchaseIntent is deterministic across calls", () => {
  assert.equal(hashPurchaseIntent(BASE), hashPurchaseIntent(BASE));
});

test("hashPurchaseIntent is order-sensitive per field (each field flips the hash)", () => {
  const base = hashPurchaseIntent(BASE);
  const tweaks: Array<[string, PurchaseIntentHashInput]> = [
    ["orgId", { ...BASE, orgId: "org_sales" }],
    ["agentId", { ...BASE, agentId: "agent_procure" }],
    ["merchantDomain", { ...BASE, merchantDomain: "amazon.com" }],
    ["productUrl", { ...BASE, productUrl: "https://amazon.com/dp/B0EXAMPLE" }],
    ["category", { ...BASE, category: "software" }],
    ["taskHash", { ...BASE, taskHash: b32("11") }],
    ["productHash", { ...BASE, productHash: b32("22") }],
    ["policyHash", { ...BASE, policyHash: b32("33") }],
    ["amountMinor", { ...BASE, amountMinor: 37901n }],
    ["maxAmountMinor", { ...BASE, maxAmountMinor: 50000n }],
    ["nonce", { ...BASE, nonce: 2n }],
    ["deadline", { ...BASE, deadline: 1754064001n }],
  ];
  for (const [label, input] of tweaks) {
    assert.notEqual(hashPurchaseIntent(input), base, `${label} should flip the hash`);
  }
});

test("hashPurchaseIntent differs from a casing/whitespace variant (canonicalize before hashing)", () => {
  const withJunk = hashPurchaseIntent({ ...BASE, merchantDomain: "  BHPHOTOVIDEO.COM " });
  assert.notEqual(withJunk, hashPurchaseIntent(BASE), "raw non-canonical input must hash differently");
});

test("ABI param list is exactly the 12 PurchaseIntent fields in order", () => {
  assert.deepEqual(
    PURCHASE_INTENT_ABI_PARAMS.map((p) => p.name),
    [
      "orgId",
      "agentId",
      "merchantDomain",
      "productUrl",
      "category",
      "taskHash",
      "productHash",
      "policyHash",
      "amountMinor",
      "maxAmountMinor",
      "nonce",
      "deadline",
    ],
  );
});
