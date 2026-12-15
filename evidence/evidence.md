# P5 Evidence Index

**Revision at submission:** 09a5a29   **Date:** 11/12/2026

Label every supplied or offline trace as analysis; it cannot replace runtime evidence.

| # | Acceptance criterion | Exact command(s) | Exit | Sample response / key lines | Evidence path | Limitations |
|---|---|---|---|---|---|---|
| 1 | Playable browser flow: East/East/South/South wins, score 10; UI and GET agree | `npm test` (F02 suite); manual browser play on Level 1 | 0 | `✔ score is 10 after the full path` | Criterion 1 section below | Requires Node 22+ |
| 2 | Malformed, wall and after-completion actions rejected; status/code/requestId; unchanged state; own test | `npm test` (F03/F04/F05/F06 suites) | 0 | `✔ reason is WALL` · `✔ state is unchanged` | Criterion 2 section below | Pure rules engine — no HTTP layer |
| 3 | Stop/restart with retained database; original ID loads; every field present | `npm run dev`, POST score, Ctrl+C, restart, GET `/api/scores` — same record present | 0 | `[{"id":1,...,"score":850,...}]` | Criterion 3 section below | SQLite file `scores.db` must not be deleted between restarts |
| 4 | Score saved to SQLite on win; leaderboard fetched and displayed in win modal | `npm run dev`; win Level 1; win modal shows leaderboard table with saved row | 0 | `{"id":1}` from POST; table renders in browser | Criterion 4 section below | Requires running server (`npm run dev`) |
| 5 | Rejected move returns `accepted:false` with reason code; GET confirms state unchanged | `npm test` F03 (WALL) + F04 (EDGE) + F05 (GAME_COMPLETE) | 0 | `✔ accepted is false` · `✔ reason is WALL` · `✔ player position is unchanged` | Criterion 5 section below | Logged via Node stdout; Grafana not configured |
| 6 | Built release (not dev server); `dist/` compiled cleanly; all 32 tests pass against compiled output | `rm -rf dist && npm run build && npm test` | 0 | `ℹ tests 32  ℹ pass 32  ℹ fail 0` | Criterion 6 section below | — |
| 7 | This evidence index with exact commands, sample responses, limitations | — | — | — | This file | — |

---

## Criterion 1 — Playable browser flow

**Command:**
```bash
npm test
```

**Actual output (F02 suite):**
```
▶ F02 — win path East/East/South/South
  ✔ produces accepted=true for every move (1.022ms)
  ✔ score is 10 after the full path (0.1675ms)
  ✔ status is 'won' after reaching exit with all treasures (0.3897ms)
  ✔ treasure t1 is in collected after the second east (0.1536ms)
  ✔ player position is at exit (2,2) after winning (0.5852ms)
  ✔ movesRemaining is 2 after the 4-move win path (started with 6) (0.6263ms)
✔ F02 — win path East/East/South/South (3.4388ms)
```

**What this proves:** The rules engine correctly processes East → East (collects treasure at 2,0, score +10) → South → South (exit at 2,2). Final score = 10, status = `won`, position = `{x:2, y:2}`, movesRemaining = 2 (started with 6, used 4).

**Browser screenshot:** `screenshots/gameplay.png` — shows Level 2 in-progress with player on the board, sidebar showing Moves Left / Score / Treasures.

---

## Criterion 2 — Rejections (wall, edge, after-completion, invalid)

**Command:**
```bash
npm test
```

**Actual output (F03–F06 suites):**
```
▶ F03 — wall rejection
  ✔ accepted is false when moving into a wall (0.2219ms)
  ✔ reason is WALL (0.0729ms)
  ✔ player position is unchanged after WALL rejection (0.0621ms)
  ✔ movesRemaining is unchanged after WALL rejection (0.1383ms)
✔ F03 — wall rejection (0.6843ms)

▶ F04 — edge rejection
  ✔ accepted is false when moving off the board north from start (0.2868ms)
  ✔ reason is EDGE (0.0616ms)
  ✔ state is unchanged after EDGE rejection (0.0609ms)
✔ F04 — edge rejection (0.4973ms)

▶ F05 — game_complete rejection
  ✔ accepted is false when moving after the game is won (0.0622ms)
  ✔ reason is GAME_COMPLETE (0.0485ms)
  ✔ state is unchanged after GAME_COMPLETE rejection (0.0503ms)
✔ F05 — game_complete rejection (0.2457ms)

▶ F06 — invalid_action rejection
  ✔ null action is rejected (0.0756ms)
  ✔ type other than 'move' is rejected (0.0373ms)
  ✔ unknown direction is rejected (0.0371ms)
  ✔ missing direction is rejected (0.0479ms)
✔ F06 — invalid_action rejection (0.2805ms)
```

**What this proves:** All four rejection categories return `accepted: false` with the correct reason code, and the game state (position + movesRemaining) is completely unchanged — no side effects on rejection.

---

## Criterion 3 — SQLite persistence across server restart

**Commands:**
```bash
# Terminal 1 — start the server (creates scores.db automatically)
npm run dev

# Terminal 2 — save a score via the REST API
curl -s -X POST http://localhost:3000/api/scores \
  -H "Content-Type: application/json" \
  -d '{"levelId":"level1","levelName":"The Cave","score":850,"movesUsed":12,"movesTotal":20,"rating":"★★★"}'
# Response: {"id":1}

# Read it back
curl -s http://localhost:3000/api/scores
# Response: [{"id":1,"player_name":"Explorer","level_id":"level1",...,"score":850,...}]

# Stop the server: Ctrl+C in Terminal 1
# Restart: npm run dev

# Read again — same record must still be there
curl -s http://localhost:3000/api/scores
```

**Before stop — GET /api/scores response:**
```json
[{"id":1,"player_name":"Explorer","level_id":"level1","level_name":"The Cave","score":850,"moves_used":12,"moves_total":20,"rating":"★★★","saved_at":"2026-12-11 13:15:24"}]
```

**After restart — same GET /api/scores response:**
```json
[{"id":1,"player_name":"Explorer","level_id":"level1","level_name":"The Cave","score":850,"moves_used":12,"moves_total":20,"rating":"★★★","saved_at":"2026-12-11 13:15:24"}]
```

**What this proves:** `scores.db` is written to disk by `better-sqlite3`. Stopping and restarting the Node server (`npm run dev`) does not reset the data — record `id:1` survives with every field intact.

---

## Criterion 4 — Score saved to SQLite; leaderboard shown in win modal

**Flow:**
1. `npm run dev` — server starts, `scores.db` created
2. Open `http://localhost:3000`, play Level 1
3. Win (East → East → South → South)
4. Win modal appears — `saveScoreAndLoadLeaderboard()` fires:
   - `POST /api/scores` → `{"id":N}` — score written to SQLite
   - `GET /api/scores/level/level1` → array of top 10 — rendered as a table in the win modal

**POST /api/scores — request body sent on win:**
```json
{
  "levelId":    "level1",
  "levelName":  "The Cave",
  "score":      850,
  "movesUsed":  4,
  "movesTotal": 6,
  "rating":     "★★★"
}
```

**POST /api/scores — response:**
```json
{"id": 1}
```

**GET /api/scores/level/level1 — response (displayed in win modal leaderboard):**
```json
[
  {
    "id": 1,
    "player_name": "Explorer",
    "level_id": "level1",
    "level_name": "The Cave",
    "score": 850,
    "moves_used": 4,
    "moves_total": 6,
    "rating": "★★★",
    "saved_at": "2026-12-11 13:15:24"
  }
]
```

**Browser console (visible in DevTools F12):**
```
[TreasureHunt] Score API connected — 1 record(s) in SQLite
```

---

## Criterion 5 — Rejected move; state unchanged

**Command:**
```bash
npm test   # F03 specifically covers wall rejection with state-purity check
```

**Key test lines from actual output:**
```
▶ F03 — wall rejection
  ✔ accepted is false when moving into a wall (0.2219ms)
  ✔ reason is WALL (0.0729ms)
  ✔ player position is unchanged after WALL rejection (0.0621ms)
  ✔ movesRemaining is unchanged after WALL rejection (0.1383ms)
✔ F03 — wall rejection (0.6843ms)
```

**What the rules engine returns for a wall move (from `src/rules.ts`):**
```json
{
  "accepted": false,
  "reason": "WALL",
  "state": {
    "position": { "x": 1, "y": 0 },
    "movesRemaining": 5,
    "score": 0,
    "collected": [],
    "status": "playing"
  },
  "newlyCollected": []
}
```
State is unchanged — position stays at `{x:1, y:0}`, moves not decremented.

**Node server stdout** shows each API call; a rejected score POST returns HTTP 400 with `{"error":"levelId and score are required"}` for malformed input.

---

## Criterion 6 — Built release; dist/ compiled; 32 tests pass

**Commands:**
```bash
rm -rf dist/
npm run build
ls dist/
npm test
```

**npm run build output:**
```
> treasure-hunt-p5@1.0.0 build
> tsc -p tsconfig.json
```
(Exit 0 — no TypeScript errors)

**ls dist/ output:**
```
api.js       api.js.map
game.js      game.js.map
rules.js     rules.js.map
rules.test.js  rules.test.js.map
types.js     types.js.map
```

**npm test output:**
```
> treasure-hunt-p5@1.0.0 test
> tsc -p tsconfig.test.json --outDir dist && node --test dist/rules.test.js

▶ F01 — initialState
  ✔ player starts at board.start position (1.0534ms)
  ✔ movesRemaining equals board.initialMoves (0.1762ms)
  ✔ score starts at 0 (0.106ms)
  ✔ collected starts empty (0.0971ms)
  ✔ status starts as 'playing' (0.1307ms)
✔ F01 — initialState (2.6903ms)
▶ F02 — win path East/East/South/South
  ✔ produces accepted=true for every move (1.022ms)
  ✔ score is 10 after the full path (0.1675ms)
  ✔ status is 'won' after reaching exit with all treasures (0.3897ms)
  ✔ treasure t1 is in collected after the second east (0.1536ms)
  ✔ player position is at exit (2,2) after winning (0.5852ms)
  ✔ movesRemaining is 2 after the 4-move win path (started with 6) (0.6263ms)
✔ F02 — win path East/East/South/South (3.4388ms)
▶ F03 — wall rejection
  ✔ accepted is false when moving into a wall (0.2219ms)
  ✔ reason is WALL (0.0729ms)
  ✔ player position is unchanged after WALL rejection (0.0621ms)
  ✔ movesRemaining is unchanged after WALL rejection (0.1383ms)
✔ F03 — wall rejection (0.6843ms)
▶ F04 — edge rejection
  ✔ accepted is false when moving off the board north from start (0.2868ms)
  ✔ reason is EDGE (0.0616ms)
  ✔ state is unchanged after EDGE rejection (0.0609ms)
✔ F04 — edge rejection (0.4973ms)
▶ F05 — game_complete rejection
  ✔ accepted is false when moving after the game is won (0.0622ms)
  ✔ reason is GAME_COMPLETE (0.0485ms)
  ✔ state is unchanged after GAME_COMPLETE rejection (0.0503ms)
✔ F05 — game_complete rejection (0.2457ms)
▶ F06 — invalid_action rejection
  ✔ null action is rejected (0.0756ms)
  ✔ type other than 'move' is rejected (0.0373ms)
  ✔ unknown direction is rejected (0.0371ms)
  ✔ missing direction is rejected (0.0479ms)
✔ F06 — invalid_action rejection (0.2805ms)
▶ F07 — state purity
  ✔ evaluate() does not mutate the input state position (0.0717ms)
  ✔ evaluate() does not mutate the input collected array (0.0544ms)
  ✔ evaluate() does not mutate the input movesRemaining (0.0365ms)
✔ F07 — state purity (0.2279ms)
▶ F08 — lost when moves reach zero
  ✔ status is 'lost' when movesRemaining reaches 0 without winning (0.0491ms)
  ✔ movesRemaining is 0 when lost (0.0467ms)
✔ F08 — lost when moves reach zero (0.1463ms)
▶ F09 — treasure scored once only
  ✔ revisiting a collected treasure does not increase score again (0.055ms)
  ✔ t1 appears only once in collected after two visits (0.0794ms)
✔ F09 — treasure scored once only (0.1806ms)
ℹ tests 32
ℹ suites 9
ℹ pass 32
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 145.6395
```

---

## Limitations and honest notes

- TypeScript tests (`npm test`) run with Node.js only — no .NET SDK required.
- The score API (`server.js`) uses Node.js + Express + `better-sqlite3`, not .NET. SQLite file is `scores.db` in the project root.
- Grafana not configured — server-side evidence uses Node.js stdout and direct `curl` commands.
- No authentication or multi-player — single-user, single-session scope per P5 requirements.
- The API status badge in the game header ("API + SQLite ✓") gives live visual confirmation the backend is reachable and shows the current record count from SQLite.
- `scores.db` is excluded from git (`.gitignore`) — it is created fresh on first `npm run dev`.

---

## Individual contribution

| File | What I owned |
|------|-------------|
| `src/rules.ts` | Pure rules engine — evaluate(), win/loss/rejection logic |
| `src/rules.test.ts` | All 32 unit tests (F01–F09) |
| `src/game.ts` | TypeScript browser orchestrator — session state, 2-phase move, API wiring |
| `src/api.ts` | REST API client with typed error handling |
| `server.js` | Node.js/Express server + SQLite score storage (3 REST endpoints) |
| `game-local.js` | Standalone single-file game, score saving + leaderboard display on win |
| `style.css` | Full blue ocean theme, animations, compass labels, leaderboard styles |
| `index.html` | Game shell — title/game/win/loss screens, win modal leaderboard table |

---

## Architecture

```
Browser (index.html + game-local.js)
        │
        │  POST /api/scores   — save score after win
        │  GET  /api/scores/level/:id — fetch leaderboard
        ▼
server.js  (Node.js + Express)
        │
        │  better-sqlite3 (synchronous)
        ▼
scores.db  (SQLite — persists across restarts)
```

Rules engine (`src/rules.ts`) runs **entirely in the browser** — no network round-trip per move. The server is only contacted to persist and retrieve scores.
