import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Ledger } from "@pravvar/policy-engine";
import type { PolicyRecord } from "@pravvar/policy-store";
import { PravaClient } from "@pravvar/prava-client";
import type {
  Decision,
  LedgerWindowState,
  Policy,
  Proposal,
  ProposalStatus,
  PurchaseIntent,
  PurchaseReceipt,
  ScoredProduct,
} from "@pravvar/shared-types";
import type { Hex } from "viem";
import { ScoutAgent, ScoutError, type PolicyStoreLike, type ScoutRunResult } from "../src/index";
import { ShoppingDiscovery, type DiscoveredProduct } from "../src/discovery";
import { GroqRanker } from "../src/ranker";
import { buildPurchaseIntent } from "../src/intent";

const b32 = (byte: string): Hex => `0x${byte.repeat(32)}` as Hex;

function policyRecord(overrides: Partial<PolicyRecord> = {}): PolicyRecord {
  return {
    id: "12",
    agentId: "agent_scout",
    ownerId: "owner_saber",
    name: "Scout hardware",
    version: 3,
    status: "ACTIVE",
    rules: {
      budget: { period: "week", limit: 1000, currency: "USD" },
      perCallCap: 1000,
      onPerCallCapExceeded: "BLOCK",
      escalateAbove: 1000,
      categories: { allow: [], deny: [] },
      merchants: { allow: [], deny: [] },
      agents: { allowAgentIds: [], denyAgentIds: [] },
      duplicates: { ttlMin: 60, keys: ["taskHash", "merchant", "product"] },
      cooldowns: { sameMerchantMin: 5 },
      rateLimit: { purchasesPerHour: 40 },
      expiry: "2999-12-31T00:00:00Z",
    },
    ...overrides,
  };
}

const SERPAPI_BODY = {
  shopping_results: [
    {
      position: 1,
      title: "Dell UltraSharp U2723QE 27 4K Monitor",
      link: "https://www.bhphotovideo.com/c/product/1705382-REG/dell_u2723qe.html",
      source: "B&H Photo Video",
      price: "$379.99",
      rating: 4.5,
      reviews: "1,203 reviews",
      thumbnail: "https://i.ebayimg.com/t.jpg",
    },
    {
      position: 2,
      title: "LG 27UP850-W 27 4K USB-C Monitor",
      link: "https://www.amazon.com/dp/B08X46NGB5",
      source: "Amazon",
      price: "$349.00",
      rating: 4.6,
      reviews: "2,111",
    },
    {
      position: 3,
      title: "Dell S2721QS 27 4K Monitor",
      link: "https://www.bestbuy.com/site/dell-s2721qs",
      source: "Best Buy",
      price: "$299.99 - $349.99",
      rating: 4.4,
      reviews: "310",
    },
    {
      position: 4,
      title: "Listing with no price or link",
      link: "",
      source: "Somewhere",
      price: "See site",
    },
  ],
};

const GROQ_BODY = {
  choices: [
    {
      message: {
        content: JSON.stringify({
          ranking: [
            { index: 0, rank: 1, category: "hardware", reasoning: "Best match for the request" },
            { index: 2, rank: 2, category: "hardware", reasoning: "Close second" },
            { index: 1, rank: 3, category: "hardware", reasoning: "Third" },
          ],
        }),
      },
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** Scripted fetch: routes SerpAPI / Groq / Prava calls by URL. */
function makeFetch(overrides: Partial<Record<"serpapi" | "groq" | "prava", Response>> = {}): typeof globalThis.fetch {
  return (input, init) => {
    const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.includes("serpapi.com")) return Promise.resolve(overrides.serpapi ?? jsonResponse(SERPAPI_BODY));
    if (url.includes("api.groq.com")) return Promise.resolve(overrides.groq ?? jsonResponse(GROQ_BODY));
    if (url.includes("/v1/mandates") && method === "GET") {
      return Promise.resolve(
        jsonResponse({
          mandates: [
            {
              id: "mdt_1",
              status: "active",
              state: "available",
              recurringFrequency: "one_time",
              merchantScope: "listed",
              merchantName: "B&H Photo Video",
              approvedAmount: "1000.00",
              remaining: "620.01",
              currency: "USD",
              validUntil: "2027-01-01T00:00:00Z",
              renewsAt: null,
              lastCharge: null,
              createdAt: "2026-07-01T00:00:00Z",
              updatedAt: "2026-07-01T00:00:00Z",
            },
          ],
        }),
      );
    }
    if (url.includes("/report")) {
      return Promise.resolve(
        jsonResponse({
          mandateId: "mdt_1",
          transactionId: "txn_1",
          orderId: "ord_1",
          status: "completed",
          mandateStatus: "active",
          visaConfirmation: "SUCCESS",
        }),
      );
    }
    if (url.includes("/charge")) {
      return Promise.resolve(
        jsonResponse({
          mandateId: "mdt_1",
          instructionId: "instr_1",
          transactionId: "txn_1",
          orderId: "ord_1",
          status: "awaiting_result",
          fetchStatus: "SUCCESS",
          credentials: { token: "tok_1", dynamicCvv: "123", expiryMonth: "12", expiryYear: "29" },
          deduplicated: false,
        }),
      );
    }
    return Promise.resolve(overrides.prava ?? jsonResponse({ error: `unhandled ${url}` }, 404));
  };
}

type MutableProposal = {
  -readonly [K in keyof Proposal]: Proposal[K];
};

class FakeStore implements PolicyStoreLike {
  readonly policies: PolicyRecord[];
  readonly proposals: MutableProposal[] = [];
  readonly receipts: PurchaseReceipt[] = [];

  constructor(policies: PolicyRecord[]) {
    this.policies = policies;
  }

  async listPolicies(): Promise<readonly PolicyRecord[]> {
    return this.policies;
  }
  async createProposal(p: Proposal): Promise<void> {
    this.proposals.push({ ...p });
  }
  async updateProposal(
    proposalId: string,
    patch: { status?: ProposalStatus; intent?: PurchaseIntent; decision?: Decision },
  ): Promise<void> {
    const found = this.proposals.find((p) => p.id === proposalId);
    if (!found) throw new Error(`unknown proposal ${proposalId}`);
    if (patch.status !== undefined) found.status = patch.status;
    if (patch.intent !== undefined) found.intent = patch.intent;
    if (patch.decision !== undefined) found.decision = patch.decision;
  }
  async createReceipt(r: PurchaseReceipt): Promise<void> {
    this.receipts.push(r);
  }
}

class FakeLedger implements Ledger {
  constructor(private readonly window: LedgerWindowState) {}
  read(): LedgerWindowState {
    return this.window;
  }
  commitApproved(): void {
    /* the store's proposal updates capture the effect */
  }
}

describe("ShoppingDiscovery", () => {
  test("parses and filters a real SerpAPI shopping response", async () => {
    const d = new ShoppingDiscovery("k", makeFetch());
    const products = (await d.search("4k monitor")) as DiscoveredProduct[];
    assert.equal(products.length, 3);
    assert.equal(products[0]?.title, "Dell UltraSharp U2723QE 27 4K Monitor");
    assert.equal(products[0]?.price, 379.99);
    assert.equal(products[0]?.source, "B&H Photo Video");
    assert.equal(products[2]?.price, 299.99);
  });

  test("throws when SerpAPI reports an error", async () => {
    const d = new ShoppingDiscovery(
      "k",
      makeFetch({ serpapi: jsonResponse({ error: "Invalid API key" }, 200) }),
    );
    await assert.rejects(() => d.search("x"), /SerpAPI error: Invalid API key/);
  });

  test("throws on non-200", async () => {
    const d = new ShoppingDiscovery("k", makeFetch({ serpapi: jsonResponse({}, 429) }));
    await assert.rejects(() => d.search("x"), /SerpAPI responded 429/);
  });
});

describe("GroqRanker", () => {
  test("parses a strict-JSON ranking into sorted ScoredProducts", async () => {
    const r = new GroqRanker("k", "llama-3.3-70b-versatile", makeFetch());
    const products = (await new ShoppingDiscovery("k", makeFetch()).search("4k monitor")) as DiscoveredProduct[];
    const scored = await r.rank("4k monitor for photo editing", products);
    assert.equal(scored.length, 3);
    assert.deepEqual(scored.map((s) => s.rank), [1, 2, 3]);
    assert.equal(scored[0]?.title, "Dell UltraSharp U2723QE 27 4K Monitor");
    assert.equal(scored[0]?.merchantDomain, "bhphotovideo.com");
    assert.equal(scored[0]?.category, "hardware");
    assert.ok((scored[0]?.reasoning ?? "").length > 0);
  });

  test("rejects a ranking that references an unknown index", async () => {
    const bad = jsonResponse({
      choices: [{ message: { content: JSON.stringify({ ranking: [{ index: 99, rank: 1, category: "x", reasoning: "y" }] }) } }],
    });
    const r = new GroqRanker("k", "m", makeFetch({ groq: bad }));
    const products = (await new ShoppingDiscovery("k", makeFetch()).search("4k monitor")) as DiscoveredProduct[];
    await assert.rejects(() => r.rank("q", products), /unknown product index/);
  });

  test("rejects non-JSON output", async () => {
    const bad = jsonResponse({ choices: [{ message: { content: "sure, here is my ranking:" } }] });
    const r = new GroqRanker("k", "m", makeFetch({ groq: bad }));
    const products = (await new ShoppingDiscovery("k", makeFetch()).search("4k monitor")) as DiscoveredProduct[];
    await assert.rejects(() => r.rank("q", products), /non-JSON ranking output/);
  });
});

describe("buildPurchaseIntent", () => {
  const policy = policyRecord();
  const selected: ScoredProduct = {
    rank: 1,
    title: "Dell UltraSharp U2723QE 27 4K Monitor",
    price: 379.99,
    currency: "USD",
    merchant: "B&H Photo Video",
    merchantDomain: "bhphotovideo.com",
    url: "https://www.bhphotovideo.com/c/product/1705382-REG/dell_u2723qe.html",
    category: "hardware",
    reasoning: "best match",
  };

  test("hashes are deterministic and derive from canonical inputs", () => {
    const base = {
      request: "a 4k monitor for photo editing",
      orgId: "org_owner_saber",
      agentId: "agent_scout",
      policy,
      selected,
      maxAmountCents: 40000n,
      proposalId: "proposal_1",
    };
    const a = buildPurchaseIntent(base);
    const b = buildPurchaseIntent(base);
    assert.equal(a.taskHash, b.taskHash);
    assert.equal(a.policyHash, b.policyHash);
    assert.equal(a.product.productHash, b.product.productHash);
    assert.equal(a.product.merchantDomain, "bhphotovideo.com");
    assert.notEqual(a.nonce, b.nonce);
  });

  test("the task hash changes when the request changes", () => {
    const base = {
      request: "a 4k monitor",
      orgId: "org_owner_saber",
      agentId: "agent_scout",
      policy,
      selected,
      maxAmountCents: 40000n,
      proposalId: "proposal_1",
    };
    const a = buildPurchaseIntent(base);
    const b = buildPurchaseIntent({ ...base, request: "a 4k monitor under $300" });
    assert.notEqual(a.taskHash, b.taskHash);
  });

  test("amount minor units match the display price", () => {
    const intent = buildPurchaseIntent({
      request: "q",
      orgId: "o",
      agentId: "a",
      policy,
      selected,
      maxAmountCents: 40000n,
      proposalId: "p",
    });
    assert.equal(intent.amount, 379.99);
    assert.equal(intent.maxAmountCents, 40000n);
    assert.equal(intent.currency, "USD");
  });
});

describe("ScoutAgent.run", () => {
  const base = {
    serpApiKey: "serp",
    groqApiKey: "groq",
  };

  test("approves, mints a card against the mandate, reports, and writes a receipt", async () => {
    const fetcher = makeFetch();
    const store = new FakeStore([policyRecord()]);
    const agent = new ScoutAgent({
      ...base,
      store,
      ledger: new FakeLedger({
        spentInPeriodByAgent: 0,
        recentIntents: [],
        lastPurchaseByMerchant: {},
        purchasesInLastHour: 0,
        usedNonces: [],
      }),
      prava: new PravaClient({ secretKey: "sk_test_x", fetch: fetcher }),
      fetcher,
    });

    const result = (await agent.run({
      request: "a 4k monitor for photo editing",
      customerId: "cust_saber",
    })) as ScoutRunResult;

    assert.equal(result.decision?.decision, "APPROVED");
    assert.ok(result.payment, "payment minted");
    assert.equal(result.payment?.credentials.token, "tok_1");
    assert.ok(result.receipt, "receipt written");
    assert.equal(result.receipt?.prava?.mandateId, "mdt_1");
    assert.equal(result.receipt?.prava?.reportedOutcome, "APPROVED");
    assert.match(result.summary, /visa confirmation SUCCESS/);

    assert.equal(store.proposals.length, 1);
    assert.equal(store.proposals[0]?.status, "COMPLETED");
    assert.equal(store.receipts.length, 1);
    const proposal = store.proposals[0];
    assert.ok(proposal?.decision);
    assert.equal(proposal?.decision?.intentHash, result.decision?.intentHash);
  });

  test("blocks without minting when the budget is exhausted", async () => {
    const fetcher = makeFetch();
    const store = new FakeStore([policyRecord()]);
    const agent = new ScoutAgent({
      ...base,
      store,
      ledger: new FakeLedger({
        spentInPeriodByAgent: 950,
        recentIntents: [],
        lastPurchaseByMerchant: {},
        purchasesInLastHour: 0,
        usedNonces: [],
      }),
      prava: new PravaClient({ secretKey: "sk_test_x", fetch: fetcher }),
      fetcher,
    });

    const result = (await agent.run({
      request: "a 4k monitor for photo editing",
      customerId: "cust_saber",
    })) as ScoutRunResult;

    assert.equal(result.decision?.decision, "BLOCKED_BUDGET");
    assert.equal(result.payment, null);
    assert.equal(result.receipt, null);
    assert.equal(store.proposals[0]?.status, "BLOCKED");
    assert.equal(store.receipts.length, 0);
  });

  test("fails closed when no ACTIVE policy exists", async () => {
    const fetcher = makeFetch();
    const store = new FakeStore([policyRecord({ status: "PAUSED" })]);
    const agent = new ScoutAgent({
      ...base,
      store,
      ledger: new FakeLedger({
        spentInPeriodByAgent: 0,
        recentIntents: [],
        lastPurchaseByMerchant: {},
        purchasesInLastHour: 0,
        usedNonces: [],
      }),
      prava: new PravaClient({ secretKey: "sk_test_x", fetch: fetcher }),
      fetcher,
    });

    await assert.rejects(
      () => agent.run({ request: "a 4k monitor", customerId: "cust_saber" }),
      (err: unknown) => err instanceof ScoutError && /no ACTIVE policy/.test(err.message),
    );
    assert.equal(store.proposals.length, 0);
  });

  test("throws a structured error when an upstream API fails", async () => {
    const fetcher = makeFetch({ serpapi: jsonResponse({}, 500) });
    const store = new FakeStore([policyRecord()]);
    const agent = new ScoutAgent({
      ...base,
      store,
      ledger: new FakeLedger({
        spentInPeriodByAgent: 0,
        recentIntents: [],
        lastPurchaseByMerchant: {},
        purchasesInLastHour: 0,
        usedNonces: [],
      }),
      prava: new PravaClient({ secretKey: "sk_test_x", fetch: fetcher }),
      fetcher,
    });

    await assert.rejects(
      () => agent.run({ request: "a 4k monitor", customerId: "cust_saber" }),
      (err: unknown) => err instanceof ScoutError && /SerpAPI responded 500/.test(err.message),
    );
  });
});
