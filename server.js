/*
 * server.js — Treasure Hunt Node.js backend
 * ==========================================
 * Does two things in one process:
 *   1. Serves all static game files (index.html, style.css, game-local.js …)
 *   2. Provides a REST API for saving and reading scores from SQLite
 *
 * Run with:  npm run dev
 * Opens at:  http://localhost:3000
 *
 * SQLite file "scores.db" is created automatically in this folder on first run.
 *
 * API endpoints:
 *   POST  /api/scores              Save a new score after winning
 *   GET   /api/scores              All scores, best first (leaderboard)
 *   GET   /api/scores/level/:id    Top 10 scores for one level
 */

import express    from "express";
import Database   from "better-sqlite3";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// 1. Database setup
// ---------------------------------------------------------------------------

// Opens (or creates) scores.db in the same folder as this file
const db = new Database(join(__dirname, "scores.db"));

// Create the scores table if it doesn't exist yet
db.exec(`
  CREATE TABLE IF NOT EXISTS scores (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    player_name TEXT    NOT NULL DEFAULT 'Explorer',
    level_id    TEXT    NOT NULL,
    level_name  TEXT    NOT NULL,
    score       INTEGER NOT NULL,
    moves_used  INTEGER NOT NULL,
    moves_total INTEGER NOT NULL,
    rating      TEXT    NOT NULL DEFAULT '★',
    saved_at    TEXT    NOT NULL DEFAULT (datetime('now'))
  )
`);

// Prepared statements — created once, reused on every request
const insertScore = db.prepare(`
  INSERT INTO scores (player_name, level_id, level_name, score, moves_used, moves_total, rating)
  VALUES (@playerName, @levelId, @levelName, @score, @movesUsed, @movesTotal, @rating)
`);

const allScores = db.prepare(`
  SELECT * FROM scores
  ORDER BY score DESC, moves_used ASC
  LIMIT 50
`);

const scoresByLevel = db.prepare(`
  SELECT * FROM scores
  WHERE level_id = ?
  ORDER BY score DESC, moves_used ASC
  LIMIT 10
`);

// ---------------------------------------------------------------------------
// 2. Express app
// ---------------------------------------------------------------------------

const app = express();
app.use(express.json());

// Serve the game files from this directory (index.html, style.css, game-local.js …)
app.use(express.static(__dirname));


// ---- POST /api/scores  — save a new score ----
// Body: { playerName, levelId, levelName, score, movesUsed, movesTotal, rating }
app.post("/api/scores", (req, res) => {
  const { playerName, levelId, levelName, score, movesUsed, movesTotal, rating } = req.body;

  // Basic validation — reject clearly broken payloads
  if (!levelId || typeof score !== "number") {
    return res.status(400).json({ error: "levelId and score are required" });
  }

  const result = insertScore.run({
    playerName: playerName || "Explorer",
    levelId,
    levelName:  levelName  || levelId,
    score,
    movesUsed:  movesUsed  ?? 0,
    movesTotal: movesTotal ?? 0,
    rating:     rating     || "★",
  });

  res.status(201).json({ id: result.lastInsertRowid });
});


// ---- GET /api/scores  — full leaderboard (all levels combined) ----
app.get("/api/scores", (_req, res) => {
  res.json(allScores.all());
});


// ---- GET /api/scores/level/:levelId  — top 10 for one level ----
app.get("/api/scores/level/:levelId", (req, res) => {
  res.json(scoresByLevel.all(req.params.levelId));
});


// ---- GET /api/names/check?name=Shivani  — is this name already taken? ----
// Returns { taken: true/false }
// The UI uses this to enforce unique explorer names before the game starts.
const checkName = db.prepare(
  "SELECT 1 FROM scores WHERE LOWER(player_name) = LOWER(?) LIMIT 1"
);
app.get("/api/names/check", (req, res) => {
  const name = (req.query.name || "").trim();
  if (!name) return res.status(400).json({ error: "name is required" });
  const row = checkName.get(name);
  res.json({ taken: !!row, name });
});


// ---------------------------------------------------------------------------
// 3. Start
// ---------------------------------------------------------------------------

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const server = app.listen(PORT, () => {
  console.log("");
  console.log("  🎮  Treasure Hunt is running!");
  console.log(`  👉  Open http://localhost:${PORT} in your browser`);
  console.log("  📦  Scores saved to scores.db");
  console.log("  Press Ctrl+C to stop.");
  console.log("");
});

// If port 3000 is already in use (e.g. old npx serve still running),
// print a clear message telling the user exactly how to fix it.
server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error("");
    console.error(`  ❌  Port ${PORT} is already in use by another process.`);
    console.error("  To fix this, run the following command in your terminal:");
    console.error("");
    console.error(`       npx kill-port ${PORT}`);
    console.error("");
    console.error("  Then run  npm run dev  again.");
    console.error("");
    process.exit(1);
  } else {
    throw err;
  }
});
