# Sheddykid FPL Cortex

A personal-first Fantasy Premier League intelligence MCP, designed for a future multi-user public release.

## Current implementation

- User-facing FPL Cortex site: email sign-up/sign-in, owner-scoped team linking, squad snapshots, recent gameweeks and a responsive multi-page analytics workspace.
- The site includes Overview, Gameweek Planner, All Players, Transfers, Fixtures & Teams, Rank & Chips, Injury Watch, Set Pieces and Player Form pages.
- MCP endpoint: `/api/mcp` with 28 tools, including authenticated `get_my_team`, a paginated player catalogue and a complete upcoming-gameweek plan.
- Official FPL data ingestion endpoint: `POST /api/sync`.
- Database: dedicated `fpl_cortex` schema in Supabase.
- Sync supports current season teams, player and player-season records, fixtures, a public manager profile, manager gameweek results, transfer records and historical/current squad-pick snapshots where the FPL API serves them.
- Sync runs are logged in `fpl_cortex.sync_runs`; repeated imports upsert stable records rather than duplicating them.
- The sync endpoint requires a bearer secret. It does not ask for or store an FPL password.

## Configure the Vercel environment

Set these server-side environment variables for Production and Preview as appropriate:

- `SUPABASE_URL`: Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase service-role key. Keep this secret; never use a `NEXT_PUBLIC_` prefix.
- `FPL_SYNC_SECRET`: long random bearer secret used to protect the sync endpoint.
- `FPL_SEASON_CODE`: optional season override, e.g. `2026/27`. If omitted, the server infers the season from the date.
- `FPL_MANAGER_ID`: legacy fallback for manual operations; scheduled sync discovers every manager linked to a Supabase user.
- `CRON_SECRET`: long random secret used to authenticate Vercel Cron requests. Configure this as a Vercel environment variable.

The browser site also needs these Vite build variables in its Vercel environments:

- `VITE_SUPABASE_URL`: the same Supabase project URL used by the server.
- `VITE_SUPABASE_PUBLISHABLE_KEY`: the Supabase publishable (or legacy anon) key. This key is public by design; never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser.

In Supabase Dashboard, add `fpl_cortex` to **Project Settings → API → Exposed schemas** so the server-side Supabase client can address this schema. The schema's table grants remain backend-only: do not grant `anon` or `authenticated` access.

## Run a manager sync

Send a POST request to:

```text
https://YOUR-VERCEL-DOMAIN/api/sync
Authorization: Bearer YOUR_FPL_SYNC_SECRET
Content-Type: application/json

{"manager_id": 123456}
```

`manager_id` is the public FPL Team ID, not a login credential. A successful response includes a sync run ID, record counts and any partial-ingestion warnings. Historical deadline snapshots are only imported once; the current gameweek receives a fresh live snapshot on each run.

A Vercel Cron job is configured in `vercel.json` to run once daily at 05:00 UTC. It calls the same endpoint using an authenticated GET request and syncs every manager with a non-null `owner_user_id`, one manager at a time. Failed managers are reported individually. Change the schedule in `vercel.json` if a different capture time is needed.

## Supabase Auth and manager ownership

The web site supports Supabase email/password sign-up and sign-in. The manager API and MCP endpoint require the resulting Supabase Auth access token in the `Authorization: Bearer <access_token>` header. Do not send FPL passwords to this service. New accounts use the shared Geolens Supabase Auth project; provider and signup settings are not changed by this implementation.

If email confirmation is enabled, allow the FPL Cortex site origin as an Auth redirect URL in Supabase. This changes shared Geolens Auth settings and must be reviewed before applying. Production is publicly accessible; Vercel SSO protection remains enabled for Preview deployments.

The site displays the actual season ID returned by the connected team data. The static fallback label shown before loading is generic; the dashboard must not be used to infer that a particular season is active without synced FPL data.

For example, a client using `@supabase/supabase-js` can obtain the token after sign-in:

```ts
const { data, error } = await supabase.auth.signInWithPassword({ email, password });
if (error || !data.session) throw error ?? new Error("No Supabase session.");
const accessToken = data.session.access_token;
```

Link a public FPL team ID to the signed-in account:

```text
POST /api/managers
Authorization: Bearer YOUR_SUPABASE_ACCESS_TOKEN
Content-Type: application/json

{"manager_id": 123456}
```

The route validates the token, syncs the FPL data, and atomically assigns the manager row to that Supabase user. Repeating the same POST is idempotent and does not trigger another full sync. `GET /api/managers` returns only the signed-in user's linked managers. The `get_my_team` MCP tool reads that account's snapshots and results; if more than one manager is linked, supply the desired public `team_id`. A manager row can be linked to only one Supabase user, while a user may link multiple managers.

This association is **not proof of FPL account ownership**: FPL Team IDs and the data returned by the public FPL API are public. Users can associate a public Team ID with their account, but this service does not verify the FPL account holder. Do not treat the association as an identity or privacy boundary for data FPL itself makes public.

The MCP endpoint accepts Supabase bearer tokens directly. It also advertises Supabase Auth as its OAuth authorization server through `/.well-known/oauth-protected-resource` and provides an `/oauth/consent` approval screen. Enable **Authentication → OAuth Server** in Supabase, set the authorization path to `/oauth/consent`, and optionally enable dynamic client registration. Supabase then handles PKCE, authorization codes, access-token issuance and refresh-token rotation. Set `MCP_RESOURCE_URL` in Vercel to the public `/api/mcp` URL when the deployment is behind a proxy.

The daily cron discovers all linked managers server-side; `FPL_MANAGER_ID` is no longer required for scheduled refresh. Linking a team still performs an immediate sync for that account.

## Local development

Requires Node.js 22+ and the Vercel CLI.

```bash
npm install
npm run typecheck
npm test
npm run dev
```

## MCP tool interface

The MCP exposes these 28 tools:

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

Public analytics use the official FPL API; `get_my_team` reads the authenticated user's owner-scoped Supabase records. The community-consensus tool remains unavailable until external sources and citation storage are configured. Points, transfer, lineup and captain outputs are transparent heuristics, not calibrated predictions.

The gameweek plan scores the full player pool using season output (35%), recent form (20%), attacking involvement (20%), target-gameweek fixture ease (15%) and set-piece involvement (10%), multiplied by availability and minutes reliability. It returns a relative 0–100 index, not expected FPL points. The report distinguishes the target gameweek from an older squad baseline when the upcoming picks have not been published; it also identifies applied, inapplicable and unavailable evidence rather than inventing community data.

## Data and evidence principles

- Official FPL API is the initial live data source.
- Results and sync runs carry retrieval timestamps.
- Historical picks may be unavailable for some gameweeks; partial syncs report these gaps rather than inventing lineups.
- Transfers involving a player no longer present in the current bootstrap may be skipped from the relational transfer table and reported as warnings.
- FPL availability fields can lag press conferences; late team news needs corroboration.
- Predictions must expose their method, assumptions and uncertainty.
- No invented injury, tactical, price or community information.

## Security

- Manager squad access uses public FPL Team IDs; no FPL account password is required.
- Keep the Supabase service-role key and FPL sync secret server-side.
- The manual sync endpoint rejects requests without its bearer secret; MCP and manager routes validate Supabase Auth access tokens.
- RLS is enabled on FPL Cortex tables, and `anon`/`authenticated` have no table grants. The backend service role performs ingestion and all owner-scoped queries.
- `fpl_cortex.claim_manager` is executable only by `service_role`; its conditional upsert prevents a linked manager from being reassigned to another user.
- Keep `SUPABASE_SERVICE_ROLE_KEY` as a server-side Vercel Secret; never paste it into chat or commit it.
- The daily cron discovers and refreshes every manager linked to a Supabase user; `FPL_MANAGER_ID` is not required for scheduled refresh.
- All schema changes are confined to `fpl_cortex`; Geolens tables and shared Auth settings are unchanged.
