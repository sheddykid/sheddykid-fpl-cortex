export type LinkedManager = {
  fpl_manager_id: number | string;
};

export function selectLinkedManager<T extends LinkedManager>(
  managers: T[],
  requestedManagerId?: number
): T {
  if (!managers.length) {
    throw new Error("No FPL team is linked to this account. Link one through POST /api/managers.");
  }
  if (requestedManagerId !== undefined) {
    const manager = managers.find(row => Number(row.fpl_manager_id) === requestedManagerId);
    if (!manager) throw new Error("That FPL team is not linked to this account.");
    return manager;
  }
  if (managers.length > 1) {
    throw new Error("Multiple FPL teams are linked to this account. Supply the desired team_id.");
  }
  return managers[0];
}
