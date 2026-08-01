import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { evaluateIntent } from "../src/index";
import { activePolicy, emptyLedger, now, validIntent } from "./helpers";

describe("replay.nonce", () => {
  test("PASSes with a fresh nonce", () => {
    const d = evaluateIntent(validIntent(), activePolicy(), emptyLedger(), { now });
    const entry = d.rules.find((r) => r.rule === "replay.nonce");
    assert.equal(entry?.result, "PASS");
    assert.equal(entry?.observed, "1");
    assert.equal(d.decision, "APPROVED");
  });

  test("BLOCKS when the nonce was already consumed", () => {
    const state = emptyLedger({ usedNonces: ["1"] });
    const d = evaluateIntent(validIntent(), activePolicy(), state, { now });
    assert.equal(d.decision, "BLOCKED_REPLAY");
  });

  test("BLOCKS on replay with a different intent sharing the same nonce", () => {
    const state = emptyLedger({ usedNonces: ["1"] });
    const d = evaluateIntent(
      validIntent({ taskHash: `0x${"ab".repeat(32)}`, proposalId: "proposal_other" }),
      activePolicy(),
      state,
      { now },
    );
    assert.equal(d.decision, "BLOCKED_REPLAY");
  });
});

describe("vendor.lcbFloor", () => {
  test("PASSes with NO_VENDOR_FLOOR when vendors not configured", () => {
    const d = evaluateIntent(validIntent(), activePolicy(), emptyLedger(), { now });
    const entry = d.rules.find((r) => r.rule === "vendor.lcbFloor");
    assert.equal(entry?.result, "PASS");
    assert.equal(entry?.note, "NO_VENDOR_FLOOR");
  });

  test("BLOCKS when LCB below floor", () => {
    const base = activePolicy();
    const policy = {
      ...base,
      rules: {
        ...base.rules,
        vendors: { minScoreLCB: 0.5, onBelowFloor: "BLOCK" as const, onScoreUnavailable: "BLOCK" as const },
      },
    };
    const state = emptyLedger({
      vendorScore: {
        vendorId: "bhphotovideo.com",
        lcb: 0.2,
        score: 0.4,
        sigma: 0.1,
        computedAtMs: now(),
        available: true,
      },
    });
    const d = evaluateIntent(validIntent(), policy, state, { now });
    assert.equal(d.decision, "BLOCKED_VENDOR_RISK");
  });

  test("PASSes when LCB meets floor", () => {
    const base = activePolicy();
    const policy = {
      ...base,
      rules: { ...base.rules, vendors: { minScoreLCB: 0.3, onBelowFloor: "BLOCK" as const } },
    };
    const state = emptyLedger({
      vendorScore: {
        vendorId: "bhphotovideo.com",
        lcb: 0.55,
        score: 0.7,
        sigma: 0.05,
        computedAtMs: now(),
        available: true,
      },
    });
    const d = evaluateIntent(validIntent(), policy, state, { now });
    assert.equal(d.decision, "APPROVED");
  });
});

describe("proof.tierRequired", () => {
  test("ESCALATES when policy requires T1 and only T0 available", () => {
    const base = activePolicy();
    const policy = {
      ...base,
      rules: { ...base.rules, proof: { defaultTier: 1, requireTierAbove: [] } },
    };
    const d = evaluateIntent(validIntent(), policy, emptyLedger(), { now });
    assert.equal(d.decision, "ESCALATED_PROOF_TIER");
  });

  test("PASSes when required tier is 0", () => {
    const d = evaluateIntent(validIntent(), activePolicy(), emptyLedger(), { now });
    const entry = d.rules.find((r) => r.rule === "proof.tierRequired");
    assert.equal(entry?.result, "PASS");
    assert.equal(d.decision, "APPROVED");
  });
});
