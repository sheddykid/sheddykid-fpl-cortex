# FPL Cortex

FPL Cortex is a Fantasy Premier League analytics site and Model Context Protocol (MCP) server. It combines official FPL data with a manager's linked squad to help plan the next gameweek, compare players, and evaluate transfers.

The app uses Supabase Auth and stores its football data in the `fpl_cortex` schema of Supabase. It can share a Supabase project with another app without placing FPL tables in that app's schema.

## Features

- **Overview** — linked-team snapshot, live gameweek results, season points, rank, and recent history.
- **Gameweek Planner** — target-gameweek starting XI, bench order, captain and vice-captain shortlist, transfer ideas, squad differentials, fixtures, rank and chip context.
- **All Players** — searchable, filterable, sortable player catalogue with individual player profiles.
- **Transfer Lab** — select a player from the squad, compare a same-position replacement, account for the available budget, and test chip options before making changes in FPL.
- **Fixtures & Teams** — official FPL fixture difficulty, home/away context, and upcoming fixture runs.
- **Rank & Chips**, **Injury Watch**, **Set Pieces**, and **Player Form** — separate views for squad strategy and supporting evidence.
- **Performance Review** — recent gameweek points, bench points, transfer hit costs, and overall-rank movement from the available manager history.
- **Watchlist** — track up to 15 players and compare price, form, and availability changes when refreshed. The watchlist is stored in the current browser and device.
- **Data Confidence** — manager-sync, squad-snapshot, and injury-monitor freshness labels with clear limitations.
- Responsive navigation, dark and light themes, and mobile layouts.
- An MCP endpoint with tools for player analysis, team planning, fixtures, transfers, availability, set pieces, rank context, and more.
- Authenticated manager linking and a 15-minute scheduled refresh of linked teams.

## Recommendation method and limitations

The planner's relative 0–100 score combines season output (35%), recent form (20%), attacking involvement (20%), target-gameweek fixture ease (15%), and set-piece involvement (10%), then adjusts for availability and minutes reliability. It is a ranking heuristic, **not a prediction of expected FPL points**.

The planner distinguishes the target gameweek from the gameweek used as its squad baseline. If FPL has not published picks for the target, the plan uses the latest available squad data and reports that limitation. Recommendations and transfer comparisons are informational; review current FPL data and team news before acting.

Community evidence is collected from public RSS feeds (Reddit feeds by default, or feeds configured with `FPL_COMMUNITY_FEEDS`). Posts are opinions, not a representative poll or verified team news. The app includes source links and retrieval context when evidence is available; unavailable feeds do not prevent the planner from loading.

The official FPL API is the primary data source. Availability can lag press conferences, historical picks may be missing, and tactical roles cannot be confirmed from FPL statistics alone. The app does not request or store FPL passwords.

## Architecture

- **Web app:** Vite, TypeScript, and Supabase Auth.
- **Server/API:** Vercel Functions, including `/api/managers`, `/api/mcp`, `/api/refresh` (scheduled refresh), and `/api/sync` (manual sync).
- **Data:** Supabase `fpl_cortex` schema. Server-side service-role access is used for ingestion and owner-scoped application queries; browser clients do not access FPL tables directly.
- **MCP authentication:** Supabase Auth bearer tokens, with Supabase OAuth authorization support for compatible MCP clients.
- **Migrations:** `supabase/migrations/` contains the reproducible schema baseline and manager ownership functions.

## Configuration

Configure these server-side environment variables in Vercel:

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key. Keep it server-side and secret. |
| `FPL_SYNC_SECRET` | Bearer secret for manual `POST /api/sync` requests. |
| `CRON_SECRET` | Bearer secret used to authenticate the scheduled sync. |
| `FPL_SEASON_CODE` | Optional season override, such as `2026/27`; otherwise inferred from the date. |
| `FPL_MANAGER_ID` | Optional legacy default manager ID for manual operations. Scheduled sync discovers linked managers. |
| `FPL_COMMUNITY_FEEDS` | Optional comma-separated list of public RSS feed URLs. Defaults to the configured Reddit FantasyPL feeds. |
| `MCP_RESOURCE_URL` | Optional public MCP resource URL when the app is behind a proxy or custom domain. |

The browser build also requires:

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | The Supabase project URL. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (or legacy anon key). This key is public by design. |

Never expose `SUPABASE_SERVICE_ROLE_KEY` in a `VITE_` variable or browser bundle. Add `fpl_cortex` to **Supabase Dashboard → Project Settings → API → Exposed schemas** so the server-side client can use it. Do not grant `anon` or `authenticated` direct table access.

## Supabase Auth and linking an FPL team

Users sign in with Supabase email/password authentication. Allow the site's callback URL in Supabase Auth redirect settings if email confirmation is enabled.

Link a public FPL team ID using the signed-in user's Supabase access token:

```http
POST /api/managers
Authorization: Bearer YOUR_SUPABASE_ACCESS_TOKEN
Content-Type: application/json

{"manager_id": 123456}
```

The route validates the token, syncs the team, and claims the manager row for that Supabase user. A team can be linked to only one Supabase user; a user can link multiple teams. `GET /api/managers` returns only the signed-in user's linked teams. If multiple teams are linked, provide the desired `team_id` to `get_my_team` or `get_gameweek_plan`.

Linking a public FPL ID does **not** verify control of that FPL account. FPL team IDs and the data available through the public FPL API are not private credentials.

## MCP and OAuth

The MCP endpoint is `/api/mcp`. Clients can authenticate with a Supabase Auth access token. The app also exposes OAuth protected-resource metadata at `/.well-known/oauth-protected-resource` and an `/oauth/consent` approval page.

To enable Supabase OAuth for MCP clients:

1. Enable **Authentication → OAuth Server** in the Supabase project.
2. Configure the authorization path as `/oauth/consent`.
3. Optionally enable dynamic client registration.
4. Set `MCP_RESOURCE_URL` to the public `/api/mcp` URL if required by your deployment or proxy.

OAuth clients should use PKCE and request only the access needed for the FPL Cortex MCP. Keep access and refresh tokens private.

## Scheduled and manual data sync

A Vercel Cron job calls `GET /api/refresh` every 15 minutes (`*/15 * * * *`). Vercel supplies the `CRON_SECRET` bearer token. The route refreshes the current FPL bootstrap data and records injury-availability changes; it does not perform a full sequential manager sync. The schedule may be subject to Vercel plan limits and execution jitter.

For a manual sync, send:

```http
POST /api/sync
Authorization: Bearer YOUR_FPL_SYNC_SECRET
Content-Type: application/json

{"manager_id": 123456}
```

`manager_id` is a public FPL Team ID, not an FPL password. Sync results are recorded in `fpl_cortex.sync_runs`; stable records are upserted to avoid duplication. Historical deadline snapshots are imported where available, and the current gameweek can receive a fresh live snapshot.

## MCP tools

The MCP exposes 28 tools:

1. `list_players`
2. `get_player_analysis`
3. `compare_players`
4. `get_player_form`
5. `get_opponent_history`
6. `get_injury_report`
7. `get_set_piece_takers`
8. `get_tactical_roles`
9. `get_team_analysis`
10. `get_fixture_analysis`
11. `get_fixture_runs`
12. `get_disciplinary_risk`
13. `get_price_predictions`
14. `calculate_selling_price`
15. `analyse_transfer`
16. `find_transfer_targets`
17. `optimise_squad`
18. `get_gameweek_plan`
19. `recommend_starting_xi`
20. `recommend_captain`
21. `evaluate_transfer_hit`
22. `analyse_chip_strategy`
23. `get_blank_double_gameweeks`
24. `get_fpl_community_consensus`
25. `get_differentials`
26. `predict_player_points`
27. `analyse_rank_strategy`
28. `get_my_team`

Public player and fixture analysis uses the official FPL API. `get_my_team` and the team-specific planner require authentication and confirm that the requested team is linked to the signed-in user.

## Local development

Requires Node.js 22.x and the Vercel CLI. Install dependencies and configure the environment variables above before starting the full app.

```bash
npm install
npm run typecheck
npm test
npm run build
npm run dev
```

`npm run dev:ui` starts the Vite-only frontend; API routes require `npm run dev` (`vercel dev`).

## Security and data boundaries

- The service-role key, sync secret, and cron secret are server-side only.
- Manager and MCP routes validate Supabase Auth bearer tokens.
- RLS is enabled on FPL Cortex tables, and direct `anon`/`authenticated` table grants are not used by the app.
- Manager ownership is claimed through a `service_role`-only database function that prevents reassignment to another user.
- All FPL tables and migrations are scoped to `fpl_cortex`; the app uses the Supabase project's shared Auth service but keeps FPL data isolated in its own schema.
- No FPL account password is requested, transmitted, or stored.
