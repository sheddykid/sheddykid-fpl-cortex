import { createMcpHandler } from "mcp-handler";
import { z } from "zod";

const API = "https://fantasy.premierleague.com/api/";
const cache = new Map<string, { expires: number; value: any }>();

async function get<T = any>(path: string): Promise<T> {
  const key = new URL(path, API).toString();
  const old = cache.get(key);
  if (old && old.expires > Date.now()) return old.value as T;
  const res = await fetch(key, {
    headers: { Accept: "application/json", "User-Agent": "Sheddykid-FPL-Cortex/0.1" },
    signal: AbortSignal.timeout(12000)
  });
  if (!res.ok) throw new Error(`FPL API returned HTTP ${res.status} for ${path}`);
  const value = await res.json();
  cache.set(key, { value, expires: Date.now() + 60_000 });
  return value as T;
}

const output = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify({
    source: "Official Fantasy Premier League API",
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
};
type Bootstrap = { events:any[]; teams:any[]; elements:Player[]; element_types:any[] };
const pos = (id:number) => ["","Goalkeeper","Defender","Midfielder","Forward"][id] ?? "Unknown";
const positionMap: Record<string, number> = { goalkeeper: 1, defender: 2, midfielder: 3, forward: 4 };
const num = (v:unknown) => Number(v ?? 0);
async function base() { return get<Bootstrap>("bootstrap-static/"); }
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
  free_transfers:z.number().int().min(0).max(5).optional(),
  hit_cost:z.number().int().min(0).max(20).optional(),
  chip:z.enum(["wildcard","free_hit","bench_boost","triple_captain"]).optional(),
  limit:z.number().int().min(1).max(25).optional()
}).passthrough();

const definitions: Array<{name:string; title:string; description:string}> = [
  {name:"get_player_analysis",title:"Player analysis",description:"Complete player statistics and evidence-based evaluation. Supply player_id."},
  {name:"compare_players",title:"Compare players",description:"Compare two or more players across output, minutes, underlying data, price and availability. Supply player_ids."},
  {name:"get_player_form",title:"Player form",description:"Analyse recent match-by-match performances. Supply player_id."},
  {name:"get_opponent_history",title:"Opponent history",description:"Player performance against a specified opponent/team. Supply player_id and team_id (opponent)."},
  {name:"get_injury_report",title:"Injury report",description:"Current injury, suspension and availability information from available FPL news fields. Optionally supply player_id or team_id."},
  {name:"get_set_piece_takers",title:"Set-piece takers",description:"Penalty, corner and direct free-kick responsibilities where the official FPL feed publishes ordering fields. Optionally supply team_id."},
  {name:"get_tactical_roles",title:"Tactical roles",description:"Investigate attacking defenders, position and role changes using available statistics; tactical interpretation requires corroborating team-news sources."},
  {name:"get_team_analysis",title:"Team analysis",description:"Team attacking and defensive performance using player and fixture statistics. Supply team_id."},
  {name:"get_fixture_analysis",title:"Fixture analysis",description:"Fixture difficulty analysis combining official FDR with transparent custom factors. Supply team_id or team_ids."},
  {name:"get_fixture_runs",title:"Fixture runs",description:"Compare upcoming fixture schedules for one or more teams. Supply team_ids."},
  {name:"get_disciplinary_risk",title:"Disciplinary risk",description:"Yellow cards, red cards and suspension/availability signals. Optionally supply player_id or team_id."},
  {name:"get_price_predictions",title:"Price predictions",description:"Assess price-change risk using ownership and available transfer data; estimates must be labelled uncertain."},
  {name:"calculate_selling_price",title:"Selling price",description:"Calculate FPL selling value from purchase price and current price. Supply player_id and optionally purchase_price_tenths."},
  {name:"analyse_transfer",title:"Transfer analysis",description:"Evaluate a proposed transfer using player data, fixtures, minutes and budget. Supply transfer_out_id and transfer_in_id."},
  {name:"find_transfer_targets",title:"Transfer targets",description:"Find replacement candidates by position, budget and performance. Supply player_id or position; optional bank_m."},
  {name:"optimise_squad",title:"Squad optimisation",description:"Evaluate squad composition and identify improvements from a public FPL Team ID. Supply team_id."},
  {name:"recommend_starting_xi",title:"Starting XI",description:"Recommend the strongest legal starting XI from a public FPL Team ID. Supply team_id and optional gameweek."},
  {name:"recommend_captain",title:"Captain recommendation",description:"Rank captain and vice-captain options using expected opportunity, form and fixtures. Supply team_id."},
  {name:"evaluate_transfer_hit",title:"Transfer hit evaluation",description:"Estimate whether a points hit is justified over a stated horizon. Supply transfer_out_id, transfer_in_id and optional hit_cost."},
  {name:"analyse_chip_strategy",title:"Chip strategy",description:"Evaluate Wildcard, Free Hit, Bench Boost and Triple Captain timing against fixtures and squad state. Supply team_id and optional chip."},
  {name:"get_blank_double_gameweeks",title:"Blank and double gameweeks",description:"Identify blank and double gameweeks from the official fixture calendar."},
  {name:"get_fpl_community_consensus",title:"FPL community consensus",description:"Summarise FPL analyst opinions from connected/public X and Reddit sources with citations and timestamps. External social-source ingestion is not yet configured."},
  {name:"get_differentials",title:"Differentials",description:"Find low-ownership players with useful minutes, underlying statistics and fixtures. Optional position and limit."},
  {name:"predict_player_points",title:"Player points prediction",description:"Estimate expected FPL points with explicit assumptions and uncertainty. Supply player_id and optional gameweeks."},
  {name:"analyse_rank_strategy",title:"Rank strategy",description:"Assess risk, ownership and differential strategy for a public FPL manager entry. Supply team_id."}
];

async function execute(name:string,a:any) {
  const b=await base();
  const all=b.elements;
  const fixtures=()=>get<any[]>("fixtures/");
  const find=(id:number)=>{const p=all.find(x=>x.id===id);if(!p)throw new Error(`Unknown player ID ${id}`);return p;};
  switch(name) {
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
      return {player:playerCard(find(a.player_id),b),recent_history:s.history?.slice(-(a.gameweeks ?? 5)) ?? []};
    }
    case "get_injury_report": {
      const ps=a.player_id?[find(a.player_id)]:all.filter(p=>!a.team_id||p.team===a.team_id).filter(p=>p.status!=="a"||p.news);
      return {players:ps.map(p=>({name:p.web_name,team:b.teams.find(t=>t.id===p.team)?.name,status:p.status,chance_of_playing_next_round:p.chance_of_playing_next_round,news:p.news})),caveat:"FPL availability fields may lag press conferences; verify late team news."};
    }
    case "get_set_piece_takers": {
      const ps=all.filter(p=>(!a.team_id||p.team===a.team_id)&&(p.penalties_order||p.corners_and_indirect_freekicks_order||p.direct_freekicks_order));
      return {players:ps.map(p=>({name:p.web_name,team:b.teams.find(t=>t.id===p.team)?.name,penalties_order:p.penalties_order,corners_and_indirect_freekicks_order:p.corners_and_indirect_freekicks_order,direct_freekicks_order:p.direct_freekicks_order})),note:"Ordering fields are official FPL feed indicators, not a guarantee the player takes the next set piece."};
    }
    case "get_disciplinary_risk": {
      const ps=a.player_id?[find(a.player_id)]:all.filter(p=>(!a.team_id||p.team===a.team_id)&&(p.yellow_cards||p.red_cards));
      return {players:ps.map(p=>({name:p.web_name,yellow_cards:p.yellow_cards,red_cards:p.red_cards,status:p.status,news:p.news}))};
    }
    case "get_team_analysis": {
      if(!a.team_id) throw new Error("team_id is required");
      const ps=all.filter(p=>p.team===a.team_id);
      return {team:b.teams.find(t=>t.id===a.team_id),squad_summary:{goals:ps.reduce((s,p)=>s+p.goals_scored,0),assists:ps.reduce((s,p)=>s+p.assists,0),clean_sheets:ps.reduce((s,p)=>s+p.clean_sheets,0),xG:ps.reduce((s,p)=>s+num(p.expected_goals),0),xA:ps.reduce((s,p)=>s+num(p.expected_assists),0)},top_players:ps.sort((x,y)=>y.total_points-x.total_points).slice(0,8).map(p=>playerCard(p,b))};
    }
    case "get_fixture_analysis":
    case "get_fixture_runs":
    case "get_blank_double_gameweeks": {
      const fs=await fixtures();
      if(name==="get_blank_double_gameweeks") {
        const counts=new Map<number,number>(); for(const f of fs) if(f.event) counts.set(f.event,(counts.get(f.event)??0)+1);
        const teams=b.teams.map(t=>({team:t.name,by_gameweek:fs.filter(f=>f.team_h===t.id||f.team_a===t.id).reduce((m:any,f)=>{if(f.event)(m[f.event]??=[]).push({opponent:b.teams.find(x=>x.id===(f.team_h===t.id?f.team_a:f.team_h))?.name,home:f.team_h===t.id});return m;},{})}));
        return {gameweeks:Array.from(counts.entries()).sort((x,y)=>x[0]-y[0]).map(([gameweek,fixture_count])=>({gameweek,fixture_count})),teams,interpretation:"A team's missing fixture in a gameweek with other scheduled matches indicates a likely blank; multiple fixtures indicate a double."};
      }
      const ids=a.team_ids??(a.team_id?[a.team_id]:[]);
      if(!ids.length) throw new Error("Supply team_id or team_ids.");
      return {teams:ids.map((id:number)=>({team:b.teams.find(t=>t.id===id),fixtures:fs.filter(f=>(f.team_h===id||f.team_a===id)&&f.event>=((b.events.find(e=>e.is_current)?.id??1))).slice(0, name==="get_fixture_runs"?6:3).map(f=>({...f,opponent:b.teams.find(t=>t.id===(f.team_h===id?f.team_a:f.team_h))?.name,home:f.team_h===id}))}))};
    }
    case "get_differentials": {
      return {players:all.filter(p=>(!a.position||p.element_type===positionMap[a.position])&&num(p.selected_by_percent)<=10&&p.minutes>=180).sort((x,y)=>y.total_points-x.total_points).slice(0,a.limit??15).map(p=>playerCard(p,b)),ownership_threshold_pct:10};
    }
    case "find_transfer_targets": {
      const source=a.player_id?find(a.player_id):null;
      const positionMap: Record<string,number> = {goalkeeper:1,defender:2,midfielder:3,forward:4};
      const positionId=source?.element_type??(a.position ? positionMap[a.position] : undefined);
      if(!positionId) throw new Error("Supply player_id or position.");
      const budget=(source?.now_cost??300)+(a.bank_m??0)*10;
      return {targets:all.filter(p=>p.element_type===positionId&&p.now_cost<=budget&&p.minutes>=90).sort((x,y)=>y.total_points-x.total_points).slice(0,a.limit??15).map(p=>playerCard(p,b)),budget_m:budget/10,note:"Ranked by season points; fixture and minutes-adjusted projections are not yet applied."};
    }
    case "predict_player_points": {
      if(!a.player_id) throw new Error("player_id is required");
      const p=find(a.player_id); const baseline=num(p.points_per_game);
      return {player:playerCard(p,b),baseline_points_per_game:baseline,estimate_next_gameweek:baseline,method:"Season points per game baseline only",confidence:"Low",warning:"This is not yet the Cortex predictive model. It does not adjust for expected minutes, opponent, role, injuries or uncertainty."};
    }
    case "calculate_selling_price": {
      if(!a.player_id) throw new Error("player_id is required");
      const p=find(a.player_id); const purchase=a.purchase_price_tenths;
      if(typeof purchase!=="number") throw new Error("purchase_price_tenths is required (e.g. 75 for £7.5m).");
      const gain=p.now_cost-purchase;
      return {player:p.web_name,current_price_m:p.now_cost/10,purchase_price_m:purchase/10,selling_price_tenths:purchase+Math.floor(Math.max(0,gain)/2),selling_price_m:(purchase+Math.floor(Math.max(0,gain)/2))/10,rule:"FPL returns half of a price rise, rounded down to the nearest £0.1m."};
    }
    default:
      return {status:"module_not_implemented",tool:name,required_inputs:a,available_data:"Official FPL bootstrap, fixtures and player-summary endpoints",message:"This tool is registered in the agreed Cortex interface, but its analysis module is not implemented yet. It will not fabricate data. It will be enabled after the relevant data source and tested logic are added."};
  }
}

const handler=createMcpHandler((server)=>{
  for(const d of definitions) {
    server.registerTool(d.name,{title:d.title,description:d.description,inputSchema:common},async(args:any)=>{
      try { return output(await execute(d.name,args)); }
      catch(e) { return failure(e); }
    });
  }
});
export {handler as GET,handler as POST};
