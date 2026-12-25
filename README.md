# Sheddykid FPL Cortex

A personal-first Fantasy Premier League intelligence MCP, designed to support multiple managers in a future public release.

## Current status

**Foundation stage — read-only tools using the official FPL API.**

Initial tools:

- `get_gameweek_overview` — current/next gameweek and related fixtures.
- `search_players` — search players by name or club.
- `get_player_analysis` — player profile, season statistics, availability information and match history.
- `get_manager_squad` — public manager entry and gameweek picks using an FPL Team ID.

All data is retrieved from the public Fantasy Premier League API. Results include a retrieval timestamp. The initial implementation does not make transfer decisions, predict points, or write to the database.

## Architecture

- Runtime: TypeScript on Node.js
- Hosting: Vercel Functions
- MCP transport: Streamable HTTP via `mcp-handler` v2
- Data source: Official Fantasy Premier League API
- Planned persistence: dedicated `fpl_cortex` schema inside the existing GeoLens Supabase project

The FPL schema will be kept separate from GeoLens application tables. No GeoLens tables are modified by this initial server.

## Local development

Requires Node.js 22+ and the Vercel CLI.

```bash
npm install
npm run typecheck
npm run dev
```

MCP endpoint: `http://localhost:3000/api/mcp`

## Deployment

Import this repository into Vercel. The project uses the `api/mcp.ts` Vercel Function entrypoint. After deployment, the endpoint will be:

```
https://YOUR-VERCEL-DOMAIN/api/mcp
```

## Security and privacy

- Never commit Supabase service-role keys, database passwords, FPL private credentials, or other secrets.
- The manager tool only accepts a public FPL Team ID and reads public entry/picks endpoints.
- Supabase integration, user authentication, ownership policies and private decision history will be added in a later stage before public multi-user release.

## Roadmap

1. Establish and test the read-only MCP endpoint.
2. Add isolated Supabase persistence and migrations.
3. Add injury/news, set-piece and tactical-role intelligence with source attribution and freshness.
4. Add fixture analysis, player comparisons and opponent-specific history.
5. Build expected-points and price-change models, then backtest them against historical outcomes.
6. Add transfer, captaincy, starting XI, chip and rank-strategy tools.
7. Add multi-user authentication, per-user FPL Team IDs, quotas and operational monitoring.
