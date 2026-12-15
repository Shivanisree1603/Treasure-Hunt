/**
 * Fixture-driven test runner
 * --------------------------
 * Loads every JSON file from starter/fixtures/ and runs each one through
 * the rules engine. This is the same contract the Yalla pipeline checks.
 *
 * Run with:  npm run test:fixtures
 */

import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { evaluate, initialState } from "./rules.js";
import type { Board, GameState, MoveAction } from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = join(__dirname, "../starter/fixtures");

// ---- types that match the fixture JSON shape ----

interface FixtureExpected {
  accepted: boolean | null;
  reason: string | null;
  state: {
    position:       { x: number; y: number };
    movesRemaining: number;
    score:          number;
    collected:      string[];
    status:         "playing" | "won" | "lost";
  };
}

interface Fixture {
  id:          string;
  description: string;
  board:       string;         // board id — matches board-<id>.json
  state:       GameState | null;
  action:      MoveAction | null;
  expected:    FixtureExpected;
}

// ---- load all board files keyed by id ----

const boards: Record<string, Board> = {};
readdirSync(FIXTURES_DIR)
  .filter(f => f.startsWith("board-"))
  .forEach(f => {
    const board: Board = JSON.parse(readFileSync(join(FIXTURES_DIR, f), "utf8"));
    boards[board.id] = board;
  });

// ---- load all fixture files (Fxx*.json) ----

const fixtures: Fixture[] = readdirSync(FIXTURES_DIR)
  .filter(f => /^F\d+/.test(f) && f.endsWith(".json"))
  .sort()
  .map(f => JSON.parse(readFileSync(join(FIXTURES_DIR, f), "utf8")));

// ---- run each fixture as its own test ----

describe("Fixture contract", () => {
  for (const fx of fixtures) {
    test(`${fx.id} — ${fx.description}`, () => {
      const board = boards[fx.board];
      assert.ok(board, `board "${fx.board}" not found in fixtures/`);

      // F01 uses state:null to mean "derive initial state from the board"
      const state: GameState = fx.state ?? initialState(board);
      const result = evaluate(board, state, fx.action);

      // For F01 (action:null) we only check the returned state shape
      if (fx.action === null) {
        assert.deepEqual(result.state.position,       fx.expected.state.position);
        assert.equal(result.state.movesRemaining,     fx.expected.state.movesRemaining);
        assert.equal(result.state.score,              fx.expected.state.score);
        assert.deepEqual(result.state.collected,      fx.expected.state.collected);
        assert.equal(result.state.status,             fx.expected.state.status);
        return;
      }

      // All other fixtures check accepted + reason + full state
      assert.equal(result.accepted, fx.expected.accepted,
        `expected accepted=${fx.expected.accepted} but got ${result.accepted}`);

      assert.equal(result.reason ?? null, fx.expected.reason,
        `expected reason=${fx.expected.reason} but got ${result.reason}`);

      assert.deepEqual(result.state.position, fx.expected.state.position,
        `position mismatch`);

      assert.equal(result.state.movesRemaining, fx.expected.state.movesRemaining,
        `movesRemaining mismatch`);

      assert.equal(result.state.score, fx.expected.state.score,
        `score mismatch`);

      assert.deepEqual(result.state.collected, fx.expected.state.collected,
        `collected mismatch`);

      assert.equal(result.state.status, fx.expected.state.status,
        `status mismatch`);
    });
  }
});
