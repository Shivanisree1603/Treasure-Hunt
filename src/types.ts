/*
 * =============================================================================
 * types.ts — Shared TypeScript type definitions
 * =============================================================================
 *
 * These types mirror the shared game contract from P4 (GAME-CONTRACT.md).
 * Both the browser client and the C# API server use the same field names
 * (camelCase in JSON) so the same interfaces can describe both directions.
 *
 * Keep this file in sync with:
 *   - p4/p4/starter/Rules/Models.cs          (C# records)
 *   - p4/p4/starter/typescript/src/rules.ts  (TypeScript interfaces)
 * =============================================================================
 */

// ---------------------------------------------------------------------------
// Board data types (static — loaded once per level)
// ---------------------------------------------------------------------------

/** A cell coordinate: x is the column (east = x+1), y is the row (south = y+1). */
export interface Position {
  x: number;
  y: number;
}

/** A treasure on the board. It is worth `value` points the first time the player enters its cell. */
export interface Treasure {
  id: string;
  x: number;
  y: number;
  value: number;
}

/**
 * Complete board definition.
 * This is the wire format sent to POST /api/sessions and stored in the DB.
 */
export interface Board {
  id: string;
  name: string;
  width: number;
  height: number;
  start: Position;
  walls: Position[];
  treasures: Treasure[];
  exit: Position;
  initialMoves: number;
}

// ---------------------------------------------------------------------------
// Runtime game state (changes with every accepted move)
// ---------------------------------------------------------------------------

export type Status    = "playing" | "won" | "lost";
export type Direction = "north" | "east" | "south" | "west";
export type Reason    = "WALL" | "EDGE" | "INVALID_ACTION" | "GAME_COMPLETE";

/** Live game state returned by the API and stored in the DB. */
export interface GameState {
  position:       Position;
  movesRemaining: number;
  score:          number;
  collected:      string[];   // IDs of treasures already picked up
  status:         Status;
}

// ---------------------------------------------------------------------------
// API request / response shapes
// ---------------------------------------------------------------------------

/** Body for POST /api/sessions */
export interface CreateSessionRequest {
  board: Board;
}

/** Response from POST /api/sessions */
export interface CreateSessionResponse {
  sessionId: string;
  state:     GameState;
}

/** A move action sent from the browser (or null if malformed). */
export interface MoveAction {
  type?:      string;
  direction?: string | null;
}

/** The rule result: accepted flag, resulting state, rejection reason, newly collected gems. */
export interface MoveResult {
  accepted:       boolean;
  reason:         Reason | null;
  state:          GameState;
  newlyCollected: Treasure[];
}

/** Body for POST /api/sessions/:id/actions */
export interface ActionRequest {
  type:      "move";
  direction: Direction;
}

/** Response from POST /api/sessions/:id/actions */
export interface ActionResponse {
  accepted:         boolean;
  reason:           Reason | null;
  state:            GameState;
  newlyCollected:   Treasure[];   // treasures just picked up in this move
}

/** Response from GET /api/sessions/:id */
export interface SessionResponse {
  sessionId: string;
  boardId:   string;
  state:     GameState;
  hintsUsed: number;
}

/** Response from GET /api/sessions/:id/hint */
export interface HintResponse {
  hint:         string;
  hintsUsed:    number;
  hintsRemaining: number;
}

// ---------------------------------------------------------------------------
// Local-only types (used by the browser UI, not sent over the wire)
// ---------------------------------------------------------------------------

/** Extended level data stored only in the browser (hints, story text). */
export interface LevelData {
  board:   Board;
  story:   string;
  hints:   string[];  // 3 tiered hints, vague → solution
}
