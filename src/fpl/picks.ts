export type FplGameweek = {
  id: number;
  finished: boolean;
};

function isFplNotFound(error: unknown): boolean {
  return error instanceof Error
    && error.name === "FplApiError"
    && "status" in error
    && error.status === 404;
}

export async function loadPicksWithFallback<T>(
  targetGameweek: number,
  gameweeks: FplGameweek[],
  loadPicks: (gameweek: number) => Promise<T>
): Promise<{ squadGameweek: number; result: T }> {
  try {
    return {
      squadGameweek: targetGameweek,
      result: await loadPicks(targetGameweek)
    };
  } catch (error) {
    const targetIsUnfinished = gameweeks.some(event =>
      event.id === targetGameweek && !event.finished
    );
    if (!isFplNotFound(error) || !targetIsUnfinished) {
      throw error;
    }

    const previousGameweek = gameweeks
      .filter(event => event.id < targetGameweek && event.finished)
      .sort((left, right) => right.id - left.id)[0];
    if (!previousGameweek) throw error;

    return {
      squadGameweek: previousGameweek.id,
      result: await loadPicks(previousGameweek.id)
    };
  }
}
