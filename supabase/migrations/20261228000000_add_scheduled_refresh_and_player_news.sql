alter table fpl_cortex.player_seasons
  add column if not exists news text not null default '',
  add column if not exists news_added_at timestamptz;

create table if not exists fpl_cortex.system_state (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table fpl_cortex.system_state enable row level security;
