/**
 * @pravvar/scout-agent — the Pravvar scout. One `run()` drives the whole loop with REAL
 * integrations: SerpAPI Google Shopping discovery → Groq ranking → the deterministic policy
 * engine → a single-use Prava card against the owner's mandate → receipt audit.
 *
 *  - `ScoutAgent.run(input)` — the orchestrator; fail-closed at every stage.
 *  - `createScoutAgentFromEnv()` — wires store, ledger, Prava, and API keys from the standard env
 *    vars (SERPAPI_KEY, GROQ_API_KEY, PRAVA_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY).
 */
export { ScoutAgent, createScoutAgentFromEnv, type ScoutAgentConfig, type ScoutRunInput, type ScoutRunResult, type PolicyStoreLike } from "./agent";
export { ScoutError } from "./errors";
export { ShoppingDiscovery, type DiscoveredProduct } from "./discovery";
export { GroqRanker } from "./ranker";
export { buildPurchaseIntent, randomNonce, type BuildIntentInput } from "./intent";
