# @pravvar/canon

The deterministic hashing surface for Pravvar, ported from `@untch/canon`.

Without one tested hashing library, hash mismatches become the #1 bug class — so the
hashing surfaces live here and run in CI on every push.

Two surfaces:

- **Surface A — canonical JSON** (policies, decisions, metadata): RFC 8785 (JCS)
  canonicalization + `keccak256`.
- **Surface B — PurchaseIntent struct hash**: `keccak256(abi.encode(...))` over the
  12 canonicalized intent fields, each flipped-field tested.

## Numeric policy (the load-bearing decision)

> **All money amounts and all uint256 values are carried in canonical JSON as decimal
> STRINGS of integer base units — never JSON numbers.**

Why: JSON numbers are IEEE-754 doubles. They lose precision above `2^53` (a `uint256` amount
cannot survive one), and different languages serialize the same double differently. A decimal
string of integer base units is exact and language-neutral, so the same amount hashes to the
same bytes everywhere.

- Amounts are normalized to integer **base units** first using the token's decimals
  (`moneyToBaseUnits(display, decimals)`), e.g. `1.5` USDT (6dp) → `"1500000"`.
- `canonUint256(value)` is the runtime guard: it accepts a `bigint` or a decimal string and
  **rejects a JS `number` outright**, so a lossy number can never reach a hash.

## Domain rules (each is a test in `test/domain.test.ts`)

| Rule | Helper | Example |
|---|---|---|
| Addresses lowercased for hashing (EIP-55 is display-only) | `canonAddress` | `0xAbC…` → `0xabc…` |
| Money as integer base-unit **strings** | `moneyToBaseUnits` / `canonUint256` | `1.5` USDT 6dp → `"1500000"` |
| Timestamps ISO-8601 UTC `Z`, second resolution | `canonTimestamp` | `…T20:44:00.123Z` → `2026-07-05T20:44:00Z` |
| URL normalization (lowercase scheme/host, strip default ports, sort query, drop fragment, preserve path case) | `canonUrl` | `HTTPS://H:443/P?b=2&a=1#x` → `https://h/P?a=1&b=2` |

## Tests

```bash
pnpm test:canon
```
