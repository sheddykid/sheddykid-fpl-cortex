const FPL_API = "https://fantasy.premierleague.com/api/";
const memoryCache = new Map<string, { expiresAt: number; value: unknown }>();

export async function fplGet<T>(path: string): Promise<T> {
  const url = new URL(path.replace(/^\//, ""), FPL_API).toString();
  const cached = memoryCache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.value as T;

  let lastError: unknown;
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
        const retryAfter = Number(response.headers.get("retry-after") ?? 0);
        await new Promise(resolve => setTimeout(resolve, retryAfter > 0 ? retryAfter * 1000 : 500 * (attempt + 1)));
        continue;
      }
      if (!response.ok) throw new Error(`FPL API HTTP ${response.status} for ${path}`);
      const value = await response.json() as T;
      memoryCache.set(url, { value, expiresAt: Date.now() + 30_000 });
      return value;
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 300 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Unable to retrieve FPL endpoint: ${path}`);
}
