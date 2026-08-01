import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  PerAgentLock,
  evaluateIntent,
  evaluateIntentSerialized,
  ledgerPartitionKey,
  parseLedgerPartitionKey,
  type Decision,
  type Ledger,
  type LedgerWindowState,
  type Policy,
  type PurchaseIntent,
} from "../src/index";
import { activePolicy, now, validIntent } from "./helpers";

/**
 * The lock proof. The budget race is: two intents for the SAME policy, each individually within
 * budget but jointly over it. The interesting test is not "the lock works" asserted on faith —
 * it is that the SAME scenario double-approves WITHOUT the lock and is correctly serialized WITH
 * it. Both are asserted below, so the passing locked test is meaningful.
 */

const tick = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * In-memory ledger tracking only per-policy spend. `read` and `commitApproved` both await a
 * macrotask, which is what lets two concurrent flows interleave (both read the stale total before
 * either commits) when they are NOT serialized — i.e. it makes the race real, not theoretical.
 */
class InMemoryLedger implements Ledger {
  private readonly spent = new Map<string, number>();
  constructor(private readonly delayMs = 5) {}

  async read(partitionKey: string): Promise<LedgerWindowState> {
    await tick(this.delayMs);
    return {
      spentInPeriodByAgent: this.spent.get(partitionKey) ?? 0,
      recentIntents: [],
      lastPurchaseByMerchant: {},
      purchasesInLastHour: 0,
      usedNonces: [],
    };
  }

  async commitApproved(partitionKey: string, intent: PurchaseIntent, _decision: Decision): Promise<void> {
    await tick(this.delayMs);
    this.spent.set(partitionKey, (this.spent.get(partitionKey) ?? 0) + intent.amount);
  }

  total(partitionKey: string): number {
    return this.spent.get(partitionKey) ?? 0;
  }
}

/** read → evaluate → commit, WITHOUT the lock — identical to evaluateIntentSerialized's inner
 *  task minus the mutex, so the two tests differ in exactly one thing: serialization. */
async function runUnlocked(
  intent: PurchaseIntent,
  policy: Policy,
  ledger: InMemoryLedger,
): Promise<Decision> {
  const partitionKey = ledgerPartitionKey(policy.id);
  const state = await ledger.read(partitionKey);
  const decision = evaluateIntent(intent, policy, state, { now });
  if (decision.decision === "APPROVED") await ledger.commitApproved(partitionKey, intent, decision);
  return decision;
}

/** A policy whose weekly budget is $20: each $15 intent fits alone, together they don't. */
function tightBudgetPolicy(): Policy {
  const base = activePolicy();
  return { ...base, rules: { ...base.rules, budget: { period: "week", limit: 20, currency: "USD" } } };
}

const HIGH_MAX = 40000_00n; // $40,000 ceiling in cents — price-bound passes
const intentA = validIntent({ nonce: 1n, amount: 15, maxAmountCents: HIGH_MAX, taskHash: `0x${"a1".repeat(32)}` });
const intentB = validIntent({ nonce: 2n, amount: 15, maxAmountCents: HIGH_MAX, taskHash: `0x${"b2".repeat(32)}` });

describe("budget race", () => {
  test("WITHOUT the lock, the SAME scenario double-approves (proves the test is real)", async () => {
    const ledger = new InMemoryLedger();
    const results = await Promise.all([
      runUnlocked(intentA, tightBudgetPolicy(), ledger),
      runUnlocked(intentB, tightBudgetPolicy(), ledger),
    ]);
    const approved = results.filter((r) => r.decision === "APPROVED").length;
    assert.equal(approved, 2, "unlocked path must double-approve for the locked test to be meaningful");
    assert.equal(
      ledger.total(ledgerPartitionKey(tightBudgetPolicy().id)),
      30,
      "unlocked path overspends past the 20 budget",
    );
  });

  test("WITH the per-policy lock, exactly one APPROVED and one BLOCKED_BUDGET — never both", async () => {
    const ledger = new InMemoryLedger();
    const lock = new PerAgentLock();
    const policy = tightBudgetPolicy();
    const results = await Promise.all([
      evaluateIntentSerialized(intentA, policy, ledger, { now, lock }),
      evaluateIntentSerialized(intentB, policy, ledger, { now, lock }),
    ]);
    const outcomes = results.map((r) => r.decision).sort();
    assert.deepEqual(outcomes, ["APPROVED", "BLOCKED_BUDGET"]);
    assert.equal(results.filter((r) => r.decision === "APPROVED").length, 1, "never both APPROVED");
    assert.equal(
      ledger.total(ledgerPartitionKey(policy.id)),
      15,
      "only the one approved spend is committed",
    );
  });

  /**
   * The tenancy proof for the partition-key fix. Two DIFFERENT policies whose intents carry the
   * SAME structure must NOT share a budget bucket. Both spend 20 concurrently against their own
   * weekly-20 budgets: with correct per-policy partitioning BOTH approve (each 20 ≤ 20). Under a
   * shared key they would have collapsed into one bucket (20 + 20 = 40 > 20) and one would have
   * been wrongly BLOCKED_BUDGET — one tenant's spend eating the other's.
   */
  test("two policies do NOT share a budget bucket (no cross-tenant collision)", async () => {
    const policyX = activePolicy({ id: "111" });
    const policyY = activePolicy({ id: "222" });
    const intentX = validIntent({ nonce: 7n, amount: 20, maxAmountCents: HIGH_MAX, taskHash: `0x${"c3".repeat(32)}` });
    const intentY = validIntent({ nonce: 8n, amount: 20, maxAmountCents: HIGH_MAX, taskHash: `0x${"d4".repeat(32)}` });
    const ledger = new InMemoryLedger();
    const lock = new PerAgentLock();

    const [rx, ry] = await Promise.all([
      evaluateIntentSerialized(intentX, policyX, ledger, { now, lock }),
      evaluateIntentSerialized(intentY, policyY, ledger, { now, lock }),
    ]);

    assert.equal(rx.decision, "APPROVED", "policy X must approve on its own independent budget");
    assert.equal(ry.decision, "APPROVED", "policy Y must approve on its own independent budget");
    assert.equal(ledger.total(ledgerPartitionKey("111")), 20, "policy X's bucket holds only X's spend");
    assert.equal(ledger.total(ledgerPartitionKey("222")), 20, "policy Y's bucket holds only Y's spend");
    assert.notEqual(ledgerPartitionKey("111"), ledgerPartitionKey("222"));
  });
});

describe("ledger partition key", () => {
  test("roundtrips a real policy id", () => {
    assert.equal(parseLedgerPartitionKey(ledgerPartitionKey("12")), "12");
  });

  test("the no-active-policy key parses to null", () => {
    assert.equal(parseLedgerPartitionKey(ledgerPartitionKey(null)), null);
    assert.equal(parseLedgerPartitionKey("nonsense"), null);
  });
});

describe("PerAgentLock.runExclusive", () => {
  test("serializes tasks for the same key (no interleave)", async () => {
    const lock = new PerAgentLock();
    const log: string[] = [];
    const job = (id: string, ms: number) => async (): Promise<void> => {
      log.push(`start:${id}`);
      await tick(ms);
      log.push(`end:${id}`);
    };
    await Promise.all([lock.runExclusive("A", job("A1", 10)), lock.runExclusive("A", job("A2", 1))]);
    assert.deepEqual(log, ["start:A1", "end:A1", "start:A2", "end:A2"]);
  });

  test("runs tasks for different keys concurrently (they overlap)", async () => {
    const lock = new PerAgentLock();
    const log: string[] = [];
    await Promise.all([
      lock.runExclusive("A", async () => {
        log.push("A-start");
        await tick(10);
        log.push("A-end");
      }),
      lock.runExclusive("B", async () => {
        log.push("B-start");
        await tick(1);
        log.push("B-end");
      }),
    ]);
    assert.deepEqual(log, ["A-start", "B-start", "B-end", "A-end"]);
  });

  test("a throwing task does not poison the chain for the next waiter", async () => {
    const lock = new PerAgentLock();
    await assert.rejects(lock.runExclusive("K", async () => Promise.reject(new Error("boom"))));
    const ran = await lock.runExclusive("K", async () => 42);
    assert.equal(ran, 42);
  });
});
