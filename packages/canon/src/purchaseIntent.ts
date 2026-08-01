import { encodeAbiParameters, keccak256, type Hex } from "viem";

/**
 * Surface B — PurchaseIntent struct hash.
 *
 * The intentHash threads through decision → Prava card → receipt, so its bytes MUST be
 * deterministic across every caller. Like untch's SpendIntent hash, we use
 * `keccak256(abi.encode(...))` over a fixed field list in fixed order — `abi.encode`, NOT
 * `encodePacked` (packed drops padding and is ambiguous across field boundaries). viem's
 * `encodeAbiParameters` over an all-static-plus-typed-dynamic parameter list is byte-for-byte
 * identical to Solidity `abi.encode`.
 *
 * Determinism note: callers MUST feed already-canonicalized values (canonUrl for URLs, lowercased
 * merchant domains, trimmed strings, base-unit integers for money). The engine does this before
 * hashing.
 */
export interface PurchaseIntentHashInput {
  readonly orgId: string;
  readonly agentId: string;
  readonly merchantDomain: string;
  readonly productUrl: string;
  readonly category: string;
  readonly taskHash: Hex;
  readonly productHash: Hex;
  readonly policyHash: Hex;
  /** integer minor units (cents) */
  readonly amountMinor: bigint;
  /** integer minor units (cents) */
  readonly maxAmountMinor: bigint;
  readonly nonce: bigint;
  readonly deadline: bigint;
}

/** The exact ABI parameter list, field order and types. Exported so ordering is inspectable. */
export const PURCHASE_INTENT_ABI_PARAMS = [
  { name: "orgId", type: "string" },
  { name: "agentId", type: "string" },
  { name: "merchantDomain", type: "string" },
  { name: "productUrl", type: "string" },
  { name: "category", type: "string" },
  { name: "taskHash", type: "bytes32" },
  { name: "productHash", type: "bytes32" },
  { name: "policyHash", type: "bytes32" },
  { name: "amountMinor", type: "uint256" },
  { name: "maxAmountMinor", type: "uint256" },
  { name: "nonce", type: "uint256" },
  { name: "deadline", type: "uint256" },
] as const;

/** `hashPurchaseIntent(intent) = keccak256(abi.encode(<fields, in order>))`. */
export function hashPurchaseIntent(intent: PurchaseIntentHashInput): Hex {
  return keccak256(
    encodeAbiParameters(PURCHASE_INTENT_ABI_PARAMS, [
      intent.orgId,
      intent.agentId,
      intent.merchantDomain,
      intent.productUrl,
      intent.category,
      intent.taskHash,
      intent.productHash,
      intent.policyHash,
      intent.amountMinor,
      intent.maxAmountMinor,
      intent.nonce,
      intent.deadline,
    ]),
  );
}
