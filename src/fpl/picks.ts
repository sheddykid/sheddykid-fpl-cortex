export type FplGameweek = {
  id: number;
  finished: boolean;
};

function isPicksUnavailable(error: unknown): boolean {
  return error instanceof Error
    && error.name === "FplApiError"
    && "status" in error
    && (error.status === 404 || error.status === 403);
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
    if (!isPicksUnavailable(error) || !targetIsUnfinished) {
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

export function applyTransfersToPicks(
  picks: any[],
  transfers: any[],
  fromGameweek: number,
  throughGameweek: number
) {
  const next = picks.map(pick => ({ ...pick }));
  for (const transfer of transfers
    .filter(item => Number(item.event) > fromGameweek && Number(item.event) <= throughGameweek)
    .sort((left, right) => Number(left.event) - Number(right.event) || String(left.time ?? "").localeCompare(String(right.time ?? "")))) {
    const outgoingIndex = next.findIndex(pick => pick.element === transfer.element_out);
    if (outgoingIndex < 0) continue;
    next[outgoingIndex] = {
      ...next[outgoingIndex],
      element: transfer.element_in,
      purchase_price: transfer.element_in_cost ?? transfer.purchase_price ?? next[outgoingIndex].purchase_price,
      selling_price: transfer.element_out_cost ?? transfer.selling_price ?? next[outgoingIndex].selling_price
    };
  }
  return next;
}
