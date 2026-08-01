import "server-only";
import { PolicyStore } from "@pravvar/policy-store";
import "./env";

/** Server-side store; returns null (not throws) when the env is not configured. */
export function getStore(): PolicyStore | null {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return null;
  return new PolicyStore({ url, serviceRoleKey });
}
