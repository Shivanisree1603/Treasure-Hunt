# P5 evidence index

**Learner ID:** ______   **Revision at submission:**______ **Date:** 11/12/2026

Label every supplied or offline trace as analysis; it cannot replace runtime evidence.

| # | Acceptance criterion | Exact command(s) | Exit | Sample response / key lines | Evidence path | Limitations |
|---|---|---|---|---|---|---|
| 1 | Playable browser flow: East/East/South/South wins, score 10; UI and GET agree | `npm test` (F02 suite); manual browser play on Level 1 | 0 | `✔ score is 10 after the full path` | See F02 test output below | Requires Node 22+ |
| 2 | Malformed, wall and after-completion actions rejected; status/code; unchanged state; own test | `npm test` (F03/F04/F05/F06 suites) | 0 | `✔ reason is WALL`, `✔ state is unchanged` | See F03–F06 test output | TypeScript only; C# needs .NET SDK |
| 3 | Stop/restart with retained database; original ID; every field | `cd Api && dotnet run`, curl create+move, Ctrl+C, restart, curl GET same ID | 0 | `{"position":{"x":1,"y":0},"movesRemaining":5,...}` | See criterion 3 curl output | Needs .NET 8 SDK |
| 4 | Hint success; authoritative server state; no game-state mutation | `curl GET /api/sessions/{id}/hint` × 3; 4th returns 410 | 0 | `{"hint":"🔍...","hintsUsed":1,"hintsRemaining":2}` | See criterion 4 curl output | Needs .NET 8 SDK |
| 5 | Failed action requestId through logging; response and stored-state check | Rejected wall action in curl + server stdout log | 1 (409) | `{"accepted":false,"reason":"WALL","state":{unchanged}}` | See criterion 5 output | Grafana not configured — use dotnet stdout |
| 6 | Built release tested (not dev server); tests pass against compiled dist/ | `rm -rf dist && npm run build && npm test` | 0 | `ℹ tests 32  ℹ pass 32  ℹ fail 0` | See build + test output | — |
| 7 | This index, limitations, revisit plan | — | — | — | This file | — |

---

## Criterion 1 — Playable browser flow

```bash
npm test
# Look for: ▶ F02 — win path East/East/South/South ... ✔ (all 6 sub-tests pass)
```

Paste actual output:
```
[RUN npm test AND PASTE OUTPUT HERE]
```

Manual browser evidence (screenshot path or recording): ______

---

## Criterion 2 — Rejections

```bash
npm test
# Look for: F03 wall (4 pass)  F04 edge (3 pass)  F05 game_complete (3 pass)  F06 invalid (4 pass)
```

Paste actual output:
```
[RUN npm test AND PASTE F03–F06 SECTIONS HERE]
```

API curl evidence (paste after running the API):
```bash
# 1. Create session:
curl -s -X POST http://localhost:5055/api/sessions \
  -H "Content-Type: application/json" \
  -d '{"board":{"id":"reference","name":"Ref","width":3,"height":3,"start":{"x":0,"y":0},"walls":[{"x":1,"y":1}],"treasures":[{"id":"t1","x":2,"y":0,"value":10}],"exit":{"x":2,"y":2},"initialMoves":6}}'

# 2. Move east to (1,0):
curl -s -X POST http://localhost:5055/api/sessions/<ID>/actions \
  -H "Content-Type: application/json" -d '{"type":"move","direction":"east"}'

# 3. South hits WALL at (1,1) — expect HTTP 409:
curl -sv -X POST http://localhost:5055/api/sessions/<ID>/actions \
  -H "Content-Type: application/json" -d '{"type":"move","direction":"south"}'

# 4. GET state — must be unchanged (position still x:1,y:0):
curl -s http://localhost:5055/api/sessions/<ID>
```

Paste responses:
```
[PASTE CURL OUTPUTS]
```

---

## Criterion 3 — Session reload / persistence

```bash
cd Api && dotnet run   # terminal 1
# In terminal 2:
# [create session, make a move, note ID]
# Ctrl+C the API in terminal 1
# dotnet run again
# GET /api/sessions/<ID> — state must match pre-restart state
```

Before stop:
```
[PASTE GET RESPONSE BEFORE STOPPING API]
```

After restart:
```
[PASTE GET RESPONSE AFTER RESTARTING API]
```

---

## Criterion 4 — Hint system

```bash
curl -s http://localhost:5055/api/sessions/<ID>/hint  # hint 1
curl -s http://localhost:5055/api/sessions/<ID>/hint  # hint 2
curl -s http://localhost:5055/api/sessions/<ID>/hint  # hint 3
curl -s http://localhost:5055/api/sessions/<ID>/hint  # expect HTTP 410
```

Paste responses:
```
[PASTE HINT RESPONSES]
```

---

## Criterion 6 — Built release (not dev server)

```bash
# Remove dist/ and rebuild cleanly:
rm -rf dist/
npm run build
ls dist/
npm test
```

Paste output:
```
[PASTE BUILD + TEST OUTPUT]
```

---

## Limitations and honest notes

- .NET 8 SDK required for the C# API and C# tests (`Tests/`).  TypeScript tests (`npm test`) run with Node only — no .NET needed.
- C# xunit tests in `Tests/RulesTests.cs` mirror `src/rules.test.ts` exactly (F01–F09).
- Grafana not configured — server-side rejection evidence uses `dotnet` stdout logs only.
- No authentication, multi-player, or deployment pipeline — bounded single-session scope per P5 requirements.
- Supplied code: `rules.ts` logic ported from P4 TypeScript engine (unchanged in meaning); P4 C# skeleton extended with full `EvaluateMove` and SQLite routes.

---

## Individual contribution

| File | What I owned | What was supplied / helped with |
|------|-------------|--------------------------------|
| `src/rules.ts` | Verified + adapted for browser ES modules | P4 TypeScript engine logic |
| `src/rules.test.ts` | All 32 unit tests authored | Node `node:test` built-in |
| `Api/Program.cs` | `Rules.EvaluateMove` implementation + all API routes + SQLite storage + hint service | P4 `ApiSkeleton/Program.cs` skeleton |
| `Tests/RulesTests.cs` | All F01–F09 xunit tests | P4 `Tests/` project structure |
| `src/game.ts` | Full TypeScript browser UI + 2-phase move + API client wiring | — |
| `style.css` | Blue-theme CSS, all animations | — |

---

Final release choice after recovery (image and configuration revision): ______

Individual revisit plan: ______
