import { describe, test } from "node:test";
import assert from "node:assert/strict";
import type { PurchaseIntent } from "@pravvar/shared-types";
import { PravaApiError, PravaClient, PravaClientError, centsToDecimal, defaultBaseUrl, moneyDisplay } from "../src/index";

const b32 = (byte: string): `0x${string}` => `0x${byte.repeat(32)}` as `0x${string}`;

const intent = (overrides: Partial<PurchaseIntent> = {}): PurchaseIntent => ({
  orgId: "org_design",
  agentId: "agent_scout",
  taskHash: b32("11"),
  policyHash: b32("44"),
  product: {
    title: "Dell UltraSharp U2723QE 27\" 4K Monitor",
    merchantDomain: "bhphotovideo.com",
    merchantName: "B&H Photo Video",
    productUrl: "https://www.bhphotovideo.com/c/product/1234/dell-u2723qe.html",
    productHash: b32("55"),
    category: "hardware",
  },
  amount: 379.0,
  currency: "USD",
  maxAmountCents: 40000n,
  nonce: 1n,
  deadline: 9_999_999_999n,
  proposalId: "proposal_1",
  ...overrides,
});

interface RecordedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body?: unknown;
}

/** A scripted fetch: pushes each request onto `calls` and replies from a handler. */
function stubFetch(handler: (call: RecordedRequest, index: number) => { status: number; body: unknown }): {
  fetch: typeof globalThis.fetch;
  calls: RecordedRequest[];
} {
  const calls: RecordedRequest[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof Request ? input.url : String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries()) as Record<string, string>;
    const call: RecordedRequest = {
      url,
      method: init?.method ?? "GET",
      headers,
      body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    };
    calls.push(call);
    const { status, body } = handler(call, calls.length - 1);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { fetch, calls };
}

describe("money helpers", () => {
  test("centsToDecimal converts integer cents to a 2-decimal string", () => {
    assert.equal(centsToDecimal(40000n), "400.00");
    assert.equal(centsToDecimal(0n), "0.00");
    assert.equal(centsToDecimal(5n), "0.05");
    assert.equal(centsToDecimal(123456n), "1234.56");
  });

  test("moneyDisplay formats display amounts without float drift", () => {
    assert.equal(moneyDisplay(379), "379.00");
    assert.equal(moneyDisplay(0.5), "0.50");
    assert.equal(moneyDisplay(49.99), "49.99");
  });

  test("moneyDisplay rejects more than 2 decimals", () => {
    assert.throws(() => moneyDisplay(379.999), (e: unknown) => e instanceof PravaClientError && e.code === "AMOUNT_TOO_PRECISE");
  });
});

describe("defaultBaseUrl", () => {
  test("sandbox keys hit the sandbox API, live keys the production API", () => {
    assert.equal(defaultBaseUrl("sk_test_abc"), "https://sandbox.api.prava.space");
    assert.equal(defaultBaseUrl("sk_live_abc"), "https://api.prava.space");
  });
});

describe("PravaClient.createSession", () => {
  test("POSTs the mandate-setup body with the Bearer key and parses the response", async () => {
    const { fetch, calls } = stubFetch(() => ({
      status: 201,
      body: {
        session_id: "sess_1",
        session_token: "jwt",
        iframe_url: "https://checkout.prava.space/s/sess_1",
        order_id: "ord_1",
        expires_at: "2026-07-26T12:15:00Z",
        authorizeOnly: true,
      },
    }));
    const client = new PravaClient({ secretKey: "sk_test_x", fetch });

    const res = await client.createSession({
      userId: "user_123",
      userEmail: "jane@example.com",
      totalAmount: "379.00",
      currency: "USD",
      purchaseContext: [
        {
          merchantDetails: { name: "B&H Photo Video", url: "https://bhphotovideo.com", countryCodeIso2: "US" },
          productDetails: [{ description: "Dell UltraSharp", unitPrice: "379.00" }],
        },
      ],
      mandateSetup: { recurringFrequency: "one_time", merchantScope: "listed", maxCharges: 5 },
      integrationType: "embedding",
    });

    assert.equal(res.sessionId, "sess_1");
    assert.equal(res.authorizeOnly, true);
    assert.equal(calls.length, 1);
    const call = calls[0] as RecordedRequest;
    assert.equal(call.method, "POST");
    assert.equal(call.url, "https://sandbox.api.prava.space/v1/sessions");
    assert.equal(call.headers.authorization, "Bearer sk_test_x");
    assert.equal((call.body as { total_amount: string }).total_amount, "379.00");
    assert.equal((call.body as { mandate_setup: { merchant_scope: string } }).mandate_setup.merchant_scope, "listed");
  });
});

describe("PravaClient error parsing", () => {
  test("throws PravaApiError with the structured code on a 409", async () => {
    const { fetch } = stubFetch(() => ({
      status: 409,
      body: { error: { code: "MANDATE_NOT_ACTIVE", message: "Mandate is not active" } },
    }));
    const client = new PravaClient({ secretKey: "sk_test_x", fetch });

    await assert.rejects(
      client.chargeMandate("mdt_1", { amount: "379.00" }),
      (e: unknown) => e instanceof PravaApiError && e.code === "MANDATE_NOT_ACTIVE" && e.status === 409,
    );
  });

  test("throws a generic PravaApiError when the body is not JSON", async () => {
    const fetch: typeof globalThis.fetch = async () => new Response("oops", { status: 500 });
    const client = new PravaClient({ secretKey: "sk_test_x", fetch });
    await assert.rejects(client.listMandates("u1"), (e: unknown) => e instanceof PravaApiError && e.code === "HTTP_ERROR");
  });
});

describe("PravaClient.payForIntent", () => {
  test("resolves the active mandate, charges idempotently by intent hash, returns credentials", async () => {
    const mandate: Record<string, unknown> = {
      id: "mdt_42",
      status: "active",
      state: "available",
      recurringFrequency: "one_time",
      merchantScope: "listed",
      merchantName: "B&H Photo Video",
      approvedAmount: "1000.00",
      remaining: "621.00",
      currency: "USD",
      validUntil: "2026-08-01T00:00:00Z",
      renewsAt: null,
      lastCharge: null,
      createdAt: "2026-07-20T00:00:00Z",
      updatedAt: "2026-07-20T00:00:00Z",
    };
    const { fetch, calls } = stubFetch((call, index) => {
      if (call.url.includes("/v1/mandates?") || call.url.includes("/v1/mandates")) {
        if (call.method === "GET") return { status: 200, body: { mandates: [mandate] } };
        return {
          status: 200,
          body: {
            mandateId: "mdt_42",
            instructionId: "ins_1",
            transactionId: "txn_9",
            orderId: "ord_9",
            status: "awaiting_result",
            fetchStatus: "SUCCESS",
            credentials: { token: "4111111111111111", dynamicCvv: "123", expiryMonth: "12", expiryYear: "2030" },
            deduplicated: false,
          },
        };
      }
      return { status: 500, body: {} };
    });
    const client = new PravaClient({ secretKey: "sk_test_x", fetch });

    const result = await client.payForIntent(intent(), { customerId: "user_123" });

    assert.equal(result.mandateId, "mdt_42");
    assert.equal(result.transactionId, "txn_9");
    assert.equal(result.credentials.token, "4111111111111111");
    assert.equal(result.reference, intent().taskHash.toLowerCase());

    const chargeCall = calls[1] as RecordedRequest;
    assert.equal(chargeCall.method, "POST");
    assert.match(chargeCall.url, /\/v1\/mandates\/mdt_42\/charge$/);
    assert.equal((chargeCall.body as { amount: string }).amount, "379.00");
    assert.equal((chargeCall.body as { reference: string }).reference, intent().taskHash.toLowerCase());
    assert.equal(
      (chargeCall.body as { purchase_context: { product_details: { unit_price: string }[] }[] }).purchase_context[0]?.product_details[0]?.unit_price,
      "379.00",
    );
  });

  test("uses an explicit mandateId without listing", async () => {
    let charged = false;
    const { fetch, calls } = stubFetch((call) => {
      if (call.method === "POST" && call.url.includes("/charge")) {
        charged = true;
        return {
          status: 200,
          body: {
            mandateId: "mdt_9",
            instructionId: "ins",
            transactionId: "txn",
            orderId: "ord",
            status: "awaiting_result",
            fetchStatus: "SUCCESS",
            credentials: { token: "1", dynamicCvv: "2", expiryMonth: "12", expiryYear: "2030" },
          },
        };
      }
      return { status: 500, body: {} };
    });
    const client = new PravaClient({ secretKey: "sk_test_x", fetch });

    const result = await client.payForIntent(intent(), { customerId: "user_123", mandateId: "mdt_9" });
    assert.equal(result.mandateId, "mdt_9");
    assert.equal(calls.length, 1);
    assert.equal(charged, true);
  });

  test("rejects an amount above the intent ceiling before calling Prava", async () => {
    const { fetch, calls } = stubFetch(() => ({ status: 200, body: {} }));
    const client = new PravaClient({ secretKey: "sk_test_x", fetch });

    await assert.rejects(
      client.payForIntent(intent({ amount: 500 }), { customerId: "u1", mandateId: "mdt_1" }),
      (e: unknown) => e instanceof PravaClientError && e.code === "AMOUNT_ABOVE_CEILING",
    );
    assert.equal(calls.length, 0, "no Prava call for an above-ceiling amount");
  });

  test("throws MANDATE_NOT_FOUND when no active mandate covers the merchant", async () => {
    const { fetch } = stubFetch(() => ({
      status: 200,
      body: { mandates: [{ id: "mdt_1", status: "consumed", merchantScope: "listed", merchantName: "Amazon" }] },
    }));
    const client = new PravaClient({ secretKey: "sk_test_x", fetch });

    await assert.rejects(
      client.payForIntent(intent(), { customerId: "u1" }),
      (e: unknown) => e instanceof PravaClientError && e.code === "MANDATE_NOT_FOUND",
    );
  });

  test("throws MANDATE_AMBIGUOUS when several active mandates could cover the merchant", async () => {
    const mk = (id: string): Record<string, unknown> => ({
      id,
      status: "active",
      state: "available",
      recurringFrequency: "one_time",
      merchantScope: "listed",
      merchantName: "B&H Photo Video",
      approvedAmount: "1000.00",
      remaining: "621.00",
      currency: "USD",
      validUntil: null,
      renewsAt: null,
      lastCharge: null,
      createdAt: "2026-07-20T00:00:00Z",
      updatedAt: "2026-07-20T00:00:00Z",
    });
    const { fetch } = stubFetch(() => ({ status: 200, body: { mandates: [mk("mdt_1"), mk("mdt_2")] } }));
    const client = new PravaClient({ secretKey: "sk_test_x", fetch });

    await assert.rejects(
      client.payForIntent(intent(), { customerId: "u1" }),
      (e: unknown) => e instanceof PravaClientError && e.code === "MANDATE_AMBIGUOUS",
    );
  });

  test("surfaces the charge's error code when credentials are not minted", async () => {
    const { fetch } = stubFetch((call) => {
      if (call.method === "GET") return { status: 200, body: { mandates: [] } };
      return {
        status: 200,
        body: {
          mandateId: "mdt_1",
          transactionId: "txn_1",
          orderId: "ord_1",
          status: "failed",
          fetchStatus: "FAILURE",
          errorCode: "THRESHOLD_EXCEEDED",
          errorMessage: "per-charge cap exceeded",
        },
      };
    });
    const client = new PravaClient({ secretKey: "sk_test_x", fetch });

    await assert.rejects(
      client.payForIntent(intent(), { customerId: "u1", mandateId: "mdt_1" }),
      (e: unknown) => e instanceof PravaApiError && e.code === "THRESHOLD_EXCEEDED",
    );
  });
});
