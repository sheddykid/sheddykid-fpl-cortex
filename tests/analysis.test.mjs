import assert from "node:assert/strict";
import test from "node:test";
import { availabilityProbability, chooseStartingXI, selectSquadComparison, selectionScore, sellingPriceTenths, setPieceRating } from "../src/fpl/analysis.ts";
import { selectLinkedManager } from "../src/fpl/ownership.ts";
import { FplApiError, fplGet } from "../src/fpl/api.ts";
import { loadPicksWithFallback } from "../src/fpl/picks.ts";
import { scoreGameweekPlayers } from "../src/fpl/recommendations.ts";

const player = (id, element_type, points_per_game, overrides = {}) => ({
  id,
  element_type,
  points_per_game,
  minutes: 1800,
  status: "a",
  chance_of_playing_next_round: null,
  ...overrides
});


test("squad replacement comparison uses the selected player and keeps the true weakest player separate", () => {
  const squad = [
    player(101, 4, "5"),
    player(102, 4, "8"),
    player(103, 4, "6")
  ];
  const score = candidate => Number(candidate.points_per_game);
  const initial = selectSquadComparison(squad, undefined, score);
  assert.equal(initial.weakest.id, 101);
  assert.equal(initial.selected.id, 101);

  const changed = selectSquadComparison(squad, 102, score);
  assert.equal(changed.selected.id, 102);
  assert.equal(changed.weakest.id, 101);

  const invalid = selectSquadComparison(squad, 999, score);
  assert.equal(invalid.selected.id, 101);
  assert.equal(invalid.weakest.id, 101);
});

test("selection score discounts low minutes and unavailable players", () => {
  assert.equal(selectionScore(player(1, 3, "6", { minutes: 450 })), 3);
  assert.equal(selectionScore(player(2, 3, "8", { chance_of_playing_next_round: 0 })), 0);
  assert.equal(availabilityProbability(player(3, 3, "5", { status: "i" })), 0);
});

test("starting XI obeys FPL formation limits and leaves unavailable players benched", () => {
  const squad = [
    player(1, 1, "4"),
    player(15, 1, "2"),
    ...Array.from({ length: 5 }, (_, index) => player(index + 2, 2, `${6 - index}`)),
    ...Array.from({ length: 5 }, (_, index) => player(index + 7, 3, `${5 - index}`)),
    player(12, 4, "9", { chance_of_playing_next_round: 0 }),
    player(13, 4, "4"),
    player(14, 4, "3")
  ];
  const result = chooseStartingXI(squad);

  assert.ok(result);
  assert.equal(result.lineup.length, 11);
  assert.match(result.formation, /^(3|4|5)-(2|3|4|5)-(1|2|3)$/);
  assert.ok(result.bench.some(candidate => candidate.id === 12));
  assert.equal(result.bench[0].element_type, 1);
});

test("starting XI returns null when the squad cannot form a legal lineup", () => {
  assert.equal(chooseStartingXI([player(1, 1, "5"), player(2, 2, "4")]), null);
});

test("starting XI can use a gameweek-specific player score", () => {
  const squad = [
    player(1, 1, "4"),
    player(15, 1, "2"),
    ...Array.from({ length: 5 }, (_, index) => player(index + 2, 2, "4")),
    ...Array.from({ length: 5 }, (_, index) => player(index + 7, 3, "4")),
    player(12, 4, "4"),
    player(13, 4, "4"),
    player(14, 4, "4")
  ];
  const result = chooseStartingXI(squad, candidate => candidate.id === 12 ? 100 : 1);

  assert.ok(result);
  assert.ok(result.lineup.some(candidate => candidate.id === 12));
});

test("gameweek recommendation scores reflect fixture evidence and availability", () => {
  const scores = scoreGameweekPlayers([
    { id: 1, points_per_game: 5, form: 5, expected_goal_involvements_per_start: 0.3, fixture_ease: 1, set_piece_involvement: 0, availability: 1, minutes: 900 },
    { id: 2, points_per_game: 5, form: 5, expected_goal_involvements_per_start: 0.3, fixture_ease: 0.2, set_piece_involvement: 0, availability: 1, minutes: 1800 },
    { id: 3, points_per_game: 5, form: 5, expected_goal_involvements_per_start: 0.3, fixture_ease: 0.5, set_piece_involvement: 0, availability: 0, minutes: 1800 },
    { id: 4, points_per_game: 5, form: 5, expected_goal_involvements_per_start: 0.3, fixture_ease: 1, set_piece_involvement: 0, availability: 1, minutes: 450 }
  ]);

  assert.ok(scores.get(1).score > scores.get(2).score);
  assert.ok(scores.get(1).score > scores.get(4).score);
  assert.equal(scores.get(3).score, 0);
});

test("selling price keeps the full loss and only half of a rounded-down gain", () => {
  assert.equal(sellingPriceTenths(75, 82), 78);
  assert.equal(sellingPriceTenths(75, 72), 72);
  assert.equal(sellingPriceTenths(75, 75), 75);
});

test("set-piece rating weights the published order and explains assigned roles", () => {
  assert.deepEqual(setPieceRating({
    penalties_order: 1,
    corners_and_indirect_freekicks_order: 2,
    direct_freekicks_order: 3
  }), {
    score: 6.3,
    roles: "Penalties 1st · Corners / indirect free kicks 2nd · Direct free kicks 3rd"
  });
  assert.deepEqual(setPieceRating({
    penalties_order: null,
    corners_and_indirect_freekicks_order: null,
    direct_freekicks_order: null
  }), { score: 0, roles: "No set-piece duties published" });
});

test("manager selection only accepts a team in the authenticated user's linked-manager set", () => {
  const owned = [{ fpl_manager_id: 123 }, { fpl_manager_id: 456 }];
  assert.equal(selectLinkedManager(owned, 456), owned[1]);
  assert.throws(() => selectLinkedManager(owned, 789), /not linked to this account/);
  assert.throws(() => selectLinkedManager(owned), /Supply the desired team_id/);
});

test("upcoming picks use the latest completed gameweek when FPL has not published them", async () => {
  const requested = [];
  const result = await loadPicksWithFallback(17, [
    { id: 16, finished: true },
    { id: 17, finished: false }
  ], async gameweek => {
    requested.push(gameweek);
    if (gameweek === 17) {
      throw Object.assign(new Error("FPL API HTTP 404"), { name: "FplApiError", status: 404 });
    }
    return { picks: [{ element: 1 }] };
  });

  assert.deepEqual(requested, [17, 16]);
  assert.equal(result.squadGameweek, 16);
  assert.equal(result.result.picks.length, 1);
});

test("missing picks for a finished gameweek do not silently fall back", async () => {
  const error = Object.assign(new Error("FPL API HTTP 404"), { name: "FplApiError", status: 404 });
  await assert.rejects(
    loadPicksWithFallback(15, [{ id: 15, finished: true }], async () => { throw error; }),
    error
  );
});

test("non-404 FPL errors do not fall back to an older squad", async () => {
  const error = Object.assign(new Error("FPL API HTTP 503"), { name: "FplApiError", status: 503 });
  const requested = [];

  await assert.rejects(
    loadPicksWithFallback(17, [
      { id: 16, finished: true },
      { id: 17, finished: false }
    ], async gameweek => {
      requested.push(gameweek);
      throw error;
    }),
    error
  );
  assert.deepEqual(requested, [17]);
});

test("FPL 404 responses are surfaced without retrying", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response(null, { status: 404 });
  };

  try {
    await assert.rejects(
      fplGet("entry/2451350/event/17/picks/"),
      error => error instanceof FplApiError && error.status === 404
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
