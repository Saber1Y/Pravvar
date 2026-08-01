import { ScoutError } from "./errors";

/**
 * Real product discovery via the SerpAPI Google Shopping engine (free tier: 250 searches/month).
 * The response shape is normalized here so the rest of the pipeline never sees SerpAPI's JSON.
 */

export interface DiscoveredProduct {
  /** 0-based index into the original result list — the ranker refers to picks by this. */
  readonly index: number;
  readonly title: string;
  readonly link: string;
  readonly source: string;
  /** Parsed numeric price in display units (USD). 0 when unparseable (filtered out). */
  readonly price: number;
  readonly priceLabel: string;
  readonly rating: number | null;
  readonly reviews: string | null;
  readonly delivery: string | null;
  readonly thumbnail: string | null;
}

interface RawShoppingResult {
  readonly position?: number;
  readonly title?: string;
  readonly link?: string;
  readonly product_link?: string;
  readonly source?: string;
  readonly price?: string;
  readonly extracted_price?: number;
  readonly rating?: number;
  readonly reviews?: string;
  readonly thumbnail?: string;
  readonly delivery?: string;
  readonly product_id?: string;
}

export class ShoppingDiscovery {
  constructor(
    private readonly apiKey: string,
    private readonly fetcher: typeof globalThis.fetch = globalThis.fetch,
  ) {}

  async search(query: string, num = 8): Promise<readonly DiscoveredProduct[]> {
    const params = new URLSearchParams({
      engine: "google_shopping",
      q: query,
      num: String(num),
      api_key: this.apiKey,
    });

    let res: Response;
    try {
      res = await this.fetcher(`https://serpapi.com/search.json?${params.toString()}`, {
        signal: AbortSignal.timeout(25_000),
      });
    } catch (err) {
      throw new ScoutError(`SerpAPI request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!res.ok) {
      throw new ScoutError(`SerpAPI responded ${res.status}: ${await res.text().catch(() => "")}`);
    }

    const body = (await res.json()) as { shopping_results?: RawShoppingResult[]; error?: string };
    if (body.error) throw new ScoutError(`SerpAPI error: ${body.error}`);

    const products = (body.shopping_results ?? [])
      .map((raw, index) => toDiscoveredProduct(raw, index))
      .filter((p) => p.price > 0 && p.link.length > 0 && p.title.length > 0);
    if (products.length === 0) {
      throw new ScoutError(`SerpAPI returned no purchasable results for "${query}"`);
    }
    return products;
  }
}

/** Parse a SerpAPI price label like "$379.99", "$379.99 - $429.00", or "379.99". */
function parsePrice(label: string): number {
  const segment = label.split(/\s+|\u2013|-/)[0] ?? "";
  const digits = segment.replace(/[^0-9.]/g, "");
  const match = digits.match(/^\d+(\.\d{1,2})?/);
  if (!match) return 0;
  const value = Number.parseFloat(match[0]);
  return Number.isFinite(value) ? value : 0;
}

function toDiscoveredProduct(raw: RawShoppingResult, index: number): DiscoveredProduct {
  const title = (raw.title ?? "").trim();
  const link = (raw.link ?? raw.product_link ?? "").trim();
  const source = (raw.source ?? "").trim();
  const priceLabel = (raw.price ?? "").trim();
  return {
    index,
    title,
    link,
    source,
    price: parsePrice(priceLabel),
    priceLabel,
    rating: typeof raw.rating === "number" && Number.isFinite(raw.rating) ? raw.rating : null,
    reviews: raw.reviews == null ? null : String(raw.reviews),
    delivery: raw.delivery ?? null,
    thumbnail: raw.thumbnail ?? null,
  };
}
