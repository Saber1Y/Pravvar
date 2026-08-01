import type { PurchaseIntentHashInput } from "../src/purchaseIntent";

/**
 * Fixed inputs shared by the determinism test and its child process, so both hash byte-identical
 * values. Not a `*.test.ts` file, so the runner does not collect it as a suite.
 */

export const FIXED_JSON = {
  canonVersion: 1,
  policyId: "12",
  budget: { period: "week", limit: "50000", currency: "USD" },
  categories: { allow: ["hardware", "software"], deny: [] },
  note: "unicode: é 😀 — order/escaping must be stable",
  expiry: "2026-12-31T00:00:00Z",
} as const;

export const FIXED_INTENT: PurchaseIntentHashInput = {
  orgId: "org_design",
  agentId: "agent_scout",
  merchantDomain: "bhphotovideo.com",
  productUrl: "https://www.bhphotovideo.com/c/product/1234/dell-u2723qe.html",
  category: "hardware",
  taskHash: "0x1a2b3c4d5e6f70819293a4b5c6d7e8f9000102030405060708090a0b0c0d0e0f",
  productHash: "0xf0e0d0c0b0a0908070605040302010ff112233445566778899aabbccddeeff00",
  policyHash: "0xdeadbeefcafebabefeedface0badc0de123456789abcdef00fedcba987654321",
  amountMinor: 37900n,
  maxAmountMinor: 40000n,
  nonce: 42n,
  deadline: 1893456000n,
};
