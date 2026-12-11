# 🎮 Treasure Hunt — Blue Depths

A browser-based treasure hunt game built with **TypeScript**, **Node.js**, **Express**, and **SQLite**.  
Navigate hidden treasures through a blue ocean-themed grid world and escape before your moves run out.

---

## Screenshot

![Gameplay](screenshots/gameplay.png)

---

## How to Play

- **Goal:** Collect every hidden treasure 💎, then reach the exit ⬡ before your moves run out.
- **Treasures are hidden** — they only reveal themselves when you step on them.
- **Visited cells** show a 🌿 bush marker so you remember where you've been.
- **Hints** — press "Get a Hint" in the sidebar for progressive clues (3 per game).

### Controls

| Key | Direction |
|-----|-----------|
| `W` / `↑` | North |
| `S` / `↓` | South |
| `A` / `←` | West |
| `D` / `→` | East |

You can also use the on-screen **D-Pad** with a mouse or touchscreen.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Game UI | Vanilla JavaScript (single-file, no bundler needed) |
| Styling | CSS custom properties — blue ocean theme |
| Logic | TypeScript rules engine (`src/rules.ts`) |
| Backend | Node.js + Express |
| Database | SQLite via `better-sqlite3` |
| Tests | Node.js built-in `node:test` (32 unit tests) |

---

## Getting Started

### Prerequisites

- Node.js 22+
- npm

### Install & Run

```bash
npm install
npm run dev
```

Then open **http://localhost:3000** in your browser.

> The server serves the game files **and** the score REST API in one process.  
> A `scores.db` SQLite file is created automatically on first run.

---

## Project Structure

```
p5/
├── index.html           # Game shell (title, game, win/loss screens)
├── style.css            # Blue ocean theme + animations
├── game-local.js        # Standalone game logic (no build step needed)
├── server.js            # Express server + SQLite score API
├── scores.db            # SQLite database (auto-created on first run)
├── screenshots/
│   └── gameplay.png
└── src/
    ├── types.ts          # Shared TypeScript interfaces
    ├── rules.ts          # Pure rules engine (no side effects)
    ├── api.ts            # REST API client
    ├── game.ts           # Main TypeScript orchestrator
    └── rules.test.ts     # 32 unit tests (F01–F09)
```

---

## Score API

The backend exposes three REST endpoints backed by SQLite:

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/scores` | Save a score after winning |
| `GET`  | `/api/scores` | Full leaderboard (top 50) |
| `GET`  | `/api/scores/level/:levelId` | Top 10 for a specific level |

**Save a score:**
```bash
curl -X POST http://localhost:3000/api/scores \
  -H "Content-Type: application/json" \
  -d '{"levelId":"level1","levelName":"The Cave","score":850,"movesUsed":12,"movesTotal":20,"rating":"★★★"}'
```

**View leaderboard for Level 1:**
```bash
curl http://localhost:3000/api/scores/level/level1
```

---

## Running Tests

```bash
npm test
```

Runs 32 unit tests covering the rules engine — wall collisions, treasure collection, win/loss conditions, and edge detection.

---

## Levels

| Level | Name | Size | Treasures | Moves |
|-------|------|------|-----------|-------|
| 1 | The Cave | 3×3 | 1 | 6 |
| 2 | The Ruins | 4×4 | 2 | 25 |
| 3 | The Abyss | 5×5 | 3 | 30 |
