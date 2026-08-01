import { randomBytes } from "node:crypto";
import { hashCanonicalJson } from "@pravvar/canon";
import type { Policy, PurchaseIntent, ScoredProduct } from "@pravvar/shared-types";
import type { Hex } from "viem";
import { keccak256, stringToHex } from "viem";
import { merchantDomainOf } from "./ranker";

/**
 * Build the `PurchaseIntent` the engine evaluates and `hashPurchaseIntent` hashes. All hash inputs
 * are canonicalized (lowercased domains, trimmed strings) so the hash threads decision → card →
 * receipt deterministically.
 */

export interface BuildIntentInput {
  readonly request: string;
  readonly orgId: string;
  readonly agentId: string;
  readonly policy: Policy;
  /** The rank-1 pick from the ranker. */
  readonly selected: ScoredProduct;
  /** Price ceiling in cents the agent commits to — enforced by the price-bound rule. */
  readonly maxAmountCents: bigint;
  readonly proposalId: string;
  /** Unix seconds the intent stays valid. Defaults to now + 1 hour. */
  readonly deadlineSec?: bigint;
}

export function buildPurchaseIntent(input: BuildIntentInput): PurchaseIntent {
  const productUrl = input.selected.url;
  const merchantDomain = merchantDomainOf(productUrl, input.selected.merchant);
  const productHash = keccak256(stringToHex(`${merchantDomain}|${productUrl}`)) as Hex;
  const taskHash = keccak256(stringToHex(input.request.trim())) as Hex;
  const policyHash = hashCanonicalJson({ id: input.policy.id, version: input.policy.version }) as Hex;
  const amountMinor = BigInt(Math.round(input.selected.price * 100));
  const deadlineSec =
    input.deadlineSec ?? BigInt(Math.floor(Date.now() / 1000) + 3600);

  return {
    orgId: input.orgId,
    agentId: input.agentId,
    taskHash,
    policyHash,
    product: {
      title: input.selected.title,
      merchantDomain,
      merchantName: input.selected.merchant,
      productUrl,
      productHash,
      category: input.selected.category,
    },
    amount: input.selected.price,
    currency: "USD",
    maxAmountCents: input.maxAmountCents,
    nonce: randomNonce(),
    deadline: deadlineSec,
    proposalId: input.proposalId,
  };
}

/** A fresh 128-bit nonce for replay protection. Collisions are cryptographically impossible. */
export function randomNonce(): bigint {
  return BigInt(`0x${randomBytes(16).toString("hex")}`);
}
