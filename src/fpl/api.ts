import { metric } from "@vercel/functions";

const FPL_API = "https://fantasy.premierleague.com/api/";
const memoryCache = new Map<string, { expiresAt: number; value: unknown }>();

async function cachedBootstrap(): Promise<any | null> {
  try {
    const { checked, getDb } = await import("./db.js");
    const db = getDb();
    const season = await checked<any>(db.from("seasons").select("id").eq("is_current", true).limit(1).maybeSingle());
    if (!season) return null;
    // Keep the REST request target below proxy header-size limits. A single
    // .in() containing hundreds of UUIDs can exceed Warp's request-header cap.
    const [teams, playerSeasons, fixtureRows] = await Promise.all([
      checked<any[]>(db.from("teams").select(
        "id,fpl_team_id,name,short_name,strength_overall_home,strength_overall_away,strength_attack_home,strength_attack_away,strength_defence_home,strength_defence_away"
      ).eq("season_id", season.id)),
      checked<any[]>(db.from("player_seasons").select(
        "player_id,team_id,fpl_player_id,element_type,now_cost_tenths,total_points,points_per_game,selected_by_percent,minutes,goals_scored,assists,clean_sheets,bonus,form,status,chance_of_playing_next_round,news,ict_index,expected_goals,expected_assists,expected_goal_involvements,expected_goals_conceded,yellow_cards,red_cards,penalties_order,corners_and_indirect_freekicks_order,direct_freekicks_order,starts,influence,creativity,threat,saves,tackles,recoveries,clearances_blocks_interceptions"
      ).eq("season_id", season.id)),
      checked<any[]>(db.from("fixtures").select(
        "gameweek,finished,kickoff_time"
      ).eq("season_id", season.id))
    ]);
    const playerIds = [...new Set(playerSeasons.map(player => player.player_id))];
    const players: any[] = [];
    // 100 UUIDs per request keeps URL/header size comfortably bounded.
    for (let offset = 0; offset < playerIds.length; offset += 100) {
      const batch = playerIds.slice(offset, offset + 100);
      const rows = await checked<any[]>(
        db.from("players").select("id,first_name,second_name,web_name").in("id", batch)
      );
      players.push(...rows);
    }
    const teamById = new Map(teams.map(team => [team.id, team.fpl_team_id]));
    const playerById = new Map(players.map(player => [player.id, player]));
    const elements = playerSeasons.map(player => {
      const identity = playerById.get(player.player_id) ?? {};
      return {
        id: player.fpl_player_id,
        web_name: identity.web_name ?? "Unknown",
        first_name: identity.first_name ?? "",
        second_name: identity.second_name ?? "",
        team: teamById.get(player.team_id) ?? 0,
        element_type: player.element_type,
        now_cost: player.now_cost_tenths ?? 0,
        total_points: player.total_points ?? 0,
        points_per_game: String(player.points_per_game ?? 0),
        selected_by_percent: String(player.selected_by_percent ?? 0),
        minutes: player.minutes ?? 0,
        goals_scored: player.goals_scored ?? 0,
        assists: player.assists ?? 0,
        clean_sheets: player.clean_sheets ?? 0,
        bonus: player.bonus ?? 0,
        form: String(player.form ?? 0),
        status: player.status ?? "a",
        chance_of_playing_next_round: player.chance_of_playing_next_round ?? null,
        news: player.news ?? "",
        ict_index: String(player.ict_index ?? 0),
        expected_goals: String(player.expected_goals ?? 0),
        expected_assists: String(player.expected_assists ?? 0),
        expected_goal_involvements: String(player.expected_goal_involvements ?? 0),
        expected_goals_conceded: String(player.expected_goals_conceded ?? 0),
        yellow_cards: player.yellow_cards ?? 0,
        red_cards: player.red_cards ?? 0,
        penalties_order: player.penalties_order ?? null,
        corners_and_indirect_freekicks_order: player.corners_and_indirect_freekicks_order ?? null,
        direct_freekicks_order: player.direct_freekicks_order ?? null,
        starts: player.starts ?? 0,
        influence: String(player.influence ?? 0),
        creativity: String(player.creativity ?? 0),
        threat: String(player.threat ?? 0),
        saves: player.saves ?? 0,
        tackles: player.tackles ?? 0,
        recoveries: player.recoveries ?? 0,
        clearances_blocks_interceptions: player.clearances_blocks_interceptions ?? 0
      };
    });
    return {
      events: (() => {
        const gameweeks = [...new Set(fixtureRows.map(fixture => Number(fixture.gameweek)).filter(Number.isInteger))]
          .sort((left, right) => left - right);
        const now = Date.now();
        const eventRows = gameweeks.map(gameweek => {
          const matches = fixtureRows.filter(fixture => Number(fixture.gameweek) === gameweek);
          const finished = matches.length > 0 && matches.every(fixture => Boolean(fixture.finished));
          const started = matches.some(fixture => fixture.kickoff_time && new Date(fixture.kickoff_time).getTime() <= now);
          return { id: gameweek, finished, is_current: started && !finished, is_next: false };
        });
        const next = eventRows.find(event => !event.finished);
        if (next) next.is_next = !next.is_current;
        return eventRows;
      })(),
      teams: teams.map(team => ({
        id: team.fpl_team_id,
        name: team.name,
        short_name: team.short_name,
        strength_overall_home: team.strength_overall_home ?? 3,
        strength_overall_away: team.strength_overall_away ?? 3,
        strength_attack_home: team.strength_attack_home ?? 3,
        strength_attack_away: team.strength_attack_away ?? 3,
        strength_defence_home: team.strength_defence_home ?? 3,
        strength_defence_away: team.strength_defence_away ?? 3
      })),
      elements,
      element_types: [1,2,3,4].map(id => ({ id, singular_name: ["","Goalkeeper","Defender","Midfielder","Forward"][id], singular_name_short: ["","GKP","DEF","MID","FWD"][id] }))
    };
  } catch (error) {
    throw new Error(`Could not build the cached FPL bootstrap from synced Cortex data: ${error instanceof Error ? error.message : "unknown database error"}`);
  }
}

async function cachedFixtures(): Promise<any[] | null> {
  try {
    const { checked, getDb } = await import("./db.js");
    const db = getDb();
    const season = await checked<any>(db.from("seasons").select("id").eq("is_current", true).limit(1).maybeSingle());
    if (!season) return null;
    const [teams, fixtures] = await Promise.all([
      checked<any[]>(db.from("teams").select("id,fpl_team_id").eq("season_id", season.id)),
      checked<any[]>(db.from("fixtures").select(
        "fpl_fixture_id,gameweek,team_h_id,team_a_id,difficulty_home,difficulty_away,kickoff_time,finished,team_h_score,team_a_score"
      ).eq("season_id", season.id))
    ]);
    const teamById = new Map(teams.map(team => [team.id, team.fpl_team_id]));
    return fixtures.map(fixture => ({
      id: fixture.fpl_fixture_id,
      event: fixture.gameweek,
      team_h: teamById.get(fixture.team_h_id),
      team_a: teamById.get(fixture.team_a_id),
      team_h_difficulty: fixture.difficulty_home,
      team_a_difficulty: fixture.difficulty_away,
      kickoff_time: fixture.kickoff_time,
      finished: Boolean(fixture.finished),
      team_h_score: fixture.team_h_score,
      team_a_score: fixture.team_a_score
    })).filter(fixture => fixture.team_h && fixture.team_a);
  } catch (error) {
    throw new Error(`Could not build cached FPL fixtures from synced Cortex data: ${error instanceof Error ? error.message : "unknown database error"}`);
  }
}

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
            Accept: "application/json, text/plain, */*",
            "Accept-Language": "en-GB,en;q=0.9",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            Referer: "https://fantasy.premierleague.com/",
            Origin: "https://fantasy.premierleague.com"
          },
          signal: AbortSignal.timeout(15000)
        });
        const normalizedPath = path.startsWith("/") ? path.slice(1) : path;
        const retryable403 = response.status === 403
          && normalizedPath !== "bootstrap-static/"
          && normalizedPath !== "fixtures/";
        if (response.status === 429 || response.status >= 500 || retryable403) {
          lastError = new FplApiError(response.status, path);
          const retryAfter = Number(response.headers.get("retry-after") ?? 0);
          const backoffMs = response.status === 403 ? 1000 * (2 ** attempt) : 500 * (attempt + 1);
          await new Promise(resolve => setTimeout(resolve, retryAfter > 0 ? retryAfter * 1000 : backoffMs));
          continue;
        }
        if (!response.ok) {
          if (response.status === 403 && ["bootstrap-static/", "fixtures/"].includes(path.replace(/^\//, ""))) {
            try {
              const fallback = path.replace(/^\//, "") === "fixtures/"
                ? await cachedFixtures()
                : await cachedBootstrap();
              if (fallback) {
                memoryCache.set(url, { value: fallback, expiresAt: Date.now() + 5 * 60_000 });
                outcome = "cached_fallback";
                return fallback as T;
              }
              throw new Error("No synced FPL cache is available for this endpoint.");
            } catch (fallbackError) {
              throw new Error(`FPL API HTTP 403 for ${path}; synced-data fallback failed: ${fallbackError instanceof Error ? fallbackError.message : "unknown fallback error"}`);
            }
          }
          throw new FplApiError(response.status, path);
        }
        const value = await response.json() as T;
        memoryCache.set(url, { value, expiresAt: Date.now() + 30_000 });
        outcome = "success";
        return value;
      } catch (error) {
        if (error instanceof FplApiError && error.status !== 429) throw error;
        if (error instanceof Error && error.message.startsWith("FPL API HTTP 403 for ")) throw error;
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
