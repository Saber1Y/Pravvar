import { existsSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Load the monorepo root `.env` into `process.env` when running from a sub-workspace (the Next app
 * starts with cwd = `apps/web`, where Next would otherwise find no env file). Import this as a side
 * effect before reading any server-side key. Existing process env vars win — `loadEnvFile` never
 * overrides them.
 */
export function loadRepoEnv(): void {
  const candidates = [resolve(process.cwd(), "..", ".env"), resolve(process.cwd(), ".env")];
  for (const path of candidates) {
    if (existsSync(path)) {
      process.loadEnvFile(path);
      return;
    }
  }
}

loadRepoEnv();
