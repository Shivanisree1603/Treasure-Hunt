/*
 * =============================================================================
 * rules.test.ts — Automated unit tests for the TypeScript rules engine
 * =============================================================================
 *
 * Run with:
 *   npm test
 *   (or: node --experimental-strip-types --test src/rules.test.ts)
 *
 * Uses Node's built-in test runner (node:test) — no extra dependencies.
 *
 * Tests cover the game contract from GAME-CONTRACT.md:
 *   F01 — initial state matches the reference board
 *   F02 — win path East/East/South/South produces score 10 and status "won"
 *   F03 — moving into a wall is rejected (WALL, state unchanged)
 *   F04 — moving off the board is rejected (EDGE, state unchanged)
 *   F05 — action after game is over is rejected (GAME_COMPLETE)
 *   F06 — missing / malformed action is rejected (INVALID_ACTION)
 *   F07 — state is never mutated (input objects unchanged after evaluate())
 *   F08 — lose path: running out of moves sets status "lost"
 *   F09 — treasure is collected only once (score not doubled on revisit)
 * =============================================================================
 */

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { evaluate, initialState } from "./rules.js";
import type { Board, GameState } from "./types.js";

// ---------------------------------------------------------------------------
// Reference board (matches p4/fixtures/board-reference.json and Level 1)
// ---------------------------------------------------------------------------

/** The 3×3 reference board used in all tests unless otherwise stated. */
const REF_BOARD: Board = {
  id:           "reference",
  name:         "Reference treasure hunt",
  width:        3,
  height:       3,
  start:        { x: 0, y: 0 },
  walls:        [{ x: 1, y: 1 }],
  treasures:    [{ id: "t1", x: 2, y: 0, value: 10 }],
  exit:         { x: 2, y: 2 },
  initialMoves: 6,
};

/** Helper: apply a sequence of direction strings to a starting state. */
function applyMoves(board: Board, start: GameState, dirs: string[]): GameState {
  let state = start;
  for (const dir of dirs) {
    const result = evaluate(board, state, { type: "move", direction: dir });
    state = result.state;
  }
  return state;
}

// ---------------------------------------------------------------------------
// F01 — initial state
// ---------------------------------------------------------------------------

describe("F01 — initialState", () => {
  test("player starts at board.start position", () => {
    const state = initialState(REF_BOARD);
    assert.deepEqual(state.position, { x: 0, y: 0 });
  });

  test("movesRemaining equals board.initialMoves", () => {
    const state = initialState(REF_BOARD);
    assert.equal(state.movesRemaining, REF_BOARD.initialMoves);
  });

  test("score starts at 0", () => {
    assert.equal(initialState(REF_BOARD).score, 0);
  });

  test("collected starts empty", () => {
    assert.deepEqual(initialState(REF_BOARD).collected, []);
  });

  test("status starts as 'playing'", () => {
    assert.equal(initialState(REF_BOARD).status, "playing");
  });
});

// ---------------------------------------------------------------------------
// F02 — win path: East → East → South → South
// ---------------------------------------------------------------------------

describe("F02 — win path East/East/South/South", () => {
  test("produces accepted=true for every move", () => {
    let state = initialState(REF_BOARD);
    for (const dir of ["east", "east", "south", "south"]) {
      const result = evaluate(REF_BOARD, state, { type: "move", direction: dir });
      assert.ok(result.accepted, `Move ${dir} was unexpectedly rejected: ${result.reason}`);
      state = result.state;
    }
  });

  test("score is 10 after the full path", () => {
    const state = applyMoves(REF_BOARD, initialState(REF_BOARD), ["east", "east", "south", "south"]);
    assert.equal(state.score, 10);
  });

  test("status is 'won' after reaching exit with all treasures", () => {
    const state = applyMoves(REF_BOARD, initialState(REF_BOARD), ["east", "east", "south", "south"]);
    assert.equal(state.status, "won");
  });

  test("treasure t1 is in collected after the second east", () => {
    const state = applyMoves(REF_BOARD, initialState(REF_BOARD), ["east", "east"]);
    assert.ok(state.collected.includes("t1"));
  });

  test("player position is at exit (2,2) after winning", () => {
    const state = applyMoves(REF_BOARD, initialState(REF_BOARD), ["east", "east", "south", "south"]);
    assert.deepEqual(state.position, { x: 2, y: 2 });
  });

  test("movesRemaining is 2 after the 4-move win path (started with 6)", () => {
    const state = applyMoves(REF_BOARD, initialState(REF_BOARD), ["east", "east", "south", "south"]);
    assert.equal(state.movesRemaining, 2);
  });
});

// ---------------------------------------------------------------------------
// F03 — WALL rejection
// ---------------------------------------------------------------------------

describe("F03 — wall rejection", () => {
  // From start (0,0): go east to (1,0), then south hits wall at (1,1)
  const stateBeforeWall = applyMoves(REF_BOARD, initialState(REF_BOARD), ["east"]);

  test("accepted is false when moving into a wall", () => {
    const result = evaluate(REF_BOARD, stateBeforeWall, { type: "move", direction: "south" });
    assert.equal(result.accepted, false);
  });

  test("reason is WALL", () => {
    const result = evaluate(REF_BOARD, stateBeforeWall, { type: "move", direction: "south" });
    assert.equal(result.reason, "WALL");
  });

  test("player position is unchanged after WALL rejection", () => {
    const before = stateBeforeWall.position;
    const result = evaluate(REF_BOARD, stateBeforeWall, { type: "move", direction: "south" });
    assert.deepEqual(result.state.position, before);
  });

  test("movesRemaining is unchanged after WALL rejection", () => {
    const result = evaluate(REF_BOARD, stateBeforeWall, { type: "move", direction: "south" });
    assert.equal(result.state.movesRemaining, stateBeforeWall.movesRemaining);
  });
});

// ---------------------------------------------------------------------------
// F04 — EDGE rejection
// ---------------------------------------------------------------------------

describe("F04 — edge rejection", () => {
  test("accepted is false when moving off the board north from start", () => {
    const result = evaluate(REF_BOARD, initialState(REF_BOARD), { type: "move", direction: "north" });
    assert.equal(result.accepted, false);
  });

  test("reason is EDGE", () => {
    const result = evaluate(REF_BOARD, initialState(REF_BOARD), { type: "move", direction: "north" });
    assert.equal(result.reason, "EDGE");
  });

  test("state is unchanged after EDGE rejection", () => {
    const before = initialState(REF_BOARD);
    const result = evaluate(REF_BOARD, before, { type: "move", direction: "north" });
    assert.deepEqual(result.state.position,       before.position);
    assert.equal   (result.state.movesRemaining,  before.movesRemaining);
    assert.equal   (result.state.score,           before.score);
  });
});

// ---------------------------------------------------------------------------
// F05 — GAME_COMPLETE rejection (action after game is over)
// ---------------------------------------------------------------------------

describe("F05 — game_complete rejection", () => {
  const wonState = applyMoves(REF_BOARD, initialState(REF_BOARD), ["east", "east", "south", "south"]);

  test("accepted is false when moving after the game is won", () => {
    const result = evaluate(REF_BOARD, wonState, { type: "move", direction: "north" });
    assert.equal(result.accepted, false);
  });

  test("reason is GAME_COMPLETE", () => {
    const result = evaluate(REF_BOARD, wonState, { type: "move", direction: "north" });
    assert.equal(result.reason, "GAME_COMPLETE");
  });

  test("state is unchanged after GAME_COMPLETE rejection", () => {
    const result = evaluate(REF_BOARD, wonState, { type: "move", direction: "north" });
    assert.deepEqual(result.state.position, wonState.position);
    assert.equal(result.state.score, wonState.score);
  });
});

// ---------------------------------------------------------------------------
// F06 — INVALID_ACTION rejection
// ---------------------------------------------------------------------------

describe("F06 — invalid_action rejection", () => {
  test("null action is rejected", () => {
    const result = evaluate(REF_BOARD, initialState(REF_BOARD), null);
    assert.equal(result.reason, "INVALID_ACTION");
  });

  test("type other than 'move' is rejected", () => {
    const result = evaluate(REF_BOARD, initialState(REF_BOARD), { type: "teleport", direction: "east" });
    assert.equal(result.reason, "INVALID_ACTION");
  });

  test("unknown direction is rejected", () => {
    const result = evaluate(REF_BOARD, initialState(REF_BOARD), { type: "move", direction: "diagonal" });
    assert.equal(result.reason, "INVALID_ACTION");
  });

  test("missing direction is rejected", () => {
    const result = evaluate(REF_BOARD, initialState(REF_BOARD), { type: "move" });
    assert.equal(result.reason, "INVALID_ACTION");
  });
});

// ---------------------------------------------------------------------------
// F07 — state purity (no input mutation)
// ---------------------------------------------------------------------------

describe("F07 — state purity", () => {
  test("evaluate() does not mutate the input state position", () => {
    const state   = initialState(REF_BOARD);
    const origPos = { ...state.position };
    evaluate(REF_BOARD, state, { type: "move", direction: "east" });
    assert.deepEqual(state.position, origPos);
  });

  test("evaluate() does not mutate the input collected array", () => {
    // Move to treasure cell and check original collected is still empty
    const state = applyMoves(REF_BOARD, initialState(REF_BOARD), ["east"]);
    const origCollected = [...state.collected];
    evaluate(REF_BOARD, state, { type: "move", direction: "east" });
    assert.deepEqual(state.collected, origCollected);
  });

  test("evaluate() does not mutate the input movesRemaining", () => {
    const state     = initialState(REF_BOARD);
    const origMoves = state.movesRemaining;
    evaluate(REF_BOARD, state, { type: "move", direction: "east" });
    assert.equal(state.movesRemaining, origMoves);
  });
});

// ---------------------------------------------------------------------------
// F08 — lose path (move budget exhausted)
// ---------------------------------------------------------------------------

describe("F08 — lost when moves reach zero", () => {
  // Board with 2 moves, treasure unreachable in time
  const tightBoard: Board = {
    ...REF_BOARD,
    id: "tight",
    initialMoves: 2,
  };

  test("status is 'lost' when movesRemaining reaches 0 without winning", () => {
    const state = applyMoves(tightBoard, initialState(tightBoard), ["south", "south"]);
    assert.equal(state.status, "lost");
  });

  test("movesRemaining is 0 when lost", () => {
    const state = applyMoves(tightBoard, initialState(tightBoard), ["south", "south"]);
    assert.equal(state.movesRemaining, 0);
  });
});

// ---------------------------------------------------------------------------
// F09 — treasure collected only once (no double-scoring on revisit)
// ---------------------------------------------------------------------------

describe("F09 — treasure scored once only", () => {
  test("revisiting a collected treasure does not increase score again", () => {
    // Go east twice (collect t1 at x:2,y:0), then back west, then east again
    const after1st = applyMoves(REF_BOARD, initialState(REF_BOARD), ["east", "east"]);
    const scoreAfter1st = after1st.score;

    // Move away and revisit t1
    const afterRevisit = applyMoves(REF_BOARD, after1st, ["west", "east"]);

    // Score must not have increased on the second visit
    assert.equal(afterRevisit.score, scoreAfter1st);
  });

  test("t1 appears only once in collected after two visits", () => {
    const state = applyMoves(REF_BOARD, initialState(REF_BOARD), ["east", "east", "west", "east"]);
    const count = state.collected.filter(id => id === "t1").length;
    assert.equal(count, 1);
  });
});
