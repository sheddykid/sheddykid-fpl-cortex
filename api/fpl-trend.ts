import type { VercelRequest, VercelResponse } from "../src/vercel-types.js";
import { authenticateBearer, SupabaseAuthServiceError } from "../src/fpl/auth.js";
import { checked, getDb, SupabaseConfigurationError } from "../src/fpl/db.js";

export const config = { maxDuration: 30 };

const API = "https://fantasy.premierleague.com/api";
const NIGERIA_LEAGUE_ID = 177;

type FplGameweek = {
  event: number;
  points: number;
  total_points: number;
  overall_rank: number;
};

type FplEvent = {
  id: number;
  is_current: boolean;
};

type ClassicLeague = {
  id: number;
  name?: string;
  rank?: number | null;
  entry_rank?: number | null;
  entry_last_rank?: number | null;
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return res.status(405).json({ error: "Method not allowed. Use POST." });
    }

    const identity = await authenticateBearer(req.headers.authorization);
    if (!identity) {
      return res.status(401).json({ error: "A valid Supabase Auth bearer token is required." });
    }

    const managerId = Number(req.body?.team_id);
    if (!Number.isSafeInteger(managerId) || managerId <= 0) {
      return res.status(400).json({ error: "Request body must include a positive integer team_id." });
    }

    // A public FPL ID is not sufficient by itself: it must belong to this signed-in user.
    const linkedManager = await checked<{ fpl_manager_id: number; display_name: string | null } | null>(
      getDb().from("managers")
        .select("fpl_manager_id,display_name")
        .eq("fpl_manager_id", managerId)
        .eq("owner_user_id", identity.userId)
        .maybeSingle()
    );
    if (!linkedManager) {
      return res.status(403).json({ error: "That FPL team is not linked to your account." });
    }

    const headers = {
      "User-Agent": "FPLCortex/1.0",
      "Accept": "application/json"
    };
    const [historyResponse, entryResponse, bootstrapResponse] = await Promise.all([
      fetch(`${API}/entry/${managerId}/history/`, { headers, cache: "no-store" }),
      fetch(`${API}/entry/${managerId}/`, { headers, cache: "no-store" }),
      fetch(`${API}/bootstrap-static/`, { headers, cache: "no-store" })
    ]);

    if (!historyResponse.ok || !entryResponse.ok || !bootstrapResponse.ok) {
      return res.status(502).json({ error: "FPL data is temporarily unavailable. Please try again." });
    }

    const [history, entry, bootstrap] = await Promise.all([
      historyResponse.json(),
      entryResponse.json(),
      bootstrapResponse.json()
    ]);

    const completedWeeks = (history.current as FplGameweek[]).filter(week => week.overall_rank > 0);
    const previousGameweek = completedWeeks.length > 1
      ? completedWeeks.at(-2)!
      : completedWeeks.at(-1) ?? null;

    const gameweeks: Array<{
      gameweek: number;
      overallRank: number;
      previousRank: number | null;
      points: number;
      totalPoints: number;
      isCurrent?: boolean;
    }> = completedWeeks.map((week, index) => ({
      gameweek: week.event,
      overallRank: week.overall_rank,
      previousRank: completedWeeks[index - 1]?.overall_rank ?? null,
      points: week.points,
      totalPoints: week.total_points
    }));

    const activeGameweek = (bootstrap.events as FplEvent[]).find(event => event.is_current);
    if (activeGameweek && typeof entry.summary_overall_rank === "number" && entry.summary_overall_rank > 0) {
      const previousRank = gameweeks
        .filter(week => week.gameweek < activeGameweek.id)
        .at(-1)?.overallRank ?? null;
      const liveGameweek = {
        gameweek: activeGameweek.id,
        overallRank: entry.summary_overall_rank,
        previousRank,
        points: entry.summary_event_points ?? 0,
        totalPoints: entry.summary_overall_points ?? 0,
        isCurrent: true
      };
      const activeIndex = gameweeks.findIndex(week => week.gameweek === activeGameweek.id);
      if (activeIndex >= 0) gameweeks[activeIndex] = liveGameweek;
      else gameweeks.push(liveGameweek);
    }

    const classicLeagues = (entry.leagues?.classic ?? []) as ClassicLeague[];
    const nigeriaLeague = classicLeagues.find(league =>
      league.id === NIGERIA_LEAGUE_ID || /nigeria/i.test(league.name ?? "")
    );
    const nigeriaRank = [
      nigeriaLeague?.entry_rank,
      nigeriaLeague?.rank,
      nigeriaLeague?.entry_last_rank
    ].find((rank): rank is number => typeof rank === "number" && rank > 0) ?? null;
    const nigeriaRankChange =
      typeof nigeriaLeague?.entry_rank === "number" && nigeriaLeague.entry_rank > 0 &&
      typeof nigeriaLeague.entry_last_rank === "number" && nigeriaLeague.entry_last_rank > 0
        ? nigeriaLeague.entry_last_rank - nigeriaLeague.entry_rank
        : null;

    const overallRank = typeof entry.summary_overall_rank === "number" && entry.summary_overall_rank > 0
      ? entry.summary_overall_rank
      : previousGameweek?.overall_rank ?? null;
    const totalPoints = typeof entry.summary_overall_points === "number"
      ? entry.summary_overall_points
      : previousGameweek?.total_points ?? null;
    const latestGameweek = activeGameweek?.id ?? completedWeeks.at(-1)?.event ?? 1;

    return res.status(200).json({
      manager: linkedManager.display_name ||
        [entry.player_first_name, entry.player_last_name].filter(Boolean).join(" ") ||
        "FPL manager",
      managerId,
      overallRank,
      previousGameweekRank: previousGameweek?.overall_rank ?? null,
      previousGameweek: previousGameweek?.event ?? null,
      nigeriaRank,
      nigeriaRankChange,
      totalPoints,
      gameweeks,
      profileUrl: `https://fantasy.premierleague.com/entry/${managerId}/event/${latestGameweek}`,
      updatedAt: new Date().toISOString()
    });
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return res.status(503).json({ error: error.message });
    }
    if (error instanceof SupabaseAuthServiceError) {
      return res.status(502).json({ error: error.message });
    }
    return res.status(502).json({
      error: error instanceof Error ? error.message : "Unable to load FPL history right now."
    });
  }
}
