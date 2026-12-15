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

// DB path: use DB_PATH env var (set by Docker) or fall back to local scores.db
const dbPath = process.env.DB_PATH || join(__dirname, "scores.db");
const db = new Database(dbPath);

// Migrate existing DB: if scores table exists but lacks the UNIQUE constraint,
// rebuild it so the upsert works correctly.
const tableInfo = db.prepare("PRAGMA table_info(scores)").all();
if (tableInfo.length > 0) {
  // Check if unique index already exists
  const indexes = db.prepare("PRAGMA index_list(scores)").all();
  const hasUnique = indexes.some(i => i.unique && i.name.includes("player"));
  if (!hasUnique) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS scores_new (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        player_name TEXT    NOT NULL DEFAULT 'Explorer',
        level_id    TEXT    NOT NULL,
        level_name  TEXT    NOT NULL,
        score       INTEGER NOT NULL,
        moves_used  INTEGER NOT NULL,
        moves_total INTEGER NOT NULL,
        rating      TEXT    NOT NULL DEFAULT '★',
        saved_at    TEXT    NOT NULL DEFAULT (datetime('now')),
        UNIQUE (player_name, level_id) ON CONFLICT IGNORE
      );
      -- Keep only the best score per player per level from old data
      INSERT OR IGNORE INTO scores_new
        (player_name, level_id, level_name, score, moves_used, moves_total, rating, saved_at)
      SELECT player_name, level_id, level_name, MAX(score), moves_used, moves_total, rating, saved_at
      FROM scores
      GROUP BY LOWER(player_name), level_id;
      DROP TABLE scores;
      ALTER TABLE scores_new RENAME TO scores;
    `);
    console.log("  ✔  Database migrated — duplicate names merged.");
  }
}

// Create the scores table if it doesn't exist yet.
// UNIQUE constraint on (player_name, level_id) ensures one row per player per level.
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
    saved_at    TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (player_name, level_id) ON CONFLICT IGNORE
  )
`);

// Prepared statements — created once, reused on every request

// UPSERT: insert new row, or if same player+level already exists,
// only overwrite if the new score is strictly better (higher score, or same score with fewer moves).
const insertScore = db.prepare(`
  INSERT INTO scores (player_name, level_id, level_name, score, moves_used, moves_total, rating, saved_at)
  VALUES (@playerName, @levelId, @levelName, @score, @movesUsed, @movesTotal, @rating, datetime('now'))
  ON CONFLICT (player_name, level_id) DO UPDATE SET
    score      = CASE WHEN excluded.score > score
                        OR (excluded.score = score AND excluded.moves_used < moves_used)
                      THEN excluded.score ELSE score END,
    moves_used = CASE WHEN excluded.score > score
                        OR (excluded.score = score AND excluded.moves_used < moves_used)
                      THEN excluded.moves_used ELSE moves_used END,
    moves_total = excluded.moves_total,
    rating     = CASE WHEN excluded.score > score
                        OR (excluded.score = score AND excluded.moves_used < moves_used)
                      THEN excluded.rating ELSE rating END,
    saved_at   = CASE WHEN excluded.score > score
                        OR (excluded.score = score AND excluded.moves_used < moves_used)
                      THEN datetime('now') ELSE saved_at END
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

// Allow requests from GitHub Pages
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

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

// Automatically find a free port starting from 3000.
// If 3000 is busy, tries 3001, 3002 … until one works.
// This means npm run dev always starts — no manual port killing needed.
function startOnFreePort(startPort) {
  const server = app.listen(startPort, () => {
    console.log("");
    console.log("  🎮  Treasure Hunt is running!");
    console.log(`  👉  Open http://localhost:${startPort} in your browser`);
    console.log("  📦  Scores saved to scores.db");
    console.log("  Press Ctrl+C to stop.");
    console.log("");
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.log(`  ⚠  Port ${startPort} is busy — trying ${startPort + 1}…`);
      startOnFreePort(startPort + 1);
    } else {
      throw err;
    }
  });
}

const PREFERRED_PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
startOnFreePort(PREFERRED_PORT);
