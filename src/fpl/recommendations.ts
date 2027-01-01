export type GameweekSignals = {
  id: number;
  points_per_game: number;
  form: number;
  expected_goal_involvements_per_start: number;
  fixture_ease: number;
  team_form?: number;
  opponent_defence_form?: number;
  influence_per_90?: number;
  set_piece_involvement: number;
  availability: number;
  minutes: number;
  rotation_security?: number;
};

export type GameweekScore = {
  score: number;
  components: {
    season_output: number;
    recent_form: number;
    attacking_involvement: number;
    target_fixtures: number;
    team_form: number;
    opponent_defence_form: number;
    influence_per_90: number;
    set_piece_involvement: number;
    availability: number;
    minutes_reliability: number;
    rotation_security: number;
  };
};

export const gameweekScoreWeights = {
  season_output: 0.23,
  recent_form: 0.20,
  attacking_involvement: 0.15,
  target_fixtures: 0.11,
  team_form: 0.07,
  opponent_defence_form: 0.08,
  influence_per_90: 0.07,
  set_piece_involvement: 0.03,
  rotation_security: 0.06
} as const;

function percentile(value: number, population: number[]): number {
  if (population.length < 2) return 50;
  const below = population.filter(candidate => candidate < value).length;
  const equal = population.filter(candidate => candidate === value).length;
  return ((below + (equal - 1) / 2) / (population.length - 1)) * 100;
}

export function scoreGameweekPlayers(players: GameweekSignals[]): Map<number, GameweekScore> {
  const populations = {
    season_output: players.map(player => player.points_per_game),
    recent_form: players.map(player => player.form),
    attacking_involvement: players.map(player => player.expected_goal_involvements_per_start),
    target_fixtures: players.map(player => player.fixture_ease),
    set_piece_involvement: players.map(player => player.set_piece_involvement)
  };

  return new Map(players.map(player => {
    const components = {
      season_output: percentile(player.points_per_game, populations.season_output),
      recent_form: percentile(player.form, populations.recent_form),
      attacking_involvement: percentile(
        player.expected_goal_involvements_per_start,
        populations.attacking_involvement
      ),
      target_fixtures: percentile(player.fixture_ease, populations.target_fixtures),
      team_form: Math.max(0, Math.min(100, player.team_form ?? 50)),
      opponent_defence_form: Math.max(0, Math.min(100, player.opponent_defence_form ?? 50)),
      influence_per_90: Math.max(0, Math.min(100, player.influence_per_90 ?? 50)),
      set_piece_involvement: percentile(
        player.set_piece_involvement,
        populations.set_piece_involvement
      ),
      availability: Math.max(0, Math.min(1, player.availability)),
      minutes_reliability: Math.max(0, Math.min(1, player.minutes / 900)),
      rotation_security: Math.max(0, Math.min(100, player.rotation_security ?? 50))
    };
    const weightedEvidence = components.season_output * gameweekScoreWeights.season_output
      + components.recent_form * gameweekScoreWeights.recent_form
      + components.attacking_involvement * gameweekScoreWeights.attacking_involvement
      + components.target_fixtures * gameweekScoreWeights.target_fixtures
      + components.team_form * gameweekScoreWeights.team_form
      + components.opponent_defence_form * gameweekScoreWeights.opponent_defence_form
      + components.influence_per_90 * gameweekScoreWeights.influence_per_90
      + components.set_piece_involvement * gameweekScoreWeights.set_piece_involvement
      + components.rotation_security * gameweekScoreWeights.rotation_security;
    const minutesFloor = 0.65 + 0.35 * Math.sqrt(components.minutes_reliability);
    const score = weightedEvidence * components.availability * minutesFloor;
    return [player.id, { score: Math.round(score * 10) / 10, components }];
  }));
}
