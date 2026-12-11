/*
 * =============================================================================
 * rules.ts — Pure client-side game rules
 * =============================================================================
 *
 * Copied from p4/p4/starter/typescript/src/rules.ts (unchanged in meaning).
 *
 * Purpose in P5: optimistic UI feedback.
 * Before the API round-trip completes, the browser evaluates the move locally
 * so the player sees instant visual feedback (player slides immediately).
 * The authoritative result always comes back from the C# API + SQLite session.
 *
 * Pure functions: no DOM, clock, randomness or I/O. Inputs are never mutated.
 * =============================================================================
 */

import type { Board, Direction, GameState, MoveAction, MoveResult, Position, Reason } from "./types.js";

// Re-export types so callers can import from one place
export type { Board, Direction, GameState, MoveAction, MoveResult, Position, Reason };

// ---------------------------------------------------------------------------
// Direction delta table (east = x+1, south = y+1)
// ---------------------------------------------------------------------------
const DIRECTIONS: Record<Direction, { dx: number; dy: number }> = {
  north: { dx:  0, dy: -1 },
  east:  { dx:  1, dy:  0 },
  south: { dx:  0, dy:  1 },
  west:  { dx: -1, dy:  0 },
};

function isDirection(value: unknown): value is Direction {
  return typeof value === "string" && Object.hasOwn(DIRECTIONS, value);
}

/** Builds the initial GameState for a board (player at start, full move budget, score 0). */
export function initialState(board: Board): GameState {
  return {
    position:       { x: board.start.x, y: board.start.y },
    movesRemaining: board.initialMoves,
    score:          0,
    collected:      [],
    status:         "playing",
  };
}

/** Returns a deep copy of a GameState (collected is cloned to prevent mutation). */
function copy(state: GameState): GameState {
  return {
    position:       { x: state.position.x, y: state.position.y },
    movesRemaining: state.movesRemaining,
    score:          state.score,
    collected:      [...state.collected],
    status:         state.status,
  };
}

/** Wraps a rejected outcome — always returns an unchanged copy of the state. */
function reject(state: GameState, reason: Reason): MoveResult {
  return { accepted: false, reason, state: copy(state), newlyCollected: [] };
}

/**
 * Evaluates one move action against the board and current state.
 * Returns { accepted, reason, state, newlyCollected } — the same contract
 * as the C# Rules.EvaluateMove and the P4 TypeScript engine.
 */
export function evaluate(board: Board, state: GameState, action: MoveAction | null): MoveResult {
  // Reject if the game is already over
  if (state.status !== "playing") return reject(state, "GAME_COMPLETE");

  // Reject missing or malformed actions
  if (!action || action.type !== "move" || !isDirection(action.direction)) {
    return reject(state, "INVALID_ACTION");
  }

  const { dx, dy } = DIRECTIONS[action.direction];
  const nx = state.position.x + dx;
  const ny = state.position.y + dy;

  // Reject off-board moves
  if (nx < 0 || ny < 0 || nx >= board.width || ny >= board.height) {
    return reject(state, "EDGE");
  }

  // Reject wall collisions
  if (board.walls.some((w) => w.x === nx && w.y === ny)) {
    return reject(state, "WALL");
  }

  // Accepted — build the new state without mutating the old one
  const next = copy(state);
  next.position = { x: nx, y: ny };
  next.movesRemaining -= 1;

  // Collect any uncollected treasure on the new cell
  const newlyCollected = [];
  for (const t of board.treasures) {
    if (t.x === nx && t.y === ny && !next.collected.includes(t.id)) {
      next.collected.push(t.id);
      next.score += t.value;
      newlyCollected.push(t);
    }
  }

  // Check win condition (before zero-move loss so a final-move win counts — rule F07)
  const allCollected = board.treasures.every((t) => next.collected.includes(t.id));
  if (nx === board.exit.x && ny === board.exit.y && allCollected) {
    next.status = "won";
  } else if (next.movesRemaining === 0) {
    next.status = "lost";
  }

  return { accepted: true, reason: null, state: next, newlyCollected };
}
