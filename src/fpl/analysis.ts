export type ScoringPlayer = {
  id: number;
  element_type: number;
  points_per_game: string | number;
  minutes: number;
  status: string;
  chance_of_playing_next_round: number | null;
};

export type StartingXI<T extends ScoringPlayer = ScoringPlayer> = {
  formation: string;
  lineup: T[];
  bench: T[];
  score: number;
};

export function availabilityProbability(player: ScoringPlayer): number {
  if (player.chance_of_playing_next_round !== null) {
    return Math.max(0, Math.min(100, player.chance_of_playing_next_round)) / 100;
  }
  return player.status === "a" ? 1 : 0;
}

export function selectionScore(player: ScoringPlayer): number {
  const pointsPerGame = Number(player.points_per_game);
  const minutesCoverage = Math.max(0, Math.min(1, player.minutes / 900));
  return (Number.isFinite(pointsPerGame) ? pointsPerGame : 0)
    * minutesCoverage
    * availabilityProbability(player);
}

export function sellingPriceTenths(purchasePrice: number, currentPrice: number): number {
  return currentPrice > purchasePrice
    ? purchasePrice + Math.floor((currentPrice - purchasePrice) / 2)
    : currentPrice;
}

export type SetPieceOrders = {
  penalties_order: number | null;
  corners_and_indirect_freekicks_order: number | null;
  direct_freekicks_order: number | null;
};

export function setPieceRating(player: SetPieceOrders): { score: number; roles: string } {
  const orderScore = (order: number | null, weight: number) => order === null || order < 1
    ? 0
    : order === 1 ? weight : order === 2 ? weight / 2 : weight / 4;
  const ordinal = (order: number) => {
    const teen = order % 100;
    const suffix = teen >= 11 && teen <= 13 ? "th"
      : order % 10 === 1 ? "st"
      : order % 10 === 2 ? "nd"
      : order % 10 === 3 ? "rd"
      : "th";
    return `${order}${suffix}`;
  };
  const roles = [
    player.penalties_order ? `Penalties ${ordinal(player.penalties_order)}` : "",
    player.corners_and_indirect_freekicks_order ? `Corners / indirect free kicks ${ordinal(player.corners_and_indirect_freekicks_order)}` : "",
    player.direct_freekicks_order ? `Direct free kicks ${ordinal(player.direct_freekicks_order)}` : ""
  ].filter(Boolean);
  const score = orderScore(player.penalties_order, 4)
    + orderScore(player.corners_and_indirect_freekicks_order, 3)
    + orderScore(player.direct_freekicks_order, 3);
  return {
    score: Math.round(score * 10) / 10,
    roles: roles.length ? roles.join(" · ") : "No set-piece duties published"
  };
}

export function chooseStartingXI<T extends ScoringPlayer>(
  players: T[],
  scorePlayer: (player: T) => number = selectionScore
): StartingXI<T> | null {
  const byPosition = new Map<number, T[]>();
  for (const player of players) {
    const positionPlayers = byPosition.get(player.element_type) ?? [];
    positionPlayers.push(player);
    byPosition.set(player.element_type, positionPlayers);
  }
  for (const positionPlayers of byPosition.values()) {
    positionPlayers.sort((a, b) => scorePlayer(b) - scorePlayer(a) || a.id - b.id);
  }

  const goalkeepers = byPosition.get(1) ?? [];
  if (!goalkeepers.length) return null;

  let best: StartingXI<T> | null = null;
  for (let defenders = 3; defenders <= 5; defenders++) {
    for (let midfielders = 2; midfielders <= 5; midfielders++) {
      const forwards = 10 - defenders - midfielders;
      if (forwards < 1 || forwards > 3) continue;
      const groups = [
        [goalkeepers, 1],
        [byPosition.get(2) ?? [], defenders],
        [byPosition.get(3) ?? [], midfielders],
        [byPosition.get(4) ?? [], forwards]
      ] as const;
      if (groups.some(([available, required]) => available.length < required)) continue;

      const lineup = groups.flatMap(([available, required]) => available.slice(0, required));
      const score = lineup.reduce((total, player) => total + scorePlayer(player), 0);
      if (!best || score > best.score) {
        const selectedIds = new Set(lineup.map(player => player.id));
        const bench = players.filter(player => !selectedIds.has(player.id)).sort((left, right) => {
          if (left.element_type === 1) return -1;
          if (right.element_type === 1) return 1;
          return scorePlayer(right) - scorePlayer(left) || left.id - right.id;
        });
        best = {
          formation: `${defenders}-${midfielders}-${forwards}`,
          lineup,
          bench,
          score
        };
      }
    }
  }
  return best;
}


export function selectSquadComparison<T extends { id: number }>(
  players: T[],
  requestedId: number | undefined,
  scorePlayer: (player: T) => number
): { weakest: T | null; selected: T | null } {
  const weakest = players.slice().sort((left, right) =>
    scorePlayer(left) - scorePlayer(right) || left.id - right.id
  )[0] ?? null;
  const selected = requestedId === undefined
    ? weakest
    : players.find(player => player.id === requestedId) ?? weakest;
  return { weakest, selected };
}
