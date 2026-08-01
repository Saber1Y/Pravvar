import type { ScoredProduct } from "@pravvar/shared-types";
import { ScoutError } from "./errors";
import type { DiscoveredProduct } from "./discovery";

/**
 * Groq (free tier) ranker: scores the REAL discovered products against the buyer's request and
 * returns the ranked `ScoredProduct[]` the proposal and intent are built from. Strict JSON output —
 * parse failures fail the run rather than inventing a pick.
 */

const SYSTEM_PROMPT =
  "You are Pravvar's scout ranking model. You rank REAL shopping results against a buyer's request " +
  "and pick the single best one. Respond with STRICT JSON only, no prose, no markdown.";

interface RankerPick {
  readonly index: number;
  readonly rank: number;
  readonly category: string;
  readonly reasoning: string;
}

interface RankerEnvelope {
  readonly ranking?: RankerPick[];
}

export class GroqRanker {
  constructor(
    private readonly apiKey: string,
    private readonly model = "llama-3.3-70b-versatile",
    private readonly fetcher: typeof globalThis.fetch = globalThis.fetch,
  ) {}

  async rank(request: string, products: readonly DiscoveredProduct[]): Promise<readonly ScoredProduct[]> {
    const body = {
      model: this.model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(request, products) },
      ],
    };

    let res: Response;
    try {
      res = await this.fetcher("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      });
    } catch (err) {
      throw new ScoutError(`Groq request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!res.ok) {
      throw new ScoutError(`Groq responded ${res.status}: ${await res.text().catch(() => "")}`);
    }

    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = json.choices?.[0]?.message?.content;
    if (!content) throw new ScoutError("Groq returned no content");
    return toScoredProducts(parseRanking(content, products.length), products);
  }
}

function buildUserPrompt(request: string, products: readonly DiscoveredProduct[]): string {
  const listing = products
    .map(
      (p, i) =>
        `[${i}] ${p.title} | price ${p.priceLabel || String(p.price)} | merchant ${p.source} | ` +
        `rating ${p.rating ?? "n/a"} | ${p.link}`,
    )
    .join("\n");
  return (
    `Buyer's request: "${request}"\n\n` +
    `Rank every product below from best (rank 1) to worst. Rank 1 is the product to buy. ` +
    `Assign each a short MCC-style category slug (e.g. hardware, software, accessories, snacks) and ` +
    `1-2 sentences of honest reasoning tied to the request.\n\n` +
    `Products:\n${listing}\n\n` +
    `Respond with exactly:\n` +
    `{"ranking":[{"index":<int>,"rank":<int>,"category":"<slug>","reasoning":"<text>"}]}`
  );
}

function parseRanking(content: string, productCount: number): RankerPick[] {
  let parsed: RankerEnvelope;
  try {
    const value = JSON.parse(content) as unknown;
    parsed = Array.isArray(value) ? { ranking: value as RankerPick[] } : (value as RankerEnvelope);
  } catch {
    throw new ScoutError("Groq returned non-JSON ranking output");
  }

  const picks = parsed.ranking;
  if (!Array.isArray(picks) || picks.length === 0) {
    throw new ScoutError("Groq ranking is empty or malformed");
  }

  const seenIndexes = new Set<number>();
  const seenRanks = new Set<number>();
  for (const pick of picks) {
    if (
      typeof pick.index !== "number" ||
      !Number.isInteger(pick.index) ||
      pick.index < 0 ||
      pick.index >= productCount
    ) {
      throw new ScoutError(`Groq ranking references unknown product index ${String(pick.index)}`);
    }
    if (typeof pick.rank !== "number" || !Number.isInteger(pick.rank) || pick.rank < 1) {
      throw new ScoutError("Groq ranking has an invalid rank");
    }
    if (typeof pick.category !== "string" || pick.category.length === 0) {
      throw new ScoutError("Groq ranking entry is missing a category");
    }
    if (typeof pick.reasoning !== "string" || pick.reasoning.length === 0) {
      throw new ScoutError("Groq ranking entry is missing reasoning");
    }
    if (seenIndexes.has(pick.index)) throw new ScoutError("Groq ranking duplicates an index");
    if (seenRanks.has(pick.rank)) throw new ScoutError("Groq ranking duplicates a rank");
    seenIndexes.add(pick.index);
    seenRanks.add(pick.rank);
  }
  return picks;
}

function toScoredProducts(picks: RankerPick[], products: readonly DiscoveredProduct[]): ScoredProduct[] {
  const ranked = [...picks].sort((a, b) => a.rank - b.rank);
  return ranked.map((pick) => {
    const product = products[pick.index];
    if (!product) throw new ScoutError("internal: pick index out of range");
    const reviews = product.reviews ? parseReviewCount(product.reviews) : undefined;
    return {
      rank: pick.rank,
      title: product.title,
      price: product.price,
      currency: "USD",
      merchant: product.source,
      merchantDomain: merchantDomainOf(product.link, product.source),
      url: product.link,
      ...(product.rating !== null ? { rating: product.rating } : {}),
      ...(reviews !== undefined ? { reviews } : {}),
      category: pick.category,
      reasoning: pick.reasoning,
    };
  });
}

/** Extract the canonical merchant host; Google-owned redirect hosts fall back to the source slug. */
export function merchantDomainOf(link: string, source: string): string {
  try {
    const host = new URL(link).hostname.toLowerCase();
    if (host && !/^(www\.)?google\.[a-z.]+$/.test(host)) return host.replace(/^www\./, "");
  } catch {
    // fall through
  }
  const slug = (source || "merchant")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ".")
    .replace(/^\.|\.$/g, "");
  return slug.length > 0 ? `${slug}.com` : "merchant.com";
}

function parseReviewCount(label: string): number | undefined {
  const digits = label.replace(/[^0-9]/g, "");
  if (digits.length === 0) return undefined;
  const value = Number.parseInt(digits, 10);
  return Number.isFinite(value) ? value : undefined;
}
