import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { hashCanonicalJson } from "../src/canonicalize";
import { hashPurchaseIntent } from "../src/purchaseIntent";
import { FIXED_INTENT, FIXED_JSON } from "./determinism-inputs";

/**
 * Cross-process determinism: both hashing surfaces must be pure functions of their input —
 * identical bytes across runs, processes, and machines — or the shared-hash guarantee is
 * worthless.
 */

const CHILD = fileURLToPath(new URL("./determinism-child.ts", import.meta.url));

function runChild(): { canonJson: string; purchaseIntent: string } {
  const out = execFileSync(process.execPath, ["--import", "tsx", CHILD], { encoding: "utf8" });
  return JSON.parse(out);
}

describe("cross-process determinism", () => {
  test("two separate processes produce identical hashes, matching the in-process result", () => {
    const inProcess = {
      canonJson: hashCanonicalJson(FIXED_JSON),
      purchaseIntent: hashPurchaseIntent(FIXED_INTENT),
    };
    const run1 = runChild();
    const run2 = runChild();

    assert.deepEqual(run1, run2, "two fresh processes disagreed — hashing is not deterministic");
    assert.deepEqual(run1, inProcess, "child process disagreed with in-process hashing");
  });

  test("in-process repetition is stable (no hidden mutable state)", () => {
    assert.equal(hashCanonicalJson(FIXED_JSON), hashCanonicalJson(FIXED_JSON));
    assert.equal(hashPurchaseIntent(FIXED_INTENT), hashPurchaseIntent(FIXED_INTENT));
  });
});
