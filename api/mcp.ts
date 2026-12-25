import { createMcpHandler } from "mcp-handler";
import { z } from "zod";

const FPL_API = "https://fantasy.premierleague.com/api/";
const CACHE_TTL_MS = 60_000;

type CacheEntry = { expiresAt: number; value: unknown };
const cache = new Map<string, CacheEntry>();

async function fplGet<T>(path: string): Promise<T> {
  const url = new URL(path, FPL_API).toString();
  const cached = cache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.value as T;

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "Sheddykid-FPL-Cortex/0.1.0"
    },
    signal: AbortSignal.timeout(12_000)
  });

  if (!response.ok) {
    throw new Error(`FPL data provider returned HTTP ${response.status} for ${path}`);
  }

  const value = (await response.json()) as T;
  cache.set(url, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

function asText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function errorResult(error: unknown) {
  const message = error instanceof Error ? error.message : "Unknown data provider error";
  return {
    isError: true,
    content: [{ type: "text" as const, text: `FPL Cortex could not complete the request: ${message}` }]
  };
}

type FplBootstrap = {
  events: Array<{
    id: number;
    name: string;
    deadline_time: string;
    finished: boolean;
    is_current: boolean;
    is_next: boolean;
    data_checked: boolean;
  }>;
  teams: Array<{ id: number; name: string; short_name: string }>;
  elements: Array<{
    id: number;
    web_name: string;
    first_name: string;
    second_name: string;
    team: number;
    element_type: number;
    now_cost: number;
    total_points: number;
    points_per_game: string;
    selected_by_percent: string;
    minutes: number;
    goals_scored: number;
    assists: number;
    clean_sheets: number;
    bonus: number;
    form: string;
    status: string;
    chance_of_playing_next_round: number | null;
    news: string;
    ict_index: string;
    expected_goals: string;
    expected_assists: string;
    expected_goal_involvements: string;
    expected_goals_conceded: string;
  }>;
};

const handler = createMcpHandler((server) => {
  server.registerTool(
    "get_gameweek_overview",
    {
      title: "Get Gameweek Overview",
      description: "Return the current and next FPL gameweek, deadlines, status and upcoming fixtures.",
      inputSchema: z.object({})
    },
    async () => {
      try {
        const [bootstrap, fixtures] = await Promise.all([
          fplGet<FplBootstrap>("bootstrap-static/"),
          fplGet<Array<Record<string, unknown>>>("fixtures/")
        ]);
        const current = bootstrap.events.find((event) => event.is_current) ?? null;
        const next = bootstrap.events.find((event) => event.is_next) ?? null;
        const relevantEventIds = new Set([current?.id, next?.id].filter((id): id is number => typeof id === "number"));
        const relevantFixtures = fixtures.filter((fixture) => relevantEventIds.has(Number(fixture.event)));
        return { content: [{ type: "text", text: asText({
          source: "Official Fantasy Premier League API",
          retrieved_at: new Date().toISOString(),
          current_gameweek: current,
          next_gameweek: next,
          fixtures: relevantFixtures
        }) }] };
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "search_players",
    {
      title: "Search FPL Players",
      description: "Search the official FPL player list by name, team or position. Prices are returned in FPL tenths (e.g. 75 means £7.5m).",
      inputSchema: z.object({
        query: z.string().trim().min(1).max(80),
        position: z.enum(["goalkeeper", "defender", "midfielder", "forward"]).optional(),
        max_results: z.number().int().min(1).max(25).default(10)
      })
    },
    async ({ query, position, max_results }) => {
      try {
        const data = await fplGet<FplBootstrap>("bootstrap-static/");
        const positionIds: Record<string, number> = {
          goalkeeper: 1, defender: 2, midfielder: 3, forward: 4
        };
        const q = query.toLowerCase();
        const matches = data.elements
          .filter((player) => {
            const team = data.teams.find((item) => item.id === player.team);
            const nameMatch = `${player.first_name} ${player.second_name} ${player.web_name}`.toLowerCase().includes(q);
            const teamMatch = team?.name.toLowerCase().includes(q) || team?.short_name.toLowerCase() === q;
            const positionMatch = !position || player.element_type === positionIds[position];
            return (nameMatch || teamMatch) && positionMatch;
          })
          .slice(0, max_results)
          .map((player) => ({
            id: player.id,
            name: player.web_name,
            team: data.teams.find((team) => team.id === player.team)?.name ?? "Unknown",
            position: ["", "Goalkeeper", "Defender", "Midfielder", "Forward"][player.element_type],
            price_m: player.now_cost / 10,
            total_points: player.total_points,
            points_per_game: Number(player.points_per_game),
            form: Number(player.form),
            selected_by_percent: Number(player.selected_by_percent),
            minutes: player.minutes,
            status: player.status,
            chance_of_playing_next_round: player.chance_of_playing_next_round,
            news: player.news
          }));
        return { content: [{ type: "text", text: asText({
          source: "Official Fantasy Premier League API",
          retrieved_at: new Date().toISOString(),
          query,
          result_count: matches.length,
          players: matches
        }) }] };
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "get_player_analysis",
    {
      title: "Get Player Analysis",
      description: "Retrieve a player's current FPL profile, season statistics, availability news and recent match history. This is descriptive data, not a points prediction.",
      inputSchema: z.object({
        player_id: z.number().int().positive()
      })
    },
    async ({ player_id }) => {
      try {
        const [data, summary] = await Promise.all([
          fplGet<FplBootstrap>("bootstrap-static/"),
          fplGet<Record<string, unknown>>(`element-summary/${player_id}/`)
        ]);
        const player = data.elements.find((item) => item.id === player_id);
        if (!player) {
          return { isError: true, content: [{ type: "text", text: `No FPL player found with ID ${player_id}.` }] };
        }
        const team = data.teams.find((item) => item.id === player.team);
        return { content: [{ type: "text", text: asText({
          source: "Official Fantasy Premier League API",
          retrieved_at: new Date().toISOString(),
          player: {
            id: player.id,
            name: player.web_name,
            team: team?.name,
            position: ["", "Goalkeeper", "Defender", "Midfielder", "Forward"][player.element_type],
            price_m: player.now_cost / 10,
            total_points: player.total_points,
            points_per_game: Number(player.points_per_game),
            form: Number(player.form),
            minutes: player.minutes,
            goals: player.goals_scored,
            assists: player.assists,
            clean_sheets: player.clean_sheets,
            bonus: player.bonus,
            expected_goals: Number(player.expected_goals),
            expected_assists: Number(player.expected_assists),
            expected_goal_involvements: Number(player.expected_goal_involvements),
            expected_goals_conceded: Number(player.expected_goals_conceded),
            ict_index: Number(player.ict_index),
            availability_status: player.status,
            chance_of_playing_next_round: player.chance_of_playing_next_round,
            availability_news: player.news
          },
          history: summary
        }) }] };
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "get_manager_squad",
    {
      title: "Get Manager Squad",
      description: "Retrieve a public FPL manager's team entry, gameweek picks, captain, vice-captain and chip usage. Requires the manager's public FPL Team ID.",
      inputSchema: z.object({
        team_id: z.number().int().positive(),
        gameweek: z.number().int().min(1).max(38).optional()
      })
    },
    async ({ team_id, gameweek }) => {
      try {
        const bootstrap = await fplGet<FplBootstrap>("bootstrap-static/");
        const event = gameweek ?? bootstrap.events.find((item) => item.is_current)?.id ?? bootstrap.events.find((item) => item.is_next)?.id;
        if (!event) {
          return { isError: true, content: [{ type: "text", text: "Could not determine a current or next gameweek." }] };
        }
        const [manager, picks] = await Promise.all([
          fplGet<Record<string, unknown>>(`entry/${team_id}/`),
          fplGet<Record<string, unknown>>(`entry/${team_id}/event/${event}/picks/`)
        ]);
        return { content: [{ type: "text", text: asText({
          source: "Official Fantasy Premier League API",
          retrieved_at: new Date().toISOString(),
          manager,
          gameweek: event,
          picks
        }) }] };
      } catch (error) {
        return errorResult(error);
      }
    }
  );
});

export { handler as GET, handler as POST };
