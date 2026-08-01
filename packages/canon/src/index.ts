/**
 * @pravvar/canon — the deterministic hashing surface for Pravvar. Two surfaces:
 *   A. Canonical JSON  — `canonicalize` / `hashCanonicalJson` + the domain normalizers.
 *   B. PurchaseIntent hash — the ABI struct hash that threads decision → card → receipt.
 * Ported from @untch/canon.
 */
export { canonicalize, hashCanonicalJson } from "./canonicalize";
export {
  canonAddress,
  canonUint256,
  moneyToBaseUnits,
  canonTimestamp,
  canonUrl,
} from "./domain";
export {
  hashPurchaseIntent,
  PURCHASE_INTENT_ABI_PARAMS,
  type PurchaseIntentHashInput,
} from "./purchaseIntent";
