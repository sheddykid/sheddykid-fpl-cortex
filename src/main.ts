import { createClient, type Session } from "@supabase/supabase-js";
import { z } from "zod";
import "./site.css";
import { pageMarkup } from "./pages/index.js";

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("The FPL Cortex app root is missing.");

type Theme = "dark" | "light";
const themePreferenceKey = "fpl-cortex-theme-preference";
const savedThemePreference = localStorage.getItem(themePreferenceKey);
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
let hasUserThemePreference = savedThemePreference === "light" || savedThemePreference === "dark";
const initialTheme: Theme = savedThemePreference === "light" || savedThemePreference === "dark"
  ? savedThemePreference
  : systemTheme.matches ? "dark" : "light";

const applyTheme = (theme: Theme) => {
  document.documentElement.dataset.theme = theme;
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColor) themeColor.content = theme === "light" ? "#f5f8f5" : "#081522";
  const button = document.getElementById("theme-toggle");
  if (button) {
    button.textContent = theme === "dark" ? "☼ Light mode" : "☾ Dark mode";
    button.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  }
};

const setThemePreference = (theme: Theme) => {
  localStorage.setItem(themePreferenceKey, theme);
  hasUserThemePreference = true;
  applyTheme(theme);
};

applyTheme(initialTheme);
systemTheme.addEventListener("change", event => {
  if (!hasUserThemePreference) applyTheme(event.matches ? "dark" : "light");
});

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  app.innerHTML = `
    <main class="setup-error">
      <p class="eyebrow">FPL CORTEX</p>
      <h1>Site configuration is incomplete</h1>
      <p>Set the public Supabase URL and publishable key in the Vercel build environment.</p>
    </main>
  `;
}

const linkedManagerSchema = z.object({
  fpl_manager_id: z.number().int(),
  display_name: z.string().nullable(),
  created_at: z.string()
});

const managersResponseSchema = z.object({
  managers: z.array(linkedManagerSchema)
});

const teamResponseSchema = z.object({
  manager: linkedManagerSchema,
  season_id: z.number().int(),
  current_gameweek: z.number().int().nullable(),
  live: z.object({
    gameweek: z.number().int().nullable(),
    points: z.number().nullable(),
    overall_points: z.number().nullable(),
    overall_rank: z.number().nullable(),
    gameweek_rank: z.number().nullable(),
    bank_m: z.number().nullable(),
    free_transfers: z.number().int().nullable().optional()
  }).nullable().optional(),
  last_synced_at: z.string().nullable(),
  latest_snapshot: z.object({
    gameweek: z.number().int(),
    snapshot_type: z.string(),
    captured_at: z.string(),
    bank_m: z.number().nullable(),
    team_value_m: z.number().nullable(),
    active_chip: z.string().nullable(),
    squad: z.array(z.object({
      position_in_squad: z.number().int(),
      multiplier: z.number().int(),
      is_captain: z.boolean(),
      is_vice_captain: z.boolean(),
      selling_price_tenths: z.number().nullable().optional(),
      player: z.object({
        web_name: z.string(),
        element_type: z.number().int(),
        price_m: z.number(),
        status: z.string(),
        fpl_player_id: z.number().int(),
        chance_of_playing_next_round: z.number().nullable().optional(),
        yellow_cards: z.number().int().optional(),
        red_cards: z.number().int().optional(),
        team: z.object({
          name: z.string(),
          short_name: z.string()
        }).nullable()
      }).nullable()
    }))
  }).nullable(),
  recent_gameweeks: z.array(z.object({
    gameweek: z.number().int(),
    points: z.number(),
    points_on_bench: z.number().nullable().optional(),
    transfers_made: z.number().optional(),
    transfer_cost: z.number().optional(),
    overall_rank: z.number().nullable().optional(),
    gameweek_rank: z.number().nullable().optional()
  }).passthrough())
}).passthrough();

const playerCardSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  team: z.string(),
  position: z.string(),
  price_m: z.number(),
  points_per_game: z.number(),
  form: z.number(),
  minutes: z.number(),
  ownership_pct: z.number(),
  status: z.string(),
  chance_of_playing_next_round: z.number().nullable(),
  bonus: z.number().optional(),
  clean_sheets: z.number().optional(),
  yellow_cards: z.number().optional(),
  defcon_points: z.number().nullable().optional(),
  set_piece_score: z.number().optional(),
  set_piece_roles: z.string().optional()
}).passthrough();

const plannedPlayerSchema = z.object({
  player: playerCardSchema,
  recommendation_score: z.number(),
  score_components: z.object({
    season_output: z.number(),
    recent_form: z.number(),
    attacking_involvement: z.number(),
    target_fixtures: z.number(),
    team_form: z.number(),
    opponent_defence_form: z.number(),
    set_piece_involvement: z.number(),
    availability: z.number(),
    minutes_reliability: z.number()
  }).passthrough().nullable(),
  availability_probability: z.number(),
  rotation_security: z.number().optional(),
  rotation_risk: z.enum(["High", "Moderate", "Low"]).optional(),
  target_gameweek_fixtures: z.array(z.object({
    gameweek: z.number().int(),
    opponent: z.string(),
    home: z.boolean(),
    difficulty: z.number()
  }).passthrough())
}).passthrough();

const gameweekPlanSchema = z.object({
  gameweek: z.number().int(),
  squad_gameweek: z.number().int(),
  manager: z.string().nullable(),
  rank: z.number().nullable(),
  overall_points: z.number().nullable(),
  bank_m: z.number().nullable(),
  formation: z.string(),
  score_method: z.string(),
  captain: z.object({
    player: plannedPlayerSchema,
    vice_captain: plannedPlayerSchema.nullable(),
    shortlist: z.array(plannedPlayerSchema)
  }).passthrough(),
  starting_xi: z.array(plannedPlayerSchema),
  bench: z.array(plannedPlayerSchema),
  transfers: z.object({
    suggestions: z.array(z.object({
      outgoing: playerCardSchema,
      incoming: playerCardSchema,
      selling_price_m: z.number(),
      available_budget_m: z.number(),
      score_gain: z.number(),
      target_fixtures: z.array(z.object({
        gameweek: z.number().int(),
        opponent: z.string(),
        home: z.boolean(),
        difficulty: z.number()
      }).passthrough())
    }).passthrough()),
    free_transfers: z.number().int().nullable().optional(),
    policy: z.string()
  }).passthrough(),
  differential_recommendations: z.array(z.object({
    outgoing: plannedPlayerSchema,
    incoming: plannedPlayerSchema,
    ownership_pct: z.number(),
    price_m: z.number(),
    score_gain: z.number(),
    target_fixtures: z.array(z.object({
      gameweek: z.number().int(),
      opponent: z.string(),
      home: z.boolean(),
      difficulty: z.number()
    }).passthrough()),
    reason: z.string()
  }).passthrough()),
  all_target_fixtures: z.array(z.object({
    gameweek: z.number().int(),
    home_team: z.string(),
    away_team: z.string(),
    home_difficulty: z.number(),
    away_difficulty: z.number(),
    kickoff_time: z.string().nullable().optional(),
    finished: z.boolean()
  }).passthrough()),
  fixtures: z.array(z.object({
    team: z.string(),
    gameweek: z.number().int(),
    opponent: z.string(),
    home: z.boolean(),
    difficulty: z.number()
  }).passthrough()),
  team_form: z.array(z.object({
    team: z.string(),
    team_id: z.number().int(),
    played: z.number().int(),
    form: z.string(),
    wins: z.number().int(),
    draws: z.number().int(),
    losses: z.number().int(),
    goals_for: z.number().int(),
    goals_against: z.number().int(),
    points: z.number().int(),
    matches: z.array(z.object({
      gameweek: z.number().int(),
      opponent: z.string(),
      home: z.boolean(),
      result: z.string(),
      goals_for: z.number().int(),
      goals_against: z.number().int()
    }))
  }).passthrough()),
  team_form_updated_at: z.string(),
  form: z.array(plannedPlayerSchema),
  injury_watch: z.array(z.object({
    player: playerCardSchema,
    status: z.string(),
    chance_of_playing_next_round: z.number().nullable(),
    news: z.string()
  }).passthrough()),
  set_piece_takers: z.array(z.object({
    player: playerCardSchema,
    penalties_order: z.number().nullable(),
    corners_and_indirect_freekicks_order: z.number().nullable(),
    direct_freekicks_order: z.number().nullable()
  }).passthrough()),
  rank_context: z.object({
    overall_rank: z.number().nullable(),
    overall_points: z.number().nullable(),
    saved_captain: playerCardSchema.nullable(),
    low_ownership_options: z.array(plannedPlayerSchema)
  }).passthrough(),
  chips: z.object({
    active_chip: z.string().nullable(),
    used_chips: z.array(z.object({ chip: z.string(), gameweek: z.number().int() }).passthrough()),
    upcoming_fixture_counts: z.array(z.object({
      gameweek: z.number().int(),
      fixtures: z.array(z.object({
        team: z.string(),
        player: z.string(),
        fixture_count: z.number().int()
      }).passthrough())
    }).passthrough())
  }).passthrough(),
  evidence_coverage: z.object({
    applied: z.array(z.object({ tool: z.string(), reason: z.string() }).passthrough()),
    not_applicable: z.array(z.object({ tool: z.string(), reason: z.string() }).passthrough()),
    unavailable: z.array(z.object({ tool: z.string(), reason: z.string() }).passthrough())
  }).passthrough(),
  notes: z.array(z.string())
}).passthrough();

const recommendationPerformanceSchema = z.object({
  team_id: z.number().int(),
  tracked_gameweeks: z.number().int(),
  snapshots: z.array(z.object({
    gameweek: z.number().int(),
    generated_at: z.string(),
    deadline_time: z.string().nullable(),
    formation: z.string(),
    recommended_chip: z.string(),
    recommended_chip_reason: z.string(),
    actual_chip: z.string().nullable(),
    chip_match: z.boolean().nullable(),
    starting_xi_points: z.number().nullable(),
    bench_points: z.number().nullable(),
    captain_name: z.string().nullable(),
    captain_points: z.number().nullable(),
    official_team_points: z.number().nullable(),
    selection_hit_rate: z.number().nullable().optional(),
    captain_hit: z.boolean().nullable().optional(),
    finished: z.boolean(),
    evaluated: z.boolean(),
    status: z.string(),
    starting_xi: z.array(z.object({ name: z.string(), actual_points: z.number().nullable() }).passthrough()),
    bench: z.array(z.object({ name: z.string(), actual_points: z.number().nullable() }).passthrough())
  }).passthrough()),
  accuracy: z.object({
    evaluated_gameweeks: z.number().int(),
    starting_player_hit_rate: z.number().nullable(),
    captain_hit_rate: z.number().nullable()
  }).optional(),
  historical_transfer_reviews: z.array(z.object({
    gameweek: z.number().int(), generated_at: z.string(), summary: z.string().nullable(), evaluated: z.boolean(),
    recommendations: z.array(z.object({ rank: z.number(), incoming_name: z.string(), outgoing_name: z.string(), incoming_points: z.number().nullable(), outgoing_points: z.number().nullable(), incoming_minutes: z.number().nullable(), outgoing_minutes: z.number().nullable(), points_difference: z.number().nullable(), actually_made: z.boolean() }))
  })).optional()
}).passthrough();

const transferDecisionHistorySchema = z.object({
  runs: z.array(z.object({ id: z.string(), gameweek: z.number(), generated_at: z.string(), summary: z.string().nullable(), status: z.string(), decisions: z.array(z.object({ id: z.string(), rank_order: z.number(), action: z.string(), recommendation: z.record(z.string(), z.unknown()), rationale: z.record(z.string(), z.unknown()), confidence: z.number().nullable(), expected_points: z.number().nullable(), accepted: z.boolean().nullable(), actualised_at: z.string().nullable(), created_at: z.string() }).passthrough()) }).passthrough()),
  actual_transfers: z.array(z.object({ gameweek: z.number(), chip: z.string().nullable().optional(), transfer_time: z.string().nullable(), outgoing: playerCardSchema.nullable(), incoming: playerCardSchema.nullable(), selling_price_m: z.number().nullable(), purchase_price_m: z.number().nullable() }).passthrough())
}).passthrough();

const playerDirectorySchema = z.object({
  players: z.array(playerCardSchema.extend({
    player_id: z.number().int(),
    team_id: z.number().int(),
    position_id: z.number().int(),
    expected_goal_involvements: z.number(),
    selected_by_percent: z.number(),
    availability_probability: z.number(),
    defcon_points: z.number().nullable().optional()
  }).passthrough()),
  teams: z.array(z.object({
    id: z.number().int(),
    name: z.string(),
    short_name: z.string()
  }).passthrough()),
  page: z.number().int(),
  page_size: z.number().int(),
  total: z.number().int(),
  total_pages: z.number().int()
}).passthrough();

const playerFormSchema = z.object({
  player: playerCardSchema,
  recent_history: z.array(z.object({
    round: z.number().int(),
    opponent: z.string(),
    total_points: z.number(),
    minutes: z.number(),
    was_home: z.boolean(),
    goals_scored: z.number(),
    assists: z.number(),
    bonus: z.number()
  }).passthrough())
}).passthrough();

const injuryReportSchema = z.object({
  players: z.array(z.object({
    player_id: z.number().int().optional(),
    name: z.string(),
    team: z.string().optional(),
    status: z.string(),
    chance_of_playing_next_round: z.number().nullable(),
    news: z.string()
  }).passthrough()),
  recent_changes: z.array(z.object({ player_id: z.number().int(), name: z.string(), team: z.string(), severity: z.string(), summary: z.string(), changed_at: z.string() }).passthrough()).optional(),
  journalist_news: z.array(z.object({
    id: z.string(), author: z.string(), handle: z.string(), source: z.string(),
    title: z.string(), excerpt: z.string(), url: z.string(), published_at: z.string().nullable(),
    classification: z.enum(["reported", "commentary"])
  }).passthrough()).optional(),
  monitor_checked_at: z.string().nullable().optional(),
  caveat: z.string().optional()
}).passthrough();

const setPieceReportSchema = z.object({
  players: z.array(z.object({
    player_id: z.number().int().optional(),
    name: z.string(),
    team: z.string().optional(),
    penalties_order: z.number().nullable(),
    corners_and_indirect_freekicks_order: z.number().nullable(),
    direct_freekicks_order: z.number().nullable()
  }).passthrough()),
  note: z.string().optional()
}).passthrough();


const gameweekEventsSchema = z.object({
  events: z.array(z.object({
    id: z.number().int(),
    deadline_time: z.string().nullable(),
    is_current: z.boolean(),
    is_next: z.boolean()
  }))
});

const managerReviewSchema=z.object({team_id:z.number(),reviewed_at:z.string(),completed_gameweeks:z.number(),reviews:z.array(z.object({gameweek:z.number(),available:z.boolean(),points:z.number(),actual_xi_points:z.number().optional(),bench_points:z.number().optional(),captain_name:z.string().optional(),captain_points:z.number().optional(),best_owned_player:z.string().optional(),best_owned_points:z.number().optional(),transfers_made:z.number().nullable().optional(),transfer_cost:z.number().nullable().optional(),notes:z.array(z.string())}))});
const fplTrendSchema = z.object({
  manager: z.string(),
  managerId: z.number().int(),
  overallRank: z.number().nullable(),
  previousGameweekRank: z.number().nullable(),
  previousGameweek: z.number().nullable(),
  nigeriaRank: z.number().nullable(),
  nigeriaRankChange: z.number().nullable(),
  totalPoints: z.number().nullable(),
  profileUrl: z.string().url(),
  updatedAt: z.string(),
  gameweeks: z.array(z.object({
    gameweek: z.number().int(),
    overallRank: z.number(),
    previousRank: z.number().nullable(),
    points: z.number(),
    totalPoints: z.number(),
    isCurrent: z.boolean().optional()
  }))
});
type FplTrendData = z.infer<typeof fplTrendSchema>;

type PageId = "overview" | "planner" | "players" | "transfer-lab" | "fixtures" | "rank" | "injuries" | "news-inbox" | "set-pieces" | "form" | "performance" | "watchlist";
type LinkedManager = z.infer<typeof linkedManagerSchema>;
type TeamData = z.infer<typeof teamResponseSchema>;
type TransferLabSlot = NonNullable<TeamData["latest_snapshot"]>["squad"][number];
type GameweekPlan = z.infer<typeof gameweekPlanSchema>;
type PlayerDirectory = z.infer<typeof playerDirectorySchema>;

const pageDetails: Record<PageId, { label: string; title: string; subtitle: string }> = {
  overview: { label: "OVERVIEW", title: "Your season, in focus.", subtitle: "A clear view of your FPL team and recent results." },
  planner: { label: "GAMEWEEK PLANNER", title: "Build your next move.", subtitle: "A team-specific plan for the upcoming gameweek, with evidence and caveats." },
  players: { label: "PLAYER DIRECTORY", title: "Explore every player.", subtitle: "Search the current FPL player pool and filter by role, availability and stats." },
  "transfer-lab": { label: "TRANSFER LAB", title: "Test a transfer first.", subtitle: "Compare an outgoing and incoming player before you commit on the official FPL site." },
  fixtures: { label: "FIXTURES & TEAMS", title: "Read the fixture slate.", subtitle: "Upcoming opponents, home/away context and official FPL difficulty." },
  rank: { label: "RANK & CHIPS", title: "Plan the season strategy.", subtitle: "Rank context, ownership, chip history and squad fixture coverage." },
  injuries: { label: "AVAILABILITY", title: "Check player availability.", subtitle: "Official FPL availability and news for flagged players across the league." },
  "news-inbox": { label: "NEWS INBOX", title: "The latest player news.", subtitle: "A priority inbox for updates affecting your squad and tracked watchlist players." },
  "set-pieces": { label: "SET PIECES", title: "Track set-piece roles.", subtitle: "Published penalty, corner and free-kick ordering signals across the player pool." },
  form: { label: "PLAYER FORM", title: "Review recent returns.", subtitle: "Search any player and inspect their recent FPL match history." },
  performance: { label: "PERFORMANCE REVIEW", title: "Understand your recent results.", subtitle: "Review points, bench returns, transfer costs and rank movement across your latest completed gameweeks." },
  watchlist: { label: "RECOMMENDED WATCHLIST", title: "Players Cortex wants you to monitor.", subtitle: "Transfer targets and emerging options selected from your squad, budget, fixtures and availability." },
};

const pageNavigation: Array<{ id: PageId; label: string; section: string }> = [
  { id: "overview", label: "Overview", section: "Workspace" },
  { id: "planner", label: "Gameweek planner", section: "Workspace" },
  { id: "players", label: "All players", section: "Squad tools" },
  { id: "transfer-lab", label: "Transfer lab", section: "Squad tools" },
  { id: "watchlist", label: "Recommended watchlist", section: "Squad tools" },
  { id: "fixtures", label: "Fixtures & teams", section: "Analysis" },
  { id: "rank", label: "Rank & chips", section: "Analysis" },
  { id: "injuries", label: "Injury watch", section: "Analysis" },
  { id: "news-inbox", label: "News inbox", section: "Analysis" },
  { id: "set-pieces", label: "Set pieces", section: "Analysis" },
  { id: "form", label: "Player form", section: "Analysis" },
  { id: "performance", label: "Performance review", section: "Analysis" }
];

if (supabaseUrl && supabasePublishableKey && location.pathname === "/oauth/consent") {
  void startOAuthConsent(app, supabaseUrl, supabasePublishableKey);
} else if (supabaseUrl && supabasePublishableKey) startApp(app);

async function startOAuthConsent(root: HTMLDivElement, url: string, key: string) {
  const supabase = createClient(url, key, { auth: { flowType: "pkce", persistSession: true, detectSessionInUrl: true } });
  const authorizationId = new URLSearchParams(location.search).get("authorization_id");
  if (!authorizationId) {
    root.innerHTML = `<main class="setup-error"><h1>OAuth request is incomplete</h1><p>Return to your MCP client and try connecting again.</p></main>`;
    return;
  }
  const oauth = (supabase.auth as typeof supabase.auth & { oauth: {
    getAuthorizationDetails(id: string): Promise<{ data: any; error: any }>;
    approveAuthorization(id: string): Promise<{ data: { redirect_url: string } | null; error: any }>;
    denyAuthorization(id: string): Promise<{ data: { redirect_url: string } | null; error: any }>;
  } }).oauth;
  const render = (message = "") => {
    root.innerHTML = `<main class="setup-error"><p class="eyebrow">FPL CORTEX · MCP ACCESS</p><h1>Connect an AI client</h1><p id="oauth-message">${message || "Sign in to review the access request."}</p><div id="oauth-content"></div></main>`;
  };
  const loadRequest = async () => {
    const { data, error } = await oauth.getAuthorizationDetails(authorizationId);
    if (error || !data) { render(error?.message ?? "This OAuth request has expired."); return; }
    const details = data as any;
    const scope = String(details.scope ?? "").trim();
    const content = document.getElementById("oauth-content");
    if (!content) return;
    content.innerHTML = `<p><strong>${String(details.client_name ?? details.client_id ?? "The MCP client")}</strong> is requesting access to your FPL Cortex account.</p><p>Requested scopes: ${scope || "account access"}</p><div class="account-tools"><button id="oauth-approve" class="button button-primary">Approve</button><button id="oauth-deny" class="button">Deny</button></div>`;
    document.getElementById("oauth-approve")?.addEventListener("click", async () => {
      const result = await oauth.approveAuthorization(authorizationId);
      if (result.error || !result.data?.redirect_url) { render(result.error?.message ?? "Approval failed."); return; }
      location.href = result.data.redirect_url;
    });
    document.getElementById("oauth-deny")?.addEventListener("click", async () => {
      const result = await oauth.denyAuthorization(authorizationId);
      if (result.error || !result.data?.redirect_url) { render(result.error?.message ?? "Denial failed."); return; }
      location.href = result.data.redirect_url;
    });
  };
  const { data } = await supabase.auth.getSession();
  if (data.session) { render(); await loadRequest(); return; }
  render();
  const content = document.getElementById("oauth-content");
  if (!content) return;
  content.innerHTML = `<form id="oauth-login" class="form-stack"><label for="oauth-email">Email</label><input id="oauth-email" type="email" required autocomplete="email"><label for="oauth-password">Password</label><input id="oauth-password" type="password" required autocomplete="current-password"><button class="button button-primary" type="submit">Sign in to continue</button></form>`;
  document.getElementById("oauth-login")?.addEventListener("submit", async event => {
    event.preventDefault();
    const email = (document.getElementById("oauth-email") as HTMLInputElement).value;
    const password = (document.getElementById("oauth-password") as HTMLInputElement).value;
    const result = await supabase.auth.signInWithPassword({ email, password });
    if (result.error) { render(result.error.message); return; }
    render(); await loadRequest();
  });
}

function startApp(root: HTMLDivElement) {
  const supabase = createClient(supabaseUrl, supabasePublishableKey, {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: "pkce",
      persistSession: true
    }
  });

  let session: Session | null = null;
  let authMode: "signin" | "signup" = "signin";
  let managers: LinkedManager[] = [];
  let selectedManagerId: number | null = null;
  let currentTeam: TeamData | null = null;
  type WatchlistEntry = {
    player_id: number; name: string; team: string; position: string;
    price_m: number; form: number; total_points: number; status: string;
    chance: number | null; added_at: string; checked_at?: string;
    alerts: Array<{ message: string; created_at: string }>;
  };
  let watchlistFormContext = new Map<number, { club: string; opponent: string }>();
  const watchlistKey = () => `fpl-cortex-watchlist:${session?.user.id ?? "signed-out"}:${selectedManagerId ?? "none"}`;
  const readWatchlist = (): WatchlistEntry[] => {
    try {
      const parsed = JSON.parse(localStorage.getItem(watchlistKey()) ?? "[]");
      return Array.isArray(parsed) ? parsed.filter(item => Number.isInteger(item.player_id)).slice(0, 15) : [];
    } catch { return []; }
  };
  const writeWatchlist = (entries: WatchlistEntry[]) => localStorage.setItem(watchlistKey(), JSON.stringify(entries.slice(0, 15)));
  let selectedTransferOutId: number | null = null;
  let transferLabCandidates: PlayerDirectory["players"] = [];
  let transferLabSquad: TransferLabSlot[] | null = null;
  let transferLabStartingIds: number[] = [];
  let transferLabBenchIds: number[] = [];
  let selectedLineupPlayerId: number | null = null;
  let lineupCaptainId: number | null = null;
  let lineupViceCaptainId: number | null = null;
  let substitutionOutgoingId: number | null = null;
  let transferLabBank = 0;
  let transferLabTransfers = 0;
  let autoSyncTimer: number | null = null;
  let autoSyncInFlight = false;
  let startupSyncManagerId: number | null = null;
  let dataRefreshTimer: number | null = null;
  let dataRefreshInFlight = false;
  let teamRequestVersion = 0;
  let pageRequestVersion = 0;
  let gameweekPlan: GameweekPlan | null = null;
  let gameweekPlanPromise: Promise<GameweekPlan> | null = null;
  let playerDirectoryPage = 1;
  let actualTransfersPage = 1;
  let actualTransfersRows: z.infer<typeof transferDecisionHistorySchema>["actual_transfers"] = [];

  let playerSortField = "points";
  let playerSortDirection: "asc" | "desc" = "desc";
  let playerSortTouched = false;
  let teamFormSortField: "team" | "form" | "goals" | "points" = "points";
  let teamFormSortDirection: "asc" | "desc" = "desc";
  let teamFormSortTouched = false;
  let setPieceSortField = "recommendation";
  let setPieceSortDirection: "asc" | "desc" = "desc";
  let setPieceSortTouched = false;
  let latestSetPieceReport: z.infer<typeof setPieceReportSchema> | null = null;
  let latestInjuryReport: z.infer<typeof injuryReportSchema> | null = null;
  let leagueInjuryPage = 1;
  let setPiecePage = 1;
  let activePage: PageId = pageNavigation.some(page => page.id === location.hash.replace(/^#\/?/, ""))
    ? location.hash.replace(/^#\/?/, "") as PageId
    : "overview";
  let mcpRequestId = 0;
  let mcpProtocolVersion: string | null = null;
  let fplTrendLoadedManagerId: number | null = null;
  let fplTrendRequestVersion = 0;
  let fplTrendRefreshTimer: number | null = null;
  let newsInboxRefreshTimer: number | null = null;
  let deadlineRequestVersion = 0;


  const setNotice = (id: string, message: string, kind: "info" | "success" | "error" = "info") => {
    const notice = document.getElementById(id);
    if (!notice) return;
    notice.textContent = message;
    notice.className = `notice notice-${kind}`;
  };

  const setText = (id: string, value: string) => {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  };

  const updateSortHeadingIndicators = (
    selector: string,
    fieldAttribute: string,
    activeField: string,
    direction: "asc" | "desc",
    active: boolean
  ) => {
    document.querySelectorAll<HTMLButtonElement>(selector).forEach(button => {
      button.querySelector(".sort-indicator")?.remove();
      const field = button.getAttribute(fieldAttribute);
      if (!active || field !== activeField) {
        button.removeAttribute("aria-sort");
        return;
      }
      const indicator = document.createElement("span");
      indicator.className = "sort-indicator";
      indicator.setAttribute("aria-hidden", "true");
      indicator.textContent = direction === "desc" ? " ↓" : " ↑";
      button.append(indicator);
      button.setAttribute("aria-sort", direction === "desc" ? "descending" : "ascending");
    });
  };

  // Rolling odometer for FPL points and rank values. The previous value is
  // retained on each element so every page can animate its own copy.
  // Persistent independent rolling wheels for Overview rank and other odometer stats.
  const setOdometer = (id: string, value: number | null | undefined) => {
    const element = document.getElementById(id);
    if (!element) return;
    if (value === null || value === undefined || !Number.isFinite(value)) {
      element.textContent = "—";
      delete element.dataset.odometerValue;
      return;
    }

    const nextValue = Math.trunc(value);
    const previousValue = element.dataset.odometerValue === undefined
      ? null
      : Number(element.dataset.odometerValue);
    const formatted = nextValue.toLocaleString();
    const nextDigits = String(Math.abs(nextValue));
    const makeWheel = (digit: string) => {
      const wheel = document.createElement("span");
      wheel.className = "planner-odometer-wheel";
      wheel.setAttribute("aria-hidden", "true");
      const track = document.createElement("span");
      track.className = "planner-odometer-track";
      for (let cycle = 0; cycle < 10; cycle += 1) {
        for (let number = 9; number >= 0; number -= 1) {
          const cell = document.createElement("span");
          cell.textContent = String(number);
          track.append(cell);
        }
      }
      const position = 20 + (9 - Number(digit));
      track.style.transform = `translate3d(0, -${position}em, 0)`;
      wheel.dataset.position = String(position);
      wheel.dataset.digit = digit;
      wheel.append(track);
      return wheel;
    };

    const currentDigits = element.dataset.odometerDigits;
    const wheels = Array.from(element.querySelectorAll<HTMLElement>(".planner-odometer-wheel"));
    if (previousValue === null || !Number.isFinite(previousValue) ||
        currentDigits !== nextDigits || wheels.length !== nextDigits.length) {
      const output = document.createDocumentFragment();
      if (nextValue < 0) output.append(document.createTextNode("−"));
      for (let index = 0; index < nextDigits.length; index += 1) {
        if (index > 0 && (nextDigits.length - index) % 3 === 0) {
          output.append(document.createTextNode(","));
        }
        output.append(makeWheel(nextDigits[index]));
      }
      element.replaceChildren(output);
      element.dataset.odometerValue = String(nextValue);
      element.dataset.odometerDigits = nextDigits;
      element.setAttribute("aria-label", formatted);
      return;
    }
    if (previousValue === nextValue) return;

    const direction = nextValue > previousValue ? 1 : -1;
    for (let index = 0; index < nextDigits.length; index += 1) {
      const wheel = wheels[index];
      const track = wheel.querySelector<HTMLElement>(".planner-odometer-track");
      const from = Number(wheel.dataset.digit);
      const to = Number(nextDigits[index]);
      if (!track || from === to) continue;
      const steps = direction < 0
        ? (from - to + 10) % 10
        : (to - from + 10) % 10;
      let position = Number(wheel.dataset.position ?? "20") - direction * steps;
      if (position < 10 || position > 80) {
        position = 40 + (9 - to);
        track.style.transition = "none";
        track.style.transform = `translate3d(0, -${position}em, 0)`;
        void track.offsetHeight;
        track.style.transition = "";
      }
      wheel.dataset.position = String(position);
      wheel.dataset.digit = String(to);
      track.style.transform = `translate3d(0, -${position}em, 0)`;
    }
    element.dataset.odometerValue = String(nextValue);
    element.setAttribute("aria-label", formatted);
  };

  const readJson = async (response: Response): Promise<unknown> => {
    const body = await response.text();
    try {
      const parsed: unknown = JSON.parse(body);
      return parsed;
    } catch {
      throw new Error(`The server returned an unreadable response (HTTP ${response.status}).`);
    }
  };

  const fetchApi = async (path: string, init: RequestInit = {}): Promise<unknown> => {
    if (!session) throw new Error("Sign in to continue.");
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${session.access_token}`);
    if (init.body !== undefined) headers.set("Content-Type", "application/json");

    const response = await fetch(path, { ...init, headers });
    const payload = await readJson(response);
    if (!response.ok) {
      const error = z.object({ error: z.string() }).safeParse(payload);
      throw new Error(error.success ? error.data.error : `The request failed (HTTP ${response.status}).`);
    }
    return payload;
  };

  const parseRpcMessage = (message: unknown, expectedId: number): unknown => {
    const envelope = z.object({
      id: z.union([z.number(), z.string()]),
      result: z.unknown().optional(),
      error: z.object({
        code: z.number().optional(),
        message: z.string()
      }).optional()
    }).passthrough().safeParse(message);

    if (!envelope.success || envelope.data.id !== expectedId) {
      throw new Error("The analysis service returned an unexpected MCP response.");
    }
    if (envelope.data.error) throw new Error(envelope.data.error.message);
    if (!("result" in envelope.data)) {
      throw new Error("The analysis service returned no result.");
    }
    return envelope.data.result;
  };

  const parseEventStream = (body: string, expectedId: number): unknown => {
    for (const event of body.split(/\r?\n\r?\n/)) {
      const data = event.split(/\r?\n/)
        .filter(line => line.startsWith("data:"))
        .map(line => line.slice(5).replace(/^ /, ""))
        .join("\n");
      if (!data) continue;
      let message: unknown;
      try {
        message = JSON.parse(data);
      } catch {
        continue;
      }
      const candidate = z.object({ id: z.union([z.number(), z.string()]) }).passthrough().safeParse(message);
      if (candidate.success && candidate.data.id === expectedId) {
        return parseRpcMessage(message, expectedId);
      }
    }
    throw new Error("The analysis service returned an empty event stream.");
  };

  const mcpRpc = async (
    method: string,
    params: Record<string, unknown> | undefined,
    accessToken: string,
    notification = false
  ): Promise<unknown> => {
    const body: Record<string, unknown> = { jsonrpc: "2.0", method };
    if (params !== undefined) body.params = params;
    const id = notification ? undefined : ++mcpRequestId;
    if (id !== undefined) body.id = id;

    const headers = new Headers({
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    });
    if (mcpProtocolVersion) headers.set("mcp-protocol-version", mcpProtocolVersion);

    const response = await fetch("/api/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify(body)
    });
    if (!response.ok) {
      const payload = await readJson(response);
      const error = z.object({ error: z.string() }).safeParse(payload);
      throw new Error(error.success ? error.data.error : `The analysis service failed (HTTP ${response.status}).`);
    }
    if (notification) return null;

    const responseBody = await response.text();
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("text/event-stream")) {
      if (id === undefined) throw new Error("An MCP response ID was not generated.");
      return parseEventStream(responseBody, id);
    }

    let message: unknown;
    try {
      message = JSON.parse(responseBody);
    } catch {
      throw new Error("The analysis service returned invalid JSON.");
    }
    if (id === undefined) throw new Error("An MCP response ID was not generated.");
    return parseRpcMessage(message, id);
  };

  const callMcpTool = async (
    name: string,
    arguments_: Record<string, unknown> = {}
  ): Promise<unknown> => {
    if (!session) throw new Error("Sign in to view your team.");
    const accessToken = session.access_token;
    const initialized = await mcpRpc("initialize", {
      capabilities: {},
      clientInfo: { name: "fpl-cortex-web", version: "1.0.0" },
      protocolVersion: "2025-06-18"
    }, accessToken);
    const initialization = z.object({ protocolVersion: z.string() }).passthrough().safeParse(initialized);
    if (!initialization.success) throw new Error("The analysis service did not complete MCP initialization.");
    mcpProtocolVersion = initialization.data.protocolVersion;
    await mcpRpc("notifications/initialized", undefined, accessToken, true);

    const result = await mcpRpc("tools/call", {
      arguments: arguments_,
      name
    }, accessToken);
    const toolResult = z.object({
      isError: z.boolean().optional(),
      content: z.array(z.object({
        type: z.string(),
        text: z.string().optional()
      }).passthrough())
    }).passthrough().safeParse(result);
    if (!toolResult.success) throw new Error("The analysis service returned an invalid tool response.");
    const text = toolResult.data.content.find(item => item.type === "text" && item.text)?.text;
    if (!text) throw new Error("The analysis service returned no readable result.");
    if (toolResult.data.isError) throw new Error(text);

    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error("The analysis service returned invalid tool data.");
    }
    const data = z.object({ data: z.unknown() }).passthrough().safeParse(payload);
    if (!data.success) throw new Error("The analysis service returned an unexpected tool payload.");
    return data.data.data;
  };

  let pendingOtpEmail: string | null = null;

  const renderAuth = () => {
    pendingOtpEmail = null;
    root.innerHTML = `
      <main class="auth-layout">
        <section class="auth-story">
          <a class="brand" href="/">
            <span class="brand-mark">FC</span><span>FPL CORTEX</span>
          </a>
          <div class="story-copy">
            <p class="eyebrow">YOUR FPL, IN FOCUS</p>
            <h1>Make your next move with <span>context.</span></h1>
            <p>Bring your squad, form and fixture evidence together in one place.</p>
          </div>
          <p class="story-footnote">Built on official Fantasy Premier League data.</p>
        </section>
        <section class="auth-panel">
          <div class="auth-card">
            <div class="auth-card-top"><p class="eyebrow">WELCOME TO CORTEX</p><button id="theme-toggle" class="theme-toggle" type="button"></button></div>
            <h2 id="auth-title"></h2>
            <p id="auth-description" class="muted"></p>
            <form id="auth-form" class="form-stack">
              <div id="auth-team-field" hidden>
                <label for="auth-manager-id">FPL Team ID</label>
                <input id="auth-manager-id" name="manager_id" type="text" inputmode="numeric" pattern="[0-9]+" autocomplete="off" placeholder="Enter your public FPL Team ID" />
                <p class="field-hint">Your public team ID connects your FPL squad automatically. It is not your FPL password.</p>
              </div>
              <label for="auth-email">Email</label>
              <input id="auth-email" name="email" type="email" autocomplete="email" required />
              <div id="auth-password-field">
                <label for="auth-password">Password</label>
                <input id="auth-password" name="password" type="password" autocomplete="current-password" minlength="8" required />
              </div>
              <div id="auth-confirm-password-field" hidden>
                <label for="auth-confirm-password">Confirm password</label>
                <input id="auth-confirm-password" name="confirm_password" type="password" autocomplete="new-password" minlength="8" />
              </div>
              <button id="auth-submit" class="button button-primary" type="submit"></button>
              <button id="auth-resend" class="text-button" type="button" hidden>Resend verification code</button>
            </form>
            <p id="auth-notice" class="notice" role="status" aria-live="polite"></p>
            <div class="auth-switch">
              <span id="auth-switch-label"></span>
              <button id="auth-switch" class="text-button" type="button"></button>
            </div>
            <p class="privacy-note">Your FPL Team ID links your public squad. FPL Cortex never asks for your official FPL password.</p>
          </div>
        </section>
        <div id="auth-verification-modal" class="auth-modal" hidden role="dialog" aria-modal="true" aria-labelledby="auth-verification-title">
          <div class="auth-modal-backdrop"></div>
          <section class="auth-modal-card">
            <button id="auth-verification-close" class="auth-modal-close" type="button" aria-label="Close">×</button>
            <p class="eyebrow">EMAIL VERIFICATION</p>
            <h2 id="auth-verification-title">Check your inbox</h2>
            <p id="auth-verification-description" class="muted"></p>
            <label for="auth-otp">6-digit verification code</label>
            <input id="auth-otp" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" placeholder="Enter your code" />
            <button id="auth-verify-button" class="button button-primary" type="button">Verify email</button>
            <button id="auth-resend" class="text-button" type="button">Resend code</button>
            <p id="auth-modal-notice" class="notice" role="status" aria-live="polite"></p>
          </section>
        </div>
        <style>
          .auth-modal[hidden]{display:none!important}.auth-modal{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:20px}
          .auth-modal-backdrop{position:absolute;inset:0;background:rgba(2,8,15,.78);backdrop-filter:blur(5px)}
          .auth-modal-card{position:relative;width:min(100%,410px);padding:28px;border:1px solid rgba(148,163,184,.22);border-radius:18px;background:#101f2d;color:#edf4fa;box-shadow:0 24px 80px rgba(0,0,0,.45);display:flex;flex-direction:column;gap:13px}
          .auth-modal-card h2{margin:0;font-size:1.45rem}.auth-modal-card label{font-size:.9rem;font-weight:600}.auth-modal-card input{width:100%;box-sizing:border-box;padding:13px 14px;border:1px solid #405366;border-radius:10px;background:#081522;color:#fff;font:inherit;letter-spacing:.18em;text-align:center}
          .auth-modal-close{position:absolute;right:15px;top:12px;border:0;background:transparent;color:#cbd5e1;font-size:26px;cursor:pointer}.auth-modal-card .notice{min-height:1.2em;margin:0}
        </style>
      </main>
    `;

    const isSignup = authMode === "signup";
    setText("auth-title", isSignup ? "Create your account" : "Welcome back");
    setText("auth-description", isSignup
      ? "Create your login, connect your FPL Team ID, then verify your email."
      : "Sign in with the email and password you registered with.");
    setText("auth-submit", isSignup ? "Create account" : "Sign in");
    const teamField = document.getElementById("auth-team-field");
    const teamInput = document.getElementById("auth-manager-id") as HTMLInputElement;
    const confirmField = document.getElementById("auth-confirm-password-field");
    const confirmInput = document.getElementById("auth-confirm-password") as HTMLInputElement;
    if (teamField) teamField.hidden = !isSignup;
    teamInput.required = isSignup;
    if (confirmField) confirmField.hidden = !isSignup;
    confirmInput.required = isSignup;
    setText("auth-switch-label", isSignup ? "Already have an account?" : "New to FPL Cortex?");
    setText("auth-switch", isSignup ? "Sign in" : "Create an account");
    applyTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
    document.getElementById("theme-toggle")?.addEventListener("click", () => {
      setThemePreference(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    });

    document.getElementById("auth-switch")?.addEventListener("click", () => {
      authMode = isSignup ? "signin" : "signup";
      renderAuth();
    });

    const form = document.querySelector<HTMLFormElement>("#auth-form");
    form?.addEventListener("submit", async event => {
      event.preventDefault();
      const submit = document.querySelector<HTMLButtonElement>("#auth-submit");
      const emailInput = document.querySelector<HTMLInputElement>("#auth-email");
      const passwordInput = document.querySelector<HTMLInputElement>("#auth-password");
      const otpInput = document.querySelector<HTMLInputElement>("#auth-otp");
      if (!submit || !emailInput || !passwordInput || !otpInput) throw new Error("The authentication form is incomplete.");
      const email = emailInput.value.trim().toLowerCase();
      const password = passwordInput.value;
      const formData = new FormData(form);
      const rawManagerId = formData.get("manager_id");
      const managerId = isSignup ? Number(rawManagerId) : null;
      if (!emailInput.checkValidity()) {
        setNotice("auth-notice", "Enter a valid email address.", "error");
        return;
      }
      if (isSignup && (!Number.isSafeInteger(managerId) || managerId! <= 0 || !/^\d+$/.test(String(rawManagerId ?? "")))) {
        setNotice("auth-notice", "Enter a valid public FPL Team ID.", "error");
        return;
      }

      submit.disabled = true;
      try {
        if (pendingOtpEmail) {
          return;
        }

        if (isSignup) {
          if (password.length < 8) {
            setNotice("auth-notice", "Use a password with at least 8 characters.", "error");
            return;
          }
          const confirmPassword = String(formData.get("confirm_password") ?? "");
          if (password !== confirmPassword) {
            setNotice("auth-notice", "The passwords do not match.", "error");
            return;
          }
          localStorage.setItem("fpl-cortex-pending-team", JSON.stringify({ email, managerId }));
          setNotice("auth-notice", "Creating your account and sending a verification code…");
          const { error } = await supabase.auth.signUp({
            email,
            password,
            options: { data: { fpl_manager_id: managerId } }
          });
          if (error) throw error;
          pendingOtpEmail = email;
          const passwordField = document.getElementById("auth-password-field");
          const confirmPasswordField = document.getElementById("auth-confirm-password-field");
          if (passwordField) passwordField.hidden = true;
          if (confirmPasswordField) confirmPasswordField.hidden = true;
          passwordInput.required = false;
          passwordInput.disabled = true;
          confirmInput.required = false;
          confirmInput.disabled = true;
          teamInput.disabled = true;
          emailInput.readOnly = true;
          otpInput.required = true;
          const modal = document.getElementById("auth-verification-modal");
          if (modal) modal.hidden = false;
          setText("auth-verification-description", `We sent a verification code to ${email}. Enter it here to activate your account.`);
          otpInput.focus();
          setNotice("auth-modal-notice", "Verification code sent. Check your inbox and spam folder.", "success");
        } else {
          setNotice("auth-notice", "Signing you in…");
          const { error } = await supabase.auth.signInWithPassword({ email, password });
          if (error) throw error;
        }
      } catch (error) {
        setNotice(pendingOtpEmail ? "auth-modal-notice" : "auth-notice", error instanceof Error ? error.message : "Authentication failed. Try again.", "error");
      } finally {
        if (submit.isConnected) submit.disabled = false;
      }
    });

    document.getElementById("auth-verify-button")?.addEventListener("click", async () => {
      if (!pendingOtpEmail) return;
      const otpInput = document.getElementById("auth-otp") as HTMLInputElement | null;
      const verifyButton = document.getElementById("auth-verify-button") as HTMLButtonElement;
      const token = otpInput?.value.trim() ?? "";
      if (!/^[0-9]{6}$/.test(token)) {
        setNotice("auth-modal-notice", "Enter the 6-digit code from your email.", "error");
        return;
      }
      verifyButton.disabled = true;
      setNotice("auth-modal-notice", "Verifying your email…");
      try {
        const { error } = await supabase.auth.verifyOtp({ email: pendingOtpEmail, token, type: "signup" });
        if (error) throw error;
        pendingOtpEmail = null;
        const modal = document.getElementById("auth-verification-modal");
        if (modal) modal.hidden = true;
        setNotice("auth-notice", "Email verified. Your account is ready.", "success");
      } catch (error) {
        setNotice("auth-modal-notice", error instanceof Error ? error.message : "Verification failed. Try again.", "error");
      } finally {
        verifyButton.disabled = false;
      }
    });
    document.getElementById("auth-verification-close")?.addEventListener("click", () => {
      const modal = document.getElementById("auth-verification-modal");
      if (modal) modal.hidden = true;
    });

    document.getElementById("auth-resend")?.addEventListener("click", async () => {
      if (!pendingOtpEmail) return;
      const resend = document.getElementById("auth-resend") as HTMLButtonElement;
      resend.disabled = true;
      try {
        const { error } = await supabase.auth.resend({ type: "signup", email: pendingOtpEmail });
        if (error) throw error;
        setNotice("auth-modal-notice", "A new verification code has been sent.", "success");
      } catch (error) {
        setNotice("auth-modal-notice", error instanceof Error ? error.message : "Unable to resend the verification code.", "error");
      } finally {
        resend.disabled = false;
      }
    });
  };

  const formatFplRank = (value: number) => new Intl.NumberFormat("en-GB").format(value);

  const previousNigeriaRank = (data: FplTrendData) =>
    data.nigeriaRank === null || data.nigeriaRankChange === null
      ? null
      : data.nigeriaRank + data.nigeriaRankChange;

  const rankDirection = (current: number | null, baseline: number | null) => {
    if (current === null || baseline === null || current === baseline) return "level";
    return current < baseline ? "up" : "down";
  };

  const renderTrendRank = (valueId: string, arrowId: string, current: number | null, baseline: number | null) => {
    setText(valueId, current === null ? "—" : `#${formatFplRank(current)}`);
    const arrow = document.getElementById(arrowId);
    if (!arrow) return;
    const direction = rankDirection(current, baseline);
    arrow.textContent = direction === "up" ? "↑" : direction === "down" ? "↓" : "";
    arrow.className = `fpl-trend-arrow fpl-trend-arrow-${direction}`;
    arrow.setAttribute("aria-label", direction === "up"
      ? "Rank improved versus the previous gameweek"
      : direction === "down"
        ? "Rank worsened versus the previous gameweek"
        : "Rank unchanged or comparison unavailable");
  };

  const renderFplTrendChart = (weeks: FplTrendData["gameweeks"]) => {
    const container = document.getElementById("fpl-trend-chart");
    if (!container) return;
    container.replaceChildren();
    if (!weeks.length) {
      const empty = document.createElement("p");
      empty.className = "muted small";
      empty.textContent = "Your gameweek rank history will appear here once FPL publishes it.";
      container.append(empty);
      return;
    }

    const namespace = "http://www.w3.org/2000/svg";
    const width = 720;
    const height = 270;
    const left = 66;
    const right = 18;
    const top = 20;
    const bottom = 42;
    const minRank = Math.min(...weeks.map(week => week.overallRank));
    const maxRank = Math.max(...weeks.map(week => week.overallRank));
    const minLog = Math.log10(Math.max(1, minRank));
    const maxLog = Math.log10(Math.max(minRank + 1, maxRank));
    const x = (index: number) => left + (weeks.length === 1 ? 0 : index / (weeks.length - 1)) * (width - left - right);
    const y = (rank: number) => top + ((Math.log10(Math.max(1, rank)) - minLog) / (maxLog - minLog || 1)) * (height - top - bottom);
    const rankColor = (current: number, previous: number | null) =>
      previous === null || current === previous ? "#858982" : current < previous ? "#21834b" : "#c43d3d";
    const svg = document.createElementNS(namespace, "svg");
    svg.setAttribute("class", "fpl-trend-chart-svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Overall rank by gameweek. Higher points on the chart indicate a better rank.");

    for (let step = 0; step < 4; step += 1) {
      const lineY = top + step * (height - top - bottom) / 3;
      const line = document.createElementNS(namespace, "line");
      line.setAttribute("x1", String(left));
      line.setAttribute("x2", String(width - right));
      line.setAttribute("y1", String(lineY));
      line.setAttribute("y2", String(lineY));
      line.setAttribute("stroke", "var(--line)");
      line.setAttribute("stroke-dasharray", "3 5");
      svg.append(line);

      const label = document.createElementNS(namespace, "text");
      label.setAttribute("x", String(left - 12));
      label.setAttribute("y", String(lineY + 4));
      label.setAttribute("text-anchor", "end");
      label.setAttribute("fill", "var(--muted)");
      label.setAttribute("font-size", "11");
      label.textContent = formatFplRank(Math.round(Math.pow(10, minLog + (step / 3) * (maxLog - minLog))));
      svg.append(label);
    }

    const path = document.createElementNS(namespace, "path");
    const pathData = weeks.map((week, index) =>
      `${index === 0 ? "M" : "L"} ${x(index)} ${y(week.overallRank)}`
    ).join(" ");
    path.setAttribute("d", pathData);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "var(--trend-line, #345b50)");
    path.setAttribute("stroke-width", "3");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);

    weeks.forEach((week, index) => {
      const color = rankColor(week.overallRank, week.previousRank);
      const group = document.createElementNS(namespace, "g");
      const circle = document.createElementNS(namespace, "circle");
      circle.setAttribute("cx", String(x(index)));
      circle.setAttribute("cy", String(y(week.overallRank)));
      circle.setAttribute("r", "4.5");
      circle.setAttribute("fill", color);
      circle.setAttribute("stroke", "var(--surface)");
      circle.setAttribute("stroke-width", "2");
      circle.setAttribute("tabindex", "0");
      circle.setAttribute("role", "img");
      circle.setAttribute("class", "fpl-trend-point");
      const movement = week.previousRank === null
        ? "Rank movement: unavailable"
        : week.overallRank === week.previousRank
          ? "Rank movement: unchanged"
          : week.overallRank < week.previousRank
            ? `Rank movement: improved by ${formatFplRank(week.previousRank - week.overallRank)} places`
            : `Rank movement: dropped by ${formatFplRank(week.overallRank - week.previousRank)} places`;
      const tooltip = document.createElementNS(namespace, "title");
      tooltip.textContent = `GW${week.gameweek}\nGameweek points: ${formatFplRank(week.points)}\nPrevious rank: ${week.previousRank === null ? "Unavailable" : "#" + formatFplRank(week.previousRank)}\n${week.isCurrent ? "Current rank: " : "Rank after gameweek: "}#${formatFplRank(week.overallRank)}\n${movement}\nTotal points: ${formatFplRank(week.totalPoints)}`;
      circle.setAttribute("aria-label", tooltip.textContent ?? `GW${week.gameweek} rank details`);
      circle.append(tooltip);
      group.append(circle);

      const gameweekLabel = document.createElementNS(namespace, "text");
      gameweekLabel.setAttribute("x", String(x(index)));
      gameweekLabel.setAttribute("y", String(height - 14));
      gameweekLabel.setAttribute("text-anchor", "middle");
      gameweekLabel.setAttribute("fill", color);
      gameweekLabel.setAttribute("font-size", "11");
      gameweekLabel.textContent = `GW${week.gameweek}`;
      group.append(gameweekLabel);
      svg.append(group);
    });

    const legend = document.createElement("div");
    legend.className = "fpl-trend-chart-legend";
    const better = document.createElement("span");
    better.textContent = "↑ Better rank";
    const scale = document.createElement("span");
    scale.textContent = "Rank scale is logarithmic";
    legend.append(better, scale);
    container.append(svg, legend);
  };

  const renderFplTrend = (data: FplTrendData) => {
    renderTrendRank("fpl-trend-overall-value", "fpl-trend-overall-arrow", data.overallRank, data.previousGameweekRank);
    renderTrendRank("fpl-trend-nigeria-value", "fpl-trend-nigeria-arrow", data.nigeriaRank, previousNigeriaRank(data));
    setText("fpl-trend-total-points", data.totalPoints === null ? "—" : formatFplRank(data.totalPoints));
    renderFplTrendChart(data.gameweeks);
    const profile = document.getElementById("fpl-trend-profile");
    if (profile instanceof HTMLAnchorElement) profile.href = data.profileUrl;
    const manager = document.getElementById("fpl-trend-manager");
    if (manager) manager.textContent = data.manager;
    const content = document.getElementById("fpl-trend-content");
    if (content) content.hidden = false;
    const loading = document.getElementById("fpl-trend-loading");
    if (loading) loading.hidden = true;
    const error = document.getElementById("fpl-trend-error");
    if (error) error.hidden = true;
  };

  const loadFplTrend = async () => {
    if (selectedManagerId === null) return;
    const managerId = selectedManagerId;
    const requestVersion = ++fplTrendRequestVersion;
    const loading = document.getElementById("fpl-trend-loading");
    const content = document.getElementById("fpl-trend-content");
    const error = document.getElementById("fpl-trend-error");
    const hasVisibleTrend = Boolean(content && !content.hidden);
    if (loading) loading.hidden = hasVisibleTrend;
    if (content && !hasVisibleTrend) content.hidden = true;
    if (error) error.hidden = true;
    try {
      const response = fplTrendSchema.safeParse(await fetchApi("/api/fpl-trend", {
        method: "POST",
        body: JSON.stringify({ team_id: managerId })
      }));
      if (!response.success) throw new Error("The FPL trend service returned an unexpected response.");
      if (requestVersion !== fplTrendRequestVersion || managerId !== selectedManagerId) return;
      fplTrendLoadedManagerId = managerId;
      renderFplTrend(response.data);
      // The official FPL history endpoint supplies current rank and live returns.
      if (currentTeam && managerId === selectedManagerId) {
        const savedWeeks = new Map(currentTeam.recent_gameweeks.map(week => [week.gameweek, week]));
        currentTeam.recent_gameweeks = response.data.gameweeks.map(week => {
          const saved = savedWeeks.get(week.gameweek);
          return {
            gameweek: week.gameweek, points: week.points,
            points_on_bench: saved?.points_on_bench ?? null,
            transfers_made: saved?.transfers_made ?? 0,
            transfer_cost: saved?.transfer_cost ?? 0,
            overall_rank: week.overallRank, gameweek_rank: saved?.gameweek_rank ?? null
          };
        }) as TeamData["recent_gameweeks"];
        currentTeam.live = {
          ...(currentTeam.live ?? { gameweek: null, points: null, overall_points: null, overall_rank: null, gameweek_rank: null, bank_m: null }),
          gameweek: response.data.gameweeks.at(-1)?.gameweek ?? currentTeam.live?.gameweek ?? null,
          points: response.data.gameweeks.at(-1)?.points ?? currentTeam.live?.points ?? null,
          overall_points: response.data.totalPoints ?? currentTeam.live?.overall_points ?? null,
          overall_rank: response.data.overallRank ?? currentTeam.live?.overall_rank ?? null
        };
        renderPerformanceReview();
        setOdometer("rank-page-rank", response.data.overallRank);
        setOdometer("rank-page-points", response.data.totalPoints);
      }
      if (fplTrendRefreshTimer === null) {
        fplTrendRefreshTimer = window.setInterval(() => {
          if (selectedManagerId !== null) void loadFplTrend();
        }, 60_000);
      }
    } catch (errorValue) {
      if (requestVersion !== fplTrendRequestVersion || managerId !== selectedManagerId) return;
      if (loading) loading.hidden = true;
      const stillHasTrend = Boolean(content && !content.hidden);
      if (error) {
        if (stillHasTrend) {
          error.hidden = true;
        } else {
          error.hidden = false;
          error.replaceChildren(document.createTextNode(
            errorValue instanceof Error ? errorValue.message : "Could not load your FPL history."
          ));
          const retry = document.createElement("button");
          retry.type = "button";
          retry.className = "fpl-trend-retry";
          retry.textContent = "Try again";
          retry.addEventListener("click", () => void loadFplTrend());
          error.append(" ", retry);
        }
      }
    }
  };

  const renderDashboard = () => {
    if (!session) {
      renderAuth();
      return;
    }

    const navigation = pageNavigation.map((page, index) => {
      const section = page.section !== pageNavigation[index - 1]?.section
        ? `<p class="nav-section">${page.section}</p>`
        : "";
      return `${section}<a class="nav-link" href="#/${page.id}" data-page-link="${page.id}">${page.label}${page.id === "news-inbox" ? '<span id="news-inbox-badge" class="nav-unread-badge" hidden></span>' : ""}</a>`;
    }).join("");

    root.innerHTML = `
      <div class="dashboard-shell">
        <header class="topbar">
          <button id="nav-toggle" class="nav-toggle" type="button" aria-label="Open navigation" aria-expanded="false" aria-controls="main-sidebar">☰</button>
          <a class="brand" href="/">
            <span class="brand-mark">FC</span><span>FPL CORTEX</span>
          </a>
          <span id="topbar-team-name" class="topbar-team-name" aria-label="Linked FPL team"></span>
        </header>

        <div class="dashboard-layout">
          <aside id="main-sidebar" class="sidebar">
            <div class="sidebar-team-panel">
              <p class="eyebrow sidebar-label">LINKED TEAM</p>
              <h3 id="sidebar-team-title">Loading team…</h3>
              <label class="sr-only" for="manager-select">Choose a linked FPL team</label>
              <select id="manager-select" hidden></select>
            </div>
            <nav aria-label="Main navigation">${navigation}</nav>
            <div class="sidebar-tools">
              <button id="theme-toggle" class="theme-toggle" type="button"></button>
              <button id="sign-out" class="button button-quiet" type="button">Sign out</button>
            </div>
            <div class="sidebar-footer"><span class="live-dot"></span> Official FPL data</div>
          </aside>
          <button id="sidebar-backdrop" class="sidebar-backdrop" type="button" aria-label="Close navigation"></button>

          <main class="dashboard-main">
            <section class="dashboard-heading">
              <div>
                <p id="page-eyebrow" class="eyebrow"></p>
                <h1 id="page-title"></h1>
                <p id="page-subtitle" class="muted"></p>
              </div>
              <div id="topbar-gameweek" class="season-pill" aria-label="Next gameweek deadline countdown" aria-live="off"><span class="live-dot"></span><span>Loading deadline…</span></div>
            </section>

            <section class="team-section">
              <h2 id="team-title" class="sr-only">Loading your team…</h2>
              <p id="team-notice" class="notice" role="status" aria-live="polite"></p>
              <p id="page-status" class="notice page-status-quiet" role="status" aria-live="polite"></p>

              <div id="team-content" hidden>
                ${pageMarkup.overview}

                ${pageMarkup.planner}

                ${pageMarkup.players}

                ${pageMarkup.transferLab}

                ${pageMarkup.fixtures}

                ${pageMarkup.rank}

                ${pageMarkup.injuries}

                ${pageMarkup.newsInbox}

                ${pageMarkup.setPieces}

                ${pageMarkup.form}

                
${pageMarkup.performance}

                ${pageMarkup.watchlist}

                
                  
                </section>
              </div>
              <p id="last-sync" class="last-sync"></p>
            </section>
            <div id="player-modal" class="player-modal" hidden role="dialog" aria-modal="true" aria-labelledby="player-modal-title">
              <div class="player-modal-card">
                <button id="player-modal-close" class="modal-close" type="button" aria-label="Close player details">×</button>
                <div id="player-modal-content"></div>
              </div>
            </div>
          </main>
        </div>
      </div>
    `;

    applyTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
    document.getElementById("theme-toggle")?.addEventListener("click", () => {
      setThemePreference(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
    });
    const managerSelect = document.getElementById("manager-select");
    managerSelect?.addEventListener("change", event => {
      const target = event.currentTarget;
      if (!(target instanceof HTMLSelectElement)) return;
      const managerId = Number(target.value);
      if (!Number.isSafeInteger(managerId) || managerId <= 0) {
        setNotice("team-notice", "Choose a valid linked team.", "error");
        return;
      }
      selectedManagerId = managerId;
      // A new manager selection must get a fresh plan, rank/chip context and
      // team-derived recommendations rather than reusing the previous team's cache.
      gameweekPlan = null;
      gameweekPlanPromise = null;
      latestInjuryReport = null;
      latestSetPieceReport = null;
      fplTrendLoadedManagerId = null;
      fplTrendRequestVersion += 1;
      const trendContent = document.getElementById("fpl-trend-content");
      const trendError = document.getElementById("fpl-trend-error");
      const trendLoading = document.getElementById("fpl-trend-loading");
      if (trendContent) trendContent.hidden = true;
      if (trendError) trendError.hidden = true;
      if (trendLoading) trendLoading.hidden = true;
      void loadFplTrend();
      gameweekPlan = null;
      gameweekPlanPromise = null;
      transferLabSquad = null;
      transferLabCandidates = [];
      transferLabStartingIds = [];
      transferLabBenchIds = [];
      selectedLineupPlayerId = null;
      lineupCaptainId = null;
      lineupViceCaptainId = null;
      substitutionOutgoingId = null;
      selectedTransferOutId = null;
      transferLabTransfers = 0;
      void loadSelectedManager();
    });
    document.getElementById("news-inbox-refresh")?.addEventListener("click", () => { void showPage("news-inbox"); });
    document.getElementById("news-inbox-filter")?.addEventListener("change", () => { if (latestInjuryReport) renderNewsInbox(latestInjuryReport); });
    document.getElementById("sign-out")?.addEventListener("click", () => {
      void signOut();
    });
    const sidebar = document.getElementById("main-sidebar");
    const backdrop = document.getElementById("sidebar-backdrop");
    const navToggle = document.getElementById("nav-toggle");
    const closeNavigation = () => {
      sidebar?.classList.remove("sidebar-open");
      backdrop?.classList.remove("backdrop-visible");
      navToggle?.setAttribute("aria-expanded", "false");
      navToggle?.setAttribute("aria-label", "Open navigation");
    };
    const openNavigation = () => {
      sidebar?.classList.add("sidebar-open");
      backdrop?.classList.add("backdrop-visible");
      navToggle?.setAttribute("aria-expanded", "true");
      navToggle?.setAttribute("aria-label", "Close navigation");
    };
    navToggle?.addEventListener("click", () => {
      if (sidebar?.classList.contains("sidebar-open")) closeNavigation();
      else openNavigation();
    });
    backdrop?.addEventListener("click", closeNavigation);
    document.querySelectorAll<HTMLAnchorElement>("[data-page-link]").forEach(link => link.addEventListener("click", event => {
      closeNavigation();
      const requested = link.dataset.pageLink;
      if (!requested || !pageNavigation.some(page => page.id === requested)) return;
      event.preventDefault();
      activePage = requested as PageId;
      const nextHash = `#/${requested}`;
      if (location.hash !== nextHash) location.hash = nextHash;
      else void showPage(activePage);
    }));
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") closeNavigation();
    });
    const routeFromHash = () => {
      const requested = location.hash.replace(/^#\/?/, "");
      const nextPage = pageNavigation.some(page => page.id === requested) ? requested as PageId : "overview";
      activePage = nextPage;
      void showPage(activePage);
    };
    window.onhashchange = routeFromHash;
    routeFromHash();
    document.getElementById("link-team-form")?.addEventListener("submit", event => {
      event.preventDefault();
      void linkManager();
    });
    document.getElementById("players-body")?.addEventListener("click", event => {
      const target = event.target;
      if (!(target instanceof HTMLButtonElement) || !target.dataset.watchPlayerId) return;
      const playerId = Number(target.dataset.watchPlayerId);
      const cached = (window as any).__fplDirectoryPlayers as PlayerDirectory["players"] | undefined;
      const player = cached?.find(item => item.player_id === playerId);
      if (player) toggleWatchlistPlayer(player);
    });
    document.getElementById("watchlist-refresh")?.addEventListener("click", () => { void loadWatchlist(); });
    let playerFilterTimer: ReturnType<typeof setTimeout> | undefined;
    const schedulePlayerFilter = () => {
      if (playerFilterTimer) clearTimeout(playerFilterTimer);
      playerFilterTimer = setTimeout(() => {
        const sort = document.getElementById("player-sort");
        if (sort instanceof HTMLSelectElement) { playerSortField = sort.value; playerSortDirection = "desc"; }
        playerDirectoryPage = 1; void loadPlayerDirectory();
      }, 250);
 
         };
     document.getElementById("players-search-form")?.addEventListener("submit", event => { event.preventDefault(); schedulePlayerFilter(); });
    const playerSearch = document.getElementById("player-search");
    if (playerSearch instanceof HTMLInputElement) {
      playerSearch.addEventListener("input", schedulePlayerFilter);
      const clearSearch = document.createElement("button");
      clearSearch.type = "button";
      clearSearch.className = "button button-quiet button-small";
      clearSearch.textContent = "Clear";
      clearSearch.setAttribute("aria-label", "Clear player search");
      clearSearch.addEventListener("click", () => {
        playerSearch.value = "";
        playerSearch.dispatchEvent(new Event("input", { bubbles: true }));
        playerSearch.focus();
      });
      playerSearch.insertAdjacentElement("afterend", clearSearch);
    }
    ["player-position","player-team","player-availability","player-sort"].forEach(id => document.getElementById(id)?.addEventListener("change", schedulePlayerFilter));
    document.getElementById("players-prev")?.addEventListener("click", () => {
      if (playerDirectoryPage > 1) {
        playerDirectoryPage -= 1;
        void loadPlayerDirectory();
      }
    });
    document.getElementById("players-next")?.addEventListener("click", () => {
      playerDirectoryPage += 1;
      void loadPlayerDirectory();
    });
    document.querySelectorAll<HTMLButtonElement>("[data-player-sort-field]").forEach(button => {
      button.addEventListener("click", () => {
        const field = button.dataset.playerSortField;
        if (!field) return;
        if (playerSortTouched && playerSortField === field && playerSortDirection === "desc") {
          playerSortDirection = "asc";
        } else if (playerSortTouched && playerSortField === field && playerSortDirection === "asc") {
          playerSortField = "points";
          playerSortDirection = "desc";
          playerSortTouched = false;
        } else {
          playerSortField = field;
          playerSortDirection = "desc";
          playerSortTouched = true;
        }
        playerDirectoryPage = 1;
        updateSortHeadingIndicators("[data-player-sort-field]", "data-player-sort-field", playerSortField, playerSortDirection, playerSortTouched);
        void loadPlayerDirectory();
      });
    });
    document.querySelectorAll<HTMLButtonElement>("[data-team-form-sort]").forEach(button => {
      button.addEventListener("click", () => {
        const field = button.dataset.teamFormSort;
        if (field !== "team" && field !== "form" && field !== "goals" && field !== "points") return;
        if (teamFormSortTouched && teamFormSortField === field) {
          teamFormSortDirection = teamFormSortDirection === "desc" ? "asc" : "desc";
        } else {
          teamFormSortField = field;
          teamFormSortDirection = field === "team" ? "asc" : "desc";
          teamFormSortTouched = true;
        }
        updateSortHeadingIndicators("[data-team-form-sort]", "data-team-form-sort", teamFormSortField, teamFormSortDirection, teamFormSortTouched);
        if (gameweekPlan) renderTeamForm(gameweekPlan);
      });
    });
    document.querySelectorAll<HTMLButtonElement>("[data-set-piece-sort]").forEach(button => {
      button.addEventListener("click", () => {
        const field = button.dataset.setPieceSort;
        if (!field || !latestSetPieceReport) return;
        if (setPieceSortTouched && setPieceSortField === field && setPieceSortDirection === "desc") {
          setPieceSortDirection = "asc";
        } else if (setPieceSortTouched && setPieceSortField === field && setPieceSortDirection === "asc") {
          setPieceSortField = "recommendation";
          setPieceSortDirection = "desc";
          setPieceSortTouched = false;
        } else {
          setPieceSortField = field;
          setPieceSortDirection = "desc";
          setPieceSortTouched = true;
        }
        updateSortHeadingIndicators("[data-set-piece-sort]", "data-set-piece-sort", setPieceSortField, setPieceSortDirection, setPieceSortTouched);
        renderFullSetPieceReport(latestSetPieceReport);
      });
    });
    document.getElementById("league-injuries-prev")?.addEventListener("click", () => { if (leagueInjuryPage > 1 && latestInjuryReport) { leagueInjuryPage -= 1; renderFullInjuryReport(latestInjuryReport); } });
    document.getElementById("league-injuries-next")?.addEventListener("click", () => { if (latestInjuryReport) { leagueInjuryPage += 1; renderFullInjuryReport(latestInjuryReport); } });
    document.getElementById("set-pieces-prev")?.addEventListener("click", () => { if (setPiecePage > 1) { setPiecePage -= 1; if (latestSetPieceReport) renderFullSetPieceReport(latestSetPieceReport); } });
    document.getElementById("set-pieces-next")?.addEventListener("click", () => { setPiecePage += 1; if (latestSetPieceReport) renderFullSetPieceReport(latestSetPieceReport); });
    document.getElementById("players-body")?.addEventListener("click", event => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const button = target.closest<HTMLButtonElement>("[data-player-id]");
      if (!button) return;
      const playerId = Number(button.dataset.playerId);
      if (Number.isSafeInteger(playerId)) void loadPlayerDetails(playerId);
    });
    document.getElementById("form-search-form")?.addEventListener("submit", event => {
      event.preventDefault();
      void searchPlayersForForm();
    });
    document.getElementById("transfer-lab-form")?.addEventListener("submit", event => {
      event.preventDefault();
      void testTransfer();
    });
    document.getElementById("lineup-captain")?.addEventListener("click", () => setLineupRole("captain"));
    document.getElementById("lineup-vice-captain")?.addEventListener("click", () => setLineupRole("vice"));
    document.getElementById("lineup-substitute")?.addEventListener("click", startLineupSubstitution);
    document.getElementById("lineup-transfer")?.addEventListener("click", () => { void beginTransferSelection(); });
    document.getElementById("transfer-pitch")?.addEventListener("click", event => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const playerButton = target.closest<HTMLButtonElement>("[data-player-id]");
      if (!playerButton) return;
      const playerId = Number(playerButton.dataset.playerId);
      if (Number.isSafeInteger(playerId)) handleTransferPitchClick(playerId);
    });
    document.getElementById("player-modal-close")?.addEventListener("click", closePlayerModal);
    document.getElementById("actual-transfers-prev")?.addEventListener("click",()=>{actualTransfersPage=Math.max(1,actualTransfersPage-1);renderActualTransfersPage();});
    document.getElementById("actual-transfers-next")?.addEventListener("click",()=>{actualTransfersPage=Math.min(Math.ceil(actualTransfersRows.length/10),actualTransfersPage+1);renderActualTransfersPage();});
    document.getElementById("player-modal")?.addEventListener("click", event => {
      if (event.target === event.currentTarget) closePlayerModal();
    });
    document.getElementById("transfer-lab-export")?.addEventListener("click", exportTransferPlan);
    document.addEventListener("keydown", event => {
      if (event.key === "Escape") { closeNavigation(); closePlayerModal(); }
    });
    if (gameweekTickerInterval === null) { gameweekTickerInterval = window.setInterval(() => { void updateGameweekTicker(currentTeam?.current_gameweek ?? null); }, 1000); }
    if (autoSyncTimer === null) {
      autoSyncTimer = window.setInterval(async () => {
        if (!session || selectedManagerId === null || document.hidden || autoSyncInFlight) return;
        autoSyncInFlight = true;
        try {
          await refreshLiveTeam();
        } catch {
          // Keep the current dashboard usable if the minute sync is temporarily unavailable.
        } finally {
          autoSyncInFlight = false;
        }
      }, 60_000);
    }
    if (dataRefreshTimer === null) {
      dataRefreshTimer = window.setInterval(async () => {
        if (!session || selectedManagerId === null || document.hidden || autoSyncInFlight || dataRefreshInFlight) return;
        dataRefreshInFlight = true;
        try {
          gameweekPlan = null;
          gameweekPlanPromise = null;
          latestInjuryReport = null;
          await refreshLiveTeam();
          await showPage(activePage);
        } catch {
          // Keep the current page usable; the next scheduled client refresh will retry.
        } finally {
          dataRefreshInFlight = false;
        }
      }, 15 * 60_000);
    }
    void refreshManagers();
    void showPage(activePage);
  };

  const renderEmptyTeamState = () => {
    const content = document.getElementById("team-content");
    if (content) content.hidden = true;
    setText("team-title", "No team linked yet");
    const onboarding = document.getElementById("overview-onboarding");
    if (onboarding) onboarding.hidden = false;
    setNotice("team-notice", "Connect your public FPL team ID in Overview to sync your squad and unlock analysis.");
  };

  const refreshManagers = async (): Promise<boolean> => {
    setNotice("manager-notice", "Loading your linked teams…");
    try {
      let payload = managersResponseSchema.safeParse(await fetchApi("/api/managers"));
      if (!payload.success) throw new Error("The manager API returned an unexpected response.");
      const pendingRaw = localStorage.getItem("fpl-cortex-pending-team");
      if (pendingRaw && session?.user.email) {
        try {
          const pending = z.object({ email: z.string().email(), managerId: z.number().int().positive() }).parse(JSON.parse(pendingRaw));
          if (pending.email === session.user.email.toLowerCase()) {
            await fetchApi("/api/managers", {
              method: "POST",
              body: JSON.stringify({ manager_id: pending.managerId, sync: true })
            });
            startupSyncManagerId = pending.managerId;
            payload = managersResponseSchema.safeParse(await fetchApi("/api/managers"));
            if (!payload.success) throw new Error("The manager API returned an unexpected response after linking your team.");
            localStorage.removeItem("fpl-cortex-pending-team");
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unable to connect the FPL team supplied during registration.";
          throw new Error(`Your account is ready, but automatic team linking failed: ${message}`);
        }
      }
      managers = payload.data.managers;
      const onboarding = document.getElementById("overview-onboarding");
      if (onboarding) onboarding.hidden = managers.length > 0;

      const select = document.getElementById("manager-select");
      if (!(select instanceof HTMLSelectElement)) throw new Error("The team selector is missing.");
      select.replaceChildren();
      for (const manager of managers) {
        const option = document.createElement("option");
        option.value = String(manager.fpl_manager_id);
        option.textContent = manager.display_name
          ? `${manager.display_name} · ${manager.fpl_manager_id}`
          : `FPL team ${manager.fpl_manager_id}`;
        select.append(option);
      }
      select.hidden = managers.length < 2;

      setNotice(
        "manager-notice",
        managers.length ? `${managers.length} linked ${managers.length === 1 ? "team" : "teams"} available.` : "No teams linked to this account yet.",
        managers.length ? "success" : "info"
      );

      if (managers.length === 0) {
        selectedManagerId = null;
        currentTeam = null;
        renderEmptyTeamState();
        return true;
      }

      if (!managers.some(manager => manager.fpl_manager_id === selectedManagerId)) {
        selectedManagerId = managers[0].fpl_manager_id;
      }
      select.value = String(selectedManagerId);
      await loadSelectedManager();
      void loadFplTrend();
      if (selectedManagerId !== null && startupSyncManagerId !== selectedManagerId) {
        startupSyncManagerId = selectedManagerId;
        void syncManagerInBackground(selectedManagerId);
      }
      return true;
    } catch (error) {
      setNotice("manager-notice", error instanceof Error ? error.message : "Unable to load linked teams.", "error");
      renderEmptyTeamState();
      return false;
    }
  };

  const linkManager = async () => {
    const input = document.getElementById("manager-id");
    const button = document.getElementById("link-team-button");
    if (!(input instanceof HTMLInputElement) || !(button instanceof HTMLButtonElement)) {
      throw new Error("The team-link form is incomplete.");
    }
    const managerId = Number(input.value);
    if (!Number.isSafeInteger(managerId) || managerId <= 0) {
      setNotice("manager-notice", "Enter a positive integer FPL team ID.", "error");
      return;
    }

    button.disabled = true;
    button.textContent = "Syncing team…";
    setNotice("manager-notice", "Syncing official FPL data. This can take up to a minute.");
    try {
      const response = await fetchApi("/api/managers", {
        method: "POST",
        body: JSON.stringify({ manager_id: managerId })
      });
      const existing = z.object({ already_linked: z.boolean().optional() }).passthrough().safeParse(response);
      if (!await refreshManagers()) return;
      if (existing.success && existing.data.already_linked) {
        setNotice("manager-notice", "That team is already linked to your account.", "success");
      } else {
        setNotice("manager-notice", "Team linked and synced successfully.", "success");
      }
    } catch (error) {
      setNotice("manager-notice", error instanceof Error ? error.message : "Unable to link this team.", "error");
    } finally {
      button.disabled = false;
      button.textContent = "Connect team";
    }
  };

  const loadSelectedManager = async () => {
    if (selectedManagerId === null) return;
    const requestVersion = ++teamRequestVersion;
    pageRequestVersion += 1;
    const content = document.getElementById("team-content");
    if (content) content.hidden = true;
    setText("team-title", "Loading team data…");
    setNotice("team-notice", "Loading your latest snapshot and analysis…");

    try {
      const teamResult = teamResponseSchema.safeParse(
        await callMcpTool("get_my_team", { team_id: selectedManagerId })
      );
      if (!teamResult.success) throw new Error("The team tool returned an unexpected response.");
      if (requestVersion !== teamRequestVersion) return;

      renderTeam(teamResult.data);
      latestInjuryReport = null;
      setNotice("team-notice", "");
      if (content) content.hidden = false;
      await showPage(activePage);
      if (!latestInjuryReport) {
        void callMcpTool("get_injury_report").then(response => {
          const parsed = injuryReportSchema.safeParse(response);
          if (!parsed.success || requestVersion !== teamRequestVersion) return;
          latestInjuryReport = parsed.data;
          renderInjuryChangeSummary(parsed.data);
        }).catch(() => undefined);
      }
      if (newsInboxRefreshTimer === null) {
        newsInboxRefreshTimer = window.setInterval(() => {
          const managerAtRequest = selectedManagerId;
          if (managerAtRequest === null) return;
          void callMcpTool("get_injury_report").then(response => {
            const parsed = injuryReportSchema.safeParse(response);
            if (!parsed.success || managerAtRequest !== selectedManagerId) return;
            latestInjuryReport = parsed.data;
            if (activePage === "news-inbox") renderNewsInbox(parsed.data);
            else renderInjuryChangeSummary(parsed.data);
          }).catch(() => undefined);
        }, 5 * 60 * 1000);
      }
    } catch (error) {
      if (requestVersion !== teamRequestVersion) return;
      setText("team-title", "Team data unavailable");
      setNotice("team-notice", error instanceof Error ? error.message : "Unable to load this team.", "error");
    }
  };

  const syncManagerInBackground = async (managerId: number) => {
    setNotice("team-notice", "Refreshing your FPL team and history in the background…");
    try {
      await fetchApi("/api/managers", {
        method: "POST",
        body: JSON.stringify({ manager_id: managerId, sync: true })
      });
      if (selectedManagerId === managerId) {
        await loadSelectedManager();
        void loadFplTrend();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "FPL sync failed.";
      setNotice("team-notice", `Showing saved team data. Background sync failed: ${message}`, "error");
    }
  };

  const refreshLiveTeam = async () => {
    if (selectedManagerId === null) return;
    const teamResult = teamResponseSchema.safeParse(
      await callMcpTool("get_my_team", { team_id: selectedManagerId })
    );
    if (!teamResult.success) throw new Error("The live FPL team response returned an unexpected format.");
    renderTeam(teamResult.data);
    if (activePage === "planner" || activePage === "rank") {
      gameweekPlan = null;
      gameweekPlanPromise = null;
      await showPage(activePage);
    }
  };

  const setPageNotice = (message: string, kind: "info" | "success" | "error" = "info") => {
    const notice = document.getElementById("page-status");
    if (!notice) return;
    if (!message.trim()) {
      notice.textContent = "";
      notice.hidden = true;
      return;
    }
    notice.hidden = false;
    notice.textContent = message;
    notice.className = `notice ${kind === "info" ? "notice-info" : kind === "success" ? "notice-success" : "notice-error"} page-status-quiet`;
  };

  const renderPerformanceReview = () => {
    const weeks = [...(currentTeam?.recent_gameweeks ?? [])].sort((a, b) => a.gameweek - b.gameweek).slice(-5);
    const body = document.getElementById("performance-body");
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    const points = weeks.reduce((sum, item) => sum + item.points, 0);
    const bench = weeks.reduce((sum, item) => sum + (item.points_on_bench ?? 0), 0);
    const hits = weeks.reduce((sum, item) => sum + (item.transfer_cost ?? 0), 0);
    const average = weeks.length ? points / weeks.length : 0;
    const firstRank = weeks.find(item => item.overall_rank !== null && item.overall_rank !== undefined)?.overall_rank;
    const lastRank = [...weeks].reverse().find(item => item.overall_rank !== null && item.overall_rank !== undefined)?.overall_rank;
    setText("performance-weeks", String(weeks.length));
    setText("performance-average", weeks.length ? average.toFixed(1) : "—");
    setText("performance-bench", String(bench));
    setText("performance-hits", String(hits));
    const rankChange = firstRank && lastRank ? firstRank - lastRank : null;
    setText("performance-rank-change", rankChange === null ? "—" : `${Math.abs(rankChange).toLocaleString()} ${rankChange > 0 ? "places gained" : rankChange < 0 ? "places lost" : "no change"}`);
    const chart = document.getElementById("performance-chart");
    if (chart) {
      chart.replaceChildren();
      const max = Math.max(1, ...weeks.map(item => item.points));
      for (const item of weeks) {
        const column = document.createElement("div");
        column.className = "performance-bar-column";
        const value = document.createElement("strong");
        value.textContent = String(item.points);
        const bar = document.createElement("span");
        bar.className = "performance-bar";
        bar.style.height = `${Math.max(5, item.points / max * 100)}%`;
        const label = document.createElement("small");
        label.textContent = `GW${item.gameweek}`;
        const movement = item.overall_rank === null || item.overall_rank === undefined || !weeks.slice(0, weeks.indexOf(item)).some(previous => previous.overall_rank !== null && previous.overall_rank !== undefined)
          ? null
          : (() => {
              const previous = [...weeks.slice(0, weeks.indexOf(item))].reverse().find(entry => entry.overall_rank !== null && entry.overall_rank !== undefined)?.overall_rank;
              return previous === undefined || previous === null ? null : previous - item.overall_rank;
            })();
        const tooltip = [
          `GW${item.gameweek}`,
          `Gameweek points: ${item.points}`,
          `Bench points: ${item.points_on_bench ?? "Unavailable"}`,
          `Transfers: ${item.transfers_made ?? 0}`,
          `Transfer cost: ${item.transfer_cost ?? 0}`,
          `Overall rank: ${item.overall_rank?.toLocaleString() ?? "Unavailable"}`,
          `Rank movement: ${movement === null ? "Unavailable" : `${movement > 0 ? "+" : ""}${movement.toLocaleString()} places`}`
        ].join(" · ");
        column.classList.add("performance-bar-interactive");
        column.tabIndex = 0;
        column.setAttribute("role", "img");
        column.setAttribute("aria-label", tooltip);
        column.dataset.tooltip = tooltip;
        column.title = tooltip;
        bar.setAttribute("aria-hidden", "true");
        column.append(value, bar, label);
        chart.append(column);
      }
    }
    let previousRank: number | null = null;
    for (const item of weeks) {
      const row = document.createElement("tr");
      appendCell(row, `GW ${item.gameweek}`);
      appendCell(row, String(item.points));
      appendCell(row, String(item.points_on_bench ?? "—"));
      appendCell(row, String(item.transfers_made ?? 0));
      appendCell(row, item.transfer_cost ? `-${item.transfer_cost}` : "0");
      appendCell(row, item.overall_rank?.toLocaleString() ?? "—");
      const movement = previousRank && item.overall_rank ? previousRank - item.overall_rank : null;
      appendCell(row, movement === null ? "—" : `${movement > 0 ? "+" : ""}${movement.toLocaleString()}`);
      if (item.overall_rank) previousRank = item.overall_rank;
      body.append(row);
    }
    if (!weeks.length) appendEmptyRow(body, "No gameweek history is available yet.", 7);
    setText("performance-sample-note", `Showing the latest ${weeks.length} gameweeks. Full-season history remains in FPL trend.`);
  };

  const freshnessLabel = (value: string | null | undefined) => {
    if (!value) return { label: "Unavailable", detail: "No timestamp received", state: "unknown" };
    const ageMinutes = Math.max(0, (Date.now() - new Date(value).getTime()) / 60_000);
    if (!Number.isFinite(ageMinutes)) return { label: "Unavailable", detail: "Timestamp could not be read", state: "unknown" };
    const age = ageMinutes < 60 ? `${Math.round(ageMinutes)} min ago` : `${(ageMinutes / 60).toFixed(1)} hr ago`;
    return ageMinutes <= 30 ? { label: "Fresh", detail: age, state: "fresh" }
      : ageMinutes <= 360 ? { label: "Aging", detail: age, state: "aging" }
      : { label: "Stale", detail: age, state: "stale" };
  };

  const renderDataConfidence = (team: TeamData) => {
    const sync = freshnessLabel(team.last_synced_at);
    const snapshot = freshnessLabel(team.latest_snapshot?.captured_at);
    const monitor = freshnessLabel(latestInjuryReport?.monitor_checked_at);
    for (const [key, value] of [["sync", sync], ["snapshot", snapshot], ["monitor", monitor]] as const) {
      setText(`confidence-${key}-status`, value.label);
      setText(`confidence-${key}-time`, value.detail);
      const status = document.getElementById(`confidence-${key}-status`);
      if (status) status.className = `confidence-status confidence-${value.state}`;
    }
    setText("confidence-note", "Freshness describes when FPL Cortex last received each dataset. It does not guarantee that FPL has published every press-conference update or that live gameweek points are final.");
  };

  const renderRecommendationPerformance = (data: z.infer<typeof recommendationPerformanceSchema>) => {
    const body = document.getElementById("recommendation-performance-body");
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    const evaluated = data.snapshots.filter(item => item.evaluated);
    const average = (values: Array<number | null>) => {
      const usable = values.filter((value): value is number => value !== null && Number.isFinite(value));
      return usable.length ? (usable.reduce((sum, value) => sum + value, 0) / usable.length).toFixed(1) : "—";
    };
    setText("recommendation-weeks", String(data.tracked_gameweeks));
    setText("recommendation-average-xi", average(evaluated.map(item => item.starting_xi_points)));
    setText("recommendation-average-captain", average(evaluated.map(item => item.captain_points)));
    const chipReviews = evaluated.filter(item => item.chip_match !== null);
    const chipMatches = chipReviews.filter(item => item.chip_match).length;
    setText("recommendation-chip-matches", chipReviews.length ? chipMatches + " / " + chipReviews.length : "—");
    const baseStatus = data.tracked_gameweeks
      ? evaluated.length + " of " + data.tracked_gameweeks + " gameweeks evaluated"
      : "No pre-deadline snapshots yet";
    const accuracy = data.accuracy;
    const accuracyText = accuracy?.evaluated_gameweeks
      ? ` · XI 4+ point return rate ${accuracy.starting_player_hit_rate === null ? "—" : accuracy.starting_player_hit_rate.toFixed(0) + "%"} · captain hit rate ${accuracy.captain_hit_rate === null ? "—" : accuracy.captain_hit_rate.toFixed(0) + "%"}`
      : "";
    setText("recommendation-performance-status", baseStatus + accuracyText);
    const chipLabel = (value: string | null) => {
      const names: Record<string, string> = { wildcard: "Wildcard", freehit: "Free Hit", free_hit: "Free Hit", bboost: "Bench Boost", bench_boost: "Bench Boost", "3xc": "Triple Captain", triple_captain: "Triple Captain" };
      return value ? names[value.toLowerCase()] ?? value : "—";
    };
    for (const item of data.snapshots.slice().reverse()) {
      const row = document.createElement("tr");
      appendCell(row, "GW" + item.gameweek);
      appendCell(row, item.formation);
      appendCell(row, item.starting_xi_points === null ? "Pending" : item.starting_xi_points.toFixed(1));
      appendCell(row, item.captain_points === null ? "Pending" : item.captain_points.toFixed(1) + " · " + (item.captain_name ?? ""));
      appendCell(row, item.bench_points === null ? "Pending" : item.bench_points.toFixed(1));
      appendCell(row, item.recommended_chip);
      appendCell(row, chipLabel(item.actual_chip));
      appendCell(row, item.chip_match === null ? item.status : item.chip_match ? "Matched" : "Different");
      body.append(row);
    }
    if (!data.snapshots.length) appendEmptyRow(body, "No pre-deadline Planner snapshots have been recorded yet. Open the Planner before an upcoming deadline to start tracking recommendations.", 8);
    const historicalBody = document.getElementById("historical-transfer-review-body");
    const historicalStatus = document.getElementById("historical-transfer-review-status");
    if (historicalBody instanceof HTMLTableSectionElement) {
      historicalBody.replaceChildren();
      const reviews = data.historical_transfer_reviews ?? [];
      if (historicalStatus) historicalStatus.textContent = reviews.length ? "Actual player points · completed gameweeks" : "No pre-deadline transfer recommendations recorded";
      for (const review of reviews) for (const recommendation of review.recommendations) {
        const row = document.createElement("tr");
        appendCell(row, "GW" + review.gameweek + " · #" + recommendation.rank);
        appendCell(row, recommendation.outgoing_name); appendCell(row, recommendation.incoming_name);
        appendCell(row, recommendation.outgoing_points === null ? "—" : String(recommendation.outgoing_points));
        appendCell(row, recommendation.incoming_points === null ? "—" : String(recommendation.incoming_points));
        appendCell(row, recommendation.points_difference === null ? "—" : (recommendation.points_difference > 0 ? "+" : "") + recommendation.points_difference);
        appendCell(row, recommendation.actually_made ? "Made" : "Not made");
        historicalBody.append(row);
      }
      if (!reviews.length) appendEmptyRow(historicalBody, "Open the Planner before an upcoming deadline to start tracking transfer recommendations.", 7);
    }
  };

  const loadRecommendationPerformance = async () => {
    if (!selectedManagerId) return;
    const status = document.getElementById("recommendation-performance-status");
    if (status) status.textContent = "Evaluating saved recommendations…";
    try {
      const parsed = recommendationPerformanceSchema.safeParse(await callMcpTool("get_recommendation_performance", { team_id: selectedManagerId }));
      if (!parsed.success) throw new Error("Recommendation performance returned an unexpected response.");
      renderRecommendationPerformance(parsed.data);
    } catch (error) {
      if (status) status.textContent = error instanceof Error ? error.message : "Recommendation performance unavailable.";
    }
  };

  const loadAutomaticManagerReview = async () => {
    const content=document.getElementById("manager-review-content");
    const status=document.getElementById("manager-review-status");
    if(!content||!selectedManagerId)return;
    content.replaceChildren();
    const loading=document.createElement("p");loading.className="muted";loading.textContent="Checking official FPL gameweek results…";content.append(loading);
    try{
      const data=managerReviewSchema.parse(await fetchApi("/api/manager-review",{method:"POST",body:JSON.stringify({team_id:selectedManagerId})}));
      content.replaceChildren();
      if(status)status.textContent=data.completed_gameweeks+" completed gameweeks reviewed";
      const reviews=data.reviews.slice().reverse();
      if(!reviews.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="No fully completed gameweeks are available yet. Analysis starts automatically after the final fixture finishes.";content.append(empty);return;}
      for(const review of reviews){
        const card=document.createElement("article");card.className="manager-review-week";
        const heading=document.createElement("h4");heading.textContent="Gameweek "+review.gameweek+" · "+review.points+" FPL points";card.append(heading);
        if(!review.available){const p=document.createElement("p");p.className="muted";p.textContent=review.notes.join(" ");card.append(p);content.append(card);continue;}
        const stats=document.createElement("div");stats.className="manager-review-stats";
        for(const [label,value] of [["Starting XI",String(review.actual_xi_points??"—")+" pts"],["Bench",String(review.bench_points??"—")+" pts"],["Captain",review.captain_name??"—"],["Captain return",String(review.captain_points??"—")+" pts"],["Top scorer",review.best_owned_player??"—"],["Transfer hit",String(review.transfer_cost??0)+" pts"]]){
          const item=document.createElement("div");item.className="manager-review-stat";
          const name=document.createElement("span");name.textContent=label;
          const val=document.createElement("strong");val.textContent=value;
          item.append(name,val);stats.append(item);
        }
        card.append(stats);
        for(const note of review.notes){const p=document.createElement("p");p.className="manager-review-note";p.textContent=note;card.append(p);}
        content.append(card);
      }
      const stamp=document.createElement("p");stamp.className="muted small";stamp.textContent="Last checked "+new Date(data.reviewed_at).toLocaleString()+" · Only completed gameweeks are analysed.";content.append(stamp);
    }catch(error){content.replaceChildren();const p=document.createElement("p");p.className="notice notice-error";p.textContent=error instanceof Error?error.message:"Unable to load automatic manager review.";content.append(p);if(status)status.textContent="Review unavailable";}
  };

  const renderTransferDecisionHistory = (history: z.infer<typeof transferDecisionHistorySchema>) => {
    const body = document.getElementById("decision-history-body");
    const actualBody = document.getElementById("actual-transfers-body");
    if (!(actualBody instanceof HTMLTableSectionElement)) return;
    if (body instanceof HTMLTableSectionElement) body.replaceChildren();
    actualTransfersRows = history.actual_transfers;
    actualTransfersPage = Math.min(actualTransfersPage, Math.max(1, Math.ceil(actualTransfersRows.length / 10)));
    renderActualTransfersPage();
    setText("decision-history-count", `${history.runs.reduce((total, run) => total + run.decisions.length, 0)} saved recommendations`);
  };

  const renderActualTransfersPage = () => {
    const actualBody = document.getElementById("actual-transfers-body");
    if (!(actualBody instanceof HTMLTableSectionElement)) return;
    actualBody.replaceChildren();
    const start = (actualTransfersPage - 1) * 10;
    for (const transfer of actualTransfersRows.slice(start, start + 10)) {
      const row = document.createElement("tr"); appendCell(row,`GW${transfer.gameweek}`);
      const chipNames: Record<string, string> = { freehit: "Free Hit", wildcard: "Wildcard", bboost: "Bench Boost", "3xc": "Triple Captain" };
      const chipName = transfer.chip ? chipNames[transfer.chip.toLowerCase()] ?? transfer.chip : "";
      const chipCell = document.createElement("td");
      if (chipName) {
        const chipTag = document.createElement("span");
        chipTag.className = "transfer-chip-tag";
        chipTag.textContent = chipName;
        chipCell.append(chipTag);
      } else chipCell.textContent = "—";
      row.append(chipCell);
      appendCell(row,transfer.transfer_time ? formatDate(transfer.transfer_time) : "—");
      appendCell(row,transfer.outgoing?.name ?? "Unknown player"); appendCell(row,transfer.incoming?.name ?? "Unknown player");
      appendCell(row,transfer.selling_price_m == null ? "Unknown" : `£${transfer.selling_price_m.toFixed(1)}m`);
      appendCell(row,transfer.purchase_price_m == null ? "Unknown" : `£${transfer.purchase_price_m.toFixed(1)}m`); actualBody.append(row);
    }
    if (!actualTransfersRows.length) appendEmptyRow(actualBody,"No actual FPL transfers have been synced for this team yet.",7);
    const pages = Math.max(1, Math.ceil(actualTransfersRows.length / 10));
    setText("actual-transfers-page-label", `Page ${actualTransfersPage} of ${pages} · ${actualTransfersRows.length} transfers`);
    const previous = document.getElementById("actual-transfers-prev");
    const next = document.getElementById("actual-transfers-next");
    if (previous instanceof HTMLButtonElement) previous.disabled = actualTransfersPage <= 1;
    if (next instanceof HTMLButtonElement) next.disabled = actualTransfersPage >= pages;
  };

  const loadTransferDecisionHistory = async () => {
    if (!selectedManagerId) return;
    setPageNotice("Loading transfer decisions and actual FPL transfers…");
    const response = transferDecisionHistorySchema.safeParse(await callMcpTool("get_transfer_decision_history",{team_id:selectedManagerId,limit:25}));
    if (!response.success) throw new Error("Transfer decision history returned an unexpected response.");
    renderTransferDecisionHistory(response.data); setPageNotice("Transfer decision history loaded.","success");
  };

  const showPage = async (page: PageId) => {
    const details = pageDetails[page];
    setText("page-eyebrow", details.label);
    setText("page-title", details.title);
    setText("page-subtitle", "");
    document.querySelectorAll<HTMLAnchorElement>("[data-page-link]").forEach(navLink => {
      const selected = navLink.dataset.pageLink === page;
      navLink.classList.toggle("nav-link-active", selected);
      if (selected) navLink.setAttribute("aria-current", "page");
      else navLink.removeAttribute("aria-current");
    });
    document.querySelectorAll<HTMLElement>(".page-view").forEach(view => {
      view.hidden = view.id !== `page-view-${page}`;
    });
    setPageNotice("");
    if (selectedManagerId === null) return;

    const requestVersion = ++pageRequestVersion;
    try {
      if (page === "players") {
        await loadPlayerDirectory(requestVersion);
        return;
      }
      if (page === "form") return;
      if (page === "performance") {
        renderPerformanceReview();
        if (currentTeam) renderDataConfidence(currentTeam);
        // Injury/news data is independent; do not block performance rendering on it.
        void callMcpTool("get_injury_report").then(response => {
          const parsed = injuryReportSchema.safeParse(response);
          if (parsed.success && requestVersion === pageRequestVersion) {
            latestInjuryReport = parsed.data;
            if (currentTeam) renderDataConfidence(currentTeam);
          }
        }).catch(() => undefined);
        await Promise.allSettled([
          loadRecommendationPerformance(),
          loadTransferDecisionHistory(),
          loadAutomaticManagerReview(),
          loadFplTrend()
        ]);
        return;
      }
      if (page === "watchlist") { await loadWatchlist(); return; }
      if (page === "transfer-lab") {
        await loadTransferLab();
        return;
      }
      if (page === "news-inbox") {
        const parsed = injuryReportSchema.safeParse(await callMcpTool("get_injury_report"));
        if (requestVersion !== pageRequestVersion) return;
        if (!parsed.success) throw new Error("The player news feed returned data in an unexpected format.");
        latestInjuryReport = parsed.data;
        renderNewsInbox(parsed.data);
        setPageNotice("");
        return;
      }
      if (page === "injuries" || page === "set-pieces") {
        if (page === "injuries") renderOwnWatch();
        const toolName = page === "injuries" ? "get_injury_report" : "get_set_piece_takers";
        const response = await callMcpTool(toolName);
        if (requestVersion !== pageRequestVersion) return;
        if (page === "injuries") {
          const parsed = injuryReportSchema.safeParse(response);
          if (!parsed.success) throw new Error("The injury report returned data in an unexpected format.");
          latestInjuryReport = parsed.data;
          if (currentTeam) renderDataConfidence(currentTeam);
          leagueInjuryPage = 1;
          renderOwnWatch();
          renderFullInjuryReport(parsed.data);
        } else {
          const parsed = setPieceReportSchema.safeParse(response);
          if (!parsed.success) throw new Error("The set-piece report returned data in an unexpected format.");
          setPiecePage = 1;
          renderFullSetPieceReport(parsed.data);
        }
        setPageNotice(page === "injuries" ? "Availability details are shown below. Recent changes are collected in the News Inbox." : "League set-piece data loaded.", page === "injuries" ? "info" : "success");
        return;
      }
      if (page === "overview" || page === "planner" || page === "fixtures" || page === "rank") {
        const plan = await getGameweekPlan();
        if (requestVersion !== pageRequestVersion) return;
        renderGameweekPlan(plan);
        setPageNotice("");
      }
    } catch (error) {
      if (requestVersion !== pageRequestVersion) return;
      setPageNotice(error instanceof Error ? error.message : "Unable to load this analysis.", "error");
    }
  };

  const getGameweekPlan = async (): Promise<GameweekPlan> => {
    if (gameweekPlan) return gameweekPlan;
    if (selectedManagerId === null) throw new Error("Link an FPL team to build a gameweek plan.");
    if (gameweekPlanPromise) return gameweekPlanPromise;
    const managerId = selectedManagerId;
    const managerVersion = teamRequestVersion;
    const pending = (async () => {
      setPageNotice("Loading the next-gameweek plan and FPL evidence…");
      const parsed = gameweekPlanSchema.safeParse(
        await callMcpTool("get_gameweek_plan", { team_id: managerId })
      );
      if (!parsed.success) throw new Error("The planner returned data in an unexpected format.");
      if (managerVersion !== teamRequestVersion || managerId !== selectedManagerId) {
        throw new Error("The selected team changed before its plan finished loading.");
      }
      gameweekPlan = parsed.data;
      return gameweekPlan;
    })();
    gameweekPlanPromise = pending;
    try {
      return await pending;
    } finally {
      if (gameweekPlanPromise === pending) gameweekPlanPromise = null;
    }
  };

  const loadPlayerDirectory = async (requestVersion = ++pageRequestVersion) => {
    if (selectedManagerId === null) return;
    const query = document.getElementById("player-search");
    const position = document.getElementById("player-position");
    const team = document.getElementById("player-team");
    const availability = document.getElementById("player-availability");
    const sort = document.getElementById("player-sort");
    if (!(query instanceof HTMLInputElement)
      || !(position instanceof HTMLSelectElement)
      || !(team instanceof HTMLSelectElement)
      || !(availability instanceof HTMLSelectElement)
      || !(sort instanceof HTMLSelectElement)) return;
    setPageNotice("Searching the FPL player pool…");
    const parsed = playerDirectorySchema.safeParse(await callMcpTool("list_players", {
      query: query.value.trim() || undefined,
      position: position.value || undefined,
      team_id: team.value ? Number(team.value) : undefined,
      availability_filter: availability.value,
      sort_by: playerSortField,
      sort_direction: playerSortDirection,
      page: playerDirectoryPage,
      page_size: 20
    }));
    if (requestVersion !== pageRequestVersion) return;
    if (!parsed.success) throw new Error("The player directory returned data in an unexpected format.");
    const directory = parsed.data;
    (window as any).__fplDirectoryPlayers = directory.players;
    playerDirectoryPage = directory.page;
    renderPlayerDirectory(directory);
    setPageNotice(`${directory.total.toLocaleString()} players match these filters.`, "success");
  };

  const renderPlayerDirectory = (directory: PlayerDirectory) => {
    const teamSelect = document.getElementById("player-team");
    if (teamSelect instanceof HTMLSelectElement) {
      const selectedTeam = teamSelect.value;
      teamSelect.replaceChildren(new Option("All clubs", ""));
      for (const team of directory.teams) teamSelect.add(new Option(team.name, String(team.id)));
      teamSelect.value = directory.teams.some(team => String(team.id) === selectedTeam) ? selectedTeam : "";
    }
    const body = document.getElementById("players-body");
    if (!(body instanceof HTMLTableSectionElement)) throw new Error("The player table is missing.");
    body.replaceChildren();
    for (const player of directory.players) {
      const row = document.createElement("tr");
      const nameCell = document.createElement("td");
      const button = document.createElement("button");
      button.className = "table-link";
      button.type = "button";
      button.dataset.playerId = String(player.player_id);
      button.textContent = player.name;
      nameCell.append(button);
      row.append(nameCell);
      appendCell(row, player.team);
      appendCell(row, positionCode(player.position));
      appendCell(row, `£${player.price_m.toFixed(1)}m`);
      appendCell(row, String(player.total_points));
      appendCell(row, player.defcon_points === null || player.defcon_points === undefined ? "—" : String(player.defcon_points));
      appendCell(row, player.form.toFixed(1));
      appendCell(row, player.minutes.toLocaleString());
      appendCell(row, String(player.bonus ?? 0));
      appendCell(row, `${player.selected_by_percent.toFixed(1)}%`);
      const watchCell = document.createElement("td");
      const watchButton = document.createElement("button");
      watchButton.type = "button";
      watchButton.className = "button button-quiet button-small watchlist-toggle";
      watchButton.dataset.watchPlayerId = String(player.player_id);
      watchButton.textContent = readWatchlist().some(item => item.player_id === player.player_id) ? "Watching" : "＋ Watch";
      watchButton.setAttribute("aria-pressed", String(readWatchlist().some(item => item.player_id === player.player_id)));
      watchCell.append(watchButton);
      row.append(watchCell);
      body.append(row);
    }
    if (!directory.players.length) appendEmptyRow(body, "No players match these filters.", 11);
    setText("player-results-title", `${directory.total.toLocaleString()} players`);
    setText("player-page-label", `Page ${directory.page} of ${directory.total_pages}`);
    const previous = document.getElementById("players-prev");
    const next = document.getElementById("players-next");
    if (previous instanceof HTMLButtonElement) previous.disabled = directory.page <= 1;
    if (next instanceof HTMLButtonElement) next.disabled = directory.page >= directory.total_pages;
    updateSortHeadingIndicators("[data-player-sort-field]", "data-player-sort-field", playerSortField, playerSortDirection, playerSortTouched);
  };

  const toggleWatchlistPlayer = (player: PlayerDirectory["players"][number]) => {
    const entries = readWatchlist();
    const existing = entries.findIndex(item => item.player_id === player.player_id);
    if (existing >= 0) entries.splice(existing, 1);
    else {
      if (entries.length >= 15) {
        setPageNotice("Your watchlist is full. Remove a player before adding another.", "error");
        return;
      }
      entries.push({
        player_id: player.player_id, name: player.name, team: player.team, position: player.position,
        price_m: Number(player.price_m), form: Number(player.form), total_points: Number(player.total_points),
        status: String(player.status), chance: player.chance_of_playing_next_round == null ? null : Number(player.chance_of_playing_next_round),
        added_at: new Date().toISOString(), alerts: []
      });
    }
    writeWatchlist(entries);
    const button = document.querySelector<HTMLButtonElement>(`[data-watch-player-id="${player.player_id}"]`);
    if (button) {
      const watching = entries.some(item => item.player_id === player.player_id);
      button.textContent = watching ? "Watching" : "＋ Watch";
      button.setAttribute("aria-pressed", String(watching));
    }
    if (activePage === "watchlist") void loadWatchlist();
  };

  const renderWatchlist = (entries: WatchlistEntry[]) => {
    const body = document.getElementById("watchlist-body");
    const alertList = document.getElementById("watchlist-alerts");
    if (!(body instanceof HTMLTableSectionElement) || !alertList) return;
    body.replaceChildren();
    alertList.replaceChildren();
    const alerts = entries.flatMap(entry => entry.alerts.map(alert => ({ ...alert, name: entry.name })))
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 20);
    for (const alert of alerts) {
      const item = document.createElement("li");
      item.textContent = `${alert.name}: ${alert.message} · ${formatDate(alert.created_at)}`;
      alertList.append(item);
    }
    if (!alerts.length) {
      const item = document.createElement("li");
      item.textContent = "No watchlist changes recorded yet. Refresh the watchlist to check for updates.";
      alertList.append(item);
    }
    for (const entry of entries) {
      const row = document.createElement("tr");
      appendCell(row, entry.name);
      appendCell(row, entry.team);
      appendCell(row, entry.position);
      appendCell(row, `£${entry.price_m.toFixed(1)}m`);
      appendCell(row, entry.form.toFixed(1));
      const formContext = watchlistFormContext.get(entry.player_id);
      appendCell(row, formContext?.club ?? "—");
      appendCell(row, formContext?.opponent ?? "—");
      appendCell(row, entry.status === "a" ? "Available" : entry.status.toUpperCase());
      appendCell(row, entry.chance === null ? "Unknown" : `${entry.chance}%`);
      const action = document.createElement("td");
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "button button-quiet button-small";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => {
        writeWatchlist(readWatchlist().filter(item => item.player_id !== entry.player_id));
        void loadWatchlist();
      });
      action.append(remove);
      row.append(action);
      body.append(row);
    }
    if (!entries.length) appendEmptyRow(body, "Your watchlist is empty. Add players from All Players.", 10);
    setText("watchlist-count", `${entries.length} / 15 players`);
  };

  const renderRecommendedWatchlist = (items: any[]) => {
    const body = document.getElementById("recommended-watchlist-body");
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    for (const item of items) {
      const player = item.player;
      const row = document.createElement("tr");
      const nameCell = document.createElement("td");
      const open = document.createElement("button"); open.type = "button"; open.className = "table-link"; open.textContent = player.name;
      open.addEventListener("click", () => { void loadPlayerDetails(player.id); });
      nameCell.append(open); row.append(nameCell);
      appendCell(row, player.team); appendCell(row, item.source); appendCell(row, item.outgoing?.name ?? "—");
      appendCell(row, `£${player.price_m.toFixed(1)}m`);
      appendCell(row, item.score_gain == null ? "Monitor" : `+${Number(item.score_gain).toFixed(1)}`);
      appendCell(row, String(item.urgency ?? "monitor").replaceAll("_", " "));
      const reason = document.createElement("td"); reason.textContent = item.reason ?? "Included in Cortex's current target shortlist."; row.append(reason);
      body.append(row);
    }
    if (!items.length) appendEmptyRow(body, "No recommended targets currently meet the planner's criteria. Check again after the next FPL data refresh.", 8);
    setText("recommended-watchlist-count", `${items.length} recommended players`);
  };

  const loadWatchlist = async () => {
    const entries = readWatchlist();
    // Render saved pins immediately, before slow recommendation and refresh requests.
    renderWatchlist(entries);
    setPageNotice(entries.length ? "Refreshing pinned-player data…" : "Add players from All Players to start tracking them.");
    const recommendationsTask = (async () => {
      try {
        const plan = await getGameweekPlan();
        watchlistFormContext = new Map<number, { club: string; opponent: string }>();
        for (const entry of entries) {
          const own = plan.team_form.find(team => team.team === entry.team);
          const fixture = plan.all_target_fixtures.find(item => item.home_team === entry.team || item.away_team === entry.team);
          const opponentName = fixture
            ? fixture.home_team === entry.team ? fixture.away_team : fixture.home_team
            : null;
          const opponent = opponentName ? plan.team_form.find(team => team.team === opponentName) : null;
          watchlistFormContext.set(entry.player_id, {
            club: own ? `${own.form || "—"} · ${own.wins}-${own.draws}-${own.losses}` : "—",
            opponent: opponent ? `${opponentName} · ${opponent.form || "—"} · ${opponent.goals_against} GA` : opponentName ?? "No fixture"
          });
        }
        renderWatchlist(entries);
        let recommendations = (plan as any).recommended_watchlist ?? [];
        if (!recommendations.length) {
          const squad = currentTeam?.latest_snapshot?.squad ?? [];
          const ownedIds = new Set(squad.map(slot => slot.player?.fpl_player_id).filter(Boolean));
          const positionIds = [...new Set(squad.map(slot => slot.player?.element_type).filter(Boolean))];
          const directory = playerDirectorySchema.safeParse(await callMcpTool("list_players", { page:1,page_size:100,sort_by:"points",sort_direction:"desc",availability_filter:"all" }));
          if (directory.success) recommendations = positionIds.flatMap(positionId => {
            const outgoing = squad.filter(slot=>slot.player?.element_type===positionId).map(slot=>slot.player).filter(Boolean).sort((a:any,b:any)=>a.total_points-b.total_points)[0];
            return directory.data.players.filter(player=>player.position_id===positionId&&!ownedIds.has(player.player_id)&&player.availability_probability>=0.5).slice(0,4).map(player=>({
              player:{id:player.player_id,name:player.name,team:player.team,price_m:player.price_m},
              outgoing:outgoing?{name:outgoing.web_name}:null,source:"Same-position Cortex shortlist",score_gain:null,urgency:"monitor",
              reason:`Ranked from season output and availability. Own club form: ${plan.team_form.find(team=>team.team===player.team)?.form??"unavailable"}. Opponent defence: ${(()=>{const fixture=plan.all_target_fixtures.find(item=>item.home_team===player.team||item.away_team===player.team);const opponent=fixture?(fixture.home_team===player.team?fixture.away_team:fixture.home_team):null;return opponent?opponent+" "+(plan.team_form.find(team=>team.team===opponent)?.form??"form unavailable"):"no fixture";})()}.`
            }));
          });
        }
        renderRecommendedWatchlist(recommendations);
      } catch (error) {
        renderRecommendedWatchlist([]);
        setPageNotice(error instanceof Error ? error.message : "Cortex recommendations are temporarily unavailable.", "error");
      }
    })();
    const playerRefreshTask = (async () => {
      if (!entries.length) return;
      let cursor = 0;
      const workers = Array.from({ length: Math.min(5, entries.length) }, async () => {
        while (cursor < entries.length) {
          const entry = entries[cursor++];
          try {
            const response = z.object({ player: playerCardSchema }).passthrough().parse(await callMcpTool("get_player_analysis", { player_id: entry.player_id }));
            const latest = response.player;
            const alerts: WatchlistEntry["alerts"] = [...entry.alerts];
            const price = latest.price_m;
            if (Math.abs(price - entry.price_m) >= 0.05) alerts.unshift({ message: "price changed from £" + entry.price_m.toFixed(1) + "m to £" + price.toFixed(1) + "m", created_at: new Date().toISOString() });
            if (latest.status !== entry.status || latest.chance_of_playing_next_round !== entry.chance) alerts.unshift({ message: "availability changed (" + entry.status + " → " + latest.status + "; chance " + (entry.chance ?? "unknown") + "% → " + (latest.chance_of_playing_next_round ?? "unknown") + "%)", created_at: new Date().toISOString() });
            if (Math.abs(latest.form - entry.form) >= 1) alerts.unshift({ message: "form moved from " + entry.form.toFixed(1) + " to " + latest.form.toFixed(1), created_at: new Date().toISOString() });
            Object.assign(entry, { name:latest.name,team:latest.team,position:latest.position,price_m:price,form:latest.form,total_points:latest.total_points,status:latest.status,chance:latest.chance_of_playing_next_round,checked_at:new Date().toISOString(),alerts:alerts.slice(0,5) });
          } catch { /* Keep the last saved values if one player endpoint is unavailable. */ }
        }
      });
      await Promise.all(workers);
      writeWatchlist(entries);
      renderWatchlist(entries);
      setPageNotice("Pinned players refreshed from the latest available FPL data.", "success");
    })();
    await Promise.allSettled([recommendationsTask, playerRefreshTask]);
  };
  const loadPlayerDetails = async (playerId: number, compareToPlayerId?: number) => {
    if (selectedManagerId === null) return;
    const modal = document.getElementById("player-modal");
    const panel = document.getElementById("player-modal-content");
    if (!modal || !panel) return;
    modal.hidden = false;
    panel.textContent = "Loading player analysis…";
    try {
      const response = z.object({
        player: playerCardSchema,
        rating: z.number().nullable(),
        rating_out_of: z.number(),
        already_in_squad: z.boolean(),
        comparison: z.object({ position:z.string(), peer_pool_size:z.number(), squad_position_count:z.number(), weakest_current_player:playerCardSchema.nullable(), weakest_current_player_score:z.number().nullable(), compared_player:playerCardSchema.nullable(), compared_player_score:z.number().nullable(), selected_player_id:z.number().nullable().optional(), score_difference:z.number().nullable(), verdict:z.string() }),
        metric_breakdown:z.array(z.object({metric:z.string(),percentile:z.number(),weight:z.number()})),
        defcon_matches:z.number().nullable().optional(),
        defcon_threshold:z.number().nullable().optional(),
        defcon_points:z.number().nullable().optional(),
        set_piece_score:z.number().optional(),
        set_piece_roles:z.string().optional(),
        similar_players:z.array(z.object({player:playerCardSchema,similarity:z.number()})),
        injury_return_signal:z.object({returned_from_injury:z.boolean(),recent_minutes:z.number(),previous_five_minutes:z.number(),availability_probability:z.number()}),
        methodology:z.string()
      }).passthrough().parse(await callMcpTool("get_player_fit", { team_id:selectedManagerId, player_id:playerId, compare_to_player_id:compareToPlayerId }));
      panel.replaceChildren();
      const profile = document.createElement("div");
      profile.className = "player-profile";
      const kicker = document.createElement("p");
      kicker.className = "eyebrow";
      kicker.textContent = `${response.player.position} · ${response.player.team}`;
      const title = document.createElement("h3");
      title.id = "player-modal-title";
      title.textContent = response.player.name;
      const badges = document.createElement("div");
      badges.className = "player-profile-badges";
      const priceBadge = document.createElement("span");
      priceBadge.textContent = `£${response.player.price_m.toFixed(1)}m`;
      const statusBadge = document.createElement("span");
      statusBadge.textContent = response.player.status === "a" ? "Available" : `Status ${response.player.status.toUpperCase()}`;
      statusBadge.className = response.player.status === "a" ? "profile-badge profile-badge-positive" : "profile-badge profile-badge-warning";
      badges.append(priceBadge, statusBadge);
      const headline = document.createElement("div");
      headline.className = "player-profile-headline";
      headline.innerHTML = `<strong>${response.player.total_points}</strong><span>season points</span><strong>${response.player.form.toFixed(1)}</strong><span>current form</span>`;
      const rating = response.rating;
      const ratingTone = rating === null ? "neutral" : rating >= 8 ? "excellent" : rating >= 6.5 ? "good" : rating >= 5 ? "average" : "poor";
      const ratingPanel = document.createElement("div"); ratingPanel.className = "player-fit-rating fit-" + ratingTone;
      const ratingValue = document.createElement("strong"); ratingValue.textContent = rating === null ? "—" : rating.toFixed(1) + "/10";
      const ratingLabel = document.createElement("span"); ratingLabel.textContent = response.already_in_squad ? "Already in your squad · no replacement score" : "Same-position rating · " + response.comparison.position;
      ratingPanel.append(ratingValue,ratingLabel);
      const statGrid = document.createElement("div"); statGrid.className = "player-profile-stats";
      const stat = (label:string,value:string,detail?:string) => {
        const item=document.createElement("div");
        const name=document.createElement("span"); name.textContent=label;
        const amount=document.createElement("strong"); amount.textContent=value;
        item.append(name,amount);
        if(detail){const note=document.createElement("small");note.className="player-profile-stat-detail";note.textContent=detail;item.append(note);}
        return item;
      };
      const availabilityPct=response.player.chance_of_playing_next_round ?? (response.player.status==="a"?100:0);
      statGrid.append(
        stat("Clean sheets",String(response.player.clean_sheets ?? 0)),
        stat("DEFCON points",String(response.defcon_points ?? 0)),
        stat("Yellow cards",String(response.player.yellow_cards ?? 0)),
        stat("Points / game",response.player.points_per_game.toFixed(1)),
        stat("Minutes",response.player.minutes.toLocaleString()),
        stat("Bonus",String(response.player.bonus ?? 0)),
        stat("Selected by",response.player.ownership_pct.toFixed(1)+"%"),
        stat("Availability",availabilityPct+"%"),
        stat("Set-piece score",`${(response.set_piece_score ?? 0).toFixed(1)} / 10`,response.set_piece_roles ?? "No set-piece duties published")
      );
      const analysisBlock=document.createElement("div"); analysisBlock.className="player-profile-analysis";
      const analysisTitle=document.createElement("p"); analysisTitle.className="eyebrow"; analysisTitle.textContent="SQUAD COMPARISON";
      const analysisText=document.createElement("p");
      const comparedPlayer=response.comparison.compared_player;
      const comparisonVerdicts:Record<string,string>={stronger_option:"Higher-rated option",marginal_upgrade:"Possible upgrade",similar_level:"Similar score",not_an_upgrade:"Lower-rated option",club_limit_reached:"Club limit reached",no_position_benchmark:"No same-position comparison",already_owned:"Already in squad"};
      analysisText.textContent=response.already_in_squad
        ? "This player is already in your saved squad."
        : comparedPlayer
          ? `${comparisonVerdicts[response.comparison.verdict] ?? "Compared"} against ${comparedPlayer.name} (${response.comparison.compared_player_score?.toFixed(1) ?? "—"}/10).`
          : "No same-position player in your saved squad is available for comparison.";
      const setPieceMethod=document.createElement("p");setPieceMethod.className="muted small";setPieceMethod.textContent="Set-piece score: first-choice penalties are worth 4 points; corners / indirect and direct free kicks are worth 3 each. Second choice earns half and later orders earn a quarter.";
      const squadOptions=(currentTeam?.latest_snapshot?.squad??[]).filter(slot=>slot.player&&slot.player.element_type===({Goalkeeper:1,Defender:2,Midfielder:3,Forward:4}[response.player.position]??0));
      if(!response.already_in_squad&&squadOptions.length){
        const compareLabel=document.createElement("label");compareLabel.className="player-compare-label";compareLabel.textContent="Compare against your squad player";
        const compareSelect=document.createElement("select");compareSelect.className="player-compare-select";
        for(const slot of squadOptions){const p=slot.player!;const option=document.createElement("option");option.value=String(p.fpl_player_id);option.textContent=p.web_name;option.selected=p.fpl_player_id===(response.comparison.selected_player_id??response.comparison.weakest_current_player?.id);compareSelect.append(option);}
        compareSelect.addEventListener("change",()=>void loadPlayerDetails(playerId,Number(compareSelect.value)));
        analysisBlock.append(compareLabel,compareSelect);
      }
      analysisBlock.append(analysisTitle,analysisText,setPieceMethod);
      const similarBlock=document.createElement("div"); similarBlock.className="player-profile-analysis";
      const similarTitle=document.createElement("p"); similarTitle.className="eyebrow"; similarTitle.textContent="SIMILAR PLAYERS"; similarBlock.append(similarTitle);
      for(const item of response.similar_players){ const button=document.createElement("button"); button.type="button"; button.className="similar-player-option"; button.textContent=item.player.name+" · "+item.similarity+"% similar · £"+item.player.price_m.toFixed(1)+"m"; button.addEventListener("click",()=>void loadPlayerDetails(item.player.id)); similarBlock.append(button); }
      if(!response.similar_players.length) similarBlock.append(document.createTextNode("No comparable players found."));
      profile.append(kicker, title, badges, headline, ratingPanel, statGrid, analysisBlock, similarBlock);
      panel.append(profile);
    } catch (error) {
      panel.textContent = error instanceof Error ? error.message : "Unable to load player analysis.";
    }
  };

  const closePlayerModal = () => {
    const modal = document.getElementById("player-modal");
    if (modal) modal.hidden = true;
  };

  let plannerDeadlineTicker: number | null = null;
  let plannerDeadlineRefreshPending = false;
  const renderPlannerCountdownDigits = (id: string, value: number) => {
    const element = document.getElementById(id);
    if (!element) return;
    const next = String(value).padStart(2, "0");
    const current = element.dataset.countdownDigits;
    const makeWheel = (digit: string) => {
      const wheel = document.createElement("span");
      wheel.className = "planner-odometer-wheel";
      wheel.setAttribute("aria-hidden", "true");
      const track = document.createElement("span");
      track.className = "planner-odometer-track";
      // The strip counts down vertically: 6 is followed by 5, then 4, etc.
      for (let cycle = 0; cycle < 10; cycle += 1) {
        for (let number = 9; number >= 0; number -= 1) {
          const cell = document.createElement("span");
          cell.textContent = String(number);
          track.append(cell);
        }
      }
      const position = 20 + (9 - Number(digit));
      track.style.transform = `translate3d(0, -${position}em, 0)`;
      wheel.dataset.position = String(position);
      wheel.dataset.digit = digit;
      wheel.append(track);
      return wheel;
    };
    const wheels = Array.from(element.querySelectorAll<HTMLElement>(".planner-odometer-wheel"));
    if (!current || current.length !== next.length || wheels.length !== next.length) {
      element.replaceChildren(...Array.from(next, digit => makeWheel(digit)));
      element.dataset.countdownDigits = next;
      element.setAttribute("aria-label", next);
      return;
    }
    for (let index = 0; index < next.length; index += 1) {
      const wheel = wheels[index];
      const track = wheel.querySelector<HTMLElement>(".planner-odometer-track");
      const from = Number(wheel.dataset.digit);
      const to = Number(next[index]);
      if (!track || from === to) continue;
      // Each digit owns a persistent wheel. A 6 -> 5 change moves that wheel
      // upward exactly one row; unchanged digits do not move at all.
      const steps = (from - to + 10) % 10;
      let position = Number(wheel.dataset.position ?? "20") + steps;
      if (position > 80) {
        position = 20 + (9 - to);
        track.style.transition = "none";
        track.style.transform = `translate3d(0, -${position}em, 0)`;
        void track.offsetHeight;
        track.style.transition = "";
      }
      wheel.dataset.position = String(position);
      wheel.dataset.digit = String(to);
      track.style.transform = `translate3d(0, -${position}em, 0)`;
    }
    element.dataset.countdownDigits = next;
    element.setAttribute("aria-label", next);
  };
  const updatePlannerDeadlineCountdown = (deadline: number) => {
    const container = document.getElementById("planner-deadline-countdown");
    if (!container) return;
    const remaining = deadline - Date.now();
    if (!Number.isFinite(deadline)) {
      container.hidden = true;
      return;
    }
    if (remaining <= 0) {
      container.hidden = true;
      if (!plannerDeadlineRefreshPending) {
        plannerDeadlineRefreshPending = true;
        if (plannerDeadlineTicker !== null) window.clearInterval(plannerDeadlineTicker);
        plannerDeadlineTicker = null;
        window.setTimeout(() => {
          plannerDeadlineRefreshPending = false;
          void loadGameweekDeadline(0);
        }, 1500);
      }
      return;
    }
    container.hidden = false;
    const seconds = Math.max(0, Math.ceil(remaining / 1000));
    const units = [
      ["planner-countdown-hours", Math.floor(seconds / 3600), "h"],
      ["planner-countdown-minutes", Math.floor((seconds % 3600) / 60), "m"],
      ["planner-countdown-seconds", seconds % 60, "s"]
    ] as const;
    for (const [id, value, suffix] of units) {
      let unit = document.getElementById(id);
      if (!unit) {
        unit = document.createElement("span");
        unit.className = "planner-countdown-unit";
        const digit = document.createElement("strong");
        digit.id = id;
        unit.append(digit, document.createTextNode(suffix));
        container.append(unit);
      }
      renderPlannerCountdownDigits(id, value);
    }
  };
  const loadGameweekDeadline = async (_gameweek: number) => {
    const requestVersion = ++deadlineRequestVersion;
    setText("planner-deadline-time", "Checking official FPL deadline…");
    try {
      const response = await fetch("/api/gameweek-info", { cache: "no-store" });
      const payload = await readJson(response);
      if (!response.ok) throw new Error("The official FPL deadline is temporarily unavailable.");
      const parsed = gameweekEventsSchema.safeParse(payload);
      if (!parsed.success) throw new Error("The deadline service returned unexpected data.");
      if (requestVersion !== deadlineRequestVersion) return;
      const now = Date.now();
      const event = parsed.data.events
        .filter(item => item.deadline_time && new Date(item.deadline_time).getTime() > now)
        .sort((a, b) => new Date(a.deadline_time!).getTime() - new Date(b.deadline_time!).getTime())[0];
      if (!event?.deadline_time) {
        setText("planner-deadline-gameweek", "Next gameweek");
        setText("planner-deadline-time", "Next deadline not yet published by FPL.");
        const countdown = document.getElementById("planner-deadline-countdown");
        if (countdown) countdown.hidden = true;
        if (plannerDeadlineTicker !== null) window.clearInterval(plannerDeadlineTicker);
        plannerDeadlineTicker = null;
        return;
      }
      const deadline = new Date(event.deadline_time);
      setText("planner-deadline-gameweek", `Gameweek ${event.id}`);
      setText("planner-deadline-time", deadline.toLocaleString(undefined, {
        weekday: "short", day: "numeric", month: "short", year: "numeric",
        hour: "numeric", minute: "2-digit", timeZoneName: "short"
      }));
      if (plannerDeadlineTicker !== null) window.clearInterval(plannerDeadlineTicker);
      plannerDeadlineTicker = window.setInterval(() => updatePlannerDeadlineCountdown(deadline.getTime()), 1000);
      updatePlannerDeadlineCountdown(deadline.getTime());
    } catch (error) {
      if (requestVersion !== deadlineRequestVersion) return;
      setText("planner-deadline-time", error instanceof Error ? error.message : "Deadline unavailable.");
    }
  };

  const renderGameweekPlan = (plan: GameweekPlan) => {
    if (activePage === "planner") void loadGameweekDeadline(plan.gameweek);
    setOdometer("stat-overall-points", plan.overall_points);
    // Overview rank is owned by the live team snapshot renderer.
    setText("plan-free-transfers", plan.transfers.free_transfers?.toString() ?? "—");
    setText("plan-formation", plan.formation);
    setText("plan-bank", plan.bank_m === null ? "—" : `£${plan.bank_m.toFixed(1)}m`);
    renderRecommendedChip(plan);
    setText("plan-captain", plan.captain.player.player.name);
    setText("captain-score", plan.captain.player.recommendation_score.toFixed(1));
    setText("plan-vice", plan.captain.vice_captain
      ? `Vice-captain: ${plan.captain.vice_captain.player.name} · score ${plan.captain.vice_captain.recommendation_score.toFixed(1)}`
      : "Vice-captain unavailable.");
    setText("plan-method", plan.score_method);
    setText("fixture-title", `GW ${plan.gameweek} fixtures`);
    const notes = document.getElementById("plan-notes");
    if (notes) {
      notes.replaceChildren();
      for (const note of plan.notes) {
        const item = document.createElement("li");
        item.textContent = note;
        notes.append(item);
      }
    }
    renderCaptainShortlist(plan);
    renderPlannedPlayers("starting-xi-body", plan.starting_xi, false);
    renderPlannedPlayers("bench-body", plan.bench, true);
    renderTransferRows("planner-transfer-body", plan);
    renderTransferRows("transfers-body", plan);
    renderDifferentialRecommendations(plan);
    renderTargetFixtures(plan);
    renderTeamForm(plan);
    renderRankAndChips(plan);
    renderInjuryWatch(plan);
    renderSetPieceWatch(plan);
    renderEvidenceCoverage(plan);
  };

  const renderRecommendedChip = (plan: GameweekPlan) => {
    const value = document.getElementById("plan-recommended-chip");
    if (!value) return;
    const firstSet = plan.gameweek <= 19;
    const used = new Set(plan.chips.used_chips.filter(chip => firstSet ? chip.gameweek <= 19 : chip.gameweek >= 20).map(chip => chip.chip.toLowerCase().replaceAll("_", "").replaceAll(" ", "")));
    const available = new Set(["wildcard", "freehit", "bboost", "3xc"].filter(key => !used.has(key)));
    const target = plan.chips.upcoming_fixture_counts.find(item => item.gameweek === plan.gameweek);
    const fixtureCount = (team: string) => target?.fixtures.find(item => item.team === team)?.fixture_count ?? 0;
    const doubles = (players: GameweekPlan["starting_xi"]) => players.filter(player => fixtureCount(player.player.team) > 1);
    let recommendation = "Save chips";
    const captainDouble = fixtureCount(plan.captain.player.player.team) > 1;
    const reliableBench = plan.bench.filter(player => player.availability_probability >= 0.75);
    const doubleBench = doubles(reliableBench);
    const blankStarters = plan.starting_xi.filter(player => fixtureCount(player.player.team) === 0).length;
    const options: {name:string; priority:number}[] = [];
    if (available.has("3xc") && captainDouble) options.push({name:"Triple Captain",priority:3});
    if (available.has("bboost") && reliableBench.length === 4 && doubleBench.length >= 3) options.push({name:"Bench Boost",priority:2});
    if (available.has("freehit") && blankStarters >= 4) options.push({name:"Free Hit",priority:4});
    if (available.has("wildcard") && plan.injury_watch.length >= 5) options.push({name:"Wildcard",priority:1});
    options.sort((a,b)=>b.priority-a.priority);
    if (options.length) recommendation = options[0].name;
    value.textContent = recommendation;
  };
  const renderCaptainShortlist = (plan: GameweekPlan) => {
    const list = document.getElementById("captain-shortlist");
    if (!list) return;
    list.replaceChildren();
    for (const [index, candidate] of plan.captain.shortlist.entries()) {
      const item = document.createElement("li");
      const fixture = candidate.target_gameweek_fixtures[0];
      item.textContent = `${index + 1}. ${candidate.player.name} · ${candidate.recommendation_score.toFixed(1)}`
        + (fixture ? ` · ${fixture.opponent} (${fixture.home ? "H" : "A"})` : "");
      list.append(item);
    }
  };


  const renderPlannedPlayers = (
    bodyId: string,
    entries: GameweekPlan["starting_xi"],
    showOrder: boolean
  ) => {
    const body = document.getElementById(bodyId);
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    entries.forEach((entry, index) => {
      const row = document.createElement("tr");
      const fixture = entry.target_gameweek_fixtures[0];
      if (showOrder) appendCell(row, String(index + 1));
      if (entry.rotation_risk) row.title = `Historical rotation risk: ${entry.rotation_risk}. Start-security score: ${Number(entry.rotation_security ?? 0).toFixed(0)}/100. This is a historical proxy, not a predicted lineup.`;
      appendCell(row, entry.player.name);
      appendCell(row, positionCode(entry.player.position));
      appendCell(row, entry.player.team);
      if (!showOrder) {
        appendCell(row, fixture ? `${fixture.opponent} · ${fixture.home ? "H" : "A"}` : "Blank");
        if (fixture) appendFdrCell(row, fixture.difficulty);
        else appendCell(row, "—");
      }
      appendCell(row, entry.recommendation_score.toFixed(1) + (entry.rotation_risk && entry.rotation_risk !== "Low" ? ` · ${entry.rotation_risk} rotation` : ""));
      appendCell(row, `${Math.round(entry.availability_probability * 100)}%`);
      body.append(row);
    });
    const columns = showOrder ? 6 : 7;
    if (!entries.length) appendEmptyRow(body, "No players available.", columns);
  };

  const renderTransferRows = (bodyId: string, plan: GameweekPlan) => {
    const body = document.getElementById(bodyId);
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    for (const suggestion of plan.transfers.suggestions) {
      const row = document.createElement("tr");
      appendCell(row, `${suggestion.outgoing.name} (${positionCode(suggestion.outgoing.position)}) · ${suggestion.outgoing.team}`);
      const actionLabel = (suggestion as any).action?.replaceAll("_", " ");
      appendCell(row, `${suggestion.incoming.name} (${positionCode(suggestion.incoming.position)}) · ${suggestion.incoming.team}${actionLabel ? " · " + actionLabel : ""}`);
      appendCell(row, `£${suggestion.selling_price_m.toFixed(1)}m`);
      appendCell(row, `+${suggestion.score_gain.toFixed(1)}`);
      if (bodyId === "transfers-body") appendCell(row, `${Math.round((suggestion.incoming.chance_of_playing_next_round ?? 100))}%`);
      const fixture = suggestion.target_fixtures[0];
      appendCell(row, fixture ? `${fixture.opponent} · ${fixture.home ? "H" : "A"}` : "Blank");
      if (bodyId === "planner-transfer-body") {
        if (fixture) appendFdrCell(row, fixture.difficulty);
        else appendCell(row, "—");
      }
      body.append(row);
    }
    if (!plan.transfers.suggestions.length) {
      appendEmptyRow(body, "No affordable one-transfer upgrade clears the multi-gameweek value threshold.", bodyId === "transfers-body" ? 6 : 6);
    }
  };

  const renderDifferentialRecommendations = (plan: GameweekPlan) => {
    const body = document.getElementById("planner-differentials-body");
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    for (const recommendation of plan.differential_recommendations) {
      const row = document.createElement("tr");
      appendCell(row, `${recommendation.outgoing.player.name} (${positionCode(recommendation.outgoing.player.position)}) · ${recommendation.outgoing.player.team}`);
      appendCell(row, `${recommendation.incoming.player.name} (${positionCode(recommendation.incoming.player.position)}) · ${recommendation.incoming.player.team}` + (recommendation.incoming.rotation_risk && recommendation.incoming.rotation_risk !== "Low" ? ` · ${recommendation.incoming.rotation_risk} rotation` : ""));
      appendCell(row, `${recommendation.ownership_pct.toFixed(1)}%`);
      appendCell(row, `£${recommendation.price_m.toFixed(1)}m`);
      appendCell(row, `+${recommendation.score_gain.toFixed(1)}`);
      const fixture = recommendation.target_fixtures[0];
      appendCell(row, fixture ? `${fixture.opponent} · ${fixture.home ? "H" : "A"}` : "Blank");
      row.title = recommendation.reason;
      body.append(row);
    }
    if (!plan.differential_recommendations.length) {
      appendEmptyRow(body, "No affordable, available low-ownership upgrade is currently ahead of a player in your squad.", 6);
    }
  };

  const renderTargetFixtures = (plan: GameweekPlan) => {
    const allFixtures = document.getElementById("fixtures-body");
    if (allFixtures instanceof HTMLTableSectionElement) {
      allFixtures.replaceChildren();
      for (const fixture of plan.all_target_fixtures) {
        const row = document.createElement("tr");
        appendCell(row, fixture.home_team);
        appendFdrCell(row, fixture.home_difficulty);
        appendCell(row, fixture.away_team);
        appendFdrCell(row, fixture.away_difficulty);
        appendCell(row, fixture.kickoff_time ? formatDateTime(fixture.kickoff_time) : "Time TBC");
        appendCell(row, fixture.finished ? "Finished" : "Upcoming");
        allFixtures.append(row);
      }
      if (!plan.all_target_fixtures.length) appendEmptyRow(allFixtures, "No fixtures are currently listed for this gameweek.", 6);
    }
    const squadFixtures = document.getElementById("squad-fixtures-body");
    if (squadFixtures instanceof HTMLTableSectionElement) {
      squadFixtures.replaceChildren();
      for (const fixture of plan.fixtures) {
        const row = document.createElement("tr");
        appendCell(row, fixture.team);
        appendCell(row, `GW ${fixture.gameweek}`);
        appendCell(row, fixture.opponent);
        appendCell(row, fixture.home ? "Home" : "Away");
        appendFdrCell(row, fixture.difficulty);
        squadFixtures.append(row);
      }
      if (!plan.fixtures.length) appendEmptyRow(squadFixtures, "No upcoming squad fixtures available.", 5);
    }
  };

  const renderTeamForm = (plan: GameweekPlan) => {
    const body = document.getElementById("team-form-body");
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    const formPoints = (team: GameweekPlan["team_form"][number]) => [...team.form].reduce(
      (total, result) => total + (result === "W" ? 3 : result === "D" ? 1 : 0),
      0
    );
    const sortedTeams = [...plan.team_form].sort((left, right) => {
      let comparison = 0;
      if (teamFormSortField === "team") comparison = left.team.localeCompare(right.team);
      else if (teamFormSortField === "form") comparison = formPoints(left) - formPoints(right);
      else if (teamFormSortField === "goals") {
        comparison = (left.goals_for - left.goals_against) - (right.goals_for - right.goals_against)
          || left.goals_for - right.goals_for;
      } else comparison = left.points - right.points;
      return teamFormSortDirection === "desc" ? -comparison : comparison;
    });
    for (const team of sortedTeams) {
      const row = document.createElement("tr");
      appendCell(row, team.team);
      const formCell = document.createElement("td");
      formCell.className = "team-form-results";
      formCell.setAttribute("aria-label", team.form ? `Last five: ${team.form.split("").join(", ")}` : "Last five: no results");
      for (const result of team.form) {
        const badge = document.createElement("span");
        badge.className = `form-result form-result-${result.toLowerCase()}`;
        badge.textContent = result;
        badge.setAttribute("aria-hidden", "true");
        formCell.append(badge);
      }
      if (!team.form) formCell.textContent = "—";
      row.append(formCell);
      appendCell(row, `${team.goals_for}-${team.goals_against}`);
      appendCell(row, String(team.points));
      body.append(row);
    }
    if (!plan.team_form.length) appendEmptyRow(body, "No completed team results are available yet.", 4);
  };

  const renderRankAndChips = (plan: GameweekPlan) => {
    setOdometer("rank-page-rank", plan.rank_context.overall_rank);
    setOdometer("rank-page-points", plan.rank_context.overall_points);
    setText("saved-captain", plan.rank_context.saved_captain?.name ?? "—");
    setText("saved-captain-note", plan.rank_context.saved_captain
      ? "Current saved squad captain"
      : "No saved captain in the baseline squad");
    setText("active-chip", plan.chips.active_chip ?? "None");
    const usedChips = document.getElementById("used-chips");
    if (usedChips) {
      usedChips.replaceChildren();
      for (const chip of plan.chips.used_chips) {
        const item = document.createElement("li");
        item.textContent = `${chip.chip} · GW ${chip.gameweek}`;
        usedChips.append(item);
      }
      if (!plan.chips.used_chips.length) {
        const item = document.createElement("li");
        item.textContent = "No used chips returned by FPL yet.";
        usedChips.append(item);
      }
    }
    const chipFixtures = document.getElementById("chip-fixtures-body");
    if (chipFixtures instanceof HTMLTableSectionElement) {
      chipFixtures.replaceChildren();
      for (const gameweek of plan.chips.upcoming_fixture_counts) {
        for (const team of gameweek.fixtures) {
          const row = document.createElement("tr");
          appendCell(row, `GW ${gameweek.gameweek}`);
          appendCell(row, team.team);
          appendCell(row, String(team.fixture_count));
          chipFixtures.append(row);
        }
      }
      if (!chipFixtures.rows.length) appendEmptyRow(chipFixtures, "No future fixture counts are available.", 3);
    }
    const advice = document.getElementById("chip-strategy-advice");
    if (advice) {
      advice.replaceChildren();
      const currentGw = currentTeam?.current_gameweek ?? plan.gameweek;
      const firstSet = currentGw <= 19;
      const used = new Set(plan.chips.used_chips.filter(chip => firstSet ? chip.gameweek <= 19 : chip.gameweek >= 20).map(chip => chip.chip.toLowerCase().replaceAll("_","").replaceAll(" ","")));
      const chipKeys = [["wildcard","Wildcard"],["freehit","Free Hit"],["bboost","Bench Boost"],["3xc","Triple Captain"]] as const;
      const remaining = chipKeys.filter(([key]) => !used.has(key));
      const remainingList = document.getElementById("remaining-chips");
      if (remainingList) {
        remainingList.replaceChildren();
        for (const [, label] of remaining) {
          const item = document.createElement("li");
          item.textContent = label + " · Available";
          remainingList.append(item);
        }
        if (!remaining.length) {
          const item = document.createElement("li");
          item.textContent = "No unused chips remain in this half of the season.";
          remainingList.append(item);
        }
      }
      const doubles = plan.chips.upcoming_fixture_counts.filter(gw => gw.fixtures.some(item => item.fixture_count > 1));
      const captainCandidates = [plan.captain.player, ...plan.captain.shortlist]
        .filter((candidate,index,array)=>array.findIndex(other=>other.player.id===candidate.player.id)===index)
        .sort((a,b)=>b.recommendation_score-a.recommendation_score);
      const bestDouble = doubles.map(gw => {
        const options = captainCandidates.filter(candidate => gw.fixtures.some(item => item.team===candidate.player.team && item.fixture_count>1));
        const best = options[0];
        return {gw:gw.gameweek,best,extra:gw.fixtures.reduce((sum,item)=>sum+Math.max(0,item.fixture_count-1),0)};
      }).filter(item=>item.best).sort((a,b)=>b.extra-a.extra||b.best!.recommendation_score-a.best!.recommendation_score)[0];
      const bestCaptain = bestDouble?.best ?? captainCandidates[0] ?? plan.captain.player;
      const bestCaptainGw = bestDouble?.gw ?? plan.gameweek;
      const benchDouble = doubles.map(gw=>({gw:gw.gameweek,players:plan.bench.filter(p=>gw.fixtures.some(f=>f.team===p.player.team&&f.fixture_count>1))}))
        .sort((a,b)=>b.players.length-a.players.length)[0];
      const bestFixtureWindow = doubles.slice().sort((a,b)=>b.fixtures.reduce((sum,x)=>sum+x.fixture_count,0)-a.fixtures.reduce((sum,x)=>sum+x.fixture_count,0))[0];
      const injured = plan.injury_watch.length;
      const reliableBench = plan.bench.filter(item=>item.availability_probability>=0.75).length;
      const add = (title:string,detail:string,urgent=false) => {
        const card=document.createElement("div");card.className="chip-advice-item"+(urgent?" chip-advice-urgent":"");
        const heading=document.createElement("strong");heading.textContent=title;
        const body=document.createElement("p");body.textContent=detail;
        card.append(heading,body);advice.append(card);
      };
      for(const [key,label] of remaining){
        const deadlineNote="";
        if(key==="3xc"){
          add(label+" · recommended target", "Triple Captain "+bestCaptain.player.name+" in GW"+bestCaptainGw+". "+(bestDouble?"Their team has a confirmed multiple-fixture window in the available FPL fixture data.":"This is the strongest named captain option in the current planner horizon; re-check when later fixtures and team news are published.")+deadlineNote,Boolean(firstSet&&currentGw>=18));
        }
        if(key==="bboost"){
          const gw=benchDouble?.gw??bestFixtureWindow?.gameweek??plan.gameweek;
          const names=(benchDouble?.players??plan.bench.filter(p=>p.availability_probability>=0.75)).slice(0,4).map(p=>p.player.name);
          add(label+" · recommended target", "Target GW"+gw+". Bench candidates: "+(names.join(", ")||"no reliable bench players yet")+". "+(benchDouble?"These bench players have multiple fixtures in the available fixture data.":"Wait until all four bench players have secure minutes and favourable fixtures." )+deadlineNote,Boolean(firstSet&&currentGw>=18));
        }
        if(key==="freehit"){
          const gw=bestFixtureWindow?.gameweek??plan.gameweek;
          const clubs=bestFixtureWindow?.fixtures.filter(f=>f.fixture_count>1).map(f=>f.team)??[];
          add(label+" · recommended target","Target GW"+gw+". Build the temporary squad around the strongest fixture swing"+(clubs.length?": "+clubs.join(", "):"")+". Only activate if blanks or fixture concentration would leave several of your starters with poor/no fixtures."+deadlineNote,Boolean(firstSet&&currentGw>=18));
        }
        if(key==="wildcard"){
          const gw=injured>=4?plan.gameweek:(bestFixtureWindow?.gameweek??plan.gameweek+2);
          add(label+" · recommended target","Provisional target: GW"+gw+". "+(injured>=4?"Your linked squad currently has "+injured+" flagged players, so a rebuild may be justified once team news is confirmed.":"Use this around a fixture swing, not simply to use the chip. Reassess the squad and fixture run before activating.")+deadlineNote,Boolean(firstSet&&currentGw>=18));
        }
      }
      if(!remaining.length)add("No unused chips in this set","FPL's chip history shows that all chips in this set have been used.");
      const note=document.createElement("p");note.className="muted small";note.textContent="Named chip targets are provisional and update with new FPL fixtures, availability and captain data. GW19 expiry and the GW20 reset are treated as separate chip sets.";advice.append(note);
    }

  };

  const renderInjuryWatch = (plan: GameweekPlan) => {
    const body = document.getElementById("injuries-body");
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    for (const entry of plan.injury_watch) {
      const row = document.createElement("tr");
      appendPlayerCell(row, entry.player.name, entry.player.id);
      appendCell(row, positionCode(entry.player.position));
      appendCell(row, entry.player.team);
      appendCell(row, entry.status);
      appendCell(row, entry.chance_of_playing_next_round === null
        ? "Unknown"
        : `${entry.chance_of_playing_next_round}%`);
      appendCell(row, entry.news || "No FPL news provided");
      body.append(row);
    }
    if (!plan.injury_watch.length) appendEmptyRow(body, "No flagged availability or news entries in the linked squad.", 6);
  };

  const renderOwnWatch = () => {
    const squad = currentTeam?.latest_snapshot?.squad ?? [];
    const injuries = document.getElementById("injuries-body");
    const cards = document.getElementById("cards-body");
    if (injuries instanceof HTMLTableSectionElement) {
      injuries.replaceChildren();
      const flagged = squad.filter(slot => slot.player?.team && (slot.player.status !== "a" || slot.player.chance_of_playing_next_round !== null));
      for (const slot of flagged) {
        const player = slot.player;
        if (!player || !player.team) continue;
        const row = document.createElement("tr");
        appendCell(row, player.web_name);
        appendCell(row, positionLabel(player.element_type));
        appendCell(row, player.team?.short_name ?? "—");
        appendCell(row, player.status);
        appendCell(row, player.chance_of_playing_next_round === null || player.chance_of_playing_next_round === undefined ? "Unknown" : `${player.chance_of_playing_next_round}%`);
        appendCell(row, "See official FPL player news");
        injuries.append(row);
      }
      if (!flagged.length) appendEmptyRow(injuries, "No injury or availability flags in your linked squad.", 6);
    }
    if (cards instanceof HTMLTableSectionElement) {
      cards.replaceChildren();
      for (const slot of squad) {
        const player = slot.player;
        if (!player || !player.team) continue;
        const row = document.createElement("tr");
        appendPlayerCell(row, player.web_name, player.fpl_player_id);
        appendCell(row, positionLabel(player.element_type));
        appendCell(row, player.team?.short_name ?? "—");
        appendCell(row, String(player.yellow_cards ?? 0));
        appendCell(row, String(player.red_cards ?? 0));
        appendCell(row, player.status);
        cards.append(row);
      }
      if (!squad.length) appendEmptyRow(cards, "No squad snapshot is available yet.", 6);
    }
  };

  const newsReadCache = new Map<string, Set<string>>();
  const newsReadStorageKey = () => `fpl-cortex-news-read:${session?.user.id ?? "signed-out"}:${selectedManagerId ?? "none"}`;
  const readNewsIds = (): Set<string> => {
    const key = newsReadStorageKey();
    try {
      const values = JSON.parse(localStorage.getItem(key) ?? "[]");
      const ids = new Set<string>(Array.isArray(values) ? values.filter((value): value is string => typeof value === "string").slice(-600) : []);
      newsReadCache.set(key, ids);
      return new Set(ids);
    } catch {
      setPageNotice("News read status could not be restored from this browser.", "error");
      return new Set(newsReadCache.get(key) ?? []);
    }
  };
  const saveNewsReadIds = (ids: Set<string>) => {
    const key = newsReadStorageKey();
    const recentIds = new Set([...ids].slice(-600));
    newsReadCache.set(key, recentIds);
    try {
      localStorage.setItem(key, JSON.stringify([...recentIds]));
    } catch {
      setPageNotice("This browser could not save news read status.", "error");
    }
  };
  const updateNewsBadge = (count: number) => {
    const badge = document.getElementById("news-inbox-badge");
    if (!badge) return;
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.hidden = count <= 0;
    badge.setAttribute("aria-label", count + " unread news items");
  };
  const renderInjuryChangeSummary = (report: z.infer<typeof injuryReportSchema>) => {
    const container = document.getElementById("news-inbox-change-summary");
    if (!container) return 0;
    container.replaceChildren();
    const squadIds = new Set((currentTeam?.latest_snapshot?.squad ?? []).flatMap(slot => slot.player ? [slot.player.fpl_player_id] : []));
    const watchIds = new Set(readWatchlist().map(entry => entry.player_id));
    const filter = document.getElementById("news-inbox-filter");
    const mode = filter instanceof HTMLSelectElement ? filter.value : "all";
    const belongs = (id: number) => mode === "owned" ? squadIds.has(id) : mode === "watchlist" ? watchIds.has(id) : squadIds.has(id) || watchIds.has(id);
    type Item = { id: string; title: string; subtitle: string; summary: string; detail: string; url?: string; date: string; kind: "fpl" | "journalist"; severity: string; status?: string; chance?: number | null };
    const byPlayer = new Map<number, Item>();
    const playerMap = new Map(report.players.filter(p => p.player_id).map(p => [p.player_id as number, p]));
    for (const player of report.players) {
      const id = Number(player.player_id);
      if (!Number.isInteger(id) || !belongs(id)) continue;
      const news = String(player.news ?? "").trim();
      const chance = player.chance_of_playing_next_round ?? null;
      const status = String(player.status ?? "a");
      const severity = status === "i" || status === "u" || chance === 0 ? "urgent" : status === "d" || (chance !== null && chance < 75) ? "warning" : "update";
      const summary = news || (status !== "a" ? "Availability status: " + status : chance !== null ? "Chance of playing: " + chance + "%" : "Current FPL player update.");
      byPlayer.set(id, { id: "fpl-" + id + "-" + status + "-" + chance + "-" + summary.slice(0, 70), title: player.name, subtitle: player.team ?? "FPL player", summary: summary.slice(0, 180), detail: news || summary, date: report.monitor_checked_at ?? new Date().toISOString(), kind: "fpl", severity, status, chance });
    }
    for (const change of report.recent_changes ?? []) {
      const id = Number(change.player_id);
      const item = byPlayer.get(id);
      if (item && change.summary && !/news updated/i.test(change.summary)) {
        item.summary = String(change.summary).slice(0, 180);
        item.detail = String(playerMap.get(id)?.news || change.summary).slice(0, 500);
        item.date = change.changed_at || item.date;
        item.severity = change.severity || item.severity;
      }
    }
    const items: Item[] = [...byPlayer.values()];
    for (const post of report.journalist_news ?? []) items.push({
      id: post.id, title: post.title, subtitle: post.author + " · " + post.handle + " · X",
      summary: (post.excerpt || post.title).slice(0, 180), detail: post.excerpt || post.title,
      url: post.url, date: post.published_at ?? report.monitor_checked_at ?? new Date().toISOString(),
      kind: "journalist", severity: post.classification
    });
    const readIds = readNewsIds();
    const unreadCount = items.filter(item => !readIds.has(item.id)).length;
    updateNewsBadge(unreadCount);
    const visible = items.filter(item => mode === "urgent"
      ? item.kind === "fpl" && item.severity === "urgent"
      : (mode === "owned" || mode === "watchlist") ? item.kind === "fpl" : true)
      .sort((a, b) => Number(readIds.has(a.id)) - Number(readIds.has(b.id)) || b.date.localeCompare(a.date));
    if (!visible.length) {
      const empty = document.createElement("p");
      empty.className = "news-change-empty";
      empty.textContent = mode === "watchlist" && watchIds.size === 0 ? "Your watchlist is empty. Pin players to see their latest news here." : "No current news matches this filter.";
      container.append(empty);
    }
    for (const item of visible) {
      const card = document.createElement("button");
      card.type = "button";
      const isRead = readIds.has(item.id);
      card.className = "news-change-card news-change-" + item.severity + (isRead ? " news-item-read" : " news-item-unread");
      const top = document.createElement("span"); top.className = "news-change-card-top";
      const title = document.createElement("strong"); title.textContent = item.title;
      const tag = document.createElement("span"); tag.className = "news-change-severity";
      tag.textContent = item.kind === "journalist" ? (item.severity === "reported" ? "Reported" : "Journalist") : item.severity === "urgent" ? "Urgent" : item.severity === "warning" ? "Monitor" : "FPL update";
      top.append(title, tag);
      if (!isRead) { const dot = document.createElement("span"); dot.className = "news-unread-dot"; top.append(dot); }
      const summary = document.createElement("span"); summary.className = "news-change-card-summary"; summary.textContent = item.summary;
      const meta = document.createElement("span"); meta.className = "news-change-card-meta"; meta.textContent = item.subtitle + " · " + formatDate(item.date);
      card.append(top, summary, meta);
      card.addEventListener("click", () => {
        readIds.add(item.id);
        saveNewsReadIds(readIds);
        card.classList.remove("news-item-unread"); card.classList.add("news-item-read");
        card.querySelector(".news-unread-dot")?.remove();
        updateNewsBadge(items.filter(entry => !readIds.has(entry.id)).length);
        let dialog = document.getElementById("news-item-dialog") as HTMLDialogElement | null;
        if (!dialog) {
          dialog = document.createElement("dialog"); dialog.id = "news-item-dialog"; dialog.className = "news-player-dialog";
          dialog.innerHTML = '<div class="news-player-dialog-inner"><button type="button" class="news-player-dialog-close" aria-label="Close">×</button><p class="eyebrow news-item-source"></p><h2 class="news-player-dialog-name"></h2><p class="news-player-dialog-club"></p><div class="news-player-dialog-detail"></div><a class="news-item-original" target="_blank" rel="noopener noreferrer" hidden>Open original post</a></div>';
          dialog.addEventListener("click", event => { if (event.target === dialog) dialog?.close(); });
          dialog.querySelector(".news-player-dialog-close")?.addEventListener("click", () => dialog?.close());
          document.body.append(dialog);
        }
        const source = dialog.querySelector(".news-item-source"); if (source) source.textContent = item.kind === "journalist" ? "JOURNALIST REPORT · " + item.severity.toUpperCase() : "OFFICIAL FPL UPDATE";
        const name = dialog.querySelector(".news-player-dialog-name"); if (name) name.textContent = item.title;
        const club = dialog.querySelector(".news-player-dialog-club"); if (club) club.textContent = item.subtitle + " · " + formatDate(item.date);
        const detail = dialog.querySelector(".news-player-dialog-detail");
        if (detail) {
          detail.replaceChildren();
          const paragraph = document.createElement("p"); paragraph.textContent = item.detail.slice(0, 520); detail.append(paragraph);
          if (item.kind === "fpl") { const status = document.createElement("p"); status.textContent = "FPL status: " + item.status + " · Chance of playing: " + (item.chance ?? (item.status === "a" ? 100 : 0)) + "%"; detail.append(status); }
          else { const note = document.createElement("p"); note.className = "muted small"; note.textContent = "Journalist report; not automatically confirmed by the club."; detail.append(note); }
        }
        const original = dialog.querySelector(".news-item-original") as HTMLAnchorElement | null;
        if (original) { original.hidden = !item.url; if (item.url) original.href = item.url; }
        if (!dialog.open) dialog.showModal();
      });
      container.append(card);
    }
    return visible.length;
  };
  const renderNewsInbox = (report: z.infer<typeof injuryReportSchema>) => {
    const count = renderInjuryChangeSummary(report);
    setText("news-inbox-count", String(count) + (count === 1 ? " item" : " items"));
    const journalistCount = report.journalist_news?.length ?? 0;
    setText("news-inbox-updated", (report.monitor_checked_at ? "Last checked " + formatDate(report.monitor_checked_at) : "Latest feed") + (journalistCount ? " · " + journalistCount + " journalist posts" : " · No recent journalist posts"));
  };

  const renderFullInjuryReport = (report: z.infer<typeof injuryReportSchema>) => {
    latestInjuryReport = report;
    const body = document.getElementById("league-injuries-body");
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    const entries = report.players
      .filter(entry => Boolean(entry.team))
      .sort((left, right) => (right.chance_of_playing_next_round ?? -1) - (left.chance_of_playing_next_round ?? -1))
      .slice((leagueInjuryPage - 1) * 20, leagueInjuryPage * 20);
    for (const entry of entries) {
      const row = document.createElement("tr");
      appendPlayerCell(row, entry.name, entry.player_id);
      appendCell(row, entry.team ?? "—");
      appendCell(row, entry.status);
      appendCell(row, entry.chance_of_playing_next_round === null
        ? "Unknown"
        : `${entry.chance_of_playing_next_round}%`);
      appendCell(row, entry.news || "No FPL news provided");
      body.append(row);
    }
    if (!report.players.length) appendEmptyRow(body, "No injury or availability news is currently flagged by FPL.", 5);
    const pageLabel = document.getElementById("league-injuries-page-label");
    if (pageLabel) pageLabel.textContent = `Page ${leagueInjuryPage} of ${Math.max(1, Math.ceil(report.players.filter(entry => Boolean(entry.team)).length / 20))}`;
    const previous = document.getElementById("league-injuries-prev");
    const next = document.getElementById("league-injuries-next");
    if (previous instanceof HTMLButtonElement) previous.disabled = leagueInjuryPage <= 1;
    if (next instanceof HTMLButtonElement) next.disabled = leagueInjuryPage >= Math.ceil(report.players.filter(entry => Boolean(entry.team)).length / 20);
  };

  const loadTransferLab = async () => {
    const squad = currentTeam?.latest_snapshot?.squad ?? [];
    if (!squad.length) {
      setPageNotice("No saved squad is available for this team.", "error");
      return;
    }
    if (!transferLabSquad) {
      transferLabSquad = squad.map(slot => ({ ...slot, player: slot.player ? { ...slot.player } : null }));
      transferLabBank = currentTeam?.live?.bank_m ?? currentTeam?.latest_snapshot?.bank_m ?? 0;
      const plan = await getGameweekPlan();
      const playerIds = new Set(transferLabSquad.flatMap(slot => slot.player ? [slot.player.fpl_player_id] : []));
      const recommendedStarting = plan.starting_xi
        .map(entry => entry.player.id)
        .filter(id => playerIds.has(id));
      const recommendedBench = plan.bench
        .map(entry => entry.player.id)
        .filter(id => playerIds.has(id) && !recommendedStarting.includes(id));
      const savedStarting = transferLabSquad
        .filter(slot => slot.player && slot.position_in_squad <= 11)
        .map(slot => slot.player!.fpl_player_id);
      const savedBench = transferLabSquad
        .filter(slot => slot.player && slot.position_in_squad > 11)
        .map(slot => slot.player!.fpl_player_id);
      transferLabStartingIds = recommendedStarting.length === 11 ? recommendedStarting : savedStarting;
      transferLabBenchIds = [
        ...recommendedBench.filter(id => !transferLabStartingIds.includes(id)),
        ...savedBench.filter(id => !transferLabStartingIds.includes(id) && !recommendedBench.includes(id))
      ].slice(0, 4);
      lineupCaptainId = playerIds.has(plan.captain.player.player.id)
        ? plan.captain.player.player.id
        : transferLabSquad.find(slot => slot.is_captain)?.player?.fpl_player_id ?? null;
      lineupViceCaptainId = plan.captain.vice_captain && playerIds.has(plan.captain.vice_captain.player.id)
        ? plan.captain.vice_captain.player.id
        : transferLabSquad.find(slot => slot.is_vice_captain)?.player?.fpl_player_id ?? null;
      selectedLineupPlayerId = transferLabStartingIds[0] ?? null;
      const bankInput = document.getElementById("transfer-lab-bank");
      if (bankInput instanceof HTMLInputElement) bankInput.value = transferLabBank.toFixed(1);
    }
    if (selectedLineupPlayerId !== null) selectLineupPlayer(selectedLineupPlayerId);
    else {
      renderTransferPitch();
      updateLineupActions();
    }
    setPageNotice("");
  };

  const renderTransferPitch = () => {
    const pitch = document.getElementById("transfer-pitch");
    if (!(pitch instanceof HTMLDivElement) || !transferLabSquad) return;
    pitch.replaceChildren();
    const groups: Array<[number, string, number[]]> = [
      [4, "Forwards", transferLabStartingIds],
      [3, "Midfielders", transferLabStartingIds],
      [2, "Defenders", transferLabStartingIds],
      [1, "Goalkeeper", transferLabStartingIds]
    ];
    for (const [position, label, ids] of groups) {
      const row = document.createElement("div");
      row.className = "pitch-row";
      const heading = document.createElement("span");
      heading.className = "pitch-row-label";
      heading.textContent = label;
      row.append(heading);
      for (const id of ids) {
        const slot = transferLabSquad.find(item => item.player?.fpl_player_id === id);
        if (slot?.player?.element_type === position) row.append(createLineupPlayerButton(slot));
      }
      pitch.append(row);
    }
    const bench = document.createElement("div");
    bench.className = "pitch-row pitch-bench-row";
    const benchLabel = document.createElement("span");
    benchLabel.className = "pitch-row-label";
    benchLabel.textContent = "Substitutes";
    bench.append(benchLabel);
    for (const id of transferLabBenchIds) {
      const slot = transferLabSquad.find(item => item.player?.fpl_player_id === id);
      if (slot) bench.append(createLineupPlayerButton(slot));
    }
    pitch.append(bench);
  };

  const createLineupPlayerButton = (slot: TransferLabSlot) => {
    const player = slot.player;
    const card = document.createElement("button");
    card.type = "button";
    card.className = `pitch-player${selectedLineupPlayerId === player?.fpl_player_id ? " pitch-player-selected" : ""}${substitutionOutgoingId === player?.fpl_player_id ? " pitch-player-substitution-source" : ""}`;
    if (!player) return card;
    card.dataset.playerId = String(player.fpl_player_id);
    const shirt = document.createElement("span");
    shirt.className = "pitch-shirt";
    const kitColors = ["#e5212b", "#f7f7f7", "#1746a2", "#f5cf24", "#582c83", "#1f8d5c", "#f47621", "#292f36"];
    const team = player.team?.short_name ?? player.team?.name ?? "FPL";
    const teamHash = [...team].reduce((hash, character) => hash + character.charCodeAt(0), 0);
    shirt.style.background = `repeating-linear-gradient(90deg, ${kitColors[teamHash % kitColors.length]} 0 8px, ${kitColors[(teamHash + 3) % kitColors.length]} 8px 15px)`;
    shirt.textContent = player.element_type === 1 ? "GK" : positionLabel(player.element_type);
    const name = document.createElement("strong");
    name.textContent = player.web_name;
    const role = player.fpl_player_id === lineupCaptainId ? "C"
      : player.fpl_player_id === lineupViceCaptainId ? "VC"
      : substitutionOutgoingId === player.fpl_player_id ? "Out"
      : "";
    const meta = document.createElement("small");
    meta.textContent = `${role ? `${role} · ` : ""}${team} · £${player.price_m.toFixed(1)}m`;
    card.setAttribute("aria-label", `${player.web_name}, ${positionLabel(player.element_type)}, ${team}${role ? `, ${role}` : ""}`);
    card.append(shirt, name, meta);
    return card;
  };

  const updateLineupActions = () => {
    const selected = transferLabSquad?.find(slot => slot.player?.fpl_player_id === selectedLineupPlayerId)?.player;
    const isStarter = selectedLineupPlayerId !== null && transferLabStartingIds.includes(selectedLineupPlayerId);
    const captainButton = document.getElementById("lineup-captain");
    const viceButton = document.getElementById("lineup-vice-captain");
    const substituteButton = document.getElementById("lineup-substitute");
    const transferButton = document.getElementById("lineup-transfer");
    if (captainButton instanceof HTMLButtonElement) {
      captainButton.disabled = !isStarter;
      captainButton.textContent = selectedLineupPlayerId === lineupCaptainId ? "Captain" : "Make captain";
    }
    if (viceButton instanceof HTMLButtonElement) {
      viceButton.disabled = !isStarter || selectedLineupPlayerId === lineupCaptainId;
      viceButton.textContent = selectedLineupPlayerId === lineupViceCaptainId ? "Vice-captain" : "Make vice-captain";
    }
    if (substituteButton instanceof HTMLButtonElement) {
      substituteButton.disabled = !selected;
      substituteButton.textContent = substitutionOutgoingId === null ? "Substitute" : "Cancel substitution";
    }
    if (transferButton instanceof HTMLButtonElement) transferButton.disabled = !selected;
  };

  const selectLineupPlayer = (playerId: number) => {
    const slot = transferLabSquad?.find(item => item.player?.fpl_player_id === playerId);
    if (!slot?.player) return;
    selectedLineupPlayerId = playerId;
    setText("transfer-lab-selected", slot.player.web_name);
    setText("transfer-lab-selected-meta", `${positionLabel(slot.player.element_type)} · ${slot.player.team?.short_name ?? "—"} · £${slot.player.price_m.toFixed(1)}m`);
    renderTransferPitch();
    updateLineupActions();
  };

  const handleTransferPitchClick = (playerId: number) => {
    if (substitutionOutgoingId !== null && transferLabBenchIds.includes(playerId)) {
      const outgoing = transferLabSquad?.find(slot => slot.player?.fpl_player_id === substitutionOutgoingId)?.player;
      const incoming = transferLabSquad?.find(slot => slot.player?.fpl_player_id === playerId)?.player;
      if (!outgoing || !incoming || outgoing.element_type !== incoming.element_type) {
        setText("transfer-lab-result", "Choose a substitute in the same position to keep the formation valid.");
        return;
      }
      transferLabStartingIds = transferLabStartingIds.map(id => id === substitutionOutgoingId ? playerId : id);
      transferLabBenchIds = transferLabBenchIds.map(id => id === playerId ? substitutionOutgoingId! : id);
      if (lineupCaptainId === substitutionOutgoingId) lineupCaptainId = playerId;
      if (lineupViceCaptainId === substitutionOutgoingId) lineupViceCaptainId = playerId;
      substitutionOutgoingId = null;
      selectLineupPlayer(playerId);
      setText("transfer-lab-result", `${incoming.web_name} replaces ${outgoing.web_name} in the starting XI.`);
      return;
    }
    selectLineupPlayer(playerId);
  };

  const setLineupRole = (role: "captain" | "vice") => {
    if (selectedLineupPlayerId === null || !transferLabStartingIds.includes(selectedLineupPlayerId)) return;
    if (role === "vice" && selectedLineupPlayerId === lineupCaptainId) return;
    if (role === "captain") {
      if (lineupViceCaptainId === selectedLineupPlayerId) lineupViceCaptainId = lineupCaptainId;
      lineupCaptainId = selectedLineupPlayerId;
    } else {
      if (lineupCaptainId === selectedLineupPlayerId) lineupCaptainId = lineupViceCaptainId;
      lineupViceCaptainId = selectedLineupPlayerId;
    }
    renderTransferPitch();
    updateLineupActions();
  };

  const startLineupSubstitution = () => {
    if (substitutionOutgoingId !== null) {
      substitutionOutgoingId = null;
      renderTransferPitch();
      updateLineupActions();
      return;
    }
    if (selectedLineupPlayerId === null || !transferLabStartingIds.includes(selectedLineupPlayerId)) {
      setText("transfer-lab-result", "Select a starting player before choosing a substitute.");
      return;
    }
    substitutionOutgoingId = selectedLineupPlayerId;
    setText("transfer-lab-result", "Choose a same-position player from the substitutes row.");
    renderTransferPitch();
    updateLineupActions();
  };

  const beginTransferSelection = async () => {
    const outgoing = transferLabSquad?.find(slot => slot.player?.fpl_player_id === selectedLineupPlayerId)?.player;
    const incoming = document.getElementById("transfer-lab-in");
    if (!(incoming instanceof HTMLSelectElement)) return;
    if (!outgoing) return;
    selectedTransferOutId = outgoing.fpl_player_id;
    const form = document.getElementById("transfer-lab-form");
    if (form instanceof HTMLFormElement) form.hidden = false;
    incoming.disabled = false;
    incoming.disabled = true;
    incoming.replaceChildren(new Option("Loading players…", ""));
    setText("transfer-lab-result", "Loading same-position players…");
    try {
      const position = ["", "goalkeeper", "defender", "midfielder", "forward"][outgoing.element_type];
      const directory = playerDirectorySchema.safeParse(await callMcpTool("list_players", {
        position,
        availability_filter: "all",
        sort_by: "points",
        page: 1,
        page_size: 100
      }));
      if (!directory.success) throw new Error("The replacement player list returned an unexpected response.");
      transferLabCandidates = directory.data.players;
    } catch (error) {
      setText("transfer-lab-result", error instanceof Error ? error.message : "Unable to load replacement players.");
      return;
    }
    incoming.disabled = false;
    incoming.replaceChildren(new Option("Choose a same-position player", ""));
    const currentIds = new Set((transferLabSquad ?? []).map(slot => slot.player?.fpl_player_id));
    for (const player of transferLabCandidates.filter(candidate => !currentIds.has(candidate.id))) {
      incoming.append(new Option(`${player.name} · ${player.team} · £${player.price_m.toFixed(1)}m`, String(player.id)));
    }
    setText("transfer-lab-result", `Choose a replacement for ${outgoing.web_name}.`);
  };

  const testTransfer = async () => {
    const incoming = document.getElementById("transfer-lab-in");
    const result = document.getElementById("transfer-lab-result");
    if (!(incoming instanceof HTMLSelectElement) || !(result instanceof HTMLDivElement)) return;
    if (!selectedTransferOutId || !incoming.value) {
      result.textContent = "Click a squad player on the pitch, then choose a replacement.";
      return;
    }
    result.textContent = "Testing the transfer…";
    try {
      const outgoingSlot = transferLabSquad?.find(slot => slot.player?.fpl_player_id === selectedTransferOutId);
      const incomingPlayer = transferLabCandidates.find(player => player.id === Number(incoming.value));
      if (!outgoingSlot?.player || !incomingPlayer) throw new Error("Select a valid player from your simulated squad.");
      const bankBeforeTransfer = transferLabBank;
      const sellingPrice = Number(outgoingSlot.selling_price_tenths ?? Math.round(outgoingSlot.player.price_m * 10)) / 10;
      const newBank = Math.round((transferLabBank + sellingPrice - incomingPlayer.price_m) * 10) / 10;
      if (newBank < -0.001) throw new Error(`This move is £${Math.abs(newBank).toFixed(1)}m over your simulated bank.`);
      const clubCounts = new Map<string, number>();
      for (const slot of transferLabSquad ?? []) {
        if (slot.player && slot.player.fpl_player_id !== selectedTransferOutId) {
          const club = slot.player.team?.short_name ?? slot.player.team?.name ?? "";
          clubCounts.set(club, (clubCounts.get(club) ?? 0) + 1);
        }
      }
      if ((clubCounts.get(incomingPlayer.team) ?? 0) >= 3) throw new Error("FPL allows a maximum of three players from one club.");
      const positionId = incomingPlayer.position === "Goalkeeper" ? 1 : incomingPlayer.position === "Defender" ? 2 : incomingPlayer.position === "Midfielder" ? 3 : 4;
      if (outgoingSlot.player.element_type !== positionId) throw new Error("A transfer must replace a player in the same position.");
      const outgoingId = selectedTransferOutId;
      const simulatedPlayer = {
        ...outgoingSlot.player,
        web_name: incomingPlayer.name,
        fpl_player_id: incomingPlayer.id,
        element_type: positionId,
        price_m: incomingPlayer.price_m,
        status: incomingPlayer.status,
        chance_of_playing_next_round: incomingPlayer.chance_of_playing_next_round,
        team: { name: incomingPlayer.team, short_name: incomingPlayer.team }
      };
      transferLabSquad = (transferLabSquad ?? []).map(slot => slot.player?.fpl_player_id === selectedTransferOutId
        ? { ...slot, player: simulatedPlayer, selling_price_tenths: Math.round(incomingPlayer.price_m * 10) }
        : slot);
      transferLabStartingIds = transferLabStartingIds.map(id => id === outgoingId ? incomingPlayer.id : id);
      transferLabBenchIds = transferLabBenchIds.map(id => id === outgoingId ? incomingPlayer.id : id);
      if (lineupCaptainId === outgoingId) lineupCaptainId = incomingPlayer.id;
      if (lineupViceCaptainId === outgoingId) lineupViceCaptainId = incomingPlayer.id;
      transferLabBank = newBank;
      transferLabTransfers += 1;
      selectedLineupPlayerId = incomingPlayer.id;
      selectedTransferOutId = incomingPlayer.id;
      renderTransferPitch();
      updateLineupActions();
      const bankInput = document.getElementById("transfer-lab-bank");
      if (bankInput instanceof HTMLInputElement) bankInput.value = transferLabBank.toFixed(1);
      const data = z.object({
        outgoing: playerCardSchema,
        incoming: playerCardSchema,
        illustrative_points_delta_over_horizon: z.number(),
        availability_adjusted_delta_per_gameweek: z.number(),
        price_delta_m: z.number(),
        affordable_at_current_prices: z.boolean().nullable(),
        horizon_gameweeks: z.number().int(),
        caveat: z.string()
      }).passthrough().safeParse(await callMcpTool("analyse_transfer", {
        transfer_out_id: outgoingId,
        transfer_in_id: Number(incoming.value),
        bank_m: bankBeforeTransfer
      }));
      if (!data.success) throw new Error("The transfer analysis returned an unexpected response.");
      const analysis = data.data;
      result.replaceChildren();
      const heading = document.createElement("h3");
      heading.textContent = `${outgoingSlot.player.web_name} → ${incomingPlayer.name}`;
      const summary = document.createElement("p");
      summary.textContent = `${analysis.illustrative_points_delta_over_horizon >= 0 ? "Estimated gain" : "Estimated loss"}: ${analysis.illustrative_points_delta_over_horizon.toFixed(1)} points over ${analysis.horizon_gameweeks} gameweeks · price change ${analysis.price_delta_m >= 0 ? "+" : ""}£${analysis.price_delta_m.toFixed(1)}m.`;
      const budget = document.createElement("p");
      budget.textContent = analysis.affordable_at_current_prices === null ? "Budget check unavailable without a bank value." : analysis.affordable_at_current_prices ? "Affordable at the supplied bank value." : "Not affordable at the supplied bank value.";
      const caveat = document.createElement("p");
      caveat.className = "muted";
      caveat.textContent = analysis.caveat;
      const link = document.createElement("a");
      link.className = "button button-primary";
      link.href = "https://fantasy.premierleague.com/transfers";
      link.target = "_blank";
      link.rel = "noreferrer";
      link.textContent = "Open FPL transfers ↗";
      const state = document.createElement("p");
      state.textContent = `Simulated bank: £${transferLabBank.toFixed(1)}m · ${transferLabTransfers} transfer${transferLabTransfers === 1 ? "" : "s"} staged.`;
      result.append(heading, summary, budget, state, caveat, link);
    } catch (error) {
      result.textContent = error instanceof Error ? error.message : "Unable to test this transfer.";
    }
  };

  const exportTransferPlan = () => {
    const squad = transferLabSquad;
    if (!squad) return;
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 920;
    const context = canvas.getContext("2d");
    if (!context) {
      setText("transfer-lab-result", "Your browser could not create the lineup image.");
      return;
    }
    context.fillStyle = "#081522";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#d4f36a";
    context.font = "800 34px system-ui";
    context.fillText("FPL CORTEX · LINEUP", 48, 58);
    context.fillStyle = "#eef4f8";
    context.font = "600 20px system-ui";
    context.fillText(`Bank £${transferLabBank.toFixed(1)}m · ${transferLabTransfers} staged transfer${transferLabTransfers === 1 ? "" : "s"}`, 48, 94);
    const pitchX = 48;
    const pitchY = 124;
    const pitchWidth = 1104;
    const pitchHeight = 650;
    context.fillStyle = "#1b633e";
    context.fillRect(pitchX, pitchY, pitchWidth, pitchHeight);
    context.strokeStyle = "rgba(255,255,255,.35)";
    context.lineWidth = 2;
    context.strokeRect(pitchX + 12, pitchY + 12, pitchWidth - 24, pitchHeight - 24);
    context.beginPath();
    context.moveTo(pitchX + 12, pitchY + pitchHeight / 2);
    context.lineTo(pitchX + pitchWidth - 12, pitchY + pitchHeight / 2);
    context.stroke();
    const findPlayer = (id: number) => squad.find(slot => slot.player?.fpl_player_id === id)?.player;
    const rows: Array<[string, number[]]> = [
      ["Forwards", transferLabStartingIds.filter(id => findPlayer(id)?.element_type === 4)],
      ["Midfielders", transferLabStartingIds.filter(id => findPlayer(id)?.element_type === 3)],
      ["Defenders", transferLabStartingIds.filter(id => findPlayer(id)?.element_type === 2)],
      ["Goalkeeper", transferLabStartingIds.filter(id => findPlayer(id)?.element_type === 1)]
    ];
    const drawPlayer = (id: number, x: number, y: number) => {
      const player = findPlayer(id);
      if (!player || !context) return;
      const team = player.team?.short_name ?? player.team?.name ?? "FPL";
      const colors = ["#e5212b", "#f7f7f7", "#1746a2", "#f5cf24", "#582c83", "#1f8d5c", "#f47621", "#292f36"];
      const hash = [...team].reduce((sum, character) => sum + character.charCodeAt(0), 0);
      context.fillStyle = colors[hash % colors.length];
      context.fillRect(x - 19, y - 22, 38, 38);
      context.fillStyle = "#fff";
      context.font = "700 11px system-ui";
      context.textAlign = "center";
      context.fillText(player.web_name.slice(0, 16), x, y + 32);
      const role = id === lineupCaptainId ? "C" : id === lineupViceCaptainId ? "VC" : "";
      if (role) context.fillText(role, x, y - 28);
      context.textAlign = "start";
    };
    rows.forEach(([label, ids], index) => {
      const y = pitchY + 82 + index * 165;
      context.fillStyle = "rgba(255,255,255,.75)";
      context.font = "700 13px system-ui";
      context.fillText(label.toUpperCase(), pitchX + 24, y - 38);
      const gap = pitchWidth / (ids.length + 1);
      ids.forEach((id, playerIndex) => drawPlayer(id, pitchX + gap * (playerIndex + 1), y));
    });
    context.fillStyle = "#eef4f8";
    context.font = "700 18px system-ui";
    context.fillText("SUBSTITUTES", 48, 812);
    context.font = "500 15px system-ui";
    context.fillText(transferLabBenchIds.map(id => findPlayer(id)?.web_name ?? "").filter(Boolean).join("   ·   "), 48, 842);
    const link = document.createElement("a");
    link.download = "fpl-cortex-lineup.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  const renderSetPieceWatch = (plan: GameweekPlan) => {
    const body = document.getElementById("set-pieces-body");
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    for (const entry of plan.set_piece_takers) {
      const row = document.createElement("tr");
      appendCell(row, entry.player.name);
      appendCell(row, entry.player.team);
      appendCell(row, orderLabel(entry.penalties_order));
      appendCell(row, orderLabel(entry.corners_and_indirect_freekicks_order));
      appendCell(row, orderLabel(entry.direct_freekicks_order));
      body.append(row);
    }
    if (!plan.set_piece_takers.length) appendEmptyRow(body, "No published set-piece orders for players in this squad.", 5);
  };

  const renderFullSetPieceReport = (report: z.infer<typeof setPieceReportSchema>) => {
    latestSetPieceReport = report;
    const body = document.getElementById("set-pieces-body");
    if (!(body instanceof HTMLTableSectionElement)) return;
    body.replaceChildren();
    const recommendationScore = (entry: z.infer<typeof setPieceReportSchema>["players"][number]) =>
      (entry.penalties_order === null ? 0 : 6 / Math.max(1, entry.penalties_order)) +
      (entry.corners_and_indirect_freekicks_order === null ? 0 : 3 / Math.max(1, entry.corners_and_indirect_freekicks_order)) +
      (entry.direct_freekicks_order === null ? 0 : 2 / Math.max(1, entry.direct_freekicks_order));
    const fieldValue = (entry: z.infer<typeof setPieceReportSchema>["players"][number]) => {
      if (setPieceSortField === "recommendation") return recommendationScore(entry);
      if (setPieceSortField === "player") return entry.name;
      if (setPieceSortField === "club") return entry.team ?? "";
      if (setPieceSortField === "penalties") return entry.penalties_order ?? 99;
      if (setPieceSortField === "corners") return entry.corners_and_indirect_freekicks_order ?? 99;
      return entry.direct_freekicks_order ?? 99;
    };
    const sortedEntries = report.players.filter(entry => Boolean(entry.team)).sort((left, right) => {
      const a = fieldValue(left);
      const b = fieldValue(right);
      const result = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b));
      if (result !== 0) return setPieceSortDirection === "asc" ? result : -result;
      const leftOrders = [left.penalties_order ?? 99, left.corners_and_indirect_freekicks_order ?? 99, left.direct_freekicks_order ?? 99];
      const rightOrders = [right.penalties_order ?? 99, right.corners_and_indirect_freekicks_order ?? 99, right.direct_freekicks_order ?? 99];
      for (let index = 0; index < leftOrders.length; index += 1) {
        if (leftOrders[index] !== rightOrders[index]) return leftOrders[index] - rightOrders[index];
      }
      return left.name.localeCompare(right.name);
    });
    const entries = sortedEntries.slice((setPiecePage - 1) * 20, setPiecePage * 20);
    for (const entry of entries) {
      const row = document.createElement("tr");
      appendPlayerCell(row, entry.name, entry.player_id);
      appendCell(row, entry.team ?? "—");
      appendCell(row, orderLabel(entry.penalties_order));
      appendCell(row, orderLabel(entry.corners_and_indirect_freekicks_order));
      appendCell(row, orderLabel(entry.direct_freekicks_order));
      body.append(row);
    }
    if (!report.players.length) appendEmptyRow(body, "The FPL feed has no set-piece order data available.", 5);
    const pageLabel = document.getElementById("set-pieces-page-label");
    if (pageLabel) pageLabel.textContent = `Page ${setPiecePage} of ${Math.max(1, Math.ceil(sortedEntries.length / 20))}`;
    const previous = document.getElementById("set-pieces-prev");
    const next = document.getElementById("set-pieces-next");
    if (previous instanceof HTMLButtonElement) previous.disabled = setPiecePage <= 1;
    if (next instanceof HTMLButtonElement) next.disabled = setPiecePage >= Math.ceil(sortedEntries.length / 20);
    updateSortHeadingIndicators("[data-set-piece-sort]", "data-set-piece-sort", setPieceSortField, setPieceSortDirection, setPieceSortTouched);
  };

  const renderEvidenceCoverage = (plan: GameweekPlan) => {
    const container = document.getElementById("evidence-coverage");
    if (!container) return;
    container.replaceChildren();
    const groups: Array<[string, Array<{ tool: string; reason: string }>]> = [
      ["applied", plan.evidence_coverage.applied],
      ["not applicable", plan.evidence_coverage.not_applicable],
      ["unavailable", plan.evidence_coverage.unavailable]
    ];
    for (const [state, entries] of groups) {
      const group = document.createElement("section");
      const title = document.createElement("h4");
      title.textContent = state;
      group.append(title);
      const list = document.createElement("ul");
      for (const entry of entries) {
        const item = document.createElement("li");
        const tool = document.createElement("strong");
        tool.textContent = entry.tool;
        const reason = document.createElement("span");
        reason.textContent = entry.reason;
        item.append(tool, reason);
        list.append(item);
      }
      group.append(list);
      container.append(group);
    }
  };

  const searchPlayersForForm = async () => {
    if (selectedManagerId === null) return;
    const query = document.getElementById("form-player-search");
    const results = document.getElementById("form-player-results");
    if (!(query instanceof HTMLInputElement) || !results) return;
    results.textContent = "Searching players…";
    try {
      const parsed = playerDirectorySchema.safeParse(await callMcpTool("list_players", {
        query: query.value.trim(),
        page: 1,
        page_size: 10,
        sort_by: "points"
      }));
      if (!parsed.success) throw new Error("The player search returned an unexpected response.");
      results.replaceChildren();
      if (!parsed.data.players.length) {
        results.textContent = "No players found. Try a different name or club.";
        return;
      }
      for (const player of parsed.data.players) {
        const button = document.createElement("button");
        button.className = "form-player-option";
        button.type = "button";
        button.textContent = `${player.name} · ${player.team} · ${player.position}`;
        button.addEventListener("click", () => void loadPlayerForm(player.player_id));
        results.append(button);
      }
    } catch (error) {
      results.textContent = error instanceof Error ? error.message : "Player search failed.";
    }
  };

  const loadPlayerForm = async (playerId: number) => {
    if (selectedManagerId === null) return;
    setPageNotice("Loading recent player history…");
    try {
      const parsed = playerFormSchema.safeParse(await callMcpTool("get_player_form", {
        player_id: playerId,
        gameweeks: 8
      }));
      if (!parsed.success) throw new Error("The player form tool returned an unexpected response.");
      const result = parsed.data;
      const card = document.getElementById("player-form-card");
      const body = document.getElementById("form-history-body");
      if (!card || !(body instanceof HTMLTableSectionElement)) return;
      card.hidden = false;
      setText("form-player-title", `${result.player.name} · ${result.player.team}`);
      body.replaceChildren();
      for (const match of result.recent_history) {
        const row = document.createElement("tr");
        appendCell(row, `GW ${match.round}`);
        appendCell(row, match.opponent);
        appendCell(row, match.was_home ? "Home" : "Away");
        appendCell(row, String(match.minutes));
        appendCell(row, String(match.total_points));
        appendCell(row, String(match.goals_scored));
        appendCell(row, String(match.assists));
        appendCell(row, String(match.bonus));
        body.append(row);
      }
      if (!result.recent_history.length) appendEmptyRow(body, "No completed match history is available.", 8);
      setPageNotice("Recent FPL match history loaded.", "success");
    } catch (error) {
      setPageNotice(error instanceof Error ? error.message : "Unable to load player form.", "error");
    }
  };

  const appendEmptyRow = (body: HTMLTableSectionElement, message: string, columns: number) => {
    const row = document.createElement("tr");
    appendCell(row, message, columns);
    body.append(row);
  };

  const orderLabel = (order: number | null) => order === null ? "—" : `${order}${order === 1 ? "st" : order === 2 ? "nd" : order === 3 ? "rd" : "th"}`;

  let gameweekTickerInterval: number | null = null;
  let gameweekTickerLastFetch = 0;
  let gameweekTickerEvents: z.infer<typeof gameweekEventsSchema>["events"] = [];
  const updateGameweekTicker = async (fallbackGameweek:number|null) => {
    const pill=document.getElementById("topbar-gameweek");
    if(!pill)return;
    const now=Date.now();
    try {
      if(!gameweekTickerEvents.length || now-gameweekTickerLastFetch>60_000){
        const response=await fetch("/api/gameweek-info",{cache:"no-store"});
        const parsed=gameweekEventsSchema.parse(await readJson(response));
        gameweekTickerEvents=parsed.events; gameweekTickerLastFetch=now;
      }
      const active=gameweekTickerEvents.find(event=>event.is_current);
      const next=gameweekTickerEvents.find(event=>event.is_next)
        ?? gameweekTickerEvents
          .filter(event=>event.deadline_time)
          .sort((a,b)=>new Date(a.deadline_time!).getTime()-new Date(b.deadline_time!).getTime())
          .find(event=>new Date(event.deadline_time!).getTime()>now);
      const deadline=next?.deadline_time ? new Date(next.deadline_time).getTime() : NaN;
      const nextGw=next?.id ?? null;
      // Show only the active gameweek normally. Switch to the upcoming gameweek
      // only during the final hour before its deadline.
      const remaining=deadline-now;
      const countdown=Number.isFinite(deadline)&&nextGw!==null&&remaining>0&&remaining<=60*60_000;
      const displayGw=countdown?nextGw:(Number.isFinite(deadline)&&nextGw!==null&&remaining<=0?nextGw:(active?.id??fallbackGameweek));
      const mode=String(countdown);
      if(pill.dataset.gameweek!==String(displayGw)||pill.dataset.countdown!==mode){
        pill.replaceChildren();
        const dot=document.createElement("span");dot.className="live-dot";dot.setAttribute("aria-hidden","true");pill.append(dot);
        const label=document.createElement("span");label.textContent=displayGw===null||displayGw===undefined?"GAMEWEEK —":"GAMEWEEK "+displayGw;pill.append(label);
        if(countdown){
          const timer=document.createElement("span");timer.className="topbar-gw-countdown";
          for(const [id,suffix] of [["topbar-gw-hours","h"],["topbar-gw-minutes","m"],["topbar-gw-seconds","s"]] as const){
            const unit=document.createElement("span");unit.className="topbar-gw-unit";
            const value=document.createElement("strong");value.id=id;value.textContent="00";
            unit.append(value,document.createTextNode(suffix));timer.append(unit);
          }
          pill.append(timer);
        }
        pill.dataset.gameweek=String(displayGw);pill.dataset.countdown=mode;
      }
      if(countdown){
        const seconds=Math.max(0,Math.ceil((deadline-now)/1000));
        const updateCountdownOdometer=(id:string,value:number)=>{
          const element=document.getElementById(id);
          if(!element)return;
          const next=String(value).padStart(2,"0");
          const current=element.dataset.countdownDigits;
          const makeWheel=(digit:string)=>{
            const wheel=document.createElement("span");
            wheel.className="planner-odometer-wheel";
            wheel.setAttribute("aria-hidden","true");
            const track=document.createElement("span");
            track.className="planner-odometer-track";
            for(let cycle=0;cycle<10;cycle+=1){
              for(let number=9;number>=0;number-=1){
                const cell=document.createElement("span");
                cell.textContent=String(number);
                track.append(cell);
              }
            }
            const position=20+(9-Number(digit));
            track.style.transform="translate3d(0,-"+position+"em,0)";
            wheel.dataset.position=String(position);
            wheel.dataset.digit=digit;
            wheel.append(track);
            return wheel;
          };
          const wheels=Array.from(element.querySelectorAll<HTMLElement>(".planner-odometer-wheel"));
          if(!current||current.length!==next.length||wheels.length!==next.length){
            element.replaceChildren(...Array.from(next,digit=>makeWheel(digit)));
            element.dataset.countdownDigits=next;
            element.setAttribute("aria-label",next);
            return;
          }
          for(let index=0;index<next.length;index+=1){
            const wheel=wheels[index];
            const track=wheel.querySelector<HTMLElement>(".planner-odometer-track");
            const from=Number(wheel.dataset.digit);
            const to=Number(next[index]);
            if(!track||from===to)continue;
            const steps=(from-to+10)%10;
            let position=Number(wheel.dataset.position??"20")+steps;
            if(position>80){
              position=20+(9-to);
              track.style.transition="none";
              track.style.transform="translate3d(0,-"+position+"em,0)";
              void track.offsetHeight;
              track.style.transition="";
            }
            wheel.dataset.position=String(position);
            wheel.dataset.digit=String(to);
            track.style.transform="translate3d(0,-"+position+"em,0)";
          }
          element.dataset.countdownDigits=next;
          element.setAttribute("aria-label",next);
        };
        updateCountdownOdometer("topbar-gw-hours",Math.floor(seconds/3600));
        updateCountdownOdometer("topbar-gw-minutes",Math.floor((seconds%3600)/60));
        updateCountdownOdometer("topbar-gw-seconds",seconds%60);
      }
    } catch {
      pill.textContent=fallbackGameweek===null?"GW —":"GW "+fallbackGameweek;
    }
  };

  const renderTeam = (team: TeamData) => {
    currentTeam = team;
    const latest = team.latest_snapshot;
    const currentGameweek = team.current_gameweek ?? latest?.gameweek ?? team.recent_gameweeks[0]?.gameweek ?? null;
    const lastGameweek = team.recent_gameweeks.find(result => result.gameweek === currentGameweek) ?? team.recent_gameweeks[0];
    const previousGameweek = currentGameweek === null
      ? undefined
      : team.recent_gameweeks.find(result => result.gameweek === currentGameweek - 1);
    const displayName = team.manager.display_name || `FPL team ${team.manager.fpl_manager_id}`;
    void updateGameweekTicker(currentGameweek);
    setText("team-title", displayName);
    setText("sidebar-team-title", displayName);
    const topbarTeamName = document.getElementById("topbar-team-name");
    if (topbarTeamName) {
      topbarTeamName.textContent = displayName;
      topbarTeamName.setAttribute("title", displayName);
    }
    const livePoints = team.live?.points ?? lastGameweek?.points ?? null;
    const liveOverallPoints = team.live?.overall_points ?? null;
    const liveOverallRank = team.live?.overall_rank ?? lastGameweek?.overall_rank ?? null;
    setOdometer("stat-points", livePoints);
    setText("stat-gameweek", currentGameweek ? `GW ${currentGameweek} · in progress` : "Current FPL gameweek unavailable");
    setOdometer("stat-overall-points", liveOverallPoints);
    const rankElement = document.getElementById("stat-rank");
    const priorRank = previousGameweek?.overall_rank ?? null;
    const rankAlreadyInitialized = rankElement?.dataset.odometerValue !== undefined;
    if (!rankAlreadyInitialized && priorRank && liveOverallRank && priorRank !== liveOverallRank) {
      // Seed each wheel with the last completed rank, then roll to the live rank.
      setOdometer("stat-rank", priorRank);
      window.requestAnimationFrame(() => setOdometer("stat-rank", liveOverallRank));
    } else {
      setOdometer("stat-rank", liveOverallRank);
    }
    const rankTrend = document.getElementById("stat-rank-trend");
    if (rankTrend) {
      rankTrend.className = "rank-trend";
      rankTrend.hidden = false;
      rankTrend.replaceChildren();
      rankTrend.removeAttribute("aria-label");
      rankTrend.removeAttribute("title");
      const drawArrow = (direction: "up" | "down" | "level", label: string) => {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("width", "17");
        svg.setAttribute("height", "17");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "2.4");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", direction === "up"
          ? "M12 19V5M5 12l7-7 7 7"
          : direction === "down"
            ? "M12 5v14M19 12l-7 7-7-7"
            : "M5 12h14M12 5l7 7-7 7");
        svg.append(path);
        rankTrend.append(svg);
        rankTrend.setAttribute("role", "img");
        rankTrend.setAttribute("aria-label", label);
        rankTrend.title = label;
      };
      if (liveOverallRank && previousGameweek?.overall_rank) {
        const change = previousGameweek.overall_rank - liveOverallRank;
        if (change > 0) {
          drawArrow("up", "Overall rank improved versus the previous completed gameweek");
          rankTrend.classList.add("rank-trend-positive");
        } else if (change < 0) {
          drawArrow("down", "Overall rank worsened versus the previous completed gameweek");
          rankTrend.classList.add("rank-trend-negative");
        } else {
          drawArrow("level", "Overall rank is unchanged from the previous completed gameweek");
          rankTrend.classList.add("rank-trend-level");
        }
      } else {
        drawArrow("level", "Overall rank comparison is pending");
        rankTrend.classList.add("rank-trend-level");
      }
    }
    setText("stat-value", latest?.team_value_m === null || latest?.team_value_m === undefined ? "—" : `£${latest.team_value_m.toFixed(1)}m`);
    setText("stat-bank", latest?.bank_m === null || latest?.bank_m === undefined ? "Bank —" : `Bank £${latest.bank_m.toFixed(1)}m`);
    setText("snapshot-time", latest ? `GW ${latest.gameweek} · ${formatDate(latest.captured_at)}` : "No snapshot");
    setText("last-sync", team.last_synced_at ? `Last synced ${formatDate(team.last_synced_at)}` : "Sync time unavailable");
    renderDataConfidence(team);

    const squadBody = document.getElementById("squad-body");
    if (!(squadBody instanceof HTMLTableSectionElement)) throw new Error("The squad table is missing.");
    squadBody.replaceChildren();
    for (const slot of latest?.squad ?? []) {
      const row = document.createElement("tr");
      const player = slot.player;
      appendCell(row, player?.web_name ?? "Unavailable");
      appendCell(row, player?.team?.short_name ?? "—");
      appendCell(row, positionLabel(player?.element_type));
      appendCell(row, player ? `£${player.price_m.toFixed(1)}m` : "—");
      appendCell(row, slot.is_captain ? "Captain" : slot.is_vice_captain ? "Vice" : `×${slot.multiplier}`);
      squadBody.append(row);
    }
    if (!latest?.squad.length) {
      const row = document.createElement("tr");
      appendCell(row, "No squad snapshot is available yet.", 5);
      squadBody.append(row);
    }

    const gameweekBody = document.getElementById("gameweek-body");
    if (!(gameweekBody instanceof HTMLTableSectionElement)) throw new Error("The gameweek table is missing.");
    gameweekBody.replaceChildren();
    const liveGameweek = team.live?.gameweek;
    const formResults = team.recent_gameweeks.map(result => liveGameweek === result.gameweek
      ? {
        ...result,
        points: team.live?.points ?? result.points,
        overall_rank: team.live?.overall_rank ?? result.overall_rank,
        gameweek_rank: team.live?.gameweek_rank ?? result.gameweek_rank
      }
      : result);
    if (liveGameweek !== null && liveGameweek !== undefined && !formResults.some(result => result.gameweek === liveGameweek)) {
      formResults.unshift({
        gameweek: liveGameweek,
        points: team.live?.points ?? 0,
        overall_rank: team.live?.overall_rank ?? null,
        gameweek_rank: team.live?.gameweek_rank ?? null,
        transfers_made: 0,
        transfer_cost: 0
      });
    }
    for (const result of formResults) {
      const row = document.createElement("tr");
      appendCell(row, `GW ${result.gameweek}`);
      appendCell(row, String(result.points));
      appendCell(row, `${result.transfers_made ?? 0} · −${result.transfer_cost ?? 0}`);
      appendCell(row, result.overall_rank ? result.overall_rank.toLocaleString() : "—");
      gameweekBody.append(row);
    }
    if (!team.recent_gameweeks.length) {
      const row = document.createElement("tr");
      appendCell(row, "No gameweek history yet.", 4);
      gameweekBody.append(row);
    }
  };

  const appendCell = (row: HTMLTableRowElement, text: string, colSpan = 1) => {
    const cell = document.createElement("td");
    cell.textContent = text;
    if (colSpan > 1) cell.colSpan = colSpan;
    row.append(cell);
  };

  const appendPlayerCell = (row: HTMLTableRowElement, name: string, playerId?: number) => {
    if (!playerId) { appendCell(row, name); return; }
    const cell = document.createElement("td");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "table-link";
    button.dataset.playerId = String(playerId);
    button.textContent = name;
    button.addEventListener("click", () => void loadPlayerDetails(playerId));
    cell.append(button);
    row.append(cell);
  };

  const appendFdrCell = (row: HTMLTableRowElement, difficulty: number) => {
    const cell = document.createElement("td");
    const badge = document.createElement("span");
    const rating = Math.max(1, Math.min(5, Math.round(difficulty)));
    badge.className = `fdr-badge fdr-${rating}`;
    badge.textContent = String(difficulty);
    badge.title = `Fixture difficulty rating ${difficulty}`;
    cell.append(badge);
    row.append(cell);
  };

  const appendFixtureCell = (row: HTMLTableRowElement, fixture: { opponent: string; home: boolean; difficulty: number } | undefined) => {
    if (!fixture) { appendCell(row, "Blank"); return; }
    const cell = document.createElement("td");
    cell.append(document.createTextNode(`${fixture.opponent} · ${fixture.home ? "H" : "A"} `));
    const badge = document.createElement("span");
    const rating = Math.max(1, Math.min(5, Math.round(fixture.difficulty)));
    badge.className = `fdr-badge fdr-${rating}`;
    badge.textContent = String(fixture.difficulty);
    cell.append(badge);
    row.append(cell);
  };

  const positionLabel = (position: number | undefined) => {
    switch (position) {
      case 1: return "G";
      case 2: return "D";
      case 3: return "M";
      case 4: return "F";
      default: return "—";
    }
  };

  const positionCode = (position: string | undefined) => {
    const normalized = (position ?? "").toLowerCase();
    if (normalized.startsWith("goalkeeper") || normalized === "g" || normalized === "gk") return "G";
    if (normalized.startsWith("defender") || normalized === "d" || normalized === "def") return "D";
    if (normalized.startsWith("midfielder") || normalized === "m" || normalized === "mid") return "M";
    if (normalized.startsWith("forward") || normalized === "f" || normalized === "fwd") return "F";
    return position ?? "—";
  };

  const formatDate = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
  };

  const formatDateTime = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? value
      : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
  };

  const signOut = async () => {
    try {
      if (autoSyncTimer !== null) {
        window.clearInterval(autoSyncTimer);
        autoSyncTimer = null;
      }
      if (fplTrendRefreshTimer !== null) {
        window.clearInterval(fplTrendRefreshTimer);
        fplTrendRefreshTimer = null;
      }
      const { error } = await supabase.auth.signOut();
      if (error) setNotice("team-notice", error.message, "error");
    } catch (error) {
      setNotice("team-notice", error instanceof Error ? error.message : "Unable to sign out.", "error");
    }
  };

  const bootstrap = async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      renderAuth();
      setNotice("auth-notice", error.message, "error");
      return;
    }
    session = data.session;
    if (session) renderDashboard();
    else renderAuth();
  };

  supabase.auth.onAuthStateChange((_event, nextSession) => {
    const previousUserId = session?.user.id ?? null;
    const nextUserId = nextSession?.user.id ?? null;
    session = nextSession;
    if (previousUserId !== nextUserId) {
      // Never carry manager-specific state or cached analysis across accounts.
      teamRequestVersion += 1;
      pageRequestVersion += 1;
      fplTrendRequestVersion += 1;
      managers = [];
      selectedManagerId = null;
      currentTeam = null;
      gameweekPlan = null;
      gameweekPlanPromise = null;
      latestInjuryReport = null;
      latestSetPieceReport = null;
      startupSyncManagerId = null;
      fplTrendLoadedManagerId = null;
      transferLabSquad = null;
      transferLabCandidates = [];
      transferLabTransfers = 0;
      actualTransfersRows = [];
      if (session) renderDashboard();
      else renderAuth();
    }
  });

  void bootstrap();
}
