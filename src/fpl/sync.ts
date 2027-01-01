import { getDb, checked } from "./db.js";
import { fplGet } from "./api.js";
import { sellingPriceTenths } from "./analysis.js";

type FplPlayer = Record<string, any> & {
  id: number; first_name: string; second_name: string; web_name: string;
  team: number; element_type: number; now_cost: number;
};
type Bootstrap = { events: any[]; teams: any[]; elements: FplPlayer[] };
type Entry = Record<string, any> & { id: number; player_first_name: string; player_last_name: string; name: string; started_event: number | null };
type History = { current: any[]; past: any[]; chips: any[] };
type Picks = { picks: any[]; entry_history?: any; active_chip?: string | null };
const seasonCode = process.env.FPL_SEASON_CODE ?? (() => {
  const now = new Date();
  const year = now.getUTCFullYear() - (now.getUTCMonth() < 6 ? 1 : 0);
  return `${year}/${String((year + 1) % 100).padStart(2, "0")}`;
})();
const asNumber = (value: unknown): number | null => value === null || value === undefined || value === "" ? null : Number(value);
const cleanIdentity = (p: FplPlayer) => `${p.first_name} ${p.second_name}`.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const positionName = (id: number) => ["", "goalkeeper", "defender", "midfielder", "forward"][id] ?? "unknown";

async function upsertOne<T>(table: string, row: Record<string, unknown>, conflict: string): Promise<T> {
  const data = await checked<any>(getDb().from(table).upsert(row, { onConflict: conflict }).select("*").single());
  return data as T;
}
async function upsertMany(table: string, rows: Record<string, unknown>[], conflict: string) {
  if (!rows.length) return [];
  return checked<any[]>(getDb().from(table).upsert(rows, { onConflict: conflict }).select("*"));
}
async function concurrencyMap<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

export type SyncResult = {
  manager_id: number; season: string; sync_run_id: string;
  records_upserted: Record<string, number>; warnings: string[];
};

export async function syncManager(managerId: number, ownerUserId?: string): Promise<SyncResult> {
  if (!Number.isInteger(managerId) || managerId <= 0) throw new Error("manager_id must be a positive FPL Team ID.");
  const db = getDb();
  const run = await upsertOne<{ id: string }>("sync_runs", {
    sync_scope: "full", status: "running", source_metadata: { provider: "official_fpl_api", season: seasonCode, manager_id: managerId }
  }, "id");
  const counts: Record<string, number> = {};
  const warnings: string[] = [];

  try {
    const [bootstrap, entry, history, transfers] = await Promise.all([
      fplGet<Bootstrap>("bootstrap-static/"),
      fplGet<Entry>(`entry/${managerId}/`),
      fplGet<History>(`entry/${managerId}/history/`),
      fplGet<any[]>(`entry/${managerId}/transfers/`)
    ]);

    // Season row. Clear the previous current marker before setting this season current.
    await checked(db.from("seasons").update({ is_current: false }).eq("is_current", true));
    const season = await upsertOne<{ id: number }>("seasons", { code: seasonCode, is_current: true }, "code");
    const seasonId = season.id;

    const teamRows = bootstrap.teams.map(t => ({
      season_id: seasonId, fpl_team_id: t.id, name: t.name, short_name: t.short_name,
      strength_overall_home: t.strength_overall_home, strength_overall_away: t.strength_overall_away,
      strength_attack_home: t.strength_attack_home, strength_attack_away: t.strength_attack_away,
      strength_defence_home: t.strength_defence_home, strength_defence_away: t.strength_defence_away
    }));
    const savedTeams = await upsertMany("teams", teamRows, "season_id,fpl_team_id");
    counts.teams = savedTeams.length;
    const teamIdByFplId = new Map<number, string>(savedTeams.map(t => [Number(t.fpl_team_id), String(t.id)] as [number, string]));

    const duplicateNames = new Map<string, number>();
    for (const p of bootstrap.elements) {
      const key = `${cleanIdentity(p)}:${p.element_type}`;
      duplicateNames.set(key, (duplicateNames.get(key) ?? 0) + 1);
    }
    const playerRows = bootstrap.elements.map(p => {
      const baseKey = `${cleanIdentity(p)}:${p.element_type}`;
      return {
        identity_key: (duplicateNames.get(baseKey) ?? 0) > 1 ? `${baseKey}:fpl-${p.id}` : baseKey,
        first_name: p.first_name, second_name: p.second_name, web_name: p.web_name
      };
    });
    const savedPlayers = await upsertMany("players", playerRows, "identity_key");
    counts.players = savedPlayers.length;
    const playerByIdentity = new Map<string, string>(savedPlayers.map(p => [String(p.identity_key), String(p.id)] as [string, string]));
    const playerRowsByFpl = bootstrap.elements.map(p => {
      const baseKey = `${cleanIdentity(p)}:${p.element_type}`;
      const identity = (duplicateNames.get(baseKey) ?? 0) > 1 ? `${baseKey}:fpl-${p.id}` : baseKey;
      return {
        player_id: playerByIdentity.get(identity), season_id: seasonId, fpl_player_id: p.id,
        team_id: teamIdByFplId.get(p.team) ?? null, element_type: p.element_type,
        now_cost_tenths: p.now_cost, status: p.status,
        chance_of_playing_next_round: p.chance_of_playing_next_round,
        news: p.news ?? "",
        news_added_at: p.news_added ?? null,
        minutes: p.minutes ?? 0, total_points: p.total_points ?? 0,
        form: asNumber(p.form), points_per_game: asNumber(p.points_per_game),
        selected_by_percent: asNumber(p.selected_by_percent),
        penalties_order: p.penalties_order,
        corners_and_indirect_freekicks_order: p.corners_and_indirect_freekicks_order,
        direct_freekicks_order: p.direct_freekicks_order,
        goals_scored: p.goals_scored ?? 0, assists: p.assists ?? 0,
        clean_sheets: p.clean_sheets ?? 0, goals_conceded: p.goals_conceded ?? 0,
        own_goals: p.own_goals ?? 0, penalties_saved: p.penalties_saved ?? 0,
        penalties_missed: p.penalties_missed ?? 0, yellow_cards: p.yellow_cards ?? 0,
        red_cards: p.red_cards ?? 0, saves: p.saves ?? 0, bonus: p.bonus ?? 0,
        bps: p.bps ?? 0, starts: p.starts ?? 0,
        expected_goals: asNumber(p.expected_goals),
        expected_assists: asNumber(p.expected_assists),
        expected_goal_involvements: asNumber(p.expected_goal_involvements),
        expected_goals_conceded: asNumber(p.expected_goals_conceded),
        ict_index: asNumber(p.ict_index), influence: asNumber(p.influence),
        creativity: asNumber(p.creativity), threat: asNumber(p.threat),
        tackles: p.tackles ?? 0, recoveries: p.recoveries ?? 0,
        clearances_blocks_interceptions: p.clearances_blocks_interceptions ?? 0,
        source_updated_at: new Date().toISOString()
      };
    });
    const savedPlayerSeasons = await upsertMany("player_seasons", playerRowsByFpl, "season_id,fpl_player_id");
    counts.player_seasons = savedPlayerSeasons.length;
    const playerSeasonByFplId = new Map<number, string>(savedPlayerSeasons.map(p => [Number(p.fpl_player_id), String(p.id)] as [number, string]));

    const fixtureRows = (await fplGet<any[]>("fixtures/")).map(f => ({
      season_id: seasonId, fpl_fixture_id: f.id, gameweek: f.event,
      team_h_id: teamIdByFplId.get(f.team_h), team_a_id: teamIdByFplId.get(f.team_a),
      kickoff_time: f.kickoff_time, finished: Boolean(f.finished),
      team_h_score: f.team_h_score, team_a_score: f.team_a_score,
      difficulty_home: f.team_h_difficulty, difficulty_away: f.team_a_difficulty,
      source_updated_at: new Date().toISOString()
    })).filter(f => f.team_h_id && f.team_a_id);
    const savedFixtures = await upsertMany("fixtures", fixtureRows, "season_id,fpl_fixture_id");
    counts.fixtures = savedFixtures.length;

    const displayName = entry.name || `${entry.player_first_name} ${entry.player_last_name}`;
    let manager: { id: string };
    if (ownerUserId) {
      const { data, error } = await db.rpc("claim_manager", {
        p_fpl_manager_id: managerId,
        p_owner_user_id: ownerUserId,
        p_display_name: displayName
      });
      if (error?.code === "P0001") {
        throw new ManagerOwnershipConflictError();
      }
      if (error) throw new Error(error.message);
      if (typeof data !== "string") throw new Error("Manager ownership claim returned no manager ID.");
      manager = { id: data };
    } else {
      const { data, error } = await db.rpc("sync_manager_profile", {
        p_fpl_manager_id: managerId,
        p_display_name: displayName
      });
      if (error) throw new Error(error.message);
      if (typeof data !== "string") throw new Error("Manager profile sync returned no manager ID.");
      manager = { id: data };
    }
    const managerSeason = await upsertOne<{ id: string }>("manager_seasons", {
      manager_id: manager.id, season_id: seasonId,
      started_gameweek: entry.started_event ?? null, last_synced_at: new Date().toISOString()
    }, "manager_id,season_id");
    counts.manager = 1;
    counts.manager_season = 1;

    const resultRows = (history.current ?? []).map(h => ({
      manager_season_id: managerSeason.id, gameweek: h.event,
      points: h.points, points_on_bench: h.points_on_bench,
      transfers_made: h.event_transfers ?? 0, transfer_cost: h.event_transfers_cost ?? 0,
      overall_rank: h.overall_rank, gameweek_rank: h.rank,
      team_value_tenths: h.value, bank_tenths: h.bank,
      source_updated_at: new Date().toISOString()
    }));
    const savedResults = await upsertMany("gameweek_results", resultRows, "manager_season_id,gameweek");
    counts.gameweek_results = savedResults.length;

    // Persist transfers only when both player-season references are resolvable in this season's bootstrap.
    const transferRows = (transfers ?? []).flatMap(t => {
      const outId = playerSeasonByFplId.get(t.element_out);
      const inId = playerSeasonByFplId.get(t.element_in);
      if (!outId || !inId) {
        warnings.push(`Skipped transfer record for event ${t.event}: at least one transferred player is absent from current bootstrap data.`);
        return [];
      }
      return [{
        manager_season_id: managerSeason.id, gameweek: t.event,
        player_out_season_id: outId, player_in_season_id: inId,
        selling_price_tenths: t.element_out_cost ?? null, purchase_price_tenths: t.element_in_cost ?? null,
        transfer_time: t.time, source_payload: t
      }];
    });
    const savedTransfers = await upsertMany("manager_transfers", transferRows,
      "manager_season_id,transfer_time,player_out_season_id,player_in_season_id");
    counts.transfers = savedTransfers.length;

    // Current live squad plus historical deadline picks where FPL still serves the endpoint.
    const currentEvent = bootstrap.events.find(e => e.is_current)?.id
      ?? bootstrap.events.find(e => e.is_next)?.id
      ?? entry.current_event;

    // Backfill completed gameweek player totals once; refresh the live gameweek on each run.
    const existingStatRows = await checked<any[]>(
      db.from("player_gameweek_stats").select("gameweek")
    );
    const existingStatGws = new Set(existingStatRows.map(row => Number(row.gameweek)));
    const latestFinishedGameweek = bootstrap.events
      .filter(event => event.is_finished)
      .reduce((latest, event) => Math.max(latest, Number(event.id)), 0);
    const statEventIds = bootstrap.events
      .filter(event => event.is_current || (event.is_finished && Number(event.id) === latestFinishedGameweek))
      .map(event => Number(event.id))
      .filter(gameweek => gameweek === currentEvent || gameweek === latestFinishedGameweek || !existingStatGws.has(gameweek));
    const statResults = await concurrencyMap(statEventIds, 3, async gameweek => {
      try {
        const live = await fplGet<{ elements: Array<{ id: number; stats: Record<string, any> }> }>(
          `event/${gameweek}/live/`
        );
        const rows = (live.elements ?? []).flatMap(element => {
          const playerSeasonId = playerSeasonByFplId.get(element.id);
          if (!playerSeasonId) return [];
          const s = element.stats ?? {};
          return [{
            player_season_id: playerSeasonId, gameweek,
            minutes: Number(s.minutes ?? 0), points: Number(s.total_points ?? 0),
            goals_scored: Number(s.goals_scored ?? 0), assists: Number(s.assists ?? 0),
            clean_sheets: Number(s.clean_sheets ?? 0), goals_conceded: Number(s.goals_conceded ?? 0),
            own_goals: Number(s.own_goals ?? 0), penalties_saved: Number(s.penalties_saved ?? 0),
            penalties_missed: Number(s.penalties_missed ?? 0), yellow_cards: Number(s.yellow_cards ?? 0),
            red_cards: Number(s.red_cards ?? 0), saves: Number(s.saves ?? 0),
            bonus: Number(s.bonus ?? 0), bps: Number(s.bps ?? 0), starts: Number(s.starts ?? 0),
            expected_goals: asNumber(s.expected_goals), expected_assists: asNumber(s.expected_assists),
            expected_goal_involvements: asNumber(s.expected_goal_involvements),
            expected_goals_conceded: asNumber(s.expected_goals_conceded),
            ict_index: asNumber(s.ict_index), influence: asNumber(s.influence),
            creativity: asNumber(s.creativity), threat: asNumber(s.threat),
            source_payload: s, source_updated_at: new Date().toISOString()
          }];
        });
        await upsertMany("player_gameweek_stats", rows, "player_season_id,gameweek");
        return { count: rows.length, warning: null as string | null };
      } catch (error) {
        return {
          count: 0,
          warning: `GW${gameweek} player statistics unavailable: ${error instanceof Error ? error.message : "unknown error"}`
        };
      }
    });
    counts.player_gameweek_stats = statResults.reduce((sum, result) => sum + result.count, 0);
    warnings.push(...statResults.flatMap(result => result.warning ? [result.warning] : []));

    const existingSnapshots = await checked<any[]>(
      db.from("squad_snapshots").select("gameweek,snapshot_type").eq("manager_season_id", managerSeason.id)
    );
    const historicalSnapshotGws = new Set(
      existingSnapshots.filter(s => s.snapshot_type === "deadline").map(s => Number(s.gameweek))
    );
    const eventIds = Array.from(new Set([
      ...(history.current ?? []).map(h => h.event),
      ...(currentEvent ? [currentEvent] : []),
      ...(latestFinishedGameweek ? [latestFinishedGameweek] : [])
    ])).filter(Boolean)
      .filter(gameweek => gameweek === currentEvent || !historicalSnapshotGws.has(gameweek))
      .sort((a, b) => a - b);
    const snapshotResults = await concurrencyMap(eventIds, 3, async gameweek => {
      try {
        const picksData = await fplGet<Picks>(`entry/${managerId}/event/${gameweek}/picks/`);
        if (!Array.isArray(picksData.picks) || !picksData.picks.length) return { saved: 0, warning: null as string | null };
        const eventHistory = picksData.entry_history ?? (history.current ?? []).find(h => h.event === gameweek) ?? {};
        const snapshotType = gameweek === currentEvent ? "live" : "deadline";
        const snapshotValues = {
          manager_season_id: managerSeason.id, gameweek, snapshot_type: snapshotType,
          captured_at: new Date().toISOString(),
          event_transfers: eventHistory.event_transfers ?? null,
          event_transfers_cost: eventHistory.event_transfers_cost ?? null,
          bank_tenths: eventHistory.bank ?? null, team_value_tenths: eventHistory.value ?? null,
          free_transfers: null, active_chip: picksData.active_chip ?? null,
          source_payload: {
            entry_history: eventHistory,
            active_chip: picksData.active_chip ?? null,
            automatic_subs: (picksData as any).automatic_subs ?? []
          }
        };
        const existingSnapshot = existingSnapshots.find(row => Number(row.gameweek) === Number(gameweek));
        const snapshot = existingSnapshot
          ? await checked<{ id: string }>(db.from("squad_snapshots").update(snapshotValues)
              .eq("id", existingSnapshot.id).select("id").single())
          : await upsertOne<{ id: string }>("squad_snapshots", snapshotValues, "id");
        await checked(db.from("squad_snapshot_players").delete().eq("snapshot_id", snapshot.id));
        const squadRows = picksData.picks.flatMap(p => {
          const playerSeasonId = playerSeasonByFplId.get(p.element);
          if (!playerSeasonId) return [];
          const latestAcquisition = (transfers ?? [])
            .filter(t => Number(t.element_in) === Number(p.element) && Number(t.event) <= Number(gameweek))
            .sort((left, right) => Number(right.event) - Number(left.event)
              || String(right.time ?? "").localeCompare(String(left.time ?? "")))[0];
          const purchasePrice = p.purchase_price ?? latestAcquisition?.element_in_cost ?? null;
          const currentPlayer = bootstrap.elements.find(player => Number(player.id) === Number(p.element));
          const sellingPrice = p.selling_price ?? (gameweek === currentEvent && purchasePrice !== null && currentPlayer
            ? sellingPriceTenths(Number(purchasePrice), Number(currentPlayer.now_cost))
            : null);
          return [{
            snapshot_id: snapshot.id, player_season_id: playerSeasonId,
            position_in_squad: p.position, multiplier: p.multiplier ?? 1,
            is_captain: Boolean(p.is_captain), is_vice_captain: Boolean(p.is_vice_captain),
            purchase_price_tenths: purchasePrice,
            selling_price_tenths: sellingPrice
          }];
        });
        await checked(db.from("squad_snapshot_players").insert(squadRows));
        return { saved: 1, warning: null as string | null };
      } catch (error) {
        return { saved: 0, warning: `GW${gameweek} picks unavailable: ${error instanceof Error ? error.message : "unknown error"}` };
      }
    });
    counts.squad_snapshots = snapshotResults.reduce((sum, r) => sum + r.saved, 0);
    warnings.push(...snapshotResults.flatMap(r => r.warning ? [r.warning] : []));

    const status = warnings.length ? "partial" : "succeeded";
    await checked(db.from("sync_runs").update({
      status, completed_at: new Date().toISOString(), manager_season_id: managerSeason.id,
      records_upserted: counts, error_message: warnings.length ? warnings.join("\n").slice(0, 8000) : null
    }).eq("id", run.id));

    return { manager_id: managerId, season: seasonCode, sync_run_id: run.id, records_upserted: counts, warnings };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sync error";
    const { error: updateError } = await db.from("sync_runs").update({
      status: "failed", completed_at: new Date().toISOString(), records_upserted: counts,
      error_message: message.slice(0, 8000)
    }).eq("id", run.id);
    if (updateError) {
      throw new Error(`Sync failed: ${message}; could not mark the sync run failed: ${updateError.message}`);
    }
    throw error;
  }
}

export class ManagerOwnershipConflictError extends Error {
  constructor() {
    super("This FPL team is already linked to another account.");
    this.name = "ManagerOwnershipConflictError";
  }
}
