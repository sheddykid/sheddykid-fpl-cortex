import type { VercelRequest, VercelResponse } from "../src/vercel-types.js";

export const config = { maxDuration: 15 };

type FplEvent = {
  id: number;
  deadline_time: string | null;
  is_current: boolean;
  is_next: boolean;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed. Use GET." });
  }

  try {
    const response = await fetch("https://fantasy.premierleague.com/api/bootstrap-static/", {
      headers: {
        "User-Agent": "FPLCortex/1.0",
        "Accept": "application/json"
      },
      cache: "no-store"
    });
    if (!response.ok) {
      return res.status(502).json({ error: "The official FPL deadline is temporarily unavailable." });
    }
    const bootstrap = await response.json() as { events?: FplEvent[] };
    const events = (bootstrap.events ?? []).map(event => ({
      id: event.id,
      deadline_time: event.deadline_time ?? null,
      is_current: Boolean(event.is_current),
      is_next: Boolean(event.is_next)
    }));
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json({ events });
  } catch {
    return res.status(502).json({ error: "Unable to retrieve the official FPL deadline." });
  }
}
