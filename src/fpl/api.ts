import { metric } from "@vercel/functions";

const FPL_API = "https://fantasy.premierleague.com/api/";
const memoryCache = new Map<string, { expiresAt: number; value: unknown }>();

export class FplApiError extends Error {
  readonly status: number;

  constructor(status: number, path: string) {
    super(`FPL API HTTP ${status} for ${path}`);
    this.name = "FplApiError";
    this.status = status;
  }
}

export async function fplGet<T>(path: string): Promise<T> {
  const url = new URL(path.replace(/^\//, ""), FPL_API).toString();
  const cached = memoryCache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.value as T;

  const startedAt = performance.now();
  let outcome = "error";
  let lastError: unknown;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const response = await fetch(url, {
          headers: {
            Accept: "application/json",
            "User-Agent": "Sheddykid-FPL-Cortex/0.2 (+https://github.com/sheddykid/sheddykid-fpl-cortex)"
          },
          signal: AbortSignal.timeout(15000)
        });
        if (response.status === 429 || response.status >= 500) {
          lastError = new FplApiError(response.status, path);
          const retryAfter = Number(response.headers.get("retry-after") ?? 0);
          await new Promise(resolve => setTimeout(resolve, retryAfter > 0 ? retryAfter * 1000 : 500 * (attempt + 1)));
          continue;
        }
        if (!response.ok) throw new FplApiError(response.status, path);
        const value = await response.json() as T;
        memoryCache.set(url, { value, expiresAt: Date.now() + 30_000 });
        outcome = "success";
        return value;
      } catch (error) {
        if (error instanceof FplApiError && error.status !== 429) throw error;
        lastError = error;
        if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(`Unable to retrieve FPL endpoint: ${path}`);
  } finally {
    metric("fpl.api.requests", 1, { outcome });
    metric("fpl.api.duration_ms", performance.now() - startedAt);
  }
}
