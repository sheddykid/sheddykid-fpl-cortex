import type { VercelRequest, VercelResponse } from "../src/vercel-types.js";
import { authenticateBearer } from "../src/fpl/auth.js";
import { checked, getDb } from "../src/fpl/db.js";

export const config = { maxDuration: 60 };
const API = "https://fantasy.premierleague.com/api";
const headers = { "User-Agent": "FPLCortex/1.0", "Accept": "application/json" };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (req.method !== "POST") { res.setHeader("Allow","POST"); return res.status(405).json({error:"Method not allowed."}); }
    const identity = await authenticateBearer(req.headers.authorization);
    if (!identity) return res.status(401).json({error:"A valid Supabase Auth bearer token is required."});
    const managerId=Number(req.body?.team_id);
    if(!Number.isSafeInteger(managerId)||managerId<=0) return res.status(400).json({error:"A valid FPL team ID is required."});
    const linked=await checked<any>(getDb().from("managers").select("fpl_manager_id").eq("fpl_manager_id",managerId).eq("owner_user_id",identity.userId).maybeSingle());
    if(!linked)return res.status(403).json({error:"That FPL team is not linked to this account."});
    const [bootstrapResponse,historyResponse]=await Promise.all([
      fetch(API+"/bootstrap-static/",{headers,cache:"no-store"}),
      fetch(API+"/entry/"+managerId+"/history/",{headers,cache:"no-store"})
    ]);
    if(!bootstrapResponse.ok||!historyResponse.ok)return res.status(502).json({error:"Official FPL review data is temporarily unavailable."});
    const [bootstrap,history]=await Promise.all([bootstrapResponse.json(),historyResponse.json()]);
    const finished=(bootstrap.events??[]).filter((event:any)=>event.finished).map((event:any)=>Number(event.id));
    const weeks=(history.current??[]).filter((week:any)=>finished.includes(Number(week.event))).sort((a:any,b:any)=>Number(a.event)-Number(b.event)).slice(-1);
    const reviews=await Promise.all(weeks.map(async(week:any)=>{
      const [picksResponse,liveResponse]=await Promise.all([
        fetch(API+`/entry/${managerId}/event/${week.event}/picks/`,{headers,cache:"no-store"}),
        fetch(API+`/event/${week.event}/live/`,{headers,cache:"no-store"})
      ]);
      if(!picksResponse.ok||!liveResponse.ok)return {gameweek:week.event,available:false,points:week.points,notes:["Official picks or live match data is not available yet."]};
      const [picks,live]=await Promise.all([picksResponse.json(),liveResponse.json()]);
      const liveById=new Map((live.elements??[]).map((item:any)=>[Number(item.id),Number(item.stats?.total_points??0)]));
      type SelectedPick={id:number;position:number;multiplier:number;captain:boolean;vice:boolean;points:number};
      const selected:SelectedPick[]=(picks.picks??[]).map((pick:any)=>({id:Number(pick.element),position:Number(pick.position),multiplier:Number(pick.multiplier??0),captain:Boolean(pick.is_captain),vice:Boolean(pick.is_vice_captain),points:liveById.get(Number(pick.element))??0}));
      const actualXi=selected.filter((p:SelectedPick)=>p.multiplier>0).reduce((sum:number,p:SelectedPick)=>sum+p.points*p.multiplier,0);
      const captain=selected.find((p:SelectedPick)=>p.captain);
      const captainEligible=selected.filter((p:SelectedPick)=>p.position<=11);
      const bestOwned=captainEligible.reduce((best:SelectedPick,p:SelectedPick)=>p.points>best.points?p:best,captainEligible[0]??{id:0,position:0,multiplier:0,captain:false,vice:false,points:0});
      const benchPoints=selected.filter((p:SelectedPick)=>p.position>11&&p.multiplier===0).reduce((sum:number,p:SelectedPick)=>sum+p.points,0);
      const captainGap=captain?Math.max(0,bestOwned.points-captain.points):0;
      const notes:string[]=[];
      if(benchPoints>=8)notes.push(`${benchPoints} points were left on the bench before automatic substitutions.`);
      if(captain&&captainGap>=4)notes.push(`Captain returned ${captainGap} fewer points than your highest-scoring selected player.`);
      if(!notes.length)notes.push("No major bench or captain warning was detected from the official gameweek data.");
      return {gameweek:week.event,available:true,points:week.points,actual_xi_points:actualXi,bench_points:benchPoints,captain_name:bootstrap.elements?.find((p:any)=>p.id===captain?.id)?.web_name??"Unknown",captain_points:captain?.points??0,best_owned_player:bootstrap.elements?.find((p:any)=>p.id===bestOwned.id)?.web_name??"Unknown",best_owned_points:bestOwned.points,transfers_made:week.event_transfers,transfer_cost:week.event_transfers_cost,notes};
    }));
    return res.status(200).json({team_id:managerId,reviewed_at:new Date().toISOString(),completed_gameweeks:reviews.length,reviews});
  } catch(error) {
    return res.status(500).json({error:error instanceof Error?error.message:"Unable to build automatic FPL performance review."});
  }
}
