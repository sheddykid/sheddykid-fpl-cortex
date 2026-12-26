# FPL Cortex delivery and gap report

## Delivered

- Built a responsive Vite web site for shared Supabase Auth email sign-up/sign-in, authenticated owner-scoped team linking, team snapshots, gameweek history and captain/rank analysis. The browser bundle uses only the Supabase public URL/key; the service-role key remains server-side.
- Added the multi-page FPL workspace: Overview, Gameweek Planner, All Players, Transfers, Fixtures & Teams, Rank & Chips, Injury Watch, Set Pieces and Player Form.
- Added a paginated/filterable official player catalogue and a linked-team gameweek plan with a legal XI, bench order, captain/vice, affordable one-transfer ideas, fixture slate, rank/chip context and explicit evidence coverage.
- The gameweek recommendation index is a disclosed relative heuristic (season output 35%, recent form 20%, attacking involvement 20%, fixture ease 15%, set-piece involvement 10%, adjusted by availability and minutes reliability), not a points forecast. Upcoming-gameweek targets remain separate from any older squad baseline.
- Added Supabase Auth bearer-token validation for `/api/mcp` and `/api/managers`.
- Added `GET /api/managers` and authenticated `POST /api/managers` to list and sync teams for the current Supabase user.
- Added the `get_my_team` MCP tool. Reads are scoped by the authenticated user's `owner_user_id`; a requested team must be in that user's linked-manager set.
- Added the database-only `fpl_cortex.claim_manager` RPC. Its conditional upsert prevents one account from taking a manager already linked to another. Added `sync_manager_profile` so admin/cron syncs update a manager's public profile without clearing its owner.
- Applied both RPC migrations to the existing Supabase project. Verified that only `service_role` can execute them; `anon` and `authenticated` cannot. FPL Cortex tables have RLS enabled and no `anon`/`authenticated` table grants.
- Expanded the analytical tools using the official FPL API, including opponent history, transfer comparisons, squad alternatives, legal starting XI, captain candidates, chip context and rank evidence. Outputs identify their assumptions; no calibrated predictive model is claimed.
- Corrected FPL selling-price calculation for price falls and added `@vercel/functions` metrics to the MCP, manager and sync handlers.
- Updated setup/security documentation. All database changes are scoped to `fpl_cortex`; Geolens tables and shared Supabase Auth settings were not changed.

The multi-page planner is implemented and validated in the current working tree, but it is not part of the production deployment listed below. No deployment has been run for this release.

## Remaining gaps and production blockers

| Area | Status |
| --- | --- |
| Production configuration | `SUPABASE_SERVICE_ROLE_KEY` is configured as a Vercel Secret in Production, Preview and Development. The required Supabase URL and sync secrets are also present. Secret values are not recorded here. |
| Scheduled sync | `FPL_MANAGER_ID` is configured in all three Vercel environments for the supplied team. The existing cron runs once daily at 05:00 UTC and supports one configured team; refreshing every linked user's team on a schedule is not implemented. |
| Sync capacity | Linking a new public manager ID triggers a full sync. Repeated requests for the same linked ID are idempotent, but there is no per-user linked-team cap or distributed rate limit for distinct IDs; add one or move ingestion to a durable background queue before an open public release. |
| End-to-end account test | Verified with the signed-in user: the linked team is returned by `/api/managers` and `get_my_team` renders the 15-player squad and five recent gameweeks. No credentials were recorded. |
| Analytics availability | The earlier upcoming-gameweek fallback and dashboard schema fix are deployed. The current working-tree planner adds a full multi-page plan; that release still needs a separately approved deployment and authenticated production verification. |
| Deployment verification | Production deployment is `READY` at [sheddykid-fpl-cortex.vercel.app](https://sheddykid-fpl-cortex.vercel.app), deployed as `dpl_B59iNmzPRwRhhmh3iZDbTR59F9US` with a 17-second build. Vercel Authentication protects the deployment. The local `.env.local` is excluded from deployment by `.vercelignore`. |
| Website deployment | Deployed with public `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` configured in Production, Preview and Development. If email confirmation is enabled, add the production callback origin to the shared Supabase Auth redirect allowlist only after approval. |
| MCP sign-in | OAuth resource discovery, WWW-Authenticate challenges and the `/oauth/consent` UI are implemented. Supabase OAuth Server must be enabled in the project dashboard before clients can complete the OAuth flow; bearer tokens remain supported. |
| FPL ownership proof | A public FPL Team ID does not prove control of that FPL account. Linking associates public FPL data with a Supabase user but is not identity verification. No FPL password is collected or stored. |
| Predictive analytics | Point, captain, transfer-hit and lineup outputs are transparent heuristics, not calibrated predictions. Price analysis reports current transfer pressure but deliberately returns no predicted price change. Tactical output is statistical evidence, not verified tactical position. |
| Community evidence | Implemented through public RSS feeds (Reddit by default, configurable with `FPL_COMMUNITY_FEEDS`), with source URLs, excerpts, published timestamps and retrieval timestamps persisted in `fpl_cortex.community_evidence`. It is labelled evidence rather than a statistically representative consensus. |
| Schema reproducibility | Added `20261225000000_reproducible_fpl_cortex_baseline.sql`, which creates the application schema, constraints, key indexes, RLS and community evidence table before the ownership migrations. |
| Dependency audit | `npm audit --omit=dev` now reports 0 vulnerabilities after removing the vulnerable type-only `@vercel/node` adapter. |
| Custom Metrics availability | Vercel returned the `fpl.managers.requests` metric schema and one `unauthorized` sample from the production smoke test. Metrics are available for this project; a successful authenticated operation has not yet been observed. |

Emitted metric names: `fpl.mcp.requests`, `fpl.mcp.duration_ms`, `fpl.mcp.tool_calls`, `fpl.managers.requests`, `fpl.managers.duration_ms`, `fpl.sync.requests`, `fpl.sync.duration_ms`, `fpl.api.requests`, and `fpl.api.duration_ms`.

## Validation performed

- `npm run typecheck` — passed.
- `npm test` — 9 focused tests passed, including upcoming-picks fallback, historical/non-404 error propagation, and no retry for FPL 404s.
- MCP route smoke test without credentials — unauthenticated request returned `401`; a token request without server credentials returned an explicit `503`.
- Official FPL bootstrap probe confirmed the transfer-volume, price-change and availability fields used by the tools.
- Supabase inspection confirmed both RPCs are executable by `service_role` only and that no `anon`/`authenticated` table grants were introduced.
- Vercel environment names/scopes verified without reading secret values; `FPL_MANAGER_ID` is present in Production, Preview and Development.
- Production deployment inspected as `READY` with a 16-second build. Both protected API routes returned the expected application-level auth `401` when no Supabase token was supplied.
- Production runtime error scan for the retained 30-minute window returned no error records. Vercel Hobby retention does not support the attempted one-hour query.
- Vercel metrics query confirmed one unauthorized production manager request; this verifies instrumentation, not a successful account operation.
- `vercel deploy --dry --json` confirmed `.env.local` is ignored and excluded from the upload.
- `git diff --check` — passed.
- `npm run build` — passed with local public Supabase build variables; output inspection confirmed the bundle includes the public key but not the service-role key name or value.
- Local browser smoke check — sign-in and sign-up screens render, and signup mode switches correctly; 375px mobile viewport had no horizontal overflow. No credentials were submitted.
- Production browser smoke check — the public production site and sign-up screen load without Vercel login; `/api/managers` returns the expected application-level `401` without a Supabase bearer token.
- Authenticated production flow — linked-manager list returns one team; `get_my_team` shows the squad and five recent gameweeks. Follow-up analysis requests expose the FPL API 404 for GW17 picks.
- Latest authenticated production flow — the GW17 captain and rank tool calls return HTTP 200; the UI renders five captain candidates with GW17 fixture context and two low-ownership GW16 squad options for GW17. No "unexpected response" errors remain.
- Current working tree — local browser smoke testing exercised all nine routes with mocked FPL/MCP responses, confirmed planner tables and player-form details render, and found no horizontal overflow at a 375px viewport. This is a UI smoke test, not a live authenticated production test.
- Current validation — `npm run typecheck`, `npm test` (11 tests), `npm run build`, and `git diff --check` pass. The build reports two non-fatal Rollup annotation warnings from the installed Zod package.
- Post-deploy runtime error scan — no records found in the available 30-minute window.

## Next actions

1. Review the current release and deploy it to Production only after explicit approval.
2. If email confirmation is enabled and signup fails on its redirect, approve adding the production site origin to the shared Geolens Auth redirect allowlist.
3. Decide how multi-user scheduled refresh and external community sources should be handled before treating this as a full public release.
