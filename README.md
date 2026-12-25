# Sheddykid FPL Cortex

A personal-first Fantasy Premier League intelligence MCP, designed for a future multi-user public release.

## Current implementation

- MCP endpoint: `/api/mcp` with the agreed 25-tool interface.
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
- `FPL_MANAGER_ID`: public FPL Team ID used by the scheduled sync.
- `CRON_SECRET`: long random secret used to authenticate Vercel Cron requests. Configure this as a Vercel environment variable.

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

A Vercel Cron job is configured in `vercel.json` to run once daily at 05:00 UTC. It calls the same endpoint using an authenticated GET request and the `FPL_MANAGER_ID` environment variable. Change the schedule in `vercel.json` if a different capture time is needed.

## Local development

Requires Node.js 22+ and the Vercel CLI.

```bash
npm install
npm run typecheck
npm run dev
```

## Agreed MCP tool interface

The MCP exposes exactly these 25 tools:

1. `get_player_analysis`
2. `compare_players`
3. `get_player_form`
4. `get_opponent_history`
5. `get_injury_report`
6. `get_set_piece_takers`
7. `get_tactical_roles`
8. `get_team_analysis`
9. `get_fixture_analysis`
10. `get_fixture_runs`
11. `get_disciplinary_risk`
12. `get_price_predictions`
13. `calculate_selling_price`
14. `analyse_transfer`
15. `find_transfer_targets`
16. `optimise_squad`
17. `recommend_starting_xi`
18. `recommend_captain`
19. `evaluate_transfer_hit`
20. `analyse_chip_strategy`
21. `get_blank_double_gameweeks`
22. `get_fpl_community_consensus`
23. `get_differentials`
24. `predict_player_points`
25. `analyse_rank_strategy`

Not all 25 analytical modules are fully implemented. The ingestion engine is a separate prerequisite and does not imply the decision models are complete.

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
- The sync endpoint rejects requests without the bearer secret.
- RLS is enabled on FPL Cortex tables; the backend service role performs ingestion.
- Before public multi-user release, implement Supabase Auth ownership policies and user-level authorisation for manager records.
