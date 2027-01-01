create schema if not exists fpl_cortex;
create table fpl_cortex.community_evidence (
  id uuid not null default gen_random_uuid(),
  source text not null,
  title text not null,
  url text not null,
  published_at timestamp with time zone,
  excerpt text not null default ''::text,
  query text,
  retrieved_at timestamp with time zone not null default now(),
  created_at timestamp with time zone not null default now()
);
create table fpl_cortex.decision_evaluations (
  id uuid not null default gen_random_uuid(),
  decision_id uuid not null,
  evaluated_gameweek smallint,
  outcome text,
  points_delta numeric(8,3),
  rank_delta bigint,
  evaluation_metrics jsonb not null default '{}'::jsonb,
  notes text,
  evaluated_at timestamp with time zone not null default now()
);
create table fpl_cortex.decision_runs (
  id uuid not null default gen_random_uuid(),
  manager_season_id uuid not null,
  gameweek smallint not null,
  decision_type text not null,
  model_version_id uuid,
  input_snapshot_id uuid,
  generated_at timestamp with time zone not null default now(),
  inputs jsonb not null default '{}'::jsonb,
  summary text,
  status text not null default 'generated'::text,
  created_at timestamp with time zone not null default now()
);
create table fpl_cortex.decisions (
  id uuid not null default gen_random_uuid(),
  decision_run_id uuid not null,
  rank_order smallint not null default 1,
  action text not null,
  subject_player_season_id uuid,
  target_player_season_id uuid,
  recommendation jsonb not null default '{}'::jsonb,
  rationale jsonb not null default '{}'::jsonb,
  confidence numeric(5,4),
  expected_points numeric(7,3),
  accepted boolean,
  actualised_at timestamp with time zone,
  created_at timestamp with time zone not null default now()
);
create table fpl_cortex.fixtures (
  id uuid not null default gen_random_uuid(),
  season_id smallint not null,
  fpl_fixture_id integer not null,
  gameweek smallint,
  team_h_id uuid not null,
  team_a_id uuid not null,
  kickoff_time timestamp with time zone,
  finished boolean not null default false,
  team_h_score smallint,
  team_a_score smallint,
  difficulty_home smallint,
  difficulty_away smallint,
  source_updated_at timestamp with time zone,
  created_at timestamp with time zone not null default now()
);
create table fpl_cortex.gameweek_results (
  id uuid not null default gen_random_uuid(),
  manager_season_id uuid not null,
  gameweek smallint not null,
  points integer not null,
  points_on_bench integer,
  transfers_made integer not null default 0,
  transfer_cost integer not null default 0,
  overall_rank bigint,
  gameweek_rank bigint,
  team_value_tenths integer,
  bank_tenths integer,
  source_updated_at timestamp with time zone,
  created_at timestamp with time zone not null default now()
);
create table fpl_cortex.manager_seasons (
  id uuid not null default gen_random_uuid(),
  manager_id uuid not null,
  season_id smallint not null,
  started_gameweek smallint,
  last_synced_at timestamp with time zone,
  created_at timestamp with time zone not null default now()
);
create table fpl_cortex.manager_transfers (
  id uuid not null default gen_random_uuid(),
  manager_season_id uuid not null,
  gameweek smallint not null,
  player_out_season_id uuid not null,
  player_in_season_id uuid not null,
  selling_price_tenths smallint,
  purchase_price_tenths smallint,
  transfer_time timestamp with time zone,
  source_payload jsonb not null default '{}'::jsonb,
  created_at timestamp with time zone not null default now()
);
create table fpl_cortex.managers (
  id uuid not null default gen_random_uuid(),
  fpl_manager_id bigint not null,
  owner_user_id uuid,
  display_name text,
  country_code character(2),
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);
create table fpl_cortex.model_versions (
  id uuid not null default gen_random_uuid(),
  model_key text not null,
  version text not null,
  description text,
  config jsonb not null default '{}'::jsonb,
  created_at timestamp with time zone not null default now()
);
create table fpl_cortex.player_gameweek_stats (
  id uuid not null default gen_random_uuid(),
  player_season_id uuid not null,
  gameweek smallint not null,
  minutes integer not null default 0,
  points integer not null default 0,
  goals_scored integer not null default 0,
  assists integer not null default 0,
  clean_sheets integer not null default 0,
  goals_conceded integer not null default 0,
  own_goals integer not null default 0,
  penalties_saved integer not null default 0,
  penalties_missed integer not null default 0,
  yellow_cards integer not null default 0,
  red_cards integer not null default 0,
  saves integer not null default 0,
  bonus integer not null default 0,
  bps integer not null default 0,
  starts integer not null default 0,
  expected_goals numeric(8,3),
  expected_assists numeric(8,3),
  expected_goal_involvements numeric(8,3),
  expected_goals_conceded numeric(8,3),
  ict_index numeric(8,3),
  influence numeric(8,3),
  creativity numeric(8,3),
  threat numeric(8,3),
  source_payload jsonb not null default '{}'::jsonb,
  source_updated_at timestamp with time zone not null default now()
);
create table fpl_cortex.player_predictions (
  id uuid not null default gen_random_uuid(),
  manager_season_id uuid,
  player_season_id uuid not null,
  gameweek smallint not null,
  model_version_id uuid,
  decision_run_id uuid,
  predicted_at timestamp with time zone not null default now(),
  expected_points numeric(7,3) not null,
  floor_points numeric(7,3),
  ceiling_points numeric(7,3),
  confidence numeric(5,4),
  minutes_probability numeric(5,4),
  fixture_context jsonb not null default '{}'::jsonb,
  feature_snapshot jsonb not null default '{}'::jsonb
);
create table fpl_cortex.player_seasons (
  id uuid not null default gen_random_uuid(),
  player_id uuid not null,
  season_id smallint not null,
  team_id uuid,
  element_type smallint not null,
  now_cost_tenths smallint,
  status text,
  chance_of_playing_next_round smallint,
  minutes integer not null default 0,
  total_points integer not null default 0,
  form numeric(6,2),
  points_per_game numeric(6,2),
  selected_by_percent numeric(6,2),
  penalties_order smallint,
  corners_and_indirect_freekicks_order smallint,
  direct_freekicks_order smallint,
  source_updated_at timestamp with time zone,
  created_at timestamp with time zone not null default now(),
  fpl_player_id integer not null,
  goals_scored integer not null default 0,
  assists integer not null default 0,
  clean_sheets integer not null default 0,
  goals_conceded integer not null default 0,
  own_goals integer not null default 0,
  penalties_saved integer not null default 0,
  penalties_missed integer not null default 0,
  yellow_cards integer not null default 0,
  red_cards integer not null default 0,
  saves integer not null default 0,
  bonus integer not null default 0,
  bps integer not null default 0,
  starts integer not null default 0,
  expected_goals numeric(8,3),
  expected_assists numeric(8,3),
  expected_goal_involvements numeric(8,3),
  expected_goals_conceded numeric(8,3),
  ict_index numeric(8,3),
  influence numeric(8,3),
  creativity numeric(8,3),
  threat numeric(8,3),
  tackles integer not null default 0,
  recoveries integer not null default 0,
  clearances_blocks_interceptions integer not null default 0,
  news text not null default ''::text,
  news_added_at timestamp with time zone
);
create table fpl_cortex.players (
  id uuid not null default gen_random_uuid(),
  first_name text,
  second_name text,
  web_name text not null,
  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now(),
  identity_key text
);
create table fpl_cortex.prediction_outcomes (
  id uuid not null default gen_random_uuid(),
  prediction_id uuid not null,
  actual_points numeric(7,3) not null,
  actual_minutes integer not null,
  points_error numeric(8,3) not null,
  absolute_error numeric(8,3) not null,
  evaluated_at timestamp with time zone not null default now(),
  source_payload jsonb not null default '{}'::jsonb
);
create table fpl_cortex.seasons (
  id smallint not null generated by default as identity,
  code text not null,
  start_date date,
  end_date date,
  is_current boolean not null default false,
  created_at timestamp with time zone not null default now()
);
create table fpl_cortex.squad_snapshot_players (
  id uuid not null default gen_random_uuid(),
  snapshot_id uuid not null,
  player_season_id uuid not null,
  position_in_squad smallint not null,
  multiplier smallint not null default 1,
  is_captain boolean not null default false,
  is_vice_captain boolean not null default false,
  purchase_price_tenths smallint,
  selling_price_tenths smallint
);
create table fpl_cortex.squad_snapshots (
  id uuid not null default gen_random_uuid(),
  manager_season_id uuid not null,
  gameweek smallint not null,
  snapshot_type text not null default 'deadline'::text,
  captured_at timestamp with time zone not null default now(),
  event_transfers integer,
  event_transfers_cost integer,
  bank_tenths integer,
  team_value_tenths integer,
  free_transfers smallint,
  active_chip text,
  source_payload jsonb not null default '{}'::jsonb
);
create table fpl_cortex.sync_runs (
  id uuid not null default gen_random_uuid(),
  manager_season_id uuid,
  sync_scope text not null,
  status text not null default 'running'::text,
  started_at timestamp with time zone not null default now(),
  completed_at timestamp with time zone,
  records_upserted jsonb not null default '{}'::jsonb,
  error_message text,
  source_metadata jsonb not null default '{}'::jsonb
);
create table fpl_cortex.system_state (
  key text not null,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamp with time zone not null default now()
);
create table fpl_cortex.teams (
  id uuid not null default gen_random_uuid(),
  season_id smallint not null,
  fpl_team_id integer not null,
  name text not null,
  short_name character varying(3) not null,
  strength_overall_home smallint,
  strength_overall_away smallint,
  strength_attack_home smallint,
  strength_attack_away smallint,
  strength_defence_home smallint,
  strength_defence_away smallint,
  created_at timestamp with time zone not null default now()
);
alter table fpl_cortex.sync_runs add constraint sync_runs_pkey PRIMARY KEY (id);
alter table fpl_cortex.players add constraint players_pkey PRIMARY KEY (id);
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_pkey PRIMARY KEY (id);
alter table fpl_cortex.decisions add constraint decisions_pkey PRIMARY KEY (id);
alter table fpl_cortex.seasons add constraint seasons_pkey PRIMARY KEY (id);
alter table fpl_cortex.player_seasons add constraint player_seasons_pkey PRIMARY KEY (id);
alter table fpl_cortex.squad_snapshot_players add constraint squad_snapshot_players_pkey PRIMARY KEY (id);
alter table fpl_cortex.decision_runs add constraint decision_runs_pkey PRIMARY KEY (id);
alter table fpl_cortex.system_state add constraint system_state_pkey PRIMARY KEY (key);
alter table fpl_cortex.community_evidence add constraint community_evidence_pkey PRIMARY KEY (id);
alter table fpl_cortex.decision_evaluations add constraint decision_evaluations_pkey PRIMARY KEY (id);
alter table fpl_cortex.managers add constraint managers_pkey PRIMARY KEY (id);
alter table fpl_cortex.player_gameweek_stats add constraint player_gameweek_stats_pkey PRIMARY KEY (id);
alter table fpl_cortex.gameweek_results add constraint gameweek_results_pkey PRIMARY KEY (id);
alter table fpl_cortex.teams add constraint teams_pkey PRIMARY KEY (id);
alter table fpl_cortex.manager_seasons add constraint manager_seasons_pkey PRIMARY KEY (id);
alter table fpl_cortex.fixtures add constraint fixtures_pkey PRIMARY KEY (id);
alter table fpl_cortex.manager_transfers add constraint manager_transfers_pkey PRIMARY KEY (id);
alter table fpl_cortex.model_versions add constraint model_versions_pkey PRIMARY KEY (id);
alter table fpl_cortex.prediction_outcomes add constraint prediction_outcomes_pkey PRIMARY KEY (id);
alter table fpl_cortex.player_predictions add constraint player_predictions_pkey PRIMARY KEY (id);
alter table fpl_cortex.manager_seasons add constraint manager_seasons_id_season_id_key UNIQUE (id, season_id);
alter table fpl_cortex.community_evidence add constraint community_evidence_url_key UNIQUE (url);
alter table fpl_cortex.player_predictions add constraint player_predictions_manager_season_id_player_season_id_gamew_key UNIQUE (manager_season_id, player_season_id, gameweek, predicted_at);
alter table fpl_cortex.teams add constraint teams_season_id_fpl_team_id_key UNIQUE (season_id, fpl_team_id);
alter table fpl_cortex.prediction_outcomes add constraint prediction_outcomes_prediction_id_key UNIQUE (prediction_id);
alter table fpl_cortex.decisions add constraint decisions_decision_run_id_rank_order_key UNIQUE (decision_run_id, rank_order);
alter table fpl_cortex.player_gameweek_stats add constraint player_gameweek_stats_player_season_id_gameweek_key UNIQUE (player_season_id, gameweek);
alter table fpl_cortex.fixtures add constraint fixtures_season_id_fpl_fixture_id_key UNIQUE (season_id, fpl_fixture_id);
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_manager_season_id_gameweek_snapshot_type_ca_key UNIQUE (manager_season_id, gameweek, snapshot_type, captured_at);
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_id_manager_season_id_gameweek_key UNIQUE (id, manager_season_id, gameweek);
alter table fpl_cortex.managers add constraint managers_fpl_manager_id_key UNIQUE (fpl_manager_id);
alter table fpl_cortex.player_seasons add constraint player_seasons_season_fpl_player_unique UNIQUE (season_id, fpl_player_id);
alter table fpl_cortex.seasons add constraint seasons_code_key UNIQUE (code);
alter table fpl_cortex.teams add constraint teams_id_season_id_key UNIQUE (id, season_id);
alter table fpl_cortex.manager_seasons add constraint manager_seasons_manager_id_season_id_key UNIQUE (manager_id, season_id);
alter table fpl_cortex.player_seasons add constraint player_seasons_player_id_season_id_key UNIQUE (player_id, season_id);
alter table fpl_cortex.gameweek_results add constraint gameweek_results_manager_season_id_gameweek_key UNIQUE (manager_season_id, gameweek);
alter table fpl_cortex.squad_snapshot_players add constraint squad_snapshot_players_snapshot_id_player_season_id_key UNIQUE (snapshot_id, player_season_id);
alter table fpl_cortex.squad_snapshot_players add constraint squad_snapshot_players_snapshot_id_position_in_squad_key UNIQUE (snapshot_id, position_in_squad);
alter table fpl_cortex.model_versions add constraint model_versions_model_key_version_key UNIQUE (model_key, version);
alter table fpl_cortex.fixtures add constraint fixtures_id_season_id_key UNIQUE (id, season_id);
alter table fpl_cortex.player_seasons add constraint player_seasons_id_season_id_key UNIQUE (id, season_id);
alter table fpl_cortex.decision_evaluations add constraint decision_evaluations_decision_id_key UNIQUE (decision_id);
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_free_transfers_check CHECK ((free_transfers >= 0));
alter table fpl_cortex.teams add constraint teams_fpl_team_id_check CHECK ((fpl_team_id > 0));
alter table fpl_cortex.seasons add constraint seasons_check CHECK (((start_date IS NULL) OR (end_date IS NULL) OR (start_date <= end_date)));
alter table fpl_cortex.managers add constraint managers_fpl_manager_id_check CHECK ((fpl_manager_id > 0));
alter table fpl_cortex.manager_seasons add constraint manager_seasons_started_gameweek_check CHECK (((started_gameweek >= 1) AND (started_gameweek <= 38)));
alter table fpl_cortex.player_seasons add constraint player_seasons_element_type_check CHECK (((element_type >= 1) AND (element_type <= 4)));
alter table fpl_cortex.player_seasons add constraint player_seasons_now_cost_tenths_check CHECK ((now_cost_tenths >= 0));
alter table fpl_cortex.player_seasons add constraint player_seasons_chance_of_playing_next_round_check CHECK (((chance_of_playing_next_round >= 0) AND (chance_of_playing_next_round <= 100)));
alter table fpl_cortex.player_seasons add constraint player_seasons_minutes_check CHECK ((minutes >= 0));
alter table fpl_cortex.fixtures add constraint fixtures_fpl_fixture_id_check CHECK ((fpl_fixture_id > 0));
alter table fpl_cortex.fixtures add constraint fixtures_gameweek_check CHECK (((gameweek >= 1) AND (gameweek <= 38)));
alter table fpl_cortex.fixtures add constraint fixtures_difficulty_home_check CHECK (((difficulty_home >= 1) AND (difficulty_home <= 5)));
alter table fpl_cortex.fixtures add constraint fixtures_difficulty_away_check CHECK (((difficulty_away >= 1) AND (difficulty_away <= 5)));
alter table fpl_cortex.fixtures add constraint fixtures_check CHECK ((team_h_id <> team_a_id));
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_gameweek_check CHECK (((gameweek >= 1) AND (gameweek <= 38)));
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_snapshot_type_check CHECK ((snapshot_type = ANY (ARRAY['deadline'::text, 'pre_deadline'::text, 'post_deadline'::text, 'manual'::text, 'live'::text])));
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_event_transfers_check CHECK ((event_transfers >= 0));
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_event_transfers_cost_check CHECK ((event_transfers_cost >= 0));
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_bank_tenths_check CHECK ((bank_tenths >= 0));
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_team_value_tenths_check CHECK ((team_value_tenths >= 0));
alter table fpl_cortex.seasons add constraint seasons_code_check CHECK ((code ~ '^[0-9]{4}/[0-9]{2}$'::text));
alter table fpl_cortex.squad_snapshot_players add constraint squad_snapshot_players_position_in_squad_check CHECK (((position_in_squad >= 1) AND (position_in_squad <= 15)));
alter table fpl_cortex.squad_snapshot_players add constraint squad_snapshot_players_multiplier_check CHECK (((multiplier >= 0) AND (multiplier <= 3)));
alter table fpl_cortex.squad_snapshot_players add constraint squad_snapshot_players_purchase_price_tenths_check CHECK ((purchase_price_tenths >= 0));
alter table fpl_cortex.squad_snapshot_players add constraint squad_snapshot_players_selling_price_tenths_check CHECK ((selling_price_tenths >= 0));
alter table fpl_cortex.squad_snapshot_players add constraint squad_snapshot_players_check CHECK ((NOT (is_captain AND is_vice_captain)));
alter table fpl_cortex.gameweek_results add constraint gameweek_results_gameweek_check CHECK (((gameweek >= 1) AND (gameweek <= 38)));
alter table fpl_cortex.gameweek_results add constraint gameweek_results_transfers_made_check CHECK ((transfers_made >= 0));
alter table fpl_cortex.gameweek_results add constraint gameweek_results_transfer_cost_check CHECK ((transfer_cost >= 0));
alter table fpl_cortex.gameweek_results add constraint gameweek_results_overall_rank_check CHECK ((overall_rank > 0));
alter table fpl_cortex.gameweek_results add constraint gameweek_results_gameweek_rank_check CHECK ((gameweek_rank > 0));
alter table fpl_cortex.gameweek_results add constraint gameweek_results_team_value_tenths_check CHECK ((team_value_tenths >= 0));
alter table fpl_cortex.gameweek_results add constraint gameweek_results_bank_tenths_check CHECK ((bank_tenths >= 0));
alter table fpl_cortex.manager_transfers add constraint manager_transfers_gameweek_check CHECK (((gameweek >= 1) AND (gameweek <= 38)));
alter table fpl_cortex.manager_transfers add constraint manager_transfers_selling_price_tenths_check CHECK ((selling_price_tenths >= 0));
alter table fpl_cortex.manager_transfers add constraint manager_transfers_purchase_price_tenths_check CHECK ((purchase_price_tenths >= 0));
alter table fpl_cortex.manager_transfers add constraint manager_transfers_check CHECK ((player_out_season_id <> player_in_season_id));
alter table fpl_cortex.decision_runs add constraint decision_runs_gameweek_check CHECK (((gameweek >= 1) AND (gameweek <= 38)));
alter table fpl_cortex.decision_runs add constraint decision_runs_decision_type_check CHECK ((decision_type = ANY (ARRAY['transfer'::text, 'starting_xi'::text, 'captain'::text, 'chip'::text, 'hit'::text, 'squad'::text, 'rank_strategy'::text, 'other'::text])));
alter table fpl_cortex.decision_runs add constraint decision_runs_status_check CHECK ((status = ANY (ARRAY['generated'::text, 'accepted'::text, 'rejected'::text, 'partially_accepted'::text, 'superseded'::text])));
alter table fpl_cortex.decisions add constraint decisions_rank_order_check CHECK ((rank_order > 0));
alter table fpl_cortex.decisions add constraint decisions_confidence_check CHECK (((confidence >= (0)::numeric) AND (confidence <= (1)::numeric)));
alter table fpl_cortex.player_predictions add constraint player_predictions_gameweek_check CHECK (((gameweek >= 1) AND (gameweek <= 38)));
alter table fpl_cortex.player_predictions add constraint player_predictions_confidence_check CHECK (((confidence >= (0)::numeric) AND (confidence <= (1)::numeric)));
alter table fpl_cortex.player_predictions add constraint player_predictions_minutes_probability_check CHECK (((minutes_probability >= (0)::numeric) AND (minutes_probability <= (1)::numeric)));
alter table fpl_cortex.player_predictions add constraint player_predictions_check CHECK (((floor_points IS NULL) OR (ceiling_points IS NULL) OR (floor_points <= ceiling_points)));
alter table fpl_cortex.prediction_outcomes add constraint prediction_outcomes_actual_minutes_check CHECK ((actual_minutes >= 0));
alter table fpl_cortex.prediction_outcomes add constraint prediction_outcomes_absolute_error_check CHECK ((absolute_error >= (0)::numeric));
alter table fpl_cortex.decision_evaluations add constraint decision_evaluations_evaluated_gameweek_check CHECK (((evaluated_gameweek >= 1) AND (evaluated_gameweek <= 38)));
alter table fpl_cortex.player_seasons add constraint player_seasons_fpl_player_id_check CHECK ((fpl_player_id > 0));
alter table fpl_cortex.sync_runs add constraint sync_runs_sync_scope_check CHECK ((sync_scope = ANY (ARRAY['bootstrap'::text, 'manager'::text, 'full'::text])));
alter table fpl_cortex.sync_runs add constraint sync_runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'succeeded'::text, 'partial'::text, 'failed'::text])));
alter table fpl_cortex.player_gameweek_stats add constraint player_gameweek_stats_gameweek_check CHECK (((gameweek >= 1) AND (gameweek <= 38)));
alter table fpl_cortex.player_gameweek_stats add constraint player_gameweek_stats_minutes_check CHECK ((minutes >= 0));
alter table fpl_cortex.decisions add constraint decisions_subject_player_season_id_fkey FOREIGN KEY (subject_player_season_id) REFERENCES fpl_cortex.player_seasons(id) ON DELETE SET NULL;
alter table fpl_cortex.decision_evaluations add constraint decision_evaluations_decision_id_fkey FOREIGN KEY (decision_id) REFERENCES fpl_cortex.decisions(id) ON DELETE CASCADE;
alter table fpl_cortex.teams add constraint teams_season_id_fkey FOREIGN KEY (season_id) REFERENCES fpl_cortex.seasons(id) ON DELETE CASCADE;
alter table fpl_cortex.manager_seasons add constraint manager_seasons_season_id_fkey FOREIGN KEY (season_id) REFERENCES fpl_cortex.seasons(id) ON DELETE RESTRICT;
alter table fpl_cortex.player_gameweek_stats add constraint player_gameweek_stats_player_season_id_fkey FOREIGN KEY (player_season_id) REFERENCES fpl_cortex.player_seasons(id) ON DELETE CASCADE;
alter table fpl_cortex.fixtures add constraint fixtures_team_a_id_season_id_fkey FOREIGN KEY (team_a_id, season_id) REFERENCES fpl_cortex.teams(id, season_id) ON DELETE RESTRICT;
alter table fpl_cortex.fixtures add constraint fixtures_team_h_id_season_id_fkey FOREIGN KEY (team_h_id, season_id) REFERENCES fpl_cortex.teams(id, season_id) ON DELETE RESTRICT;
alter table fpl_cortex.player_predictions add constraint player_predictions_manager_season_id_fkey FOREIGN KEY (manager_season_id) REFERENCES fpl_cortex.manager_seasons(id) ON DELETE CASCADE;
alter table fpl_cortex.player_predictions add constraint player_predictions_player_season_id_fkey FOREIGN KEY (player_season_id) REFERENCES fpl_cortex.player_seasons(id) ON DELETE RESTRICT;
alter table fpl_cortex.player_predictions add constraint player_predictions_model_version_id_fkey FOREIGN KEY (model_version_id) REFERENCES fpl_cortex.model_versions(id) ON DELETE SET NULL;
alter table fpl_cortex.player_predictions add constraint player_predictions_decision_run_id_fkey FOREIGN KEY (decision_run_id) REFERENCES fpl_cortex.decision_runs(id) ON DELETE SET NULL;
alter table fpl_cortex.managers add constraint managers_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
alter table fpl_cortex.manager_seasons add constraint manager_seasons_manager_id_fkey FOREIGN KEY (manager_id) REFERENCES fpl_cortex.managers(id) ON DELETE CASCADE;
alter table fpl_cortex.fixtures add constraint fixtures_season_id_fkey FOREIGN KEY (season_id) REFERENCES fpl_cortex.seasons(id) ON DELETE CASCADE;
alter table fpl_cortex.manager_transfers add constraint manager_transfers_player_out_season_id_fkey FOREIGN KEY (player_out_season_id) REFERENCES fpl_cortex.player_seasons(id) ON DELETE RESTRICT;
alter table fpl_cortex.manager_transfers add constraint manager_transfers_player_in_season_id_fkey FOREIGN KEY (player_in_season_id) REFERENCES fpl_cortex.player_seasons(id) ON DELETE RESTRICT;
alter table fpl_cortex.manager_transfers add constraint manager_transfers_manager_season_id_fkey FOREIGN KEY (manager_season_id) REFERENCES fpl_cortex.manager_seasons(id) ON DELETE CASCADE;
alter table fpl_cortex.gameweek_results add constraint gameweek_results_manager_season_id_fkey FOREIGN KEY (manager_season_id) REFERENCES fpl_cortex.manager_seasons(id) ON DELETE CASCADE;
alter table fpl_cortex.squad_snapshot_players add constraint squad_snapshot_players_player_season_id_fkey FOREIGN KEY (player_season_id) REFERENCES fpl_cortex.player_seasons(id) ON DELETE RESTRICT;
alter table fpl_cortex.player_seasons add constraint player_seasons_team_id_fkey FOREIGN KEY (team_id) REFERENCES fpl_cortex.teams(id) ON DELETE SET NULL;
alter table fpl_cortex.prediction_outcomes add constraint prediction_outcomes_prediction_id_fkey FOREIGN KEY (prediction_id) REFERENCES fpl_cortex.player_predictions(id) ON DELETE CASCADE;
alter table fpl_cortex.sync_runs add constraint sync_runs_manager_season_id_fkey FOREIGN KEY (manager_season_id) REFERENCES fpl_cortex.manager_seasons(id) ON DELETE CASCADE;
alter table fpl_cortex.squad_snapshot_players add constraint squad_snapshot_players_snapshot_id_fkey FOREIGN KEY (snapshot_id) REFERENCES fpl_cortex.squad_snapshots(id) ON DELETE CASCADE;
alter table fpl_cortex.decision_runs add constraint decision_runs_manager_season_id_fkey FOREIGN KEY (manager_season_id) REFERENCES fpl_cortex.manager_seasons(id) ON DELETE CASCADE;
alter table fpl_cortex.decision_runs add constraint decision_runs_model_version_id_fkey FOREIGN KEY (model_version_id) REFERENCES fpl_cortex.model_versions(id) ON DELETE SET NULL;
alter table fpl_cortex.decision_runs add constraint decision_runs_input_snapshot_id_fkey FOREIGN KEY (input_snapshot_id) REFERENCES fpl_cortex.squad_snapshots(id) ON DELETE SET NULL;
alter table fpl_cortex.player_seasons add constraint player_seasons_season_id_fkey FOREIGN KEY (season_id) REFERENCES fpl_cortex.seasons(id) ON DELETE CASCADE;
alter table fpl_cortex.player_seasons add constraint player_seasons_player_id_fkey FOREIGN KEY (player_id) REFERENCES fpl_cortex.players(id) ON DELETE CASCADE;
alter table fpl_cortex.squad_snapshots add constraint squad_snapshots_manager_season_id_fkey FOREIGN KEY (manager_season_id) REFERENCES fpl_cortex.manager_seasons(id) ON DELETE CASCADE;
alter table fpl_cortex.decisions add constraint decisions_target_player_season_id_fkey FOREIGN KEY (target_player_season_id) REFERENCES fpl_cortex.player_seasons(id) ON DELETE SET NULL;
alter table fpl_cortex.decisions add constraint decisions_decision_run_id_fkey FOREIGN KEY (decision_run_id) REFERENCES fpl_cortex.decision_runs(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX seasons_one_current_idx ON fpl_cortex.seasons USING btree (is_current) WHERE is_current;
CREATE INDEX managers_owner_user_idx ON fpl_cortex.managers USING btree (owner_user_id);
CREATE INDEX player_seasons_season_team_idx ON fpl_cortex.player_seasons USING btree (season_id, team_id);
CREATE INDEX player_seasons_season_position_idx ON fpl_cortex.player_seasons USING btree (season_id, element_type);
CREATE INDEX decision_runs_input_snapshot_idx ON fpl_cortex.decision_runs USING btree (input_snapshot_id);
CREATE INDEX fixtures_season_gw_idx ON fpl_cortex.fixtures USING btree (season_id, gameweek);
CREATE INDEX fixtures_kickoff_idx ON fpl_cortex.fixtures USING btree (kickoff_time);
CREATE INDEX squad_snapshots_manager_gw_idx ON fpl_cortex.squad_snapshots USING btree (manager_season_id, gameweek DESC, captured_at DESC);
CREATE UNIQUE INDEX squad_snapshot_one_captain_idx ON fpl_cortex.squad_snapshot_players USING btree (snapshot_id) WHERE is_captain;
CREATE UNIQUE INDEX squad_snapshot_one_vice_idx ON fpl_cortex.squad_snapshot_players USING btree (snapshot_id) WHERE is_vice_captain;
CREATE INDEX gameweek_results_rank_idx ON fpl_cortex.gameweek_results USING btree (manager_season_id, gameweek);
CREATE INDEX manager_transfers_manager_gw_idx ON fpl_cortex.manager_transfers USING btree (manager_season_id, gameweek);
CREATE INDEX decision_runs_manager_gw_idx ON fpl_cortex.decision_runs USING btree (manager_season_id, gameweek, decision_type);
CREATE INDEX decisions_run_idx ON fpl_cortex.decisions USING btree (decision_run_id);
CREATE INDEX player_predictions_gw_player_idx ON fpl_cortex.player_predictions USING btree (gameweek, player_season_id);
CREATE INDEX player_predictions_manager_idx ON fpl_cortex.player_predictions USING btree (manager_season_id, gameweek);
CREATE INDEX decision_runs_model_version_idx ON fpl_cortex.decision_runs USING btree (model_version_id);
CREATE INDEX decisions_subject_player_idx ON fpl_cortex.decisions USING btree (subject_player_season_id);
CREATE INDEX decisions_target_player_idx ON fpl_cortex.decisions USING btree (target_player_season_id);
CREATE INDEX fixtures_team_a_season_idx ON fpl_cortex.fixtures USING btree (team_a_id, season_id);
CREATE INDEX fixtures_team_h_season_idx ON fpl_cortex.fixtures USING btree (team_h_id, season_id);
CREATE INDEX manager_seasons_season_idx ON fpl_cortex.manager_seasons USING btree (season_id);
CREATE INDEX manager_transfers_player_in_idx ON fpl_cortex.manager_transfers USING btree (player_in_season_id);
CREATE INDEX manager_transfers_player_out_idx ON fpl_cortex.manager_transfers USING btree (player_out_season_id);
CREATE INDEX player_predictions_decision_run_idx ON fpl_cortex.player_predictions USING btree (decision_run_id);
CREATE INDEX player_predictions_model_version_idx ON fpl_cortex.player_predictions USING btree (model_version_id);
CREATE INDEX player_predictions_player_season_idx ON fpl_cortex.player_predictions USING btree (player_season_id);
CREATE INDEX player_seasons_team_idx ON fpl_cortex.player_seasons USING btree (team_id);
CREATE INDEX squad_snapshot_players_player_season_idx ON fpl_cortex.squad_snapshot_players USING btree (player_season_id);
CREATE INDEX player_gameweek_stats_gw_idx ON fpl_cortex.player_gameweek_stats USING btree (gameweek, player_season_id);
CREATE INDEX player_gameweek_stats_player_gw_idx ON fpl_cortex.player_gameweek_stats USING btree (player_season_id, gameweek DESC);
CREATE INDEX sync_runs_manager_started_idx ON fpl_cortex.sync_runs USING btree (manager_season_id, started_at DESC);
CREATE INDEX squad_snapshot_players_snapshot_idx ON fpl_cortex.squad_snapshot_players USING btree (snapshot_id);
CREATE UNIQUE INDEX manager_transfers_idempotency_idx ON fpl_cortex.manager_transfers USING btree (manager_season_id, transfer_time, player_out_season_id, player_in_season_id);
CREATE UNIQUE INDEX players_identity_key_unique ON fpl_cortex.players USING btree (identity_key);
CREATE INDEX community_evidence_published_idx ON fpl_cortex.community_evidence USING btree (published_at DESC);
CREATE OR REPLACE FUNCTION fpl_cortex.claim_manager(p_fpl_manager_id bigint, p_owner_user_id uuid, p_display_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'fpl_cortex'
AS $function$
DECLARE
  claimed_manager_id uuid;
BEGIN
  INSERT INTO fpl_cortex.managers (fpl_manager_id, owner_user_id, display_name)
  VALUES (p_fpl_manager_id, p_owner_user_id, p_display_name)
  ON CONFLICT (fpl_manager_id) DO UPDATE
    SET owner_user_id = EXCLUDED.owner_user_id,
        display_name = COALESCE(EXCLUDED.display_name, managers.display_name),
        updated_at = now()
    WHERE managers.owner_user_id IS NULL
       OR managers.owner_user_id = EXCLUDED.owner_user_id
  RETURNING id INTO claimed_manager_id;

  IF claimed_manager_id IS NULL THEN
    RAISE EXCEPTION 'This FPL team is already linked to another account.'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN claimed_manager_id;
END;
$function$
;
CREATE OR REPLACE FUNCTION fpl_cortex.sync_manager_profile(p_fpl_manager_id bigint, p_display_name text)
 RETURNS uuid
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'fpl_cortex'
AS $function$
  INSERT INTO fpl_cortex.managers (fpl_manager_id, display_name)
  VALUES (p_fpl_manager_id, p_display_name)
  ON CONFLICT (fpl_manager_id) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        updated_at = now()
  RETURNING id;
$function$
;
alter table fpl_cortex.managers enable row level security;
alter table fpl_cortex.manager_seasons enable row level security;
alter table fpl_cortex.seasons enable row level security;
alter table fpl_cortex.teams enable row level security;
alter table fpl_cortex.players enable row level security;
alter table fpl_cortex.fixtures enable row level security;
alter table fpl_cortex.squad_snapshots enable row level security;
alter table fpl_cortex.squad_snapshot_players enable row level security;
alter table fpl_cortex.gameweek_results enable row level security;
alter table fpl_cortex.manager_transfers enable row level security;
alter table fpl_cortex.decision_runs enable row level security;
alter table fpl_cortex.model_versions enable row level security;
alter table fpl_cortex.decisions enable row level security;
alter table fpl_cortex.player_predictions enable row level security;
alter table fpl_cortex.prediction_outcomes enable row level security;
alter table fpl_cortex.decision_evaluations enable row level security;
alter table fpl_cortex.player_gameweek_stats enable row level security;
alter table fpl_cortex.sync_runs enable row level security;
alter table fpl_cortex.community_evidence enable row level security;
alter table fpl_cortex.player_seasons enable row level security;
alter table fpl_cortex.system_state enable row level security;
grant usage on schema fpl_cortex to anon, authenticated, service_role;
grant all privileges on all tables in schema fpl_cortex to service_role;
grant all privileges on all sequences in schema fpl_cortex to service_role;
