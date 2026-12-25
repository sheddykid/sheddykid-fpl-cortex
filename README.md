# Sheddykid FPL Cortex

A personal-first Fantasy Premier League intelligence MCP, designed for a future multi-user public release.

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

No unrelated starter tools are part of the interface.

## Implementation status

The MCP interface is registered. The first implementation pass currently provides live official-FPL-backed functionality for player analysis, player comparison, recent form, FPL availability fields, set-piece ordering fields, team summaries, fixture runs, blank/double-gameweek inspection, disciplinary data, differential discovery, transfer-target discovery, selling-price calculation and a clearly labelled basic points-per-game baseline.

The remaining tools are registered but intentionally return an explicit `module_not_implemented` status until their required data sources, analytical logic and validation are built. In particular, opponent-specific history, tactical-role changes, price predictions, transfer/squad optimisation, XI/captain/chip decisions, community consensus and rank strategy must not be presented as complete before their evidence and calculations exist.

## Data and evidence principles

- Official FPL API is the initial live data source.
- Every result includes a retrieval timestamp and source context.
- FPL availability fields can lag press conferences; late team news needs corroboration.
- Community claims must eventually include source links, timestamps and confidence.
- Predictions must expose their method, assumptions and uncertainty.
- No invented injury, tactical, price or community information.

## Architecture

- Runtime: TypeScript / Node.js
- Hosting: Vercel Functions
- MCP transport: Streamable HTTP via `mcp-handler`
- Initial data source: Official Fantasy Premier League API
- Planned persistence: dedicated `fpl_cortex` schema inside the existing GeoLens Supabase project

FPL Cortex and GeoLens will use separate database schemas and separate Vercel environment configuration. The initial MCP does not modify GeoLens tables.

## Local development

Requires Node.js 22+ and the Vercel CLI.

```bash
npm install
npm run typecheck
npm run dev
```

MCP endpoint: `http://localhost:3000/api/mcp`

## Deployment

The Vercel project is connected to this repository. After a successful deployment, the MCP endpoint is:

```
https://YOUR-VERCEL-DOMAIN/api/mcp
```

## Privacy and security

- Manager squad tools will use public FPL Team IDs; no FPL account password is required.
- Never commit Supabase service-role keys, database passwords or private credentials.
- Supabase authentication, row-level security and per-user data ownership must be implemented before public multi-user release.

## Roadmap

1. Validate the 25-tool MCP endpoint and deployment.
2. Complete each registered tool with documented data sources and tests.
3. Add isolated Supabase persistence and migrations.
4. Add injury/news, set-piece and tactical-role intelligence with freshness and source attribution.
5. Build expected-points, price-change and transfer models; backtest against historical outcomes.
6. Add decision optimisation for transfers, XI, captaincy, hits, chips and rank strategy.
7. Add multi-user authentication, per-user FPL Team IDs, quotas and monitoring.
