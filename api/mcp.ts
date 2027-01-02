import { createMcpHandler } from "mcp-handler";
import { metric } from "@vercel/functions";
import { z } from "zod";
import { authenticateBearer, SupabaseAuthServiceError } from "../src/fpl/auth.js";
import { getDb, checked, SupabaseConfigurationError } from "../src/fpl/db.js";
import { availabilityProbability, chooseStartingXI, selectSquadComparison, selectionScore, sellingPriceTenths, setPieceRating } from "../src/fpl/analysis.js";
import { selectLinkedManager } from "../src/fpl/ownership.js";
import { fplGet as get } from "../src/fpl/api.js";
import { applyTransfersToPicks, loadPicksWithFallback } from "../src/fpl/picks.js";
import { gameweekScoreWeights, scoreGameweekPlayers } from "../src/fpl/recommendations.js";
import { fetchCommunityEvidence, fetchJournalistNews } from "../src/fpl/community.js";

const output = (data: unknown, source = "Official Fantasy Premier League API") => ({
  content: [{ type: "text" as const, text: JSON.stringify({
    source,
    retrieved_at: new Date().toISOString(),
    data
  }, null, 2) }]
});
const failure = (e: unknown) => ({
  isError: true,
  content: [{ type: "text" as const, text: e instanceof Error ? e.message : "Unexpected FPL Cortex error" }]
});

type Player = {
  id:number; web_name:string; first_name:string; second_name:string; team:number;
  element_type:number; now_cost:number; total_points:number; points_per_game:string;
  selected_by_percent:string; minutes:number; goals_scored:number; assists:number;
  clean_sheets:number; bonus:number; form:string; status:string;
  chance_of_playing_next_round:number|null; news:string; ict_index:string;
  expected_goals:string; expected_assists:string; expected_goal_involvements:string;
  expected_goals_conceded:string; yellow_cards:number; red_cards:number;
  penalties_order:number|null; corners_and_indirect_freekicks_order:number|null;
  direct_freekicks_order:number|null; starts:number; influence:string; creativity:string;
  threat:string; saves:number; tackles:number; recoveries:number; clearances_blocks_interceptions:number;
  transfers_in_event?:number; transfers_out_event?:number; cost_change_event?:number;
  cost_change_start?:number; cost_change_event_rise?:number; cost_change_event_fall?:number;
};
type Bootstrap = { events:any[]; teams:any[]; elements:Player[]; element_types:any[] };
const pos = (id:number) => ["","Goalkeeper","Defender","Midfielder","Forward"][id] ?? "Unknown";
const positionMap: Record<string, number> = { goalkeeper: 1, defender: 2, midfielder: 3, forward: 4 };
const num = (v:unknown) => Number(v ?? 0);
const normalizeSearch = (value:string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const squadBasisNote = (target: number, source: number) => source === target
  ? ""
  : `GW${target} picks are not available yet; using the latest FPL squad from GW${source}. `;
async function base() { return get<Bootstrap>("bootstrap-static/"); }
function nextGameweek(b: Bootstrap): number | undefined {
  const now = Date.now();
  const nextDeadline = b.events
    .filter(event => event.deadline_time && new Date(event.deadline_time).getTime() > now)
    .sort((left, right) => new Date(left.deadline_time).getTime() - new Date(right.deadline_time).getTime())[0];
  return nextDeadline?.id
    ?? b.events.find(event => event.is_next)?.id
    ?? b.events.find(event => event.is_current)?.id
    ?? b.events.find(event => !event.finished)?.id;
}
async function entryPicks(entryId: number, gameweek: number) {
  const result = await get<any>(`entry/${entryId}/event/${gameweek}/picks/`);
  if (!Array.isArray(result.picks) || result.picks.length !== 15) {
    throw new Error(`FPL did not return a complete 15-player squad for gameweek ${gameweek}.`);
  }
  return result;
}
async function upcomingFixtures(teamId: number, gameweeks = 3, startGameweek?: number) {
  const b = await base();
  const start = startGameweek ?? nextGameweek(b);
  if (!start) throw new Error("No current or upcoming gameweek is available.");
  const fixtures = await get<any[]>("fixtures/");
  return fixtures
    .filter(f => f.event !== null && f.event >= start && f.event < start + gameweeks
      && (f.team_h === teamId || f.team_a === teamId))
    .sort((a, c) => a.event - c.event || String(a.kickoff_time).localeCompare(String(c.kickoff_time)))
    .map(f => {
      const home = f.team_h === teamId;
      const opponentId = home ? f.team_a : f.team_h;
      return {
        gameweek: f.event,
        opponent: b.teams.find(team => team.id === opponentId)?.name ?? "Unknown",
        opponent_id: opponentId,
        home,
        difficulty: home ? f.team_h_difficulty : f.team_a_difficulty,
        kickoff_time: f.kickoff_time,
        finished: f.finished
      };
    });
}
async function player(id:number) {
  const b=await base(); const p=b.elements.find(x=>x.id===id);
  if(!p) throw new Error(`Player ID ${id} was not found in the current FPL player list.`);
  return { b,p,team:b.teams.find(t=>t.id===p.team) };
}
const playerCard = (p:Player,b:Bootstrap) => ({
  id:p.id,name:p.web_name,team:b.teams.find(t=>t.id===p.team)?.name ?? "Unknown",
  position:pos(p.element_type),price_m:p.now_cost/10,total_points:p.total_points,
  points_per_game:num(p.points_per_game),form:num(p.form),minutes:p.minutes,starts:p.starts,
  goals:p.goals_scored,assists:p.assists,clean_sheets:p.clean_sheets,bonus:p.bonus,
  xG:num(p.expected_goals),xA:num(p.expected_assists),xGI:num(p.expected_goal_involvements),
  xGC:num(p.expected_goals_conceded),ict:num(p.ict_index),ownership_pct:num(p.selected_by_percent),
  status:p.status,chance_of_playing_next_round:p.chance_of_playing_next_round,news:p.news,
  yellow_cards:p.yellow_cards,red_cards:p.red_cards
});
const common = z.object({
  player_id:z.number().int().positive().optional(),
  player_ids:z.array(z.number().int().positive()).min(1).max(20).optional(),
  team_id:z.number().int().positive().optional(),
  team_ids:z.array(z.number().int().positive()).min(1).max(20).optional(),
  gameweek:z.number().int().min(1).max(38).optional(),
  gameweeks:z.number().int().min(1).max(10).optional(),
  query:z.string().trim().min(1).max(100).optional(),
  position:z.enum(["goalkeeper","defender","midfielder","forward"]).optional(),
  transfer_in_id:z.number().int().positive().optional(),
  transfer_out_id:z.number().int().positive().optional(),
  bank_m:z.number().min(0).max(30).optional(),
  budget_m:z.number().min(3.5).max(30).optional(),
  free_transfers:z.number().int().min(0).max(5).optional(),
  hit_cost:z.number().int().min(0).max(20).optional(),
  purchase_price_tenths:z.number().int().min(0).max(200).optional(),
  chip:z.enum(["wildcard","free_hit","bench_boost","triple_captain"]).optional(),
  limit:z.number().int().min(1).max(25).optional(),
  page:z.number().int().min(1).max(1000).optional(),
  page_size:z.number().int().min(10).max(100).optional(),
  sort_by:z.enum(["points","form","price","ownership","minutes","name","team","position","bonus"]).optional(),
  availability_filter:z.enum(["all","available","doubtful","unavailable"]).optional(),
  set_piece_only:z.boolean().optional(),
  decision_id:z.string().uuid().optional(),
  status:z.enum(["kept","rejected","deferred","made"]).optional()
}).passthrough();

const definitions: Array<{name:string; title:string; description:string}> = [
  {name:"list_players",title:"Player catalogue",description:"Search and paginate the current FPL player pool with position, club, availability, set-piece, form and price filters."},
  {name:"get_player_analysis",title:"Player analysis",description:"Complete player statistics and evidence-based evaluation. Supply player_id."},
  {name:"get_player_fit",title:"Team-relative player rating",description:"Rate an external player out of 10 against same-position peers and the linked manager squad using 25 official FPL indicators. Return similar players. Supply team_id and player_id."},
  {name:"compare_players",title:"Compare players",description:"Compare two or more players across output, minutes, underlying data, price and availability. Supply player_ids."},
  {name:"get_player_form",title:"Player form",description:"Analyse recent match-by-match performances. Supply player_id."},
  {name:"get_opponent_history",title:"Opponent history",description:"Player performance against a specified opponent/team. Supply player_id and team_id (opponent)."},
  {name:"get_injury_report",title:"Injury report",description:"Current injury, suspension and availability information from available FPL news fields. Optionally supply player_id or team_id."},
  {name:"get_set_piece_takers",title:"Set-piece takers",description:"Penalty, corner and direct free-kick responsibilities where the official FPL feed publishes ordering fields. Optionally supply team_id."},
  {name:"get_tactical_roles",title:"Tactical roles",description:"Investigate attacking defenders, position and role changes using available statistics; tactical interpretation requires corroborating team-news sources."},
  {name:"get_team_analysis",title:"Team analysis",description:"Team attacking and defensive performance using player and fixture statistics. Supply team_id."},
  {name:"get_fixture_analysis",title:"Fixture analysis",description:"Review upcoming fixtures, official difficulty ratings, opponent names and home/away status. Supply team_id or team_ids."},
  {name:"get_fixture_runs",title:"Fixture runs",description:"Compare upcoming fixture schedules for one or more teams. Supply team_ids."},
  {name:"get_disciplinary_risk",title:"Disciplinary risk",description:"Yellow cards, red cards and suspension/availability signals. Optionally supply player_id or team_id."},
  {name:"get_price_predictions",title:"Price predictions",description:"Assess price-change risk using ownership and available transfer data; estimates must be labelled uncertain."},
  {name:"calculate_selling_price",title:"Selling price",description:"Calculate FPL selling value from purchase price and current price. Supply player_id and optionally purchase_price_tenths."},
  {name:"analyse_transfer",title:"Transfer analysis",description:"Evaluate a proposed transfer using player data, fixtures, minutes and budget. Supply transfer_out_id and transfer_in_id."},
  {name:"find_transfer_targets",title:"Transfer targets",description:"Find replacement candidates by position and budget. Supply player_id with optional bank_m, or position and budget_m."},
  {name:"optimise_squad",title:"Squad optimisation",description:"Evaluate squad composition and identify improvements from a public FPL Team ID. Supply team_id."},
  {name:"get_gameweek_plan",title:"Upcoming gameweek plan",description:"Combine applicable FPL evidence into a team-specific upcoming-gameweek plan with lineup, bench, captain, transfer options, fixtures, availability, rank, chips and transparent analysis coverage. Supply linked team_id."},
  {name:"get_transfer_decision_history",title:"Transfer decision history",description:"Retrieve saved transfer recommendations, manager responses and actual FPL transfers for a linked team. Supply team_id and optional limit."},
  {name:"get_recommendation_performance",title:"Recommendation performance",description:"Compare immutable pre-deadline FPL Cortex lineup, captain and chip recommendations with completed-gameweek player returns for a linked team. Supply team_id."},
  {name:"update_transfer_decision",title:"Update transfer decision",description:"Record whether a saved recommendation was kept, rejected, deferred or marked as made. Supply team_id, decision_id and status."},
  {name:"recommend_starting_xi",title:"Starting XI",description:"Recommend the strongest legal starting XI from a public FPL Team ID. Supply team_id and optional gameweek."},
  {name:"recommend_captain",title:"Captain recommendation",description:"Rank captain and vice-captain options using expected opportunity, form and fixtures. Supply team_id."},
  {name:"evaluate_transfer_hit",title:"Transfer hit evaluation",description:"Estimate whether a points hit is justified over a stated horizon. Supply transfer_out_id, transfer_in_id and optional hit_cost."},
  {name:"analyse_chip_strategy",title:"Chip strategy",description:"Evaluate Wildcard, Free Hit, Bench Boost and Triple Captain timing against fixtures and squad state. Supply team_id and optional chip."},
  {name:"get_blank_double_gameweeks",title:"Blank and double gameweeks",description:"Identify blank and double gameweeks from the official fixture calendar."},
  {name:"get_fpl_community_consensus",title:"FPL community evidence",description:"Return recent source-backed FPL community opinions from configured public RSS feeds with citations and timestamps. Supply query to focus the evidence."},
  {name:"get_differentials",title:"Differentials",description:"Find low-ownership players with useful minutes, underlying statistics and fixtures. Optional position and limit."},
  {name:"predict_player_points",title:"Player points prediction",description:"Estimate expected FPL points with explicit assumptions and uncertainty. Supply player_id and optional gameweeks."},
  {name:"analyse_rank_strategy",title:"Rank strategy",description:"Assess risk, ownership and differential strategy for a public FPL manager entry. Supply team_id."},
  {name:"get_my_team",title:"My FPL team",description:"Show a linked FPL team belonging to the authenticated user, with its latest squad snapshot and recent results. Supply team_id if multiple teams are linked."}
];

export const config = { maxDuration: 60 };

async function getMyTeam(userId: string, fplManagerId?: number) {
  // Load the account-owned records first. The dashboard must not depend on the
  // live FPL API (which can be slow, rate-limited or blocked) to show saved data.
  const db = getDb();
  const managers = await checked<any[]>(
    db.from("managers").select("id,fpl_manager_id,display_name,created_at")
      .eq("owner_user_id", userId)
      .order("created_at", { ascending: true })
  );
  const manager = selectLinkedManager(managers, fplManagerId);
  const managerSeason = await checked<any>(
    db.from("manager_seasons").select("id,season_id,last_synced_at")
      .eq("manager_id", manager.id).order("last_synced_at", { ascending: false }).limit(1).maybeSingle()
  );
  if (!managerSeason) throw new Error("This FPL team has not completed a successful season sync yet.");

  const [results, transferHistory, snapshot] = await Promise.all([
    checked<any[]>(db.from("gameweek_results").select("*")
      .eq("manager_season_id", managerSeason.id).order("gameweek", { ascending: false }).limit(5)),
    checked<any[]>(db.from("gameweek_results").select("gameweek,transfers_made")
      .eq("manager_season_id", managerSeason.id).order("gameweek", { ascending: true })),
    checked<any>(db.from("squad_snapshots").select("*")
      .eq("manager_season_id", managerSeason.id).order("captured_at", { ascending: false }).limit(1).maybeSingle())
  ]);
  let squad: any[] = [];
  if (snapshot) {
    const snapshotPlayers = await checked<any[]>(
      db.from("squad_snapshot_players").select("*").eq("snapshot_id", snapshot.id)
        .order("position_in_squad", { ascending: true })
    );
    const seasonPlayerIds = snapshotPlayers.map(row => row.player_season_id);
    if (seasonPlayerIds.length) {
      const playerSeasons = await checked<any[]>(
        db.from("player_seasons").select("id,player_id,fpl_player_id,element_type,team_id,now_cost_tenths,status,chance_of_playing_next_round,yellow_cards,red_cards")
          .in("id", seasonPlayerIds)
      );
      const playerBySeasonId = new Map(playerSeasons.map(row => [row.id, row]));
      const playerIds = [...new Set(playerSeasons.map(row => row.player_id))];
      const teamIds = [...new Set(playerSeasons.flatMap(row => row.team_id ? [row.team_id] : []))];
      const [players, teams] = await Promise.all([
        playerIds.length ? checked<any[]>(db.from("players").select("id,web_name,first_name,second_name").in("id", playerIds)) : [],
        teamIds.length ? checked<any[]>(db.from("teams").select("id,name,short_name").in("id", teamIds)) : []
      ]);
      const playerById = new Map(players.map(row => [row.id, row]));
      const teamById = new Map(teams.map(row => [row.id, row]));
      squad = snapshotPlayers.map(row => {
        const seasonPlayer = playerBySeasonId.get(row.player_season_id);
        const player = seasonPlayer ? playerById.get(seasonPlayer.player_id) : null;
        return {
          position_in_squad: row.position_in_squad,
          multiplier: row.multiplier,
          is_captain: row.is_captain,
          is_vice_captain: row.is_vice_captain,
          purchase_price_tenths: row.purchase_price_tenths,
          selling_price_tenths: row.selling_price_tenths,
          player: player ? {
            ...player,
            fpl_player_id: seasonPlayer.fpl_player_id,
            element_type: seasonPlayer.element_type,
            price_m: seasonPlayer.now_cost_tenths / 10,
            status: seasonPlayer.status,
            chance_of_playing_next_round: seasonPlayer.chance_of_playing_next_round,
            yellow_cards: seasonPlayer.yellow_cards ?? 0,
            red_cards: seasonPlayer.red_cards ?? 0,
            team: seasonPlayer.team_id ? teamById.get(seasonPlayer.team_id) ?? null : null
          } : null
        };
      });
    }
  }

  // Refresh rank and gameweek returns from the official manager endpoints.
  // The saved database snapshot remains the fallback if FPL is slow or unavailable.
  let liveEntry: any = null;
  let liveHistory: any[] | null = null;
  let liveChips: any[] = [];
  let liveFetchTimeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const liveData = await Promise.race([
      Promise.all([
        get<any>(`entry/${manager.fpl_manager_id}/`),
        get<any>(`entry/${manager.fpl_manager_id}/history/`)
      ]),
      new Promise<null>(resolve => {
        liveFetchTimeout = setTimeout(() => resolve(null), 6500);
      })
    ]);
    if (liveData) {
      liveEntry = liveData[0];
      liveHistory = Array.isArray(liveData[1]?.current) ? liveData[1].current : null;
      liveChips = Array.isArray(liveData[1]?.chips) ? liveData[1].chips : [];
    }
  } catch {
    // Keep the last successful sync data rather than failing the whole team view.
  } finally {
    if (liveFetchTimeout) clearTimeout(liveFetchTimeout);
  }

  const currentGameweek = liveEntry?.current_event ?? snapshot?.gameweek ?? results[0]?.gameweek ?? null;
  // FPL entry/history endpoints do not provide continuously refreshed in-progress
  // squad points. Pull the official live event feed and current picks separately.
  let liveGameweekPoints: number | null = null;
  if (currentGameweek !== null) {
    try {
      const [eventLive, currentPicks] = await Promise.all([
        get<any>(`event/${currentGameweek}/live/`),
        get<any>(`entry/${manager.fpl_manager_id}/event/${currentGameweek}/picks/`)
      ]);
      const liveElements = new Map<number, number>(
        (Array.isArray(eventLive?.elements) ? eventLive.elements : []).map((item: any) => [
          Number(item.id), Number(item.stats?.total_points ?? 0)
        ])
      );
      const picks = Array.isArray(currentPicks?.picks) ? currentPicks.picks : [];
      if (picks.length === 15) {
        const chip = String(currentPicks?.active_chip ?? "").toLowerCase();
        let score = picks.reduce((total: number, pick: any) => {
          const points = liveElements.get(Number(pick.element)) ?? 0;
          const multiplier = Number(pick.multiplier ?? 0);
          return total + points * multiplier;
        }, 0);
        // Apply official automatic substitutions when the picks response provides them.
        for (const substitution of Array.isArray(currentPicks?.automatic_subs) ? currentPicks.automatic_subs : []) {
          const outgoing = liveElements.get(Number(substitution.element_out)) ?? 0;
          const incoming = liveElements.get(Number(substitution.element_in)) ?? 0;
          score += incoming - outgoing;
        }
        // Bench Boost makes every bench player's live points count.
        if (chip === "bboost" || chip === "bench_boost") {
          const benchPoints = picks.filter((pick: any) => Number(pick.position) > 11)
            .reduce((total: number, pick: any) => total + (liveElements.get(Number(pick.element)) ?? 0), 0);
          score += benchPoints;
        }
        liveGameweekPoints = score;
      }
    } catch {
      // If FPL blocks the live feed or current picks endpoint, retain last known points.
    }
  }
  // Rebuild the bank from the official season history. Wildcard/Free Hit weeks
  // preserve previously banked transfers, but consume that week's new free transfer.
  const historyRows = (liveHistory?.length ? liveHistory : transferHistory).slice().sort(
    (left: any, right: any) => Number(left.event ?? left.gameweek) - Number(right.event ?? right.gameweek)
  );
  const startedEvent = Number(liveEntry?.started_event ?? 1);
  let freeTransfers = currentGameweek !== null && currentGameweek <= startedEvent ? 0 : 1;
  const chipByGameweek = new Map<number, string>(
    liveChips.map(chip => [Number(chip.event), String(chip.name ?? "").toLowerCase().replaceAll("_", "").replaceAll(" ", "")])
  );
  const transferCountFor = (row: any) => Number(row.event_transfers ?? row.transfers_made ?? 0);
  const chipPreservesBank = (gameweek: number) => {
    const chip = chipByGameweek.get(gameweek);
    return chip === "wildcard" || chip === "freehit";
  };
  const firstBankedGameweek = Math.max(1, startedEvent + 1);
  if (currentGameweek !== null && currentGameweek >= firstBankedGameweek) {
    for (let gameweek = firstBankedGameweek; gameweek < currentGameweek; gameweek += 1) {
      const row = historyRows.find((item: any) => Number(item.event ?? item.gameweek) === gameweek);
      if (chipPreservesBank(gameweek)) continue;
      freeTransfers = Math.min(5, Math.max(0, freeTransfers - transferCountFor(row ?? {})) + 1);
    }
    if (!chipPreservesBank(currentGameweek)) {
      const currentRow = historyRows.find((item: any) => Number(item.event ?? item.gameweek) === currentGameweek);
      freeTransfers = Math.max(0, freeTransfers - transferCountFor(currentRow ?? {}));
    }
  }
  freeTransfers = Math.min(5, Math.max(0, freeTransfers));

  return {
    manager,
    season_id: managerSeason.season_id,
    current_gameweek: currentGameweek,
    live: {
      gameweek: liveHistory?.at(-1)?.event ?? currentGameweek,
      points: liveGameweekPoints ?? liveHistory?.find((week: any) => Number(week.event) === currentGameweek)?.points ?? liveHistory?.at(-1)?.points ?? results[0]?.points ?? null,
      overall_points: liveGameweekPoints !== null
        ? ((liveHistory ?? []).filter((week: any) => Number(week.event) < Number(currentGameweek))
            .sort((left: any, right: any) => Number(right.event) - Number(left.event))[0]?.total_points ?? liveEntry?.summary_overall_points ?? null) + liveGameweekPoints
        : liveEntry?.summary_overall_points ?? liveHistory?.at(-1)?.total_points ?? null,
      overall_rank: liveEntry?.summary_overall_rank ?? liveHistory?.at(-1)?.overall_rank ?? results[0]?.overall_rank ?? null,
      gameweek_rank: liveHistory?.at(-1)?.rank ?? results[0]?.gameweek_rank ?? null,
      bank_m: liveHistory?.at(-1)?.bank != null ? Number(liveHistory.at(-1).bank) / 10 : snapshot?.bank_tenths == null ? null : snapshot.bank_tenths / 10,
      free_transfers: freeTransfers
    },
    last_synced_at: managerSeason.last_synced_at,
    latest_snapshot: snapshot ? {
      gameweek: snapshot.gameweek,
      snapshot_type: snapshot.snapshot_type,
      captured_at: snapshot.captured_at,
      bank_m: snapshot.bank_tenths === null ? null : snapshot.bank_tenths / 10,
      team_value_m: snapshot.team_value_tenths === null ? null : snapshot.team_value_tenths / 10,
      active_chip: snapshot.active_chip,
      squad
    } : null,
    recent_gameweeks: (liveHistory
      ? liveHistory.slice(-10).map((week: any) => ({
          gameweek: Number(week.event),
          points: Number(week.points ?? 0),
          points_on_bench: Number(week.points_on_bench ?? 0),
          transfers_made: Number(week.event_transfers ?? 0),
          transfer_cost: Number(week.event_transfers_cost ?? 0),
          overall_rank: week.overall_rank == null ? null : Number(week.overall_rank),
          gameweek_rank: week.rank == null ? null : Number(week.rank)
        }))
      : results)
  };
}

async function saveTransferDecisionRun(userId: string, teamId: number, gameweek: number, suggestions: any[], context: Record<string, unknown>) {
  const db = getDb();
  const manager = await checked<any>(db.from("managers").select("id")
    .eq("owner_user_id", userId).eq("fpl_manager_id", teamId).maybeSingle());
  if (!manager) throw new Error("The selected FPL team is not linked to this account.");
  const managerSeason = await checked<any>(db.from("manager_seasons").select("id,season_id")
    .eq("manager_id", manager.id).order("season_id", { ascending: false }).limit(1).maybeSingle());
  if (!managerSeason) throw new Error("The manager season must be synced before saving transfer decisions.");
  const playerIds = [...new Set(suggestions.flatMap(item => [Number(item.outgoing.id), Number(item.incoming.id)]))];
  const playerRows = playerIds.length
    ? await checked<any[]>(db.from("player_seasons").select("id,fpl_player_id")
        .eq("season_id", managerSeason.season_id).in("fpl_player_id", playerIds))
    : [];
  const playerSeasonIds = new Map(playerRows.map(row => [Number(row.fpl_player_id), row.id]));
  const run = await checked<any>(db.from("decision_runs").insert({
    manager_season_id: managerSeason.id,
    gameweek,
    decision_type: "transfer",
    inputs: { team_id: teamId, ...context },
    summary: suggestions.length
      ? `FPL Cortex generated ${suggestions.length} transfer recommendation(s) for GW${gameweek}.`
      : `FPL Cortex found no qualifying transfer recommendation for GW${gameweek}.`,
    status: "generated"
  }).select("id").single());
  if (suggestions.length) {
    const rows = suggestions.map((item, index) => ({
      decision_run_id: run.id,
      rank_order: index + 1,
      action: item.action ?? "consider_transfer",
      subject_player_season_id: playerSeasonIds.get(Number(item.outgoing.id)) ?? null,
      target_player_season_id: playerSeasonIds.get(Number(item.incoming.id)) ?? null,
      recommendation: item,
      rationale: {
        urgency: item.urgency,
        score_gain: item.score_gain,
        horizon_gameweeks: item.horizon_gameweeks,
        target_fixtures: item.target_fixtures
      },
      confidence: item.urgency === "urgent" ? 0.85 : item.urgency === "wait_for_team_news" ? 0.55 : 0.65,
      accepted: null
    }));
    await checked(db.from("decisions").insert(rows));
  }
  return run.id;
}

async function saveGameweekRecommendationSnapshot(userId: string, teamId: number, gameweek: number, deadlineTime: string | null, lineup: Player[], bench: Player[], captain: Player, viceCaptain: Player | undefined, chipRecommendation: { name: string; reason: string }, formation: string, scoreFor: (player: Player) => number, scoreComponentsFor: (player: Player) => Record<string, number> | null, fixturesForTeam: (teamId: number, throughGameweek?: number) => any[], b: Bootstrap) {
  if (!deadlineTime || new Date(deadlineTime).getTime() <= Date.now()) return null;
  const db = getDb();
  const manager = await checked<any>(db.from("managers").select("id").eq("owner_user_id", userId).eq("fpl_manager_id", teamId).maybeSingle());
  if (!manager) throw new Error("The selected FPL team is not linked to this account.");
  const managerSeason = await checked<any>(db.from("manager_seasons").select("id,season_id").eq("manager_id", manager.id).order("season_id", { ascending: false }).limit(1).maybeSingle());
  if (!managerSeason) throw new Error("The manager season must be synced before saving planner history.");
  const existing = await checked<any>(db.from("decision_runs").select("id").eq("manager_season_id", managerSeason.id).eq("gameweek", gameweek).eq("decision_type", "starting_xi").order("generated_at", { ascending: true }).limit(1).maybeSingle());
  if (existing?.id) return String(existing.id);
  const squad = [...lineup, ...bench];
  const playerRows = await checked<any[]>(db.from("player_seasons").select("id,fpl_player_id").eq("season_id", managerSeason.season_id).in("fpl_player_id", squad.map(player => player.id)));
  const playerSeasonIds = new Map(playerRows.map(row => [Number(row.fpl_player_id), String(row.id)]));
  if (squad.some(player => !playerSeasonIds.has(player.id))) throw new Error("Planner snapshot could not be saved because one or more squad players are missing from synced season data.");
  const run = await checked<any>(db.from("decision_runs").insert({
    manager_season_id: managerSeason.id, gameweek, decision_type: "starting_xi",
    inputs: { team_id: teamId, snapshot_version: 1, deadline_time: deadlineTime, formation, captain_player_id: captain.id, vice_captain_player_id: viceCaptain?.id ?? null, recommended_chip: chipRecommendation.name, recommended_chip_reason: chipRecommendation.reason, score_method: "Relative multi-signal recommendation score; not a points forecast.", captured_before_deadline: true },
    summary: "FPL Cortex saved its pre-deadline GW" + gameweek + " lineup, captain and chip recommendations.", status: "generated"
  }).select("id").single());
  const rows = squad.map((player, index) => {
    const inStartingXi = index < lineup.length;
    const fixtures = fixturesForTeam(player.team, gameweek).filter(fixture => Number(fixture.gameweek) === gameweek);
    return {
      decision_run_id: run.id, rank_order: index + 1, action: inStartingXi ? "start" : "bench",
      subject_player_season_id: playerSeasonIds.get(player.id),
      recommendation: { player: playerCard(player, b), recommendation_score: scoreFor(player), score_components: scoreComponentsFor(player), availability_probability: availabilityProbability(player), target_gameweek_fixtures: fixtures, is_captain: player.id === captain.id, is_vice_captain: player.id === viceCaptain?.id, bench_order: inStartingXi ? null : index - lineup.length + 1 },
      rationale: { recommendation_score: scoreFor(player), score_components: scoreComponentsFor(player), availability_probability: availabilityProbability(player) },
      confidence: availabilityProbability(player), accepted: null
    };
  });
  await checked(db.from("decisions").insert(rows));
  return String(run.id);
}

async function getRecommendationPerformance(userId: string, teamId: number) {
  const db = getDb();
  const manager = await checked<any>(db.from("managers").select("id").eq("owner_user_id", userId).eq("fpl_manager_id", teamId).maybeSingle());
  if (!manager) throw new Error("The selected FPL team is not linked to this account.");
  const managerSeason = await checked<any>(db.from("manager_seasons").select("id").eq("manager_id", manager.id).order("season_id", { ascending: false }).limit(1).maybeSingle());
  if (!managerSeason) throw new Error("No synced manager season is available.");
  const runs = await checked<any[]>(db.from("decision_runs").select("id,gameweek,generated_at,inputs,summary,decisions(id,rank_order,action,recommendation,subject_player_season_id)").eq("manager_season_id", managerSeason.id).eq("decision_type", "starting_xi").order("gameweek", { ascending: true }).limit(38));
  if (!runs.length) return { team_id: teamId, snapshots: [], tracked_gameweeks: 0 };
  const playerSeasonIds = [...new Set(runs.flatMap(run => (run.decisions ?? []).map((decision: any) => decision.subject_player_season_id).filter(Boolean)))];
  const gameweeks = [...new Set(runs.map(run => Number(run.gameweek)))];
  const [stats, results, squadSnapshots, bootstrap] = await Promise.all([
    playerSeasonIds.length ? checked<any[]>(db.from("player_gameweek_stats").select("player_season_id,gameweek,points,minutes").in("player_season_id", playerSeasonIds).in("gameweek", gameweeks)) : Promise.resolve([]),
    checked<any[]>(db.from("gameweek_results").select("gameweek,points,overall_rank").eq("manager_season_id", managerSeason.id).in("gameweek", gameweeks)),
    checked<any[]>(db.from("squad_snapshots").select("gameweek,active_chip,captured_at").eq("manager_season_id", managerSeason.id).in("gameweek", gameweeks).order("captured_at", { ascending: false })),
    base()
  ]);
  const statMap = new Map(stats.map(row => [String(row.player_season_id) + ":" + Number(row.gameweek), row]));
  const resultMap = new Map(results.map(row => [Number(row.gameweek), row]));
  const chipMap = new Map<number, string | null>();
  for (const row of squadSnapshots) if (!chipMap.has(Number(row.gameweek))) chipMap.set(Number(row.gameweek), row.active_chip ?? null);
  const normaliseChip = (value: unknown) => String(value ?? "").toLowerCase().replace(/[ _-]/g, "");
  const snapshots = runs.map(run => {
    const decisions = (run.decisions ?? []).slice().sort((a: any, b: any) => Number(a.rank_order) - Number(b.rank_order));
    const players: Array<{ name: string; player_id: number | null; position: string; element_type: number; action: string; bench_order: number | null; recommendation_score: number | null; is_captain: boolean; is_vice_captain: boolean; actual_points: number | null; actual_minutes: number | null }> = decisions.map((decision: any) => {
      const recommendation = decision.recommendation ?? {};
      const stat = decision.subject_player_season_id ? statMap.get(String(decision.subject_player_season_id) + ":" + Number(run.gameweek)) : null;
      const position = String(recommendation.player?.position ?? "—");
      return { name: recommendation.player?.name ?? "Unknown player", player_id: recommendation.player?.id ?? null, position, element_type: positionMap[position.toLowerCase()] ?? 0, action: decision.action, bench_order: recommendation.bench_order == null ? null : Number(recommendation.bench_order), recommendation_score: recommendation.recommendation_score ?? null, is_captain: Boolean(recommendation.is_captain), is_vice_captain: Boolean(recommendation.is_vice_captain), actual_points: stat ? Number(stat.points ?? 0) : null, actual_minutes: stat ? Number(stat.minutes ?? 0) : null };
    });
    const starting = players.filter(player => player.action === "start");
    const bench = players.filter(player => player.action === "bench").sort((left, right) => Number(left.bench_order ?? 99) - Number(right.bench_order ?? 99));
    const captain = starting.find(player => player.is_captain) ?? null;
    const viceCaptain = starting.find(player => player.is_vice_captain) ?? null;
    const sumIfComplete = (items: typeof players) => items.length && items.every(player => player.actual_points !== null) ? items.reduce((sum, player) => sum + Number(player.actual_points), 0) : null;
    const captainPoints = !captain || captain.actual_points === null ? null : Number(captain.actual_points) * 2;
    const event = bootstrap.events.find((item: any) => Number(item.id) === Number(run.gameweek));
    const finished = Boolean(event?.finished);
    const actualChip = chipMap.get(Number(run.gameweek)) ?? null;
    const recommendedChip = String(run.inputs?.recommended_chip ?? "—");
    const chipAliases: Record<string, string> = { triplecaptain: "3xc", benchboost: "bboost", freehit: "freehit", wildcard: "wildcard" };
    const chipKey = chipAliases[normaliseChip(recommendedChip)] ?? normaliseChip(recommendedChip);
    const actualChipKey = chipAliases[normaliseChip(actualChip)] ?? normaliseChip(actualChip);
    const chipMatch = actualChip && ["3xc", "bboost", "freehit", "wildcard"].includes(chipKey)
      ? chipKey === actualChipKey
      : null;
    const xiPoints = sumIfComplete(starting);
    const benchPoints = sumIfComplete(bench);
    const completePlayers = players.length === 15 && players.every(player => player.actual_points !== null && player.actual_minutes !== null);
    const autoSubs: Array<{ out: string; in: string; reason: string }> = [];
    const effectiveStarters = starting.slice();
    const unusedBench = bench.slice();
    const positionCount = (items: typeof players, type: number) => items.filter(player => player.element_type === type).length;
    const formationLegal = (items: typeof players) => positionCount(items, 2) >= 3 && positionCount(items, 3) >= 2 && positionCount(items, 4) >= 1;
    if (completePlayers) {
      const absentKeeper = effectiveStarters.findIndex(player => player.element_type === 1 && Number(player.actual_minutes) === 0);
      if (absentKeeper >= 0) {
        const keeperIndex = unusedBench.findIndex(player => player.element_type === 1 && Number(player.actual_minutes) > 0);
        if (keeperIndex >= 0) {
          const replacement = unusedBench.splice(keeperIndex, 1)[0];
          const outgoing = effectiveStarters[absentKeeper];
          effectiveStarters[absentKeeper] = replacement;
          autoSubs.push({ out: outgoing.name, in: replacement.name, reason: "Goalkeeper did not play" });
        }
      }
      // FPL processes available outfield substitutes in bench order. For each,
      // use the first absent starter it can replace without breaking formation.
      for (let benchIndex = 0; benchIndex < unusedBench.length; benchIndex += 1) {
        const replacement = unusedBench[benchIndex];
        if (replacement.element_type === 1 || Number(replacement.actual_minutes) === 0) continue;
        const absentIndex = effectiveStarters.findIndex(player => player.element_type !== 1 && Number(player.actual_minutes) === 0
          && (() => {
            const trial = effectiveStarters.slice();
            trial[effectiveStarters.indexOf(player)] = replacement;
            return formationLegal(trial);
          })());
        if (absentIndex < 0) continue;
        const outgoing = effectiveStarters[absentIndex];
        effectiveStarters[absentIndex] = replacement;
        unusedBench.splice(benchIndex, 1);
        benchIndex -= 1;
        autoSubs.push({ out: outgoing.name, in: replacement.name, reason: "Bench order; legal formation preserved" });
      }
    }
    const effectiveBasePoints = completePlayers ? effectiveStarters.reduce((sum, player) => sum + Number(player.actual_points ?? 0), 0) : null;
    const activeCaptain = captain && Number(captain.actual_minutes) > 0 ? captain : viceCaptain && Number(viceCaptain.actual_minutes) > 0 ? viceCaptain : null;
    const captainMultiplier = chipKey === "3xc" ? 3 : 2;
    const captainBonus = effectiveBasePoints === null ? null : activeCaptain ? Number(activeCaptain.actual_points ?? 0) * (captainMultiplier - 1) : 0;
    const benchBoostPoints = chipKey === "bboost" && completePlayers ? bench.reduce((sum, player) => sum + Number(player.actual_points ?? 0), 0) : 0;
    const scoredXiPoints = effectiveBasePoints === null || captainBonus === null ? null : effectiveBasePoints + captainBonus + benchBoostPoints;
    const fullyEvaluated = finished && completePlayers && scoredXiPoints !== null;
    const selectionHitRate = fullyEvaluated && starting.length ? starting.filter(player => player.actual_points !== null && Number(player.actual_points) >= 4).length / starting.length * 100 : null;
    const captainHit = fullyEvaluated && activeCaptain ? Number(activeCaptain.actual_points ?? 0) >= 3 : null;
    return { gameweek: Number(run.gameweek), generated_at: run.generated_at, deadline_time: run.inputs?.deadline_time ?? null, formation: run.inputs?.formation ?? "—", recommended_chip: recommendedChip, recommended_chip_reason: run.inputs?.recommended_chip_reason ?? "", actual_chip: actualChip, chip_match: chipMatch, starting_xi_points: scoredXiPoints, raw_starting_xi_points: xiPoints, bench_points: benchPoints, captain_name: activeCaptain?.name ?? captain?.name ?? null, captain_points: activeCaptain ? Number(activeCaptain.actual_points ?? 0) * captainMultiplier : null, official_team_points: resultMap.get(Number(run.gameweek))?.points ?? null, selection_hit_rate: selectionHitRate, captain_hit: captainHit, auto_substitutions: autoSubs, bench_boost_applied: chipKey === "bboost", triple_captain_applied: chipKey === "3xc", finished, evaluated: fullyEvaluated, status: fullyEvaluated ? "Evaluated" : finished ? "Awaiting complete player statistics" : "Pending", starting_xi: starting, bench };
  });
  const evaluatedSnapshots = snapshots.filter((snapshot: any) => snapshot.evaluated);
  const accuracy = {
    evaluated_gameweeks: evaluatedSnapshots.length,
    starting_player_hit_rate: evaluatedSnapshots.length
      ? evaluatedSnapshots.reduce((sum: number, snapshot: any) => sum + Number(snapshot.selection_hit_rate ?? 0), 0) / evaluatedSnapshots.length
      : null,
    captain_hit_rate: evaluatedSnapshots.length
      ? evaluatedSnapshots.filter((snapshot: any) => snapshot.captain_hit === true).length / evaluatedSnapshots.length * 100
      : null
  };
  const transferRuns = await checked<any[]>(db.from("decision_runs")
    .select("id,gameweek,generated_at,summary,decisions(id,rank_order,action,recommendation,subject_player_season_id,target_player_season_id)")
    .eq("manager_season_id", managerSeason.id).eq("decision_type", "transfer")
    .order("generated_at", { ascending: false }).limit(100));
  const selectedTransferRuns = bootstrap.events
    .filter((event: any) => event.finished && event.deadline_time)
    .map((event: any) => {
      const gameweek = Number(event.id);
      const deadline = new Date(event.deadline_time).getTime();
      const candidates = transferRuns.filter(run => Number(run.gameweek) === gameweek
        && new Date(run.generated_at).getTime() < deadline
        && Array.isArray(run.decisions) && run.decisions.length > 0);
      const selectedRun = candidates.sort((left, right) => new Date(right.generated_at).getTime() - new Date(left.generated_at).getTime())[0];
      return selectedRun ? { gameweek, run: selectedRun } : null;
    })
    .filter((entry: any): entry is { gameweek: number; run: any } => entry !== null);
  const transferReviewGameweeks = selectedTransferRuns.map(entry => entry.gameweek);
  const transferReviewPlayerIds = [...new Set(selectedTransferRuns.flatMap(entry => entry.run.decisions
    .flatMap((decision: any) => [decision.subject_player_season_id, decision.target_player_season_id].filter(Boolean))))];
  const [transferStats, actualTransfers] = transferReviewGameweeks.length
    ? await Promise.all([
      transferReviewPlayerIds.length
        ? checked<any[]>(db.from("player_gameweek_stats").select("player_season_id,gameweek,points,minutes")
          .in("player_season_id", transferReviewPlayerIds).in("gameweek", transferReviewGameweeks))
        : Promise.resolve([]),
      checked<any[]>(db.from("manager_transfers").select("gameweek,player_out_season_id,player_in_season_id")
        .eq("manager_season_id", managerSeason.id).in("gameweek", transferReviewGameweeks))
    ])
    : [[], []];
  const transferStatMap = new Map(transferStats.map(row => [
    String(row.player_season_id) + ":" + Number(row.gameweek),
    row
  ]));
  const actualTransferKeys = new Set(actualTransfers.map(row =>
    Number(row.gameweek) + ":" + String(row.player_out_season_id) + ":" + String(row.player_in_season_id)
  ));
  const historicalTransferReviews = selectedTransferRuns.map(({ gameweek, run }) => {
    const selectedDecisions = run.decisions.slice().sort((left: any, right: any) => Number(left.rank_order) - Number(right.rank_order));
    const recommendations = selectedDecisions.map((decision: any) => {
      const payload = decision.recommendation ?? {};
      const incomingStat = decision.target_player_season_id
        ? transferStatMap.get(String(decision.target_player_season_id) + ":" + gameweek)
        : null;
      const outgoingStat = decision.subject_player_season_id
        ? transferStatMap.get(String(decision.subject_player_season_id) + ":" + gameweek)
        : null;
      return {
        rank: Number(decision.rank_order), incoming_name: payload.incoming?.name ?? "—", outgoing_name: payload.outgoing?.name ?? "—",
        incoming_points: incomingStat ? Number(incomingStat.points ?? 0) : null, outgoing_points: outgoingStat ? Number(outgoingStat.points ?? 0) : null,
        incoming_minutes: incomingStat ? Number(incomingStat.minutes ?? 0) : null, outgoing_minutes: outgoingStat ? Number(outgoingStat.minutes ?? 0) : null,
        points_difference: incomingStat && outgoingStat ? Number(incomingStat.points ?? 0) - Number(outgoingStat.points ?? 0) : null,
        actually_made: actualTransferKeys.has(gameweek + ":" + String(decision.subject_player_season_id) + ":" + String(decision.target_player_season_id))
      };
    });
    return {
      gameweek,
      generated_at: run.generated_at,
      summary: run.summary,
      recommendations,
      evaluated: recommendations.length > 0 && recommendations.every((item: any) =>
        item.incoming_points !== null && item.outgoing_points !== null)
    };
  });
  return { team_id: teamId, snapshots, tracked_gameweeks: snapshots.length, accuracy, historical_transfer_reviews: historicalTransferReviews };
}

async function getTransferDecisionHistory(userId: string, teamId: number, limit = 50) {
  const db = getDb();
  const manager = await checked<any>(db.from("managers").select("id")
    .eq("owner_user_id", userId).eq("fpl_manager_id", teamId).maybeSingle());
  if (!manager) throw new Error("The selected FPL team is not linked to this account.");
  const managerSeason = await checked<any>(db.from("manager_seasons").select("id,season_id")
    .eq("manager_id", manager.id).order("season_id", { ascending: false }).limit(1).maybeSingle());
  if (!managerSeason) throw new Error("No synced manager season is available.");
  const [runs, transfers, fplHistory] = await Promise.all([
    checked<any[]>(db.from("decision_runs")
      .select("id,gameweek,generated_at,summary,status,inputs,decisions(id,rank_order,action,recommendation,rationale,confidence,expected_points,accepted,actualised_at,created_at)")
      .eq("manager_season_id", managerSeason.id).eq("decision_type", "transfer")
      .order("generated_at", { ascending: false }).limit(Math.max(1, Math.min(limit, 100)))),
    checked<any[]>(db.from("manager_transfers")
      .select("id,gameweek,player_out_season_id,player_in_season_id,selling_price_tenths,purchase_price_tenths,transfer_time")
      .eq("manager_season_id", managerSeason.id).order("transfer_time", { ascending: false }).limit(100)),
    get<any>(`entry/${teamId}/history/`).catch(() => null)
  ]);
  const chipByGameweek = new Map<number, string>();
  const apiChipNames: Record<string, string> = {
    wildcard: "wildcard",
    free_hit: "freehit",
    freehit: "freehit",
    bench_boost: "bboost",
    benchboost: "bboost",
    bboost: "bboost",
    triple_captain: "3xc",
    triplecaptain: "3xc",
    "3xc": "3xc"
  };
  for (const chip of Array.isArray(fplHistory?.chips) ? fplHistory.chips : []) {
    const event = Number(chip.event ?? chip.gameweek);
    const rawName = String(chip.name ?? chip.chip ?? "").toLowerCase().replace(/[ -]/g, "_");
    const name = apiChipNames[rawName] ?? rawName;
    if (Number.isInteger(event) && name) chipByGameweek.set(event, name);
  }
  const playerSeasonIds = [...new Set(transfers.flatMap(row => [row.player_out_season_id, row.player_in_season_id]).filter(Boolean))];
  const players: any[] = [];
  // Keep each PostgREST filter short; large UUID .in() lists can exceed
  // the request-header limit enforced by the Supabase proxy.
  for (let offset = 0; offset < playerSeasonIds.length; offset += 50) {
    const batch = playerSeasonIds.slice(offset, offset + 50);
    players.push(...await checked<any[]>(db.from("player_seasons")
      .select("id,fpl_player_id").in("id", batch)));
  }
  const playerMap = new Map(players.map(row => [row.id, row.fpl_player_id]));
  const b = await base();
  const name = (id: number | undefined) => { const found = id ? b.elements.find(player => player.id === id) : undefined; return found ? playerCard(found, b) : null; };
  const actualTransfers = transfers.map(row => ({
    gameweek: row.gameweek,
    chip: chipByGameweek.get(Number(row.gameweek)) ?? null,
    transfer_time: row.transfer_time,
    outgoing: name(playerMap.get(row.player_out_season_id)),
    incoming: name(playerMap.get(row.player_in_season_id)),
    selling_price_m: row.selling_price_tenths == null ? null : row.selling_price_tenths / 10,
    purchase_price_m: row.purchase_price_tenths == null ? null : row.purchase_price_tenths / 10
  }));
  return { team_id: teamId, runs, actual_transfers: actualTransfers };
}

async function updateTransferDecision(userId: string, teamId: number, decisionId: string, status: string) {
  if (!["kept", "rejected", "deferred", "made"].includes(status)) throw new Error("status must be kept, rejected, deferred or made.");
  const db = getDb();
  const manager = await checked<any>(db.from("managers").select("id")
    .eq("owner_user_id", userId).eq("fpl_manager_id", teamId).maybeSingle());
  if (!manager) throw new Error("The selected FPL team is not linked to this account.");
  const managerSeason = await checked<any>(db.from("manager_seasons").select("id")
    .eq("manager_id", manager.id).order("season_id", { ascending: false }).limit(1).maybeSingle());
  if (!managerSeason) throw new Error("No synced manager season is available.");
  const decision = await checked<any>(db.from("decisions").select("id,decision_run_id,rationale")
    .eq("id", decisionId).maybeSingle());
  if (!decision) throw new Error("Transfer decision was not found.");
  const run = await checked<any>(db.from("decision_runs").select("id,manager_season_id")
    .eq("id", decision.decision_run_id).maybeSingle());
  if (!run || run.manager_season_id !== managerSeason.id) throw new Error("This decision does not belong to the selected FPL team.");
  const rationale = { ...(decision.rationale ?? {}), manager_status: status, manager_status_updated_at: new Date().toISOString() };
  await checked(db.from("decisions").update({
    accepted: status === "kept" || status === "made",
    actualised_at: status === "made" ? new Date().toISOString() : null,
    rationale
  }).eq("id", decisionId));
  return { decision_id: decisionId, status, updated: true };
}

async function execute(name:string,a:any,userId?:string) {
  if (name === "get_my_team") {
    if (!userId) throw new Error("Authenticated account identity is unavailable.");
    return getMyTeam(userId, a.team_id);
  }
  if (name === "get_transfer_decision_history" || name === "update_transfer_decision" || name === "get_recommendation_performance") {
    if (!userId) throw new Error("Sign in to access transfer decision history.");
    if (!a.team_id) throw new Error("team_id is required.");
    if (name === "get_recommendation_performance") return getRecommendationPerformance(userId, a.team_id);
    return name === "get_transfer_decision_history"
      ? getTransferDecisionHistory(userId, a.team_id, a.limit)
      : updateTransferDecision(userId, a.team_id, String(a.decision_id ?? ""), String(a.status ?? ""));
  }
  const b=await base();
  const all=b.elements;
  const fixtures=()=>get<any[]>("fixtures/");
  const find=(id:number)=>{const p=all.find(x=>x.id===id);if(!p)throw new Error(`Unknown player ID ${id}`);return p;};
  const managerSquad = async (): Promise<{ event: number; squadGameweek: number; result: any; players: Player[] }> => {
    if (!a.team_id) throw new Error("team_id is required (public FPL Team ID).");
    const event = a.gameweek ?? nextGameweek(b);
    if (!event) throw new Error("No current or upcoming gameweek is available.");
    let { squadGameweek, result } = await loadPicksWithFallback(
      event,
      b.events.map(({ id, finished }) => ({ id, finished })),
      gameweek => entryPicks(a.team_id, gameweek)
    );
    try {
      const transfers = await get<any[]>(`entry/${a.team_id}/transfers/`);
      if (squadGameweek < event) {
        const updatedPicks = applyTransfersToPicks(result.picks, transfers, squadGameweek, event);
        if (updatedPicks.length === result.picks.length) {
          result = { ...result, picks: updatedPicks };
          if (transfers.some(transfer => Number(transfer.event) > squadGameweek && Number(transfer.event) <= event)) {
            squadGameweek = event;
          }
        }
      }
      // Public transfer history reveals acquisition cost for players bought during this season.
      // It cannot reveal original-squad purchase prices; those remain unknown unless FPL exposes them.
      const latestAcquisition = new Map<number, any>();
      for (const transfer of transfers.slice().sort((left, right) =>
        Number(left.event) - Number(right.event) || String(left.time ?? "").localeCompare(String(right.time ?? "")))) {
        if (Number(transfer.event) <= event) latestAcquisition.set(Number(transfer.element_in), transfer);
      }
      result = {
        ...result,
        picks: result.picks.map((pick: any) => {
          const acquisition = latestAcquisition.get(Number(pick.element));
          const purchasePrice = pick.purchase_price ?? acquisition?.element_in_cost ?? null;
          const outgoing = find(pick.element);
          return {
            ...pick,
            purchase_price: purchasePrice,
            selling_price: pick.selling_price ?? (purchasePrice !== null
              ? sellingPriceTenths(Number(purchasePrice), outgoing.now_cost)
              : null)
          };
        })
      };
    } catch {
      // Keep the available squad data; unknown prices are deliberately not guessed.
    }
    const players = result.picks.map((pick: any) => find(pick.element));
    return { event, squadGameweek, result, players };
  };
  switch(name) {
    case "list_players": {
      const query = normalizeSearch(String(a.query ?? "").trim());
      const pageSize = a.page_size ?? 50;
      const requestedPage = a.page ?? 1;
      const filtered = all.filter(player => {
        const team = b.teams.find(candidate => candidate.id === player.team);
        const availability = availabilityProbability(player);
        const matchesQuery = !query
          || normalizeSearch(`${player.web_name} ${player.first_name} ${player.second_name} ${team?.name ?? ""} ${team?.short_name ?? ""}`).includes(query);
        const matchesPosition = !a.position || player.element_type === positionMap[a.position];
        const matchesTeam = !a.team_id || player.team === a.team_id;
        const matchesAvailability = !a.availability_filter
          || a.availability_filter === "all"
          || (a.availability_filter === "available" && availability >= 0.75)
          || (a.availability_filter === "doubtful" && availability > 0 && availability < 0.75)
          || (a.availability_filter === "unavailable" && availability === 0);
        const hasSetPieceOrder = Boolean(
          player.penalties_order
          || player.corners_and_indirect_freekicks_order
          || player.direct_freekicks_order
        );
        return matchesQuery && matchesPosition && matchesTeam && matchesAvailability
          && (!a.set_piece_only || hasSetPieceOrder);
      });
      const sortBy = a.sort_by ?? "points";
      const sorters: Record<string, (left: Player, right: Player) => number> = {
        points: (left, right) => right.total_points - left.total_points,
        form: (left, right) => num(right.form) - num(left.form),
        price: (left, right) => right.now_cost - left.now_cost,
        ownership: (left, right) => num(right.selected_by_percent) - num(left.selected_by_percent),
        minutes: (left, right) => right.minutes - left.minutes,
        bonus: (left, right) => right.bonus - left.bonus,
        name: (left, right) => left.web_name.localeCompare(right.web_name),
        team: (left, right) => (b.teams.find(team => team.id === left.team)?.name ?? "").localeCompare(b.teams.find(team => team.id === right.team)?.name ?? ""),
        position: (left, right) => left.element_type - right.element_type
      };
      const direction = a.sort_direction === "asc" ? -1 : 1;
      filtered.sort((left, right) => direction * (sorters[sortBy](left, right) || left.id - right.id));
      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const page = Math.min(requestedPage, totalPages);
      const pagePlayers = filtered.slice((page - 1) * pageSize, page * pageSize);
      const defconPoints = new Map<number, number>();
      if (pagePlayers.length) {
        const db = getDb();
        const season = await checked<any>(db.from("seasons").select("id").eq("is_current", true).limit(1).maybeSingle());
        if (season?.id) {
          const playerSeasons = await checked<any[]>(db.from("player_seasons")
            .select("id,fpl_player_id,element_type")
            .eq("season_id", season.id)
            .in("fpl_player_id", pagePlayers.map(player => player.id)));
          const playerSeasonById = new Map(playerSeasons.map(row => [
            String(row.id),
            { fplPlayerId: Number(row.fpl_player_id), position: Number(row.element_type) }
          ]));
          for (const playerSeason of playerSeasons) defconPoints.set(Number(playerSeason.fpl_player_id), 0);
          if (playerSeasons.length) {
            const stats = await checked<any[]>(db.from("player_gameweek_stats")
              .select("player_season_id,minutes,source_payload")
              .in("player_season_id", playerSeasons.map(row => row.id)));
            for (const row of stats) {
              const playerSeason = playerSeasonById.get(String(row.player_season_id));
              if (!playerSeason || (playerSeason.position !== 2 && playerSeason.position !== 3) || Number(row.minutes) <= 0) continue;
              const payload = row.source_payload ?? {};
              const contributions = num(payload.clearances_blocks_interceptions)
                + num(payload.recoveries)
                + num(payload.tackles);
              const threshold = playerSeason.position === 2 ? 10 : 12;
              if (contributions >= threshold) {
                defconPoints.set(playerSeason.fplPlayerId, (defconPoints.get(playerSeason.fplPlayerId) ?? 0) + 2);
              }
            }
          }
        }
      }
      const players = pagePlayers.map(player => ({
        ...playerCard(player, b),
        player_id: player.id,
        team_id: player.team,
        position_id: player.element_type,
        expected_goal_involvements: num(player.expected_goal_involvements),
        expected_goals: num(player.expected_goals),
        expected_assists: num(player.expected_assists),
        selected_by_percent: num(player.selected_by_percent),
        chance_of_playing_next_round: player.chance_of_playing_next_round,
        availability_probability: availabilityProbability(player),
        penalties_order: player.penalties_order,
        corners_and_indirect_freekicks_order: player.corners_and_indirect_freekicks_order,
        direct_freekicks_order: player.direct_freekicks_order,
        defcon_points: player.element_type === 1 || player.element_type === 4
          ? 0
          : defconPoints.get(player.id) ?? null
      }));
      return {
        players,
        teams: b.teams.map(team => ({ id: team.id, name: team.name, short_name: team.short_name })),
        page,
        page_size: pageSize,
        total,
        total_pages: totalPages
      };
    }
    case "get_player_fit": {
      if (!a.player_id || !a.team_id) throw new Error("Supply both team_id and player_id.");
      const target = find(a.player_id);
      const squad = await managerSquad();
      const summary = await get<any>("element-summary/" + target.id + "/");
      const peers = all.filter(candidate => candidate.element_type === target.element_type);
      const metrics = [
        ["points_per_game",1,false],["total_points",0.8,false],["form",1,false],["minutes",0.8,false],["starts",0.7,false],
        ["goals_scored",0.8,false],["assists",0.7,false],["expected_goals",0.8,false],["expected_assists",0.7,false],
        ["expected_goal_involvements",0.9,false],["clean_sheets",0.6,false],["bonus",0.6,false],["bps",0.5,false],
        ["ict_index",0.5,false],["influence",0.4,false],["creativity",0.4,false],["threat",0.5,false],
        ["expected_goals_conceded",0.35,true],["saves",0.35,false],["tackles",0.35,false],["recoveries",0.35,false],
        ["clearances_blocks_interceptions",0.35,false],["yellow_cards",0.25,true],["red_cards",0.3,true],["availability",1,false]
      ] as const;
      const value = (p:any,key:string) => key === "availability" ? availabilityProbability(p)*100 : num(p[key]);
      const pct = (p:any,key:string,inverse:boolean) => {
        const values = peers.map(peer=>value(peer,key)).filter(Number.isFinite);
        const v=value(p,key); const rank=(values.filter(x=>x<v).length+values.filter(x=>x===v).length*0.5)/Math.max(1,values.length)*100;
        return inverse ? 100-rank : rank;
      };
      const score = (p:any) => { const weight=metrics.reduce((sum,m)=>sum+m[1],0); return metrics.reduce((sum,m)=>sum+pct(p,m[0],m[2])*m[1],0)/weight/10; };
      const owned = squad.players.some(p=>p.id===target.id);
      const samePositionSquad=squad.players.filter(p=>p.element_type===target.element_type);
      const requestedCompareId=Number(a.compare_to_player_id);
      const requestedId=Number.isSafeInteger(requestedCompareId)&&requestedCompareId>0?requestedCompareId:undefined;
      const {weakest,selected:incumbent}=selectSquadComparison(samePositionSquad,requestedId,score);
      const clubLimitReached = !owned
        && squad.players.filter((player: Player) => player.team === target.team).length
          - (incumbent?.team === target.team ? 1 : 0) >= 3;
      const history=(summary.history ?? []); const recent=history.slice(-5); const previous=history.slice(-10,-5);
      // Count appearances that reached the official defensive-contribution threshold:
      // defenders: 10 contributions; midfielders: 12 contributions.
      // Each match is calculated from clearances/blocks/interceptions + recoveries + tackles.
      const defconThreshold=target.element_type===2?10:target.element_type===3?12:null;
      let defconMatches=0;
      if(defconThreshold!==null){
        const playedRounds=history.filter((row:any)=>num(row.minutes)>0&&Number.isSafeInteger(Number(row.round)))
          .map((row:any)=>Number(row.round));
        if(playedRounds.length){
          const appearances=await Promise.all(playedRounds.map(async(round:number)=>{
            const live=await get<any>(`event/${round}/live/`);
            const stats=live.elements?.find((item:any)=>Number(item.id)===target.id)?.stats??{};
            const contributions=num(stats.clearances_blocks_interceptions)+num(stats.recoveries)+num(stats.tackles);
            return contributions>=defconThreshold;
          }));
          defconMatches=appearances.filter(Boolean).length;
        }
      }
      const setPieces=setPieceRating(target);
      const recentMinutes=recent.reduce((sum:number,row:any)=>sum+num(row.minutes),0);
      const previousMinutes=previous.reduce((sum:number,row:any)=>sum+num(row.minutes),0);
      const returned=target.status==="a" && previousMinutes<=90 && recentMinutes>=90 && recentMinutes>previousMinutes;
      const similarity=(p:any) => { const weight=metrics.reduce((sum,m)=>sum+m[1],0); const distance=metrics.reduce((sum,m)=>sum+Math.abs(pct(target,m[0],m[2])-pct(p,m[0],m[2]))*m[1],0)/weight; return Math.max(0,Math.round(100-distance)); };
      const similar=peers.filter(p=>p.id!==target.id).map(p=>({player:playerCard(p,b),similarity:similarity(p)})).sort((x,y)=>y.similarity-x.similarity).slice(0,5);
      const currentScore: number | null = incumbent ? score(incumbent) : null; const targetScore=score(target);
      const scoreDifference = currentScore === null ? null : targetScore - currentScore;
      const verdict = owned ? "already_owned" : clubLimitReached ? "club_limit_reached" : !incumbent ? "no_position_benchmark" : scoreDifference !== null && scoreDifference >= 0.5 ? "stronger_option" : scoreDifference !== null && scoreDifference >= 0.15 ? "marginal_upgrade" : scoreDifference !== null && scoreDifference > -0.15 ? "similar_level" : "not_an_upgrade";
      return { player:playerCard(target,b), rating:owned?null:Math.round(targetScore*10)/10, rating_out_of:10, already_in_squad:owned,
        comparison:{position:pos(target.element_type),club_limit_reached:clubLimitReached,club_players_owned:squad.players.filter((player: Player)=>player.team===target.team).length,peer_pool_size:peers.length,squad_position_count:samePositionSquad.length,weakest_current_player:weakest?playerCard(weakest,b):null,weakest_current_player_score:weakest?Math.round(score(weakest)*10)/10:null,compared_player:incumbent?playerCard(incumbent,b):null,compared_player_score:currentScore===null?null:Math.round(currentScore*10)/10,selected_player_id:incumbent?.id??null,score_difference:scoreDifference===null?null:Math.round(scoreDifference*100)/100,verdict},
        metric_breakdown:metrics.map(m=>({metric:m[0],percentile:Math.round(pct(target,m[0],m[2])),weight:m[1]})),similar_players:similar,
        injury_return_signal:{returned_from_injury:returned,recent_minutes:recentMinutes,previous_five_minutes:previousMinutes,availability_probability:availabilityProbability(target)},defcon_matches:defconMatches,defcon_threshold:defconThreshold,defcon_points:defconMatches*2,set_piece_score:setPieces.score,set_piece_roles:setPieces.roles,
        gameweek:squad.event,squad_gameweek:squad.squadGameweek,methodology:"Weighted same-position percentile composite using 25 official FPL season, underlying, defensive, discipline and availability indicators. This is a relative scouting score, not a points forecast." };
    }
    case "get_player_analysis": {
      if(!a.player_id) throw new Error("player_id is required");
      const {p}=await player(a.player_id);
      const summary=await get<any>(`element-summary/${p.id}/`);
      return {player:playerCard(p,b), recent_history:summary.history?.slice(-5) ?? [], upcoming_fixtures:summary.fixtures ?? []};
    }
    case "compare_players": {
      if(!a.player_ids || a.player_ids.length<2) throw new Error("Supply at least two player_ids.");
      return {players:a.player_ids.map((id:number)=>playerCard(find(id),b)).sort((x:any,y:any)=>y.points_per_game-x.points_per_game),comparison_note:"Sorted by season points per game; this is descriptive, not a projection."};
    }
    case "get_player_form": {
      if(!a.player_id) throw new Error("player_id is required");
      const s=await get<any>(`element-summary/${a.player_id}/`);
      return {
        player:playerCard(find(a.player_id),b),
        recent_history:(s.history?.slice(-(a.gameweeks ?? 5)) ?? []).map((match:any)=>({
          ...match,
          opponent:b.teams.find(team=>team.id===match.opponent_team)?.name ?? "Unknown"
        }))
      };
    }
    case "get_opponent_history": {
      if (!a.player_id || !a.team_id) throw new Error("player_id and opponent team_id are required.");
      const summary = await get<any>(`element-summary/${a.player_id}/`);
      const history = (summary.history ?? []).filter((match: any) => match.opponent_team === a.team_id);
      return {
        player: playerCard(find(a.player_id), b),
        opponent: b.teams.find(team => team.id === a.team_id) ?? null,
        matches: history.slice(-(a.gameweeks ?? 10)),
        sample_size: history.length,
        caveat: "Historical results are descriptive and do not predict the next match."
      };
    }
    case "get_injury_report": {
      const db = getDb();
      const season = await checked<any>(db.from("seasons").select("id").eq("is_current", true).limit(1).maybeSingle());
      const monitorKey = season ? "injury_monitor:" + season.id : null;
      const monitor = monitorKey ? await checked<any>(
        db.from("system_state").select("value,updated_at").eq("key", monitorKey).maybeSingle()
      ) : null;
      const previousPlayers = monitor?.value?.players ?? {};
      const now = new Date().toISOString();
      const currentPlayers: Record<string, any> = {};
      const recentChanges = Array.isArray(monitor?.value?.recent_changes) ? monitor.value.recent_changes : [];
      for (const p of all) {
        const team = b.teams.find(candidate => Number(candidate.id) === Number(p.team));
        const current = {
          name: String(p.web_name ?? "Unknown"),
          team: String(team?.name ?? "Unknown"),
          status: String(p.status ?? "a"),
          chance: p.chance_of_playing_next_round ?? null,
          news: String(p.news ?? "")
        };
        currentPlayers[String(p.id)] = current;
        const previous = previousPlayers[String(p.id)];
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
        recentChanges.unshift({
          player_id: Number(p.id), name: current.name, team: current.team,
          previous_status: previous.status, status: current.status,
          previous_chance: previous.chance, chance: current.chance,
          change_type: unavailable ? "availability_declined" : improved ? "availability_improved" : "news_or_status_update",
          severity: unavailable ? "urgent" : improved ? "improved" : "update",
          summary: details.join("; "), news: current.news, changed_at: now
        });
      }
      if (monitorKey) {
        await checked(db.from("system_state").upsert({
          key: monitorKey,
          value: {
            players: currentPlayers,
            recent_changes: recentChanges.slice(0, 100),
            checked_at: now,
            baseline_created_at: monitor?.value?.baseline_created_at ?? now
          },
          updated_at: now
        }, { onConflict: "key" }));
      }
      const ps = a.player_id
        ? [find(a.player_id)]
        : all.filter(p => p.team > 0 && b.teams.some(team => team.id === p.team))
          .filter(p => !a.team_id || p.team === a.team_id)
          .filter(p => p.status !== "a" || Boolean(String(p.news ?? "").trim()));
      const journalistNews = await fetchJournalistNews(8, all.map(player => player.web_name));
      return {
        players: ps.map(p => ({
          player_id: p.id, name: p.web_name, team: b.teams.find(t => t.id === p.team)?.name,
          status: p.status, chance_of_playing_next_round: p.chance_of_playing_next_round, news: p.news
        })),
        recent_changes: recentChanges.slice(0, 100),
        journalist_news: journalistNews,
        monitor_checked_at: now,
        caveat: "Player availability is from the official FPL feed. Journalist posts are fetched only from the allowlisted @JacobsBen X account; reports are not automatically confirmed facts."
      };
    }
    case "get_set_piece_takers": {
      const ps=all.filter(p=>(!a.team_id||p.team===a.team_id)&&(p.penalties_order||p.corners_and_indirect_freekicks_order||p.direct_freekicks_order));
      return {players:ps.map(p=>({player_id:p.id,name:p.web_name,team:b.teams.find(t=>t.id===p.team)?.name,penalties_order:p.penalties_order,corners_and_indirect_freekicks_order:p.corners_and_indirect_freekicks_order,direct_freekicks_order:p.direct_freekicks_order})),note:"Ordering fields are official FPL feed indicators, not a guarantee the player takes the next set piece."};
    }
    case "get_tactical_roles": {
      const players = all.filter(p => !a.team_id || p.team === a.team_id)
        .sort((left, right) => num(right.expected_goal_involvements) - num(left.expected_goal_involvements))
        .slice(0, a.limit ?? 15);
      return {
        players: players.map(p => ({
          player: playerCard(p, b),
          starts: p.starts,
          expected_goal_involvements: num(p.expected_goal_involvements),
          xgi_per_start: p.starts > 0 ? num(p.expected_goal_involvements) / p.starts : null,
          creativity: num(p.creativity),
          threat: num(p.threat),
          defensive_actions: p.tackles + p.recoveries + p.clearances_blocks_interceptions
        })),
        evidence_limit: "The official FPL feed does not identify formation, position on the pitch or tactical role. These are statistical indicators only."
      };
    }
    case "get_disciplinary_risk": {
      const ps=a.player_id?[find(a.player_id)]:all.filter(p=>(!a.team_id||p.team===a.team_id)&&(p.yellow_cards||p.red_cards));
      return {players:ps.map(p=>({name:p.web_name,yellow_cards:p.yellow_cards,red_cards:p.red_cards,status:p.status,news:p.news}))};
    }
    case "get_price_predictions": {
      const candidates = a.player_id ? [find(a.player_id)] : all
        .filter(p => !a.team_id || p.team === a.team_id)
        .sort((left, right) =>
          Math.abs((right.transfers_in_event ?? 0) - (right.transfers_out_event ?? 0))
          - Math.abs((left.transfers_in_event ?? 0) - (left.transfers_out_event ?? 0)))
        .slice(0, a.limit ?? 15);
      return {
        players: candidates.map(p => {
          const transfersIn = p.transfers_in_event ?? 0;
          const transfersOut = p.transfers_out_event ?? 0;
          const netTransfers = transfersIn - transfersOut;
          return {
            player: playerCard(p, b),
            current_event_transfers_in: transfersIn,
            current_event_transfers_out: transfersOut,
            current_event_net_transfers: netTransfers,
            current_event_price_change_tenths: p.cost_change_event ?? null,
            season_price_change_tenths: p.cost_change_start ?? null,
            transfer_pressure: netTransfers > 0 ? "upward" : netTransfers < 0 ? "downward" : "balanced",
            predicted_price_change_tenths: null,
            confidence: "Not modelled"
          };
        }),
        caveat: "Transfer volume is a directional signal only. The official feed does not expose the price-change threshold, so no price-change forecast is claimed."
      };
    }
    case "get_team_analysis": {
      if(!a.team_id) throw new Error("team_id is required");
      const ps=all.filter(p=>p.team===a.team_id);
      return {team:b.teams.find(t=>t.id===a.team_id),squad_summary:{goals:ps.reduce((s,p)=>s+p.goals_scored,0),assists:ps.reduce((s,p)=>s+p.assists,0),clean_sheets:ps.reduce((s,p)=>s+p.clean_sheets,0),xG:ps.reduce((s,p)=>s+num(p.expected_goals),0),xA:ps.reduce((s,p)=>s+num(p.expected_assists),0)},top_players:ps.sort((x,y)=>y.total_points-x.total_points).slice(0,8).map(p=>playerCard(p,b))};
    }
    case "get_fixture_analysis":
    case "get_fixture_runs":
    case "get_blank_double_gameweeks": {
      const fs = await fixtures();
      if (name === "get_blank_double_gameweeks") {
        const counts = new Map<number, number>();
        for (const fixture of fs) {
          if (fixture.event) counts.set(fixture.event, (counts.get(fixture.event) ?? 0) + 1);
        }
        const teams = b.teams.map(team => ({
          team: team.name,
          by_gameweek: fs.filter(f => f.team_h === team.id || f.team_a === team.id)
            .reduce((matches: Record<number, unknown[]>, fixture) => {
              if (fixture.event) {
                (matches[fixture.event] ??= []).push({
                  opponent: b.teams.find(other => other.id === (fixture.team_h === team.id ? fixture.team_a : fixture.team_h))?.name,
                  home: fixture.team_h === team.id
                });
              }
              return matches;
            }, {})
        }));
        return {
          gameweeks: Array.from(counts.entries()).sort((left, right) => left[0] - right[0])
            .map(([gameweek, fixture_count]) => ({ gameweek, fixture_count })),
          teams,
          interpretation: "A team's missing fixture in a gameweek with other scheduled matches indicates a likely blank; multiple fixtures indicate a double."
        };
      }
      const ids = a.team_ids ?? (a.team_id ? [a.team_id] : []);
      if (!ids.length) throw new Error("Supply team_id or team_ids.");
      const start = nextGameweek(b) ?? 1;
      const limit = name === "get_fixture_runs" ? 6 : 3;
      return {
        teams: ids.map((id: number) => ({
          team: b.teams.find(team => team.id === id),
          fixtures: fs.filter(fixture => (fixture.team_h === id || fixture.team_a === id)
            && fixture.event !== null && fixture.event >= start)
            .slice(0, limit)
            .map(fixture => ({
              ...fixture,
              opponent: b.teams.find(team => team.id === (fixture.team_h === id ? fixture.team_a : fixture.team_h))?.name,
              home: fixture.team_h === id
            }))
        }))
      };
    }
    case "analyse_transfer": {
      if (!a.transfer_out_id || !a.transfer_in_id) {
        throw new Error("transfer_out_id and transfer_in_id are required.");
      }
      const outgoing = find(a.transfer_out_id);
      const incoming = find(a.transfer_in_id);
      if (outgoing.element_type !== incoming.element_type) {
        throw new Error("A transfer must replace a player with another player in the same FPL position.");
      }
      const horizon = a.gameweeks ?? 5;
      const outgoingScore = selectionScore(outgoing);
      const incomingScore = selectionScore(incoming);
      const priceDeltaTenths = incoming.now_cost - outgoing.now_cost;
      return {
        outgoing: playerCard(outgoing, b),
        incoming: playerCard(incoming, b),
        horizon_gameweeks: horizon,
        season_performance_delta_per_gameweek: num(incoming.points_per_game) - num(outgoing.points_per_game),
        availability_adjusted_delta_per_gameweek: incomingScore - outgoingScore,
        illustrative_points_delta_over_horizon: (incomingScore - outgoingScore) * horizon,
        price_delta_m: priceDeltaTenths / 10,
        approximate_budget_m: a.bank_m === undefined ? null : a.bank_m + outgoing.now_cost / 10,
        affordable_at_current_prices: a.bank_m === undefined ? null : priceDeltaTenths <= a.bank_m * 10,
        upcoming_fixtures: {
          outgoing: await upcomingFixtures(outgoing.team, horizon),
          incoming: await upcomingFixtures(incoming.team, horizon)
        },
        method: "Season points per game adjusted for minutes coverage and FPL availability, held constant across the selected horizon.",
        caveat: "This is a transparent comparison, not a calibrated forecast. It does not model future opponent strength, role changes or price movement."
      };
    }
    case "get_differentials": {
      let clubCounts = new Map<number, number>();
      if (a.team_id) {
        const squad = await managerSquad();
        for (const player of squad.players) clubCounts.set(player.team, (clubCounts.get(player.team) ?? 0) + 1);
      }
      return {
        players: all.filter(p => (!a.position || p.element_type === positionMap[a.position])
          && num(p.selected_by_percent) <= 10 && p.minutes >= 180
          && (!a.team_id || (clubCounts.get(p.team) ?? 0) < 3))
          .sort((x,y) => y.total_points-x.total_points).slice(0,a.limit??15).map(p=>playerCard(p,b)),
        ownership_threshold_pct:10,
        club_limit_applied: Boolean(a.team_id)
      };
    }
    case "find_transfer_targets": {
      const source=a.player_id?find(a.player_id):null;
      const positionMap: Record<string,number> = {goalkeeper:1,defender:2,midfielder:3,forward:4};
      const positionId=source?.element_type??(a.position ? positionMap[a.position] : undefined);
      if(!positionId) throw new Error("Supply player_id or position.");
      if (!source && a.budget_m === undefined) {
        throw new Error("Supply budget_m when searching by position without a source player.");
      }
      const budget = source
        ? source.now_cost + (a.bank_m ?? 0) * 10
        : Math.round(a.budget_m * 10);
      let clubCounts = new Map<number, number>();
      let sourceIsOwned = false;
      if (a.team_id) {
        const squad = await managerSquad();
        for (const player of squad.players) clubCounts.set(player.team, (clubCounts.get(player.team) ?? 0) + 1);
        sourceIsOwned = Boolean(source && squad.players.some(player => player.id === source.id));
      }
      return {
        targets:all.filter(p=>p.element_type===positionId&&p.now_cost<=budget&&p.minutes>=90
          && (!a.team_id || (clubCounts.get(p.team) ?? 0) - (sourceIsOwned && source?.team === p.team ? 1 : 0) < 3))
          .sort((x,y)=>selectionScore(y)-selectionScore(x))
          .slice(0,a.limit??15)
          .map(p=>({...playerCard(p,b),availability_adjusted_score:selectionScore(p)})),
        budget_m:budget/10,
        note:"Ranked by season points per game adjusted for minutes coverage and current FPL availability. A source player's current price is used as its selling-price proxy; fixture difficulty is not included."
      };
    }
    case "get_gameweek_plan": {
      if (!userId) throw new Error("Sign in and link this FPL team before requesting a gameweek plan.");
      if (!a.team_id) throw new Error("team_id is required.");
      const managerData = await getMyTeam(userId, a.team_id);
      const { event, squadGameweek, result, players } = await managerSquad();
      const [entry, history, fixtureRows] = await Promise.all([
        get<any>(`entry/${a.team_id}/`),
        get<any>(`entry/${a.team_id}/history/`),
        fixtures()
      ]);
      // The planner targets the next deadline, so calculate transfers available
      // at the START of that target Gameweek, before any transfers in it.
      const transferHistoryRows = Array.isArray(history.current) ? history.current : [];
      const startedEvent = Number(entry.started_event ?? 1);
      const chipByGameweek = new Map<number, string>(
        (history.chips ?? []).map((chip: any) => [
          Number(chip.event),
          String(chip.name ?? "").toLowerCase().replaceAll("_", "").replaceAll(" ", "")
        ])
      );
      const chipPreservesBank = (gameweek: number) =>
        ["wildcard", "freehit"].includes(chipByGameweek.get(gameweek) ?? "");
      let freeTransfers: number | null = event <= startedEvent
        ? 0
        : transferHistoryRows.length ? 1 : null;
      if (freeTransfers !== null && event > startedEvent) {
        for (let gameweek = startedEvent + 1; gameweek < event; gameweek += 1) {
          // Wildcard/Free Hit consume that Gameweek's new FT but retain the
          // bank carried into it; the following Gameweek starts from that balance.
          if (chipPreservesBank(gameweek)) continue;
          const row = transferHistoryRows.find((item: any) => Number(item.event) === gameweek);
          const used = Number(row?.event_transfers ?? 0);
          freeTransfers = Math.min(5, Math.max(0, freeTransfers - used) + 1);
        }
      }
      if (freeTransfers !== null) freeTransfers = Math.max(0, Math.min(5, freeTransfers));
      const latestOverallRank = managerData.live?.overall_rank ?? entry.summary_overall_rank ?? null;
      const latestOverallPoints = managerData.live?.overall_points ?? entry.summary_overall_points ?? null;
      const targetFixtures = fixtureRows.filter(fixture => fixture.event === event);
      const teamForm = b.teams.map(team => {
        const recent = fixtureRows
          .filter(fixture => Boolean(fixture.finished)
            && (fixture.team_h === team.id || fixture.team_a === team.id))
          .sort((left, right) => String(left.kickoff_time ?? "").localeCompare(String(right.kickoff_time ?? "")))
          .slice(-5);
        const matches = recent.map(fixture => {
          const home = fixture.team_h === team.id;
          const goalsFor = Number(home ? fixture.team_h_score : fixture.team_a_score);
          const goalsAgainst = Number(home ? fixture.team_a_score : fixture.team_h_score);
          const result = goalsFor > goalsAgainst ? "W" : goalsFor < goalsAgainst ? "L" : "D";
          const opponentId = home ? fixture.team_a : fixture.team_h;
          const bookingTotal = (identifier: string, side: "h" | "a") => {
            const stat = Array.isArray(fixture.stats) ? fixture.stats.find((item: any) => item.identifier === identifier) : null;
            return Array.isArray(stat?.[side]) ? stat[side].reduce((sum: number, item: any) => sum + Number(item.value ?? 0), 0) : 0;
          };
          const homeYellow = bookingTotal("yellow_cards", "h");
          const awayYellow = bookingTotal("yellow_cards", "a");
          const homeRed = bookingTotal("red_cards", "h");
          const awayRed = bookingTotal("red_cards", "a");
          return {
            gameweek: Number(fixture.event ?? 0),
            opponent: b.teams.find(candidate => candidate.id === opponentId)?.name ?? "Unknown",
            opponent_id: opponentId,
            home,
            result,
            goals_for: goalsFor,
            goals_against: goalsAgainst,
            home_team: b.teams.find(candidate => candidate.id === fixture.team_h)?.name ?? "Unknown",
            away_team: b.teams.find(candidate => candidate.id === fixture.team_a)?.name ?? "Unknown",
            home_score: Number(fixture.team_h_score),
            away_score: Number(fixture.team_a_score),
            team_yellow_cards: home ? homeYellow : awayYellow,
            opponent_yellow_cards: home ? awayYellow : homeYellow,
            team_red_cards: home ? homeRed : awayRed,
            opponent_red_cards: home ? awayRed : homeRed
          };
        });
        const wins = matches.filter(match => match.result === "W").length;
        const draws = matches.filter(match => match.result === "D").length;
        const losses = matches.filter(match => match.result === "L").length;
        return {
          team: team.name, team_id: team.id, played: matches.length,
          form: matches.map(match => match.result).join(""),
          wins, draws, losses,
          goals_for: matches.reduce((sum, match) => sum + match.goals_for, 0),
          goals_against: matches.reduce((sum, match) => sum + match.goals_against, 0),
          points: wins * 3 + draws,
          matches
        };
      }).sort((left, right) => right.points - left.points
        || (right.goals_for - right.goals_against) - (left.goals_for - left.goals_against)
        || right.goals_for - left.goals_for);
      const percentileRank = (value: number, population: number[]) => {
        if (population.length < 2) return 50;
        const below = population.filter(candidate => candidate < value).length;
        const equal = population.filter(candidate => candidate === value).length;
        return ((below + (equal - 1) / 2) / (population.length - 1)) * 100;
      };
      const teamFormRows = teamForm.map(team => ({
        team_id: team.team_id,
        played: team.played,
        points_per_game: team.played ? team.points / team.played : 0,
        goal_difference_per_game: team.played
          ? (team.goals_for - team.goals_against) / team.played : 0,
        goals_against_per_game: team.played ? team.goals_against / team.played : 0
      }));
      const pointsPopulation = teamFormRows.map(team => team.points_per_game);
      const goalDifferencePopulation = teamFormRows.map(team => team.goal_difference_per_game);
      const goalsAgainstPopulation = teamFormRows.map(team => team.goals_against_per_game);
      const teamFormScore = new Map(teamFormRows.map(team => [team.team_id,
        team.played
          ? percentileRank(team.points_per_game, pointsPopulation) * 0.65
            + percentileRank(team.goal_difference_per_game, goalDifferencePopulation) * 0.35
          : 50
      ]));
      const opponentDefenceScore = new Map(teamFormRows.map(team => [team.team_id,
        team.played ? percentileRank(team.goals_against_per_game, goalsAgainstPopulation) : 50
      ]));
      const formSignalsFor = (player: Player, gameweek: number) => {
        const opponents = fixtureRows.filter(fixture => fixture.event === gameweek
          && (fixture.team_h === player.team || fixture.team_a === player.team))
          .map(fixture => fixture.team_h === player.team ? fixture.team_a : fixture.team_h);
        return {
          team_form: teamFormScore.get(player.team) ?? 50,
          opponent_defence_form: opponents.length
            ? opponents.reduce((sum, opponentId) => sum + (opponentDefenceScore.get(opponentId) ?? 50), 0) / opponents.length
            : 50
        };
      };
      const formContextText = (player: Player, gameweek: number) => {
        const own = teamForm.find(team => team.team_id === player.team);
        const opponents = fixtureRows.filter(fixture => fixture.event === gameweek
          && (fixture.team_h === player.team || fixture.team_a === player.team))
          .map(fixture => fixture.team_h === player.team ? fixture.team_a : fixture.team_h);
        const opponentText = opponents.map(opponentId => {
          const opponent = teamForm.find(team => team.team_id === opponentId);
          return opponent ? `${opponent.team} defence ${opponent.form || "—"} (${opponent.goals_against} conceded in last ${opponent.played})` : "opponent form unavailable";
        }).join("; ");
        return `Own club form: ${own?.form || "unavailable"} (${own?.wins ?? 0}-${own?.draws ?? 0}-${own?.losses ?? 0}). Opponent defensive form: ${opponentText || "no fixture"}.`;
      };
      const fixturesForTeam = (teamId: number, throughGameweek = event + 2) => fixtureRows
        .filter(fixture => fixture.event !== null
          && fixture.event >= event
          && fixture.event <= throughGameweek
          && (fixture.team_h === teamId || fixture.team_a === teamId))
        .sort((left, right) => left.event - right.event
          || String(left.kickoff_time).localeCompare(String(right.kickoff_time)))
        .map(fixture => {
          const home = fixture.team_h === teamId;
          const opponentId = home ? fixture.team_a : fixture.team_h;
          return {
            gameweek: fixture.event,
            opponent: b.teams.find(team => team.id === opponentId)?.name ?? "Unknown",
            opponent_id: opponentId,
            home,
            difficulty: home ? fixture.team_h_difficulty : fixture.team_a_difficulty,
            kickoff_time: fixture.kickoff_time,
            finished: fixture.finished
          };
        });
      const fixtureEase = (teamId: number) => {
        const teamFixtures = targetFixtures.filter(fixture =>
          fixture.team_h === teamId || fixture.team_a === teamId
        );
        if (!teamFixtures.length) return 0;
        const ease = teamFixtures.reduce((sum, fixture) => {
          const difficulty = fixture.team_h === teamId
            ? fixture.team_h_difficulty
            : fixture.team_a_difficulty;
          return sum + Math.max(0, Math.min(1, (6 - num(difficulty)) / 5));
        }, 0) / teamFixtures.length;
        return Math.min(1, ease * teamFixtures.length);
      };
      const setPieceInvolvement = (player: Player) => Math.min(1,
        (player.penalties_order === 1 ? 0.6 : player.penalties_order ? 0.3 : 0)
        + (player.corners_and_indirect_freekicks_order === 1 ? 0.25
          : player.corners_and_indirect_freekicks_order ? 0.1 : 0)
        + (player.direct_freekicks_order === 1 ? 0.25
          : player.direct_freekicks_order ? 0.1 : 0)
      );
      const completedTeamFixtures = new Map<number, number>();
      for (const fixture of fixtureRows.filter((item: any) => Boolean(item.finished))) {
        completedTeamFixtures.set(fixture.team_h, (completedTeamFixtures.get(fixture.team_h) ?? 0) + 1);
        completedTeamFixtures.set(fixture.team_a, (completedTeamFixtures.get(fixture.team_a) ?? 0) + 1);
      }
      // Historical start consistency is a rotation-risk proxy, not a predicted lineup.
      const rotationSecurityFor = (player: Player) => {
        const teamMatches = completedTeamFixtures.get(player.team) ?? 0;
        if (!teamMatches || !player.starts) return 0;
        const startRate = Math.min(1, player.starts / teamMatches);
        const minutesPerStart = player.minutes / Math.max(1, player.starts);
        const startLength = Math.min(1, minutesPerStart / 80);
        return Math.round((startRate * 70 + startLength * 30) * 10) / 10;
      };
      const scores = scoreGameweekPlayers(all.map(player => ({
        id: player.id,
        points_per_game: num(player.points_per_game),
        form: num(player.form),
        expected_goal_involvements_per_start: player.starts > 0
          ? num(player.expected_goal_involvements) / player.starts
          : 0,
        influence_per_90: player.minutes > 0 ? num(player.influence) * 90 / player.minutes : 0,
        fixture_ease: fixtureEase(player.team),
        ...formSignalsFor(player, event),
        set_piece_involvement: setPieceInvolvement(player),
        availability: availabilityProbability(player),
        minutes: player.minutes,
        rotation_security: rotationSecurityFor(player)
      })));
      const scoreFor = (player: Player) => scores.get(player.id)?.score ?? 0;
      const scoreComponentsFor = (player: Player) => scores.get(player.id)?.components ?? null;
      const horizonEvents = b.events.filter(gameweek => gameweek.id >= event && !gameweek.finished).slice(0, 3);
      const horizonWeights = [1, 0.75, 0.5];
      const horizonScoreMaps = horizonEvents.map((gameweek, index) => {
        const gameweekFixtureEase = (teamId: number) => {
          const teamFixtures = fixtureRows.filter(fixture => fixture.event === gameweek.id
            && (fixture.team_h === teamId || fixture.team_a === teamId));
          if (!teamFixtures.length) return 0;
          const ease = teamFixtures.reduce((sum, fixture) => {
            const difficulty = fixture.team_h === teamId ? fixture.team_h_difficulty : fixture.team_a_difficulty;
            return sum + Math.max(0, Math.min(1, (6 - num(difficulty)) / 5));
          }, 0);
          return Math.min(1, ease);
        };
        const map = scoreGameweekPlayers(all.map(player => ({
          id: player.id,
          points_per_game: num(player.points_per_game),
          form: num(player.form),
          expected_goal_involvements_per_start: player.starts > 0 ? num(player.expected_goal_involvements) / player.starts : 0,
          influence_per_90: player.minutes > 0 ? num(player.influence) * 90 / player.minutes : 0,
          fixture_ease: gameweekFixtureEase(player.team),
          ...formSignalsFor(player, gameweek.id),
          set_piece_involvement: setPieceInvolvement(player),
          availability: availabilityProbability(player),
          minutes: player.minutes,
          rotation_security: rotationSecurityFor(player)
        })));
        return { weight: horizonWeights[index] ?? 0.35, scores: map };
      });
      const horizonScoreFor = (player: Player) => {
        const totalWeight = horizonScoreMaps.reduce((sum, item) => sum + item.weight, 0);
        if (!totalWeight) return scoreFor(player);
        return horizonScoreMaps.reduce((sum, item) => sum + (item.scores.get(player.id)?.score ?? 0) * item.weight, 0) / totalWeight;
      };
      const describe = (player: Player) => ({
        player: playerCard(player, b),
        recommendation_score: scoreFor(player),
        score_components: scoreComponentsFor(player),
        availability_probability: availabilityProbability(player),
        expected_goal_involvements_per_start: player.starts > 0
          ? num(player.expected_goal_involvements) / player.starts
          : 0,
        target_gameweek_fixtures: fixturesForTeam(player.team, event),
        team_form_context: formContextText(player, event),
        set_piece_involvement: setPieceInvolvement(player),
        yellow_cards: player.yellow_cards,
        red_cards: player.red_cards,
        rotation_security: rotationSecurityFor(player),
        rotation_risk: rotationSecurityFor(player) < 45 ? "High" : rotationSecurityFor(player) < 70 ? "Moderate" : "Low"
      });
      const selection = chooseStartingXI(players, scoreFor);
      if (!selection) throw new Error("The linked squad cannot form a legal FPL starting XI.");
      const captainCandidates = selection.lineup.slice().sort((left, right) =>
        scoreFor(right) - scoreFor(left) || num(right.form) - num(left.form)
      ).slice(0, 5);
      const selectedIds = new Set(players.map(player => player.id));
      const squadTeamCounts = new Map<number, number>();
      for (const player of players) squadTeamCounts.set(player.team, (squadTeamCounts.get(player.team) ?? 0) + 1);
      const respectsClubLimit = (incoming: Player, outgoing?: Player) =>
        (squadTeamCounts.get(incoming.team) ?? 0) - (outgoing?.team === incoming.team ? 1 : 0) < 3;
      const bankTenths = Number(result.entry_history?.bank);
      const liveBankTenths = Number(entry.last_deadline_bank);
      const plannerBankTenths = Number.isFinite(liveBankTenths) ? liveBankTenths : bankTenths;
      const transferSuggestions = Number.isFinite(plannerBankTenths)
        ? result.picks.flatMap((pick: any) => {
          const outgoing = find(pick.element);
          const suppliedSellingPrice = pick.selling_price;
          const purchasePrice = pick.purchase_price;
          // Public FPL picks do not expose prices for every manager. Never substitute
          // market price for purchase price: omit this option unless a real cost is known.
          if (suppliedSellingPrice == null && purchasePrice == null) return [];
          const sellingTenths = suppliedSellingPrice != null
            ? Number(suppliedSellingPrice)
            : sellingPriceTenths(Number(purchasePrice), outgoing.now_cost);
          if (!Number.isFinite(sellingTenths)) return [];
          const budgetTenths = sellingTenths + plannerBankTenths;
          const outgoingHorizonScore = horizonScoreFor(outgoing);
          const outgoingAvailability = availabilityProbability(outgoing);
          const outgoingUnavailable = outgoing.status === "i" || outgoing.status === "u"
            || outgoing.chance_of_playing_next_round === 0 || outgoingAvailability === 0;
          const outgoingDoubtful = outgoing.status === "d"
            || (outgoing.chance_of_playing_next_round !== null && outgoing.chance_of_playing_next_round < 75);
          const target = all
            .filter(player => !selectedIds.has(player.id) && player.element_type === outgoing.element_type
              && player.now_cost <= budgetTenths && availabilityProbability(player) > 0
              && respectsClubLimit(player, outgoing))
            .map(player => ({ player, score: horizonScoreFor(player) }))
            .sort((left, right) => right.score - left.score)[0];
          if (!target) return [];
          const scoreGain = target.score - outgoingHorizonScore;
          if (scoreGain <= (outgoingUnavailable ? 0 : 2)) return [];
          const netTransfers = (target.player.transfers_in_event ?? 0) - (target.player.transfers_out_event ?? 0);
          const urgency = outgoingUnavailable ? "urgent" : outgoingDoubtful ? "wait_for_team_news" : scoreGain >= 5 ? "consider" : "hold";
          const action = freeTransfers === 0 ? "evaluate_hit_before_moving"
            : urgency === "urgent" ? "replace_before_deadline"
            : urgency === "wait_for_team_news" ? "wait_for_team_news"
            : urgency === "consider" ? "worth_considering" : "hold_transfer";
          return [{
            outgoing: playerCard(outgoing, b), incoming: playerCard(target.player, b),
            selling_price_m: sellingTenths / 10, available_budget_m: budgetTenths / 10,
            score_gain: Math.round(scoreGain * 10) / 10,
            current_gameweek_score_gain: Math.round((scoreFor(target.player) - scoreFor(outgoing)) * 10) / 10,
            horizon_gameweeks: horizonEvents.map(gameweek => gameweek.id),
            incoming_score: Math.round(target.score * 10) / 10,
            outgoing_availability: Math.round(outgoingAvailability * 100),
            urgency, action,
            target_fixtures: fixturesForTeam(target.player.team, event + 2),
            price_pressure: netTransfers > 0 ? "upward" : netTransfers < 0 ? "downward" : "balanced",
            ownership_pct: num(target.player.selected_by_percent)
          }];
        }).sort((left: any, right: any) =>
          Number(right.urgency === "urgent") - Number(left.urgency === "urgent")
          || right.score_gain - left.score_gain
        ).filter((recommendation: any, index: number, recommendations: any[]) =>
          recommendations.findIndex(candidate => candidate.incoming.id === recommendation.incoming.id) === index
        ).slice(0, 5)
        : [];
      const differentialRecommendations = Number.isFinite(plannerBankTenths)
        ? result.picks.flatMap((pick: any) => {
          const outgoing = find(pick.element);
          const sellingTenths = Number(pick.selling_price
            ?? sellingPriceTenths(Number(pick.purchase_price ?? outgoing.now_cost), outgoing.now_cost));
          const budgetTenths = sellingTenths + plannerBankTenths;
          const target = all
            .filter(player => !selectedIds.has(player.id)
              && player.element_type === outgoing.element_type
              && respectsClubLimit(player, outgoing)
              && player.now_cost <= budgetTenths
              && num(player.selected_by_percent) <= 10
              && player.minutes >= 360
              && rotationSecurityFor(player) >= 40
              && availabilityProbability(player) > 0
              && scoreFor(player) >= scoreFor(outgoing) + 2)
            .sort((left, right) => scoreFor(right) - scoreFor(left)
              || num(left.selected_by_percent) - num(right.selected_by_percent))[0];
          if (!target) return [];
          const scoreGain = Math.round((scoreFor(target) - scoreFor(outgoing)) * 10) / 10;
          return [{
            outgoing: describe(outgoing),
            incoming: describe(target),
            ownership_pct: num(target.selected_by_percent),
            price_m: target.now_cost / 10,
            score_gain: scoreGain,
            target_fixtures: fixturesForTeam(target.team, event),
            reason: `${target.web_name} is at ${num(target.selected_by_percent).toFixed(1)}% ownership, has ${Math.round(availabilityProbability(target) * 100)}% availability and ranks ${scoreGain.toFixed(1)} points above ${outgoing.web_name}. Historical start security is ${rotationSecurityFor(target).toFixed(0)}/100 (${rotationSecurityFor(target) < 55 ? "rotation risk" : "more consistent starts"}); low ownership alone is not treated as a reason to buy.`
          }];
        }) .sort((left: any, right: any) => (right.score_gain * (1 + Math.max(0, 10 - right.ownership_pct) / 50)) - (left.score_gain * (1 + Math.max(0, 10 - left.ownership_pct) / 50)))
          .filter((recommendation: any, index: number, recommendations: any[]) =>
            recommendations.findIndex(candidate => candidate.incoming.player.id === recommendation.incoming.player.id) === index
          ).slice(0, 8)
        : [];
      const futureGameweeks = b.events
        .filter(gameweek => gameweek.id >= event && !gameweek.finished)
        .slice(0, 3)
        .map(gameweek => {
          const gameweekFixtures = fixtureRows.filter(fixture => fixture.event === gameweek.id);
          const counts = new Map<number, number>();
          for (const fixture of gameweekFixtures) {
            counts.set(fixture.team_h, (counts.get(fixture.team_h) ?? 0) + 1);
            counts.set(fixture.team_a, (counts.get(fixture.team_a) ?? 0) + 1);
          }
          return {
            gameweek: gameweek.id,
            fixtures: players.map(player => ({
              team: b.teams.find(team => team.id === player.team)?.name ?? "Unknown",
              player: player.web_name,
              fixture_count: counts.get(player.team) ?? 0
            })).filter((item, index, entries) =>
              entries.findIndex(candidate => candidate.team === item.team) === index
            )
          };
        });
      const usedChips = (history.chips ?? []).map((chip: any) => ({
        chip: chip.name,
        gameweek: chip.event
      }));
      const squadTeamIds = [...new Set(players.map(player => player.team))];
      const squadFixtures = squadTeamIds.flatMap(teamId => {
        const team = b.teams.find(candidate => candidate.id === teamId);
        return fixturesForTeam(teamId).map(fixture => ({
          team: team?.name ?? "Unknown",
          team_id: teamId,
          ...fixture
        }));
      });
      const injuryWatch = players.filter(player => player.team > 0 && b.teams.some(team => team.id === player.team) && (player.status !== "a"
        || (player.chance_of_playing_next_round !== null
          && player.chance_of_playing_next_round < 100)
        || Boolean(player.news))).map(player => ({
        player: playerCard(player, b),
        status: player.status,
        chance_of_playing_next_round: player.chance_of_playing_next_round,
        news: player.news,
        yellow_cards: player.yellow_cards,
        red_cards: player.red_cards
      }));
      const setPiecePlayers = players.filter(player => setPieceInvolvement(player) > 0)
        .map(player => ({
          player: playerCard(player, b),
          penalties_order: player.penalties_order,
          corners_and_indirect_freekicks_order: player.corners_and_indirect_freekicks_order,
          direct_freekicks_order: player.direct_freekicks_order
        }));
      const differentialOptions = players.filter(player => num(player.selected_by_percent) <= 10)
        .sort((left, right) => scoreFor(right) - scoreFor(left))
        .map(describe);
      let communityEvidence: Awaited<ReturnType<typeof fetchCommunityEvidence>> | null = null;
      try {
        communityEvidence = await fetchCommunityEvidence(undefined, 10);
      } catch {
        // Community evidence is supplementary; an unavailable feed must not block the planner.
      }
      const coverage = {
        applied: [
          { tool: "get_my_team", reason: "Confirmed this team belongs to the signed-in account." },
          { tool: "get_player_analysis", reason: "Used current player output, minutes, availability and underlying FPL statistics." },
          { tool: "compare_players", reason: "Compared the available player pool using one consistent gameweek score." },
          { tool: "get_player_form", reason: "Recent FPL form is a weighted scoring component." },
          { tool: "get_injury_report", reason: "Availability and news reduce the score and populate the risk watch." },
          { tool: "get_set_piece_takers", reason: "Published set-piece orders contribute a small score component." },
          { tool: "get_tactical_roles", reason: "Expected goal involvements per start are used as an attacking-role signal." },
          { tool: "get_fixture_analysis", reason: "The target game's official difficulty and home/away fixture data affect the score." },
          { tool: "get_fixture_runs", reason: "The next three gameweeks' squad-team fixtures are shown for planning context." },
          { tool: "get_team_analysis", reason: "Each player's club form over the last five completed matches and the upcoming opponent's defensive form contribute to recommendation scores." },
          { tool: "get_disciplinary_risk", reason: "Card totals are surfaced beside availability/news risks." },
          { tool: "get_price_predictions", reason: "Current transfer pressure is shown for incoming transfer options; it is not treated as a certain price prediction." },
          { tool: "calculate_selling_price", reason: "FPL selling prices and bank determine transfer affordability." },
          { tool: "analyse_transfer", reason: "Outgoing and incoming players are compared by score gain and target fixtures." },
          { tool: "find_transfer_targets", reason: "Replacement options are restricted by position, budget and availability." },
          { tool: "optimise_squad", reason: "The linked squad is fitted to a legal XI and transfer alternatives are ranked." },
          { tool: "recommend_starting_xi", reason: "The selected XI maximizes the gameweek-specific score under FPL formation rules." },
          { tool: "recommend_captain", reason: "Captain and vice-captain are selected from the recommended XI." },
          { tool: "analyse_chip_strategy", reason: "Chip history and upcoming blank/double fixture counts are included." },
          { tool: "get_blank_double_gameweeks", reason: "Blank and double fixture counts are included for the squad's next three gameweeks." },
          { tool: "get_differentials", reason: "Low-ownership squad players and incoming options are identified." },
          { tool: "predict_player_points", reason: "Season points per game is a baseline input; the composite score is not a calibrated points forecast." },
          { tool: "analyse_rank_strategy", reason: "Current rank, saved captain and low-ownership squad options are returned." }
        ],
        not_applicable: [
          { tool: "list_players", reason: "The planner reads the complete official player pool directly; pagination and filters are reserved for the player-directory interface." },
          { tool: "get_opponent_history", reason: "Historical head-to-head results are descriptive and are not used to predict this gameweek." },
          { tool: "evaluate_transfer_hit", reason: "The FPL picks response does not provide free-transfer availability here; the plan does not recommend taking a hit." }
        ],
        unavailable: [] as Array<{ tool: string; reason: string }>
      };
      if (communityEvidence?.evidence.length) {
        coverage.applied.push({
          tool: "get_fpl_community_consensus",
          reason: `Fetched ${communityEvidence.evidence.length} recent source-backed community posts from configured public RSS feeds.`
        });
      } else {
        coverage.unavailable.push({
          tool: "get_fpl_community_consensus",
          reason: "Configured public RSS feeds returned no recent community evidence."
        });
      }
      const recommendedWatchlist = [
        ...transferSuggestions.map((item: any) => ({
          player: item.incoming, outgoing: item.outgoing, source: "Recommended transfer",
          score_gain: item.score_gain, urgency: item.urgency, action: item.action,
          price_m: item.incoming.price_m,
          reason: `Best affordable same-position replacement for ${item.outgoing.name}; ${item.urgency.replaceAll("_", " ")}. ${formContextText(all.find(player => player.id === item.incoming.id)!, event)}`,
          target_fixtures: item.target_fixtures
        })),
        ...differentialRecommendations.map((item: any) => ({
          player: item.incoming.player, outgoing: item.outgoing.player, source: "Differential watch",
          score_gain: item.score_gain, urgency: "monitor", action: "monitor",
          price_m: item.price_m,
          reason: `${item.reason} ${formContextText(all.find(player => player.id === item.incoming.player.id)!, event)}`,
          target_fixtures: item.target_fixtures
        }))
      ].filter((item: any, index: number, rows: any[]) =>
        rows.findIndex((candidate: any) => candidate.player.id === item.player.id) === index
      ).slice(0, 12);
      const usedChipKeys = new Set((history.chips ?? [])
        .filter((chip: any) => event <= 19 ? Number(chip.event) <= 19 : Number(chip.event) >= 20)
        .map((chip: any) => String(chip.name ?? "").toLowerCase().replace(/[ _-]/g, "")));
      const availableChip = (chip: string) => !usedChipKeys.has(chip);
      const fixtureCountForTeam = (teamId: number) => fixturesForTeam(teamId, event).filter(fixture => Number(fixture.gameweek) === event).length;
      const chipOptions: Array<{ name: string; reason: string; priority: number }> = [];
      if (availableChip("3xc") && fixtureCountForTeam(captainCandidates[0].team) > 1) chipOptions.push({ name: "Triple Captain", reason: captainCandidates[0].web_name + " has multiple fixtures in GW" + event + ".", priority: 3 });
      const reliableBench = selection.bench.filter(player => availabilityProbability(player) >= 0.75);
      const doubleBench = reliableBench.filter(player => fixtureCountForTeam(player.team) > 1);
      if (availableChip("bboost") && reliableBench.length === 4 && doubleBench.length >= 3) chipOptions.push({ name: "Bench Boost", reason: "All four bench players look available and " + doubleBench.length + " have multiple fixtures.", priority: 2 });
      const blankStarters = selection.lineup.filter(player => fixtureCountForTeam(player.team) === 0).length;
      if (availableChip("freehit") && blankStarters >= 4) chipOptions.push({ name: "Free Hit", reason: blankStarters + " recommended starters have no fixture in GW" + event + ".", priority: 4 });
      if (availableChip("wildcard") && injuryWatch.length >= 5) chipOptions.push({ name: "Wildcard", reason: injuryWatch.length + " players are flagged; confirm team news before committing.", priority: 1 });
      chipOptions.sort((left, right) => right.priority - left.priority);
      const chipRecommendation = chipOptions[0] ?? { name: "Save chips", reason: "No clear chip advantage is supported by the upcoming gameweek data." };
      let recommendationSnapshotId: string | null = null;
      try {
        const targetDeadline = b.events.find(item => Number(item.id) === Number(event))?.deadline_time ?? null;
        recommendationSnapshotId = await saveGameweekRecommendationSnapshot(userId, a.team_id, event, targetDeadline, selection.lineup, selection.bench, captainCandidates[0], captainCandidates[1], chipRecommendation, selection.formation, scoreFor, scoreComponentsFor, fixturesForTeam, b);
      } catch (error) {
        console.error("Unable to save pre-deadline gameweek recommendation snapshot", error);
      }
      let decisionRunId: string | null = null;
      try {
        decisionRunId = await saveTransferDecisionRun(userId, a.team_id, event, transferSuggestions, {
          bank_m: Number.isFinite(plannerBankTenths) ? plannerBankTenths / 10 : null,
          free_transfers: freeTransfers,
          rank: latestOverallRank,
          overall_points: latestOverallPoints,
          horizon_gameweeks: horizonEvents.map(gameweek => gameweek.id),
          score_method: "Relative multi-gameweek player score; not a points forecast."
        });
      } catch (error) {
        console.error("Unable to save transfer decision history", error);
      }
      const describedById = new Map(players.map(player => [player.id, describe(player)]));
      const savedCaptainPick = result.picks.find((pick: any) => pick.is_captain);
      const savedCaptain = savedCaptainPick
        ? players.find(player => player.id === savedCaptainPick.element)
        : undefined;
      return {
        team_id: a.team_id,
        gameweek: event,
        squad_gameweek: squadGameweek,
        manager: entry.name ?? null,
        rank: entry.summary_overall_rank ?? null,
        overall_points: entry.summary_overall_points ?? null,
        bank_m: Number.isFinite(plannerBankTenths) ? plannerBankTenths / 10 : null,
        community_evidence: communityEvidence,
        formation: selection.formation,
        score_method: "Relative 0-100 index: season output 23%, player form 20%, attacking involvement 15%, fixture difficulty 11%, own-club form 7%, opponent defensive form 8%, influence per 90 7%, set pieces 3% and historical start security 6%; availability and minutes reliability also adjust the score. Rotation security is a historical proxy, not a predicted lineup or points forecast.",
        score_weights: gameweekScoreWeights,
        captain: {
          player: describe(captainCandidates[0]),
          vice_captain: captainCandidates[1] ? describe(captainCandidates[1]) : null,
          shortlist: captainCandidates.map(player => describe(player))
        },
        starting_xi: selection.lineup.map(player => describedById.get(player.id)),
        bench: selection.bench.map(player => describedById.get(player.id)),
        decision_run_id: decisionRunId,
        recommendation_snapshot_id: recommendationSnapshotId,
        recommended_watchlist: recommendedWatchlist,
        transfers: {
          suggestions: transferSuggestions,
          free_transfers: freeTransfers,
          horizon_gameweeks: horizonEvents.map(gameweek => gameweek.id),
          policy: freeTransfers === null
            ? "Transfer options use upcoming fixtures, but the free-transfer count could not be confirmed."
            : freeTransfers === 0
              ? "No free transfers remain. Treat options as alternatives only and evaluate any points-hit cost separately."
              : "Options are ranked across upcoming gameweeks with availability urgency. Wait for team news when an outgoing player is doubtful."
        },
        differential_recommendations: differentialRecommendations,
        all_target_fixtures: targetFixtures.map(fixture => ({
          gameweek: fixture.event,
          home_team: b.teams.find(team => team.id === fixture.team_h)?.name ?? "Unknown",
          away_team: b.teams.find(team => team.id === fixture.team_a)?.name ?? "Unknown",
          home_team_id: fixture.team_h,
          away_team_id: fixture.team_a,
          home_difficulty: fixture.team_h_difficulty,
          away_difficulty: fixture.team_a_difficulty,
          kickoff_time: fixture.kickoff_time,
          finished: fixture.finished
        })),
        fixtures: squadFixtures,
        team_form: teamForm,
        team_form_updated_at: new Date().toISOString(),
        form: players.map(describe).sort((left, right) =>
          num(right.player.form) - num(left.player.form)
        ),
        injury_watch: injuryWatch,
        set_piece_takers: setPiecePlayers,
        rank_context: {
          overall_rank: latestOverallRank,
          overall_points: entry.summary_overall_points ?? null,
          saved_captain: savedCaptain ? playerCard(savedCaptain, b) : null,
          low_ownership_options: differentialOptions
        },
        chips: {
          active_chip: result.active_chip ?? null,
          used_chips: usedChips,
          upcoming_fixture_counts: futureGameweeks
        },
        evidence_coverage: coverage,
        notes: [
          squadGameweek === event
            ? `The GW${event} FPL picks were available and used as the squad baseline.`
            : `GW${event} picks are not available yet; GW${squadGameweek} is used only as the squad baseline.`,
          Number.isFinite(bankTenths)
            ? "Transfer alternatives use the current bank and FPL selling value."
            : "No usable bank value was returned, so transfer suggestions are omitted."
        ]
      };
    }
    case "optimise_squad": {
      const { event, squadGameweek, result, players } = await managerSquad();
      const selected = new Set(players.map(player => player.id));
      const clubCounts = new Map<number, number>();
      for (const player of players) clubCounts.set(player.team, (clubCounts.get(player.team) ?? 0) + 1);
      const reportedBank = result.entry_history?.bank;
      const bankTenths = a.bank_m === undefined ? Number(reportedBank) : Math.round(a.bank_m * 10);
      if ((a.bank_m === undefined && (reportedBank === null || reportedBank === undefined))
        || !Number.isFinite(bankTenths) || bankTenths < 0) {
        throw new Error("The FPL API did not provide a valid bank balance; supply bank_m explicitly.");
      }
      const recommendations = result.picks.flatMap((pick: any) => {
        const outgoing = find(pick.element);
        if (pick.selling_price == null && pick.purchase_price == null) return [];
        const sellingPrice = pick.selling_price != null
          ? Number(pick.selling_price)
          : sellingPriceTenths(Number(pick.purchase_price), outgoing.now_cost);
        if (!Number.isFinite(sellingPrice)) return [];
        const budget = sellingPrice + bankTenths;
        const target = all
          .filter(player => !selected.has(player.id)
            && player.element_type === outgoing.element_type
            && (clubCounts.get(player.team) ?? 0) - (outgoing.team === player.team ? 1 : 0) < 3
            && player.now_cost <= budget)
          .sort((left, right) => selectionScore(right) - selectionScore(left))[0];
        if (!target) return [];
        const scoreDelta = selectionScore(target) - selectionScore(outgoing);
        if (scoreDelta <= 0) return [];
        return [{
          outgoing: playerCard(outgoing, b),
          incoming: playerCard(target, b),
          selling_price_m: sellingPrice / 10,
          available_budget_m: budget / 10,
          availability_adjusted_score_delta: scoreDelta
        }];
      }).sort((left: any, right: any) => right.availability_adjusted_score_delta - left.availability_adjusted_score_delta);
      return {
        team_id: a.team_id,
        gameweek: event,
        squad_gameweek: squadGameweek,
        bank_m: bankTenths / 10,
        suggested_replacements: recommendations.slice(0, a.limit ?? 5),
        method: "Independent one-transfer replacements ranked by current availability-adjusted points-per-game score and affordable selling value.",
        caveat: `${squadBasisNote(event, squadGameweek)}Suggestions are not jointly budget-optimised, do not account for transfer hits, and are not a calibrated points forecast.`
      };
    }
    case "recommend_starting_xi": {
      const { event, squadGameweek, result, players } = await managerSquad();
      const selection = chooseStartingXI(players);
      if (!selection) throw new Error("The FPL API returned a squad that cannot form a legal starting XI.");
      const picksById = new Map(result.picks.map((pick: any) => [pick.element, pick]));
      const describe = (squad: Player[]) => squad.map(p => ({
        player: playerCard(p, b),
        availability_adjusted_score: selectionScore(p),
        captain: Boolean((picksById.get(p.id) as any)?.is_captain),
        vice_captain: Boolean((picksById.get(p.id) as any)?.is_vice_captain)
      }));
      return {
        team_id: a.team_id,
        gameweek: event,
        squad_gameweek: squadGameweek,
        formation: selection.formation,
        starting_xi: describe(selection.lineup),
        bench: describe(selection.bench),
        selection_score: selection.score,
        method: "Maximises the sum of season points per game adjusted for minutes played and the FPL availability field, subject to legal FPL formations.",
        caveat: `${squadBasisNote(event, squadGameweek)}This is a selection heuristic, not an expected-points model. It does not use predicted lineups or late team news.`
      };
    }
    case "recommend_captain": {
      const { event, squadGameweek, players } = await managerSquad();
      const selection = chooseStartingXI(players);
      if (!selection) throw new Error("The FPL API returned a squad that cannot form a legal starting XI.");
      const ranked = selection.lineup.slice().sort((left, right) =>
        selectionScore(right) - selectionScore(left) || num(right.form) - num(left.form));
      const candidates = await Promise.all(ranked.slice(0, 5).map(async (p, index) => ({
        rank: index + 1,
        player: playerCard(p, b),
        availability_adjusted_score: selectionScore(p),
        expected_goal_involvements: num(p.expected_goal_involvements),
        upcoming_fixtures: await upcomingFixtures(p.team, 1, event)
      })));
      return {
        team_id: a.team_id,
        gameweek: event,
        squad_gameweek: squadGameweek,
        candidates,
        method: "Ranks the legal starting XI by availability-adjusted season points per game; form breaks ties.",
        caveat: `${squadBasisNote(event, squadGameweek)}The FPL API does not provide calibrated next-match points. This ranking is not a prediction.`
      };
    }
    case "evaluate_transfer_hit": {
      if (!a.transfer_out_id || !a.transfer_in_id) {
        throw new Error("transfer_out_id and transfer_in_id are required.");
      }
      const outgoing = find(a.transfer_out_id);
      const incoming = find(a.transfer_in_id);
      if (outgoing.element_type !== incoming.element_type) {
        throw new Error("A transfer must replace a player with another player in the same FPL position.");
      }
      const horizon = a.gameweeks ?? 5;
      const hitCost = a.hit_cost ?? 4;
      const perGameweek = selectionScore(incoming) - selectionScore(outgoing);
      const breakEvenGameweeks = perGameweek > 0 ? hitCost / perGameweek : null;
      const illustrativeNet = perGameweek * horizon - hitCost;
      return {
        outgoing: playerCard(outgoing, b),
        incoming: playerCard(incoming, b),
        hit_cost_points: hitCost,
        horizon_gameweeks: horizon,
        availability_adjusted_delta_per_gameweek: perGameweek,
        break_even_gameweeks: breakEvenGameweeks,
        illustrative_net_points_after_hit: illustrativeNet,
        decision_signal: illustrativeNet > 0 ? "positive_under_assumptions" : "negative_under_assumptions",
        method: "Assumes the current availability-adjusted points-per-game difference remains constant for the selected horizon.",
        caveat: "This is a sensitivity estimate, not a forecast. It excludes captaincy, fixtures, price changes and uncertainty."
      };
    }
    case "analyse_chip_strategy": {
      const { event, squadGameweek, result, players } = await managerSquad();
      const history = await get<any>(`entry/${a.team_id}/history/`);
      const apiChipName: Record<string, string> = {
        wildcard: "wildcard",
        free_hit: "freehit",
        bench_boost: "bboost",
        triple_captain: "3xc"
      };
      const usedChips = (history.chips ?? []).map((chip: any) => ({
        chip: chip.name,
        gameweek: chip.event
      }));
      const requestedApiChip = a.chip ? apiChipName[a.chip] : null;
      const alreadyUsed = requestedApiChip
        ? usedChips.some((chip: any) => chip.chip === requestedApiChip)
        : null;
      const ranked = players.slice().sort((left, right) => selectionScore(right) - selectionScore(left));
      const bench: Player[] = result.picks
        .filter((pick: any) => pick.position > 11)
        .map((pick: any) => find(pick.element));
      let chipContext: Record<string, unknown> = {};
      if (a.chip === "bench_boost") {
        chipContext = {
          bench_players: bench.map(p => ({ player: playerCard(p, b), availability_adjusted_score: selectionScore(p) })),
          bench_score_sum: bench.reduce((sum, p) => sum + selectionScore(p), 0)
        };
      } else if (a.chip === "triple_captain") {
        chipContext = {
          captain_candidates: ranked.slice(0, 3).map(p => ({
            player: playerCard(p, b),
            availability_adjusted_score: selectionScore(p),
            expected_goal_involvements: num(p.expected_goal_involvements)
          }))
        };
      } else if (a.chip === "free_hit" || a.chip === "wildcard") {
        const fixtureCounts = await fixtures();
        const nextGameweekId = nextGameweek(b) ?? event;
        const teamFixtureCounts = new Map<number, number>();
        for (const fixture of fixtureCounts) {
          if (fixture.event !== null && fixture.event >= nextGameweekId && fixture.event < nextGameweekId + 3) {
            teamFixtureCounts.set(fixture.team_h, (teamFixtureCounts.get(fixture.team_h) ?? 0) + 1);
            teamFixtureCounts.set(fixture.team_a, (teamFixtureCounts.get(fixture.team_a) ?? 0) + 1);
          }
        }
        chipContext = {
          squad_fixture_counts_next_three_gameweeks: players.map(p => ({
            player: p.web_name,
            team: b.teams.find(team => team.id === p.team)?.name,
            fixtures: teamFixtureCounts.get(p.team) ?? 0
          })),
          lowest_scoring_squad_assets: ranked.slice(-5).map(p => ({
            player: playerCard(p, b),
            availability_adjusted_score: selectionScore(p)
          }))
        };
      }
      return {
        team_id: a.team_id,
        gameweek: event,
        squad_gameweek: squadGameweek,
        requested_chip: a.chip ?? null,
        active_chip: result.active_chip ?? null,
        requested_chip_already_used: alreadyUsed,
        used_chips: usedChips,
        context: chipContext,
        caveat: `${squadBasisNote(event, squadGameweek)}Chip timing is not forecast. Review the supplied availability, squad and fixture evidence; blank/double gameweeks can still change.`
      };
    }
    case "analyse_rank_strategy": {
      const { event, squadGameweek, result, players } = await managerSquad();
      const entry = await get<any>(`entry/${a.team_id}/`);
      const captainPick = result.picks.find((pick: any) => pick.is_captain);
      const captain = captainPick ? find(captainPick.element) : null;
      const differentials = players
        .filter(p => num(p.selected_by_percent) <= 10)
        .sort((left, right) => selectionScore(right) - selectionScore(left));
      return {
        team_id: a.team_id,
        gameweek: event,
        squad_gameweek: squadGameweek,
        overall_rank: entry.summary_overall_rank ?? null,
        overall_points: entry.summary_overall_points ?? null,
        current_gameweek_rank: result.entry_history?.rank ?? null,
        captain: captain ? {
          player: playerCard(captain, b),
          ownership_pct: num(captain.selected_by_percent),
          availability_adjusted_score: selectionScore(captain)
        } : null,
        low_ownership_squad_options: differentials.slice(0, 5).map(p => ({
          player: playerCard(p, b),
          availability_adjusted_score: selectionScore(p)
        })),
        method: "Reports public FPL rank and selected-player ownership; low ownership is defined here as at most 10%.",
        caveat: `${squadBasisNote(event, squadGameweek)}This is descriptive evidence, not personalised rank-progression modelling or a guarantee of rank gain.`
      };
    }
    case "predict_player_points": {
      if(!a.player_id) throw new Error("player_id is required");
      const p=find(a.player_id); const baseline=num(p.points_per_game);
      const adjusted = selectionScore(p);
      const horizon = a.gameweeks ?? 1;
      return {
        player:playerCard(p,b),
        baseline_points_per_game:baseline,
        availability_adjusted_points_per_game:adjusted,
        estimate_next_gameweek:adjusted,
        illustrative_total_over_horizon:adjusted * horizon,
        horizon_gameweeks:horizon,
        method:"Season points per game adjusted by minutes coverage and the published FPL availability percentage.",
        confidence:"Low",
        warning:"This is a transparent baseline, not the Cortex predictive model. It does not adjust for opponent, role, expected line-up or statistical uncertainty."
      };
    }
    case "calculate_selling_price": {
      if(!a.player_id) throw new Error("player_id is required");
      const p=find(a.player_id); const purchase=a.purchase_price_tenths;
      if(typeof purchase!=="number") throw new Error("purchase_price_tenths is required (e.g. 75 for £7.5m).");
      const sellingPrice = sellingPriceTenths(purchase, p.now_cost);
      return {player:p.web_name,current_price_m:p.now_cost/10,purchase_price_m:purchase/10,selling_price_tenths:sellingPrice,selling_price_m:sellingPrice/10,rule:"A price rise is shared 50/50 and rounded down to £0.1m; a price fall is borne in full."};
    }
    case "get_fpl_community_consensus":
      return fetchCommunityEvidence(a.query, Math.min(a.limit ?? 10, 20));
    default:
      throw new Error(`No implementation is registered for MCP tool "${name}".`);
  }
}

const handler=createMcpHandler((server)=>{
  for(const d of definitions) {
    server.registerTool(d.name,{title:d.title,description:d.description,inputSchema:common},async(args:any,extra:any)=>{
      let outcome = "error";
      try {
        const userId = extra.http?.authInfo?.extra?.userId;
        const result = await execute(d.name,args,typeof userId === "string" ? userId : undefined);
        outcome = "success";
        return output(result, d.name === "get_my_team" ? "FPL Cortex Supabase" : undefined);
      }
      catch(e) { return failure(e); }
      finally { metric("fpl.mcp.tool_calls", 1, { tool: d.name, outcome }); }
    });
  }
});

async function authenticatedHandler(request: Request): Promise<Response> {
  const startedAt = performance.now();
  let outcome = "error";
  try {
    const identity = await authenticateBearer(request.headers.get("authorization"));
    if (!identity) {
      outcome = "unauthorized";
      const origin = new URL(request.url).origin;
      return Response.json({ error: "A valid Supabase Auth bearer token is required." }, {
        status: 401,
        headers: { "WWW-Authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="fpl.read"` }
      });
    }
    request.auth = {
      token: identity.token,
      clientId: "supabase-auth",
      scopes: ["fpl.read"],
      extra: { userId: identity.userId }
    };
    const response = await handler(request);
    outcome = response.ok ? "success" : "error";
    return response;
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      outcome = "not_configured";
      return Response.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof SupabaseAuthServiceError) {
      outcome = "auth_service_error";
      return Response.json({ error: error.message }, { status: 502 });
    }
    throw error;
  } finally {
    metric("fpl.mcp.requests", 1, { outcome });
    metric("fpl.mcp.duration_ms", performance.now() - startedAt);
  }
}

export { authenticatedHandler as GET, authenticatedHandler as POST };
