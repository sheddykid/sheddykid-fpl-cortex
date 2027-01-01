import type { VercelRequest, VercelResponse } from "../src/vercel-types.js";
import { createPublicKey, verify as verifySignature } from "node:crypto";
import { metric } from "@vercel/functions";
import { checked, getDb } from "../src/fpl/db.js";
import { fplGet } from "../src/fpl/api.js";
import { syncManager } from "../src/fpl/sync.js";

export const config = { maxDuration: 300 };

type Bootstrap = { events: any[]; teams: any[]; elements: any[] };
type GitHubOidcClaims = {
  iss?: string; aud?: string | string[]; exp?: number; nbf?: number;
  repository?: string; ref?: string; event_name?: string; workflow_ref?: string;
};
let githubJwksCache: { expiresAt: number; keys: any[] } | null = null;

async function isAuthorizedGitHubSchedule(token: string): Promise<boolean> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const decode = (value: string) => JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    const header = decode(parts[0]);
    const claims = decode(parts[1]) as GitHubOidcClaims;
    if (header.alg !== "RS256" || typeof header.kid !== "string") return false;
    const now = Math.floor(Date.now() / 1000);
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== "https://token.actions.githubusercontent.com"
      || !audience.includes("fpl-cortex-refresh")
      || Number(claims.exp ?? 0) <= now
      || Number(claims.nbf ?? 0) > now
      || claims.repository !== "sheddykid/sheddykid-fpl-cortex"
      || claims.ref !== "refs/heads/main"
      || !["schedule", "workflow_dispatch"].includes(String(claims.event_name))
      || claims.workflow_ref !== "sheddykid/sheddykid-fpl-cortex/.github/workflows/fpl-refresh.yml@refs/heads/main") {
      return false;
    }
    if (!githubJwksCache || githubJwksCache.expiresAt <= Date.now()) {
      const response = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks", { cache: "no-store" });
      if (!response.ok) return false;
      const data = await response.json() as { keys?: any[] };
      githubJwksCache = { keys: data.keys ?? [], expiresAt: Date.now() + 60 * 60_000 };
    }
    const jwk = githubJwksCache.keys.find(key => key.kid === header.kid);
    if (!jwk) return false;
    const publicKey = createPublicKey({ key: jwk, format: "jwk" });
    const signed = Buffer.from(parts[0] + "." + parts[1], "utf8");
    const signature = Buffer.from(parts[2], "base64url");
    return verifySignature("RSA-SHA256", signed, publicKey, signature);
  } catch {
    return false;
  }
}


async function recordInjuryChanges(bootstrap: Bootstrap, seasonId: string) {
  const db = getDb();
  const key = "injury_monitor:" + seasonId;
  const previousState = await checked<any>(db.from("system_state").select("value").eq("key", key).maybeSingle());
  const previousPlayers = previousState?.value?.players ?? {};
  const now = new Date().toISOString();
  const currentPlayers: Record<string, any> = {};
  const changes = Array.isArray(previousState?.value?.recent_changes) ? previousState.value.recent_changes : [];

  for (const player of bootstrap.elements ?? []) {
    const id = String(player.id);
    const team = (bootstrap.teams ?? []).find(candidate => Number(candidate.id) === Number(player.team));
    const current = {
      name: String(player.web_name ?? "Unknown"),
      team: String(team?.name ?? "Unknown"),
      status: String(player.status ?? "a"),
      chance: player.chance_of_playing_next_round ?? null,
      news: String(player.news ?? ""),
      news_added: player.news_added ?? null
    };
    currentPlayers[id] = current;
    const previous = previousPlayers[id];
    if (!previous) continue;

    const statusChanged = previous.status !== current.status;
    const chanceChanged = previous.chance !== current.chance;
    const newsChanged = previous.news !== current.news;
    if (!statusChanged && !chanceChanged && !newsChanged) continue;

    const unavailable = current.status === "i" || current.status === "u" || current.chance === 0;
    const improved = (previous.status !== "a" && current.status === "a")
      || (typeof previous.chance === "number"
        && (current.chance === null || (typeof current.chance === "number" && current.chance > previous.chance)));
    const details: string[] = [];
    if (statusChanged) details.push("status " + previous.status + " → " + current.status);
    if (chanceChanged) details.push("chance " + (previous.chance ?? "unknown") + "% → " + (current.chance ?? "unknown") + "%");
    if (newsChanged) details.push("FPL news updated");
    changes.unshift({
      player_id: Number(player.id), name: current.name, team: current.team,
      previous_status: previous.status, status: current.status,
      previous_chance: previous.chance, chance: current.chance,
      change_type: unavailable ? "availability_declined" : improved ? "availability_improved" : "news_or_status_update",
      severity: unavailable ? "urgent" : improved ? "improved" : "update",
      summary: details.join("; "), news: current.news, changed_at: now
    });
  }

  await checked(db.from("system_state").upsert({
    key,
    value: { players: currentPlayers, recent_changes: changes.slice(0, 100), checked_at: now, baseline_created_at: previousState?.value?.baseline_created_at ?? now },
    updated_at: now
  }, { onConflict: "key" }));
  return { players_monitored: Object.keys(currentPlayers).length, recent_changes_retained: Math.min(changes.length, 100) };
}

async function refreshGlobalData() {
  const db = getDb();
  const bootstrap = await fplGet<Bootstrap>("bootstrap-static/");
  const fixtures = await fplGet<any[]>("fixtures/");
  const season = await checked<any>(
    db.from("seasons").select("id").eq("is_current", true).limit(1).maybeSingle()
  );
  if (!season) throw new Error("No current FPL season is configured in the database.");

  const [savedTeams, savedPlayers] = await Promise.all([
    checked<any[]>(db.from("teams").select("*").eq("season_id", season.id)),
    checked<any[]>(db.from("player_seasons").select("*").eq("season_id", season.id))
  ]);
  const teamByFplId = new Map<number, any>(savedTeams.map(row => [Number(row.fpl_team_id), row]));
  const playerByFplId = new Map<number, any>(savedPlayers.map(row => [Number(row.fpl_player_id), row]));

  const teamRows = bootstrap.teams.flatMap(team => {
    const existing = teamByFplId.get(Number(team.id));
    if (!existing) return [];
    return [{
      ...existing,
      strength_overall_home: team.strength_overall_home,
      strength_overall_away: team.strength_overall_away,
      strength_attack_home: team.strength_attack_home,
      strength_attack_away: team.strength_attack_away,
      strength_defence_home: team.strength_defence_home,
      strength_defence_away: team.strength_defence_away
    }];
  });
  if (teamRows.length) {
    await checked(db.from("teams").upsert(teamRows, { onConflict: "season_id,fpl_team_id" }));
  }

  const asNumber = (value: unknown) => value === null || value === undefined || value === ""
    ? null
    : Number.isFinite(Number(value)) ? Number(value) : null;
  const playerRows = bootstrap.elements.flatMap(player => {
    const existing = playerByFplId.get(Number(player.id));
    if (!existing) return [];
    return [{
      ...existing,
      team_id: teamByFplId.get(Number(player.team))?.id ?? existing.team_id,
      now_cost_tenths: player.now_cost ?? existing.now_cost_tenths,
      status: player.status ?? existing.status,
      chance_of_playing_next_round: player.chance_of_playing_next_round ?? null,
      news: player.news ?? "",
      news_added_at: player.news_added ?? null,
      minutes: player.minutes ?? 0,
      total_points: player.total_points ?? 0,
      form: asNumber(player.form),
      points_per_game: asNumber(player.points_per_game),
      selected_by_percent: asNumber(player.selected_by_percent),
      penalties_order: player.penalties_order ?? null,
      corners_and_indirect_freekicks_order: player.corners_and_indirect_freekicks_order ?? null,
      direct_freekicks_order: player.direct_freekicks_order ?? null,
      goals_scored: player.goals_scored ?? 0,
      assists: player.assists ?? 0,
      clean_sheets: player.clean_sheets ?? 0,
      goals_conceded: player.goals_conceded ?? 0,
      own_goals: player.own_goals ?? 0,
      penalties_saved: player.penalties_saved ?? 0,
      penalties_missed: player.penalties_missed ?? 0,
      yellow_cards: player.yellow_cards ?? 0,
      red_cards: player.red_cards ?? 0,
      saves: player.saves ?? 0,
      bonus: player.bonus ?? 0,
      bps: player.bps ?? 0,
      starts: player.starts ?? 0,
      expected_goals: asNumber(player.expected_goals),
      expected_assists: asNumber(player.expected_assists),
      expected_goal_involvements: asNumber(player.expected_goal_involvements),
      expected_goals_conceded: asNumber(player.expected_goals_conceded),
      ict_index: asNumber(player.ict_index),
      influence: asNumber(player.influence),
      creativity: asNumber(player.creativity),
      threat: asNumber(player.threat),
      tackles: player.tackles ?? 0,
      recoveries: player.recoveries ?? 0,
      clearances_blocks_interceptions: player.clearances_blocks_interceptions ?? 0,
      source_updated_at: new Date().toISOString()
    }];
  });
  if (playerRows.length) {
    await checked(db.from("player_seasons").upsert(playerRows, { onConflict: "season_id,fpl_player_id" }));
  }

  const injuryMonitoring = await recordInjuryChanges(bootstrap, String(season.id));

  const fixtureRows = fixtures.flatMap(fixture => {
    const home = teamByFplId.get(Number(fixture.team_h));
    const away = teamByFplId.get(Number(fixture.team_a));
    if (!home || !away) return [];
    return [{
      season_id: season.id,
      fpl_fixture_id: fixture.id,
      gameweek: fixture.event,
      team_h_id: home.id,
      team_a_id: away.id,
      kickoff_time: fixture.kickoff_time,
      finished: Boolean(fixture.finished),
      team_h_score: fixture.team_h_score,
      team_a_score: fixture.team_a_score,
      difficulty_home: fixture.team_h_difficulty,
      difficulty_away: fixture.team_a_difficulty,
      source_updated_at: new Date().toISOString()
    }];
  });
  if (fixtureRows.length) {
    await checked(db.from("fixtures").upsert(fixtureRows, { onConflict: "season_id,fpl_fixture_id" }));
  }

  return {
    season_id: season.id,
    teams_updated: teamRows.length,
    players_updated: playerRows.length,
    fixtures_updated: fixtureRows.length,
    injury_monitoring: injuryMonitoring
  };
}

async function syncLinkedManagers() {
  const db = getDb();
  const managers = await checked<Array<{ fpl_manager_id: number }>>(
    db.from("managers").select("fpl_manager_id").not("owner_user_id", "is", null)
      .order("created_at", { ascending: true })
  );
  const results: Array<{ manager_id: number; ok: boolean; error?: string }> = [];
  for (const manager of managers) {
    try {
      await syncManager(Number(manager.fpl_manager_id));
      results.push({ manager_id: Number(manager.fpl_manager_id), ok: true });
    } catch (error) {
      results.push({
        manager_id: Number(manager.fpl_manager_id),
        ok: false,
        error: error instanceof Error ? error.message : "Manager sync failed."
      });
    }
  }
  const failures = results.filter(result => !result.ok);
  if (failures.length) {
    throw new Error("Manager sync incomplete for " + failures.length + " of " + managers.length + " linked managers: "
      + failures.map(result => result.manager_id + ": " + result.error).join("; "));
  }
  return { managers_synced: managers.length };
}

async function processDeadlineTransition() {
  const db = getDb();
  const bootstrap = await fplGet<Bootstrap>("bootstrap-static/");
  const now = Date.now();
  const eligibleEvents = (bootstrap.events ?? [])
    .filter(event => event.deadline_time
      && new Date(event.deadline_time).getTime() + 15 * 60_000 <= now)
    .sort((left, right) => new Date(right.deadline_time).getTime() - new Date(left.deadline_time).getTime());
  const startedEvent = eligibleEvents[0];
  const season = await checked<any>(
    db.from("seasons").select("id").eq("is_current", true).limit(1).maybeSingle()
  );
  if (!season) throw new Error("No current FPL season is configured in the database.");
  const stateKey = "gameweek_transition:" + season.id;
  const state = await checked<any>(
    db.from("system_state").select("value").eq("key", stateKey).maybeSingle()
  );
  const previous = state?.value ?? {};
  let deadlineSync: Record<string, unknown> = { processed: false };
  let finalSync: Record<string, unknown> = { processed: false };

  // Stage 1: 15 minutes after the new gameweek deadline, capture the submitted
  // squads, bench, captaincy, transfers, chips and the latest available live data.
  if (startedEvent && Number(startedEvent.id) > Number(previous.last_deadline_sync_gameweek ?? 0)) {
    const result = await syncLinkedManagers();
    previous.last_deadline_sync_gameweek = Number(startedEvent.id);
    previous.deadline_sync_at = new Date().toISOString();
    previous.deadline_managers_synced = result.managers_synced;
    deadlineSync = {
      processed: true,
      gameweek: Number(startedEvent.id),
      ...result
    };
  }

  // Stage 2: once the latest gameweek is officially marked finished, sync again
  // to capture final points, bonus, automatic substitutions and final ranks.
  const latestFinished = (bootstrap.events ?? [])
    .filter(event => Boolean(event.is_finished))
    .sort((left, right) => Number(right.id) - Number(left.id))[0];
  if (latestFinished && Number(latestFinished.id) > Number(previous.last_final_sync_gameweek ?? 0)) {
    const result = await syncLinkedManagers();
    previous.last_final_sync_gameweek = Number(latestFinished.id);
    previous.final_sync_at = new Date().toISOString();
    previous.final_managers_synced = result.managers_synced;
    finalSync = {
      processed: true,
      gameweek: Number(latestFinished.id),
      ...result
    };
  }

  if (deadlineSync.processed || finalSync.processed) {
    await checked(db.from("system_state").upsert({
      key: stateKey,
      value: previous,
      updated_at: new Date().toISOString()
    }, { onConflict: "key" }));
  }

  return {
    deadline_sync: deadlineSync,
    final_gameweek_sync: finalSync
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const startedAt = performance.now();
  let outcome = "error";
  try {
    if (req.method !== "GET") {
      res.setHeader("Allow", "GET");
      return res.status(405).json({ error: "Method not allowed." });
    }
    const authorization = req.headers.authorization ?? "";
    const secret = process.env.CRON_SECRET;
    const validVercelCron = Boolean(secret && authorization === "Bearer " + secret);
    const bearer = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    const validGitHubSchedule = !validVercelCron && bearer
      ? await isAuthorizedGitHubSchedule(bearer)
      : false;
    if (!validVercelCron && !validGitHubSchedule) {
      return res.status(401).json({ error: "Unauthorized scheduled refresh." });
    }
    const transition = await processDeadlineTransition();
    const db = getDb();
    const globalStateKey = "global_data_refresh";
    const globalState = await checked<any>(
      db.from("system_state").select("value").eq("key", globalStateKey).maybeSingle()
    );
    const lastGlobalRefresh = Date.parse(String(globalState?.value?.refreshed_at ?? ""));
    const transitionNeedsFreshGlobalData = Boolean(
      (transition.deadline_sync as any)?.processed || (transition.final_gameweek_sync as any)?.processed
    );
    const globalDue = !Number.isFinite(lastGlobalRefresh)
      || Date.now() - lastGlobalRefresh >= 15 * 60_000
      || transitionNeedsFreshGlobalData;
    let global: Record<string, unknown>;
    if (globalDue) {
      global = await refreshGlobalData();
      const refreshedAt = new Date().toISOString();
      await checked(db.from("system_state").upsert({
        key: globalStateKey,
        value: { refreshed_at: refreshedAt, reason: transitionNeedsFreshGlobalData ? "gameweek_transition" : "quarter_hour_refresh" },
        updated_at: refreshedAt
      }, { onConflict: "key" }));
    } else {
      global = { skipped: true, last_refreshed_at: new Date(lastGlobalRefresh).toISOString(), reason: "Global FPL data refreshes at least every 15 minutes, with immediate refreshes at gameweek transitions." };
    }
    outcome = "success";
    return res.status(200).json({
      ok: true,
      refreshed_at: new Date().toISOString(),
      global,
      transition
    });
  } catch (error) {
    return res.status(502).json({
      ok: false,
      error: error instanceof Error ? error.message : "Scheduled FPL refresh failed."
    });
  } finally {
    metric("fpl.scheduled_refresh.requests", 1, { outcome });
    metric("fpl.scheduled_refresh.duration_ms", performance.now() - startedAt);
  }
}
