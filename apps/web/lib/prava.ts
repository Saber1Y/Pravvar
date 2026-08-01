import "server-only";
import { PravaClient } from "@pravvar/prava-client";

/** Server-side Prava client; null when the secret key is not configured. */
export function getPrava(): PravaClient | null {
  const secretKey = process.env.PRAVA_SECRET_KEY;
  if (!secretKey) return null;
  return new PravaClient({ secretKey });
}
