import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * Load the monorepo root `.env` into `process.env` when running from a sub-workspace (the Next app
 * starts with cwd = `apps/web`, where Next would otherwise find no env file). Import this as a side
 * effect before reading any server-side key. Existing process env vars win — `loadEnvFile` never
 * overrides them.
 */
export function loadRepoEnv(): void {
  const start = process.cwd();
  let dir = start;
  while (true) {
    const envPath = resolve(dir, ".env");
    if (existsSync(envPath)) {
      process.loadEnvFile(envPath);
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}

loadRepoEnv();
