/*
 * =============================================================================
 * game.ts — Main game orchestrator
 * =============================================================================
 *
 * This module wires together:
 *   - The level / board data (LEVELS array)
 *   - The REST API client (api.ts) — calls the .NET backend
 *   - Optimistic local rules (rules.ts) — for instant visual feedback
 *   - The DOM: board grid, player element, sidebar stats, hint panel
 *   - The particle system: canvas-based sparkles, wall dust, win fireworks
 *   - Event handlers: keyboard, D-pad, modal buttons
 *
 * Move flow (two-phase for instant feel):
 *   1. Local rules evaluate the action immediately → show animation
 *   2. API call runs in the background → sync authoritative state from server
 *   If the two results differ (shouldn't happen with matching rules) the server
 *   wins and the UI is corrected.
 * =============================================================================
 */

import { evaluate, initialState } from "./rules.js";
import { createSession, submitAction, getHint, checkHealth, ApiError } from "./api.js";
import type {
  Board, GameState, Direction, LevelData, ActionResponse
} from "./types.js";

// ============================================================================
// SECTION 1 — LEVEL DATA
// ============================================================================
// Each LevelData holds a Board (sent to the API) plus browser-only metadata
// (story text and three tiered hints shown in the sidebar).

const LEVELS: LevelData[] = [
  {
    board: {
      id: "level1",
      name: "The Cave",
      width: 3, height: 3,
      start: { x: 0, y: 0 },
      walls: [{ x: 1, y: 1 }],
      treasures: [{ id: "t1", x: 2, y: 0, value: 10 }],
      exit: { x: 2, y: 2 },
      initialMoves: 6
    },
    story: "An ancient cave hides a forgotten relic. Find it and escape before your torch burns out!",
    hints: [
      "🔍 There is a treasure hidden to the east of your starting position.",
      "💡 After collecting the treasure, the exit is in the bottom-right corner. You MUST have ALL treasures first!",
      "🗺️ Solution: East → East (collect gem!) → South → South → Exit — only 4 of your 6 moves."
    ]
  },
  {
    board: {
      id: "level2",
      name: "The Ruins",
      width: 4, height: 4,
      start: { x: 0, y: 0 },
      walls: [{ x: 2, y: 0 }, { x: 1, y: 2 }],
      treasures: [
        { id: "t1", x: 3, y: 0, value: 8 },
        { id: "t2", x: 0, y: 3, value: 6 }
      ],
      exit: { x: 3, y: 3 },
      initialMoves: 14
    },
    story: "Crumbling ruins conceal two relics of immense power. Navigate the broken walls to claim both!",
    hints: [
      "🔍 Two relics await you — one to the far east, one to the far south. Collect both before heading for the exit.",
      "💡 A wall blocks the top path; you can't walk east from start. Try going south first to get around it.",
      "🗺️ Solution: S→E→E→E→N (relic!) → S→S→S→W→W→W (relic!) → E→E→E→Exit — all 14 moves."
    ]
  },
  {
    board: {
      id: "level3",
      name: "The Labyrinth",
      width: 5, height: 5,
      start: { x: 0, y: 0 },
      walls: [{ x: 2, y: 1 }, { x: 4, y: 2 }, { x: 1, y: 3 }],
      treasures: [
        { id: "t1", x: 4, y: 0, value: 6 },
        { id: "t3", x: 3, y: 1, value: 7 },
        { id: "t2", x: 1, y: 4, value: 5 }
      ],
      exit: { x: 4, y: 4 },
      initialMoves: 20
    },
    story: "A legendary labyrinth guards three artifacts. Only the most cunning explorer can claim them all and escape!",
    hints: [
      "🔍 Three artifacts are hidden: two clustered in the top-right, one in the bottom-left area.",
      "💡 After collecting the top-right pair, head west along row 2 to the edge, then drop south — a wall at (1,3) forces you to stay on the leftmost column.",
      "🗺️ Solution: E×4(T1) → S → W(T3) → S → W×3 → S×2 → E(T2) → E×3 → Exit — 16 moves, 4 to spare."
    ]
  }
];


// ============================================================================
// SECTION 2 — SESSION STATE
// ============================================================================

/** All live state for the current game session. */
interface SessionState {
  levelIndex: number;      // index into LEVELS[]
  board: Board;            // the board definition
  state: GameState;        // current authoritative game state
  sessionId: string | null;// server session ID (null = offline / API unavailable)
  hintsUsed: number;       // how many hints requested this run
  apiOnline: boolean;      // whether the backend responded to /health
  pendingMove: boolean;    // throttle: ignore input while API round-trip in flight
  visited: Set<string>;    // "x,y" keys of cells the player has stepped on
}

let session: SessionState | null = null;


// ============================================================================
// SECTION 3 — DOM REFERENCES
// ============================================================================

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Element #${id} not found`);
  return el as T;
}

const dom = {
  titleScreen:      $("title-screen"),
  gameScreen:       $("game-screen"),
  levelCards:       $("level-cards"),
  board:            $("board"),
  boardWrapper:     $("board-wrapper"),
  player:           $("player"),
  canvas:           $<HTMLCanvasElement>("particle-canvas"),
  levelTitle:       $("level-title"),
  levelStory:       $("level-story"),
  movesRemaining:   $("moves-remaining"),
  score:            $("score"),
  treasuresStatus:  $("treasures-status"),
  treasureProgress: $("treasure-progress"),
  hintText:         $("hint-text"),
  hintCounter:      $("hint-counter"),
  hintExhausted:    $("hint-exhausted"),
  btnHint:          $("btn-hint"),
  btnBack:          $("btn-back"),
  btnRestart:       $("btn-restart"),
  winModal:         $("win-modal"),
  lossModal:        $("loss-modal"),
  winScore:         $("win-score"),
  winMovesUsed:     $("win-moves-used"),
  winRating:        $("win-rating"),
  winMessage:       $("win-message"),
  lossScore:        $("loss-score"),
  lossTreasures:    $("loss-treasures"),
  lossMessage:      $("loss-message"),
  btnNextLevel:     $("btn-next-level"),
  btnReplayWin:     $("btn-replay-win"),
  btnMenuWin:       $("btn-menu-win"),
  btnRetry:         $("btn-retry"),
  btnHintRetry:     $("btn-hint-retry"),
  btnMenuLoss:      $("btn-menu-loss"),
  toast:            $("toast"),
  bubbles:          $("bubbles"),
  lightRays:        $("light-rays"),
};


// ============================================================================
// SECTION 4 — SCREEN MANAGEMENT
// ============================================================================

function showScreen(id: "title-screen" | "game-screen"): void {
  document.querySelectorAll<HTMLElement>(".screen").forEach(s => s.classList.remove("active"));
  document.getElementById(id)!.classList.add("active");
}


// ============================================================================
// SECTION 5 — TITLE SCREEN DECORATIONS
// ============================================================================

/** Creates animated bubble and light-ray elements for the title screen background. */
function buildTitleBackground(): void {
  // 18 rising bubbles at random horizontal positions
  for (let i = 0; i < 18; i++) {
    const b = document.createElement("div");
    b.className = "bubble";
    const size = 10 + Math.random() * 40;
    b.style.cssText = `
      left: ${Math.random() * 95}%;
      width: ${size}px;
      height: ${size}px;
      animation-duration: ${6 + Math.random() * 10}s;
      animation-delay: ${-Math.random() * 12}s;
    `;
    dom.bubbles.appendChild(b);
  }

  // 6 faint light-ray shafts from above
  for (let i = 0; i < 6; i++) {
    const r = document.createElement("div");
    r.className = "light-ray";
    r.style.cssText = `
      left: ${10 + Math.random() * 80}%;
      transform: rotate(${-10 + Math.random() * 20}deg);
      animation-delay: ${-Math.random() * 8}s;
      animation-duration: ${4 + Math.random() * 4}s;
    `;
    dom.lightRays.appendChild(r);
  }
}

/** Injects level selection cards into the title screen. */
function buildLevelCards(): void {
  dom.levelCards.innerHTML = "";
  LEVELS.forEach((level, index) => {
    const b = level.board;
    const card = document.createElement("div");
    card.className = "level-card";
    card.innerHTML = `
      <div class="card-number">EXPEDITION ${index + 1}</div>
      <div class="card-name">${b.name}</div>
      <div class="card-desc">${level.story}</div>
      <div class="card-meta">
        <span class="card-tag">${b.width}×${b.height} grid</span>
        <span class="card-tag">${b.treasures.length} treasure${b.treasures.length > 1 ? "s" : ""}</span>
        <span class="card-tag">${b.initialMoves} moves</span>
      </div>
    `;
    card.addEventListener("click", () => { void startLevel(index); });
    dom.levelCards.appendChild(card);
  });
}


// ============================================================================
// SECTION 6 — BOARD BUILDER & RENDERER
// ============================================================================

/** Builds the DOM grid for the current board (called once per level load). */
function buildBoard(): void {
  const board = session!.board;
  dom.board.innerHTML = "";

  // Tell CSS how many rows/columns the grid needs
  dom.board.style.setProperty("--cols", String(board.width));
  dom.board.style.setProperty("--rows", String(board.height));

  // Resize particle canvas to match board
  resizeCanvas();

  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.dataset["x"] = String(x);
      cell.dataset["y"] = String(y);

      if (board.walls.some(w => w.x === x && w.y === y)) {
        cell.classList.add("cell-wall");
        cell.textContent = "🧱";

      } else if (board.treasures.some(t => t.x === x && t.y === y)) {
        // Treasure is HIDDEN — cell looks like a normal empty cell.
        // The player discovers it by walking onto it (sparkle + score update).
        // No class or icon added here on purpose.

      } else if (board.exit.x === x && board.exit.y === y) {
        cell.classList.add("cell-exit");
        cell.innerHTML = '<span class="exit-icon">🚪</span>';

      } else if (board.start.x === x && board.start.y === y) {
        cell.classList.add("cell-start");
        cell.innerHTML = '<span style="font-size:0.6rem;opacity:0.35;color:#00d4ff">START</span>';
      }

      dom.board.appendChild(cell);
    }
  }

  buildTreasureProgress();

  // Stamp start cell — player is already standing here
  stampVisited(board.start.x, board.start.y);
}

function getCell(x: number, y: number): HTMLElement | null {
  return dom.board.querySelector(`[data-x="${x}"][data-y="${y}"]`);
}

/** Adds the bush visited marker to a cell (skipped for walls and the exit). */
function stampVisited(x: number, y: number): void {
  const cell = getCell(x, y);
  if (!cell) return;
  if (cell.classList.contains("cell-wall")) return;
  if (cell.classList.contains("cell-exit")) return;
  cell.classList.add("cell-visited");
}

/** Refreshes cell classes and stats to reflect current state. */
function updateBoard(): void {
  const { board, state } = session!;

  for (const id of state.collected) {
    const t = board.treasures.find(tr => tr.id === id);
    if (!t) continue;
    const cell = getCell(t.x, t.y);
    if (cell && !cell.classList.contains("cell-collected")) {
      cell.classList.remove("cell-treasure");
      cell.classList.add("cell-collected");
      cell.innerHTML = "";
    }
  }

  updateStats();
}

/** Rebuilds the gem progress strip in the sidebar. */
function buildTreasureProgress(): void {
  dom.treasureProgress.innerHTML = "";
  session!.board.treasures.forEach((t, i) => {
    const gem = document.createElement("span");
    gem.className = "treasure-gem";
    gem.dataset["treasureId"] = t.id;
    gem.textContent = "💎";
    gem.title = `Treasure ${i + 1} — worth ${t.value} points`;
    dom.treasureProgress.appendChild(gem);
  });
}

/** Updates all sidebar stat values. */
function updateStats(): void {
  const { board, state } = session!;

  dom.movesRemaining.textContent = String(state.movesRemaining);
  dom.movesRemaining.classList.toggle("danger", state.movesRemaining <= 3);

  dom.score.textContent = String(state.score);

  const collected = state.collected.length;
  const total     = board.treasures.length;
  dom.treasuresStatus.textContent = `${collected} / ${total}`;

  dom.treasureProgress.querySelectorAll<HTMLElement>(".treasure-gem").forEach(gem => {
    const id = gem.dataset["treasureId"];
    if (id && state.collected.includes(id)) {
      gem.classList.add("found");
    }
  });
}


// ============================================================================
// SECTION 7 — PLAYER RENDERER
// ============================================================================

/** Moves player element to cell (x, y) using CSS custom properties. */
function movePlayer(x: number, y: number): void {
  dom.player.style.setProperty("--player-x", String(x));
  dom.player.style.setProperty("--player-y", String(y));
}

/** Triggers the one-shot bounce animation (re-triggers by toggling class). */
function triggerPlayerBounce(): void {
  dom.player.classList.remove("bounce");
  void dom.player.offsetWidth;  // force reflow to restart CSS animation
  dom.player.classList.add("bounce");
}

/** Triggers the board shake animation on a wall/edge rejection. */
function triggerBoardShake(): void {
  dom.board.classList.remove("shake");
  void dom.board.offsetWidth;
  dom.board.classList.add("shake");
  dom.board.addEventListener("animationend", () => dom.board.classList.remove("shake"), { once: true });
}


// ============================================================================
// SECTION 8 — PARTICLE SYSTEM
// ============================================================================

interface Particle {
  x: number; y: number;
  vx: number; vy: number;
  size: number;
  life: number;
  decay: number;
  color: string;
  gravity: number;
}

const ctx = dom.canvas.getContext("2d")!;
let particles: Particle[] = [];
let particleRAF: number | null = null;

function resizeCanvas(): void {
  requestAnimationFrame(() => {
    const rect = dom.boardWrapper.getBoundingClientRect();
    dom.canvas.width  = rect.width;
    dom.canvas.height = rect.height;
  });
}

type ParticleType = "treasure" | "wall" | "win";

/** Spawns a burst of particles at pixel position (px, py). */
function spawnParticles(px: number, py: number, type: ParticleType): void {
  const cfgs: Record<ParticleType, {
    count: number; speed: number; colors: string[];
    sizeRange: [number, number]; gravity: number; decayRange: [number, number];
    upBias: number;
  }> = {
    treasure: { count: 14, speed: 4.0, colors: ["#ffd84d","#ffec8b","#ffa500","#ffffff"],                  sizeRange: [2,5], gravity: 0.20, decayRange: [0.025,0.040], upBias: 1   },
    wall:     { count:  8, speed: 2.5, colors: ["#4a6a8a","#2a4a6a","#8aaabb"],                           sizeRange: [2,4], gravity: 0.28, decayRange: [0.05, 0.07],  upBias: 0   },
    win:      { count: 28, speed: 6.0, colors: ["#00d4ff","#1e90ff","#00ffcc","#ffd84d"],                  sizeRange: [2,6], gravity: 0.14, decayRange: [0.015,0.022], upBias: 2 },
  };
  const cfg = cfgs[type];

  for (let i = 0; i < cfg.count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = cfg.speed * (0.4 + Math.random() * 0.9);
    particles.push({
      x: px, y: py,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - cfg.upBias,
      size:    cfg.sizeRange[0] + Math.random() * (cfg.sizeRange[1] - cfg.sizeRange[0]),
      life:    1,
      decay:   cfg.decayRange[0] + Math.random() * (cfg.decayRange[1] - cfg.decayRange[0]),
      color:   cfg.colors[Math.floor(Math.random() * cfg.colors.length)],
      gravity: cfg.gravity,
    });
  }

  if (!particleRAF) animateParticles();
}

/** Returns the pixel centre of board cell (x, y) relative to the canvas. */
function cellCenter(x: number, y: number): { px: number; py: number } {
  const style    = getComputedStyle(document.documentElement);
  const cellSize = parseInt(style.getPropertyValue("--cell-size")) || 78;
  const gap      = parseInt(style.getPropertyValue("--gap"))       || 5;
  return {
    px: x * (cellSize + gap) + cellSize / 2,
    py: y * (cellSize + gap) + cellSize / 2,
  };
}

/** Particle animation loop — runs only while particles exist. */
function animateParticles(): void {
  ctx.clearRect(0, 0, dom.canvas.width, dom.canvas.height);
  particles = particles.filter(p => p.life > 0);

  for (const p of particles) {
    p.x  += p.vx;
    p.y  += p.vy;
    p.vy += p.gravity;
    p.vx *= 0.98;
    p.life -= p.decay;

    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    ctx.fill();

    // Draw a sparkle cross on larger long-lived particles
    if (p.size > 5 && p.life > 0.5) {
      ctx.strokeStyle = p.color;
      ctx.lineWidth   = 0.8;
      ctx.beginPath();
      ctx.moveTo(p.x - p.size * 1.5, p.y);
      ctx.lineTo(p.x + p.size * 1.5, p.y);
      ctx.moveTo(p.x, p.y - p.size * 1.5);
      ctx.lineTo(p.x, p.y + p.size * 1.5);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (particles.length > 0) {
    particleRAF = requestAnimationFrame(animateParticles);
  } else {
    particleRAF = null;
    ctx.clearRect(0, 0, dom.canvas.width, dom.canvas.height);
  }
}

/** Launches multi-burst firework celebration for the win screen. */
function launchWinFireworks(): void {
  const board = session!.board;
  let burst = 0;
  const totalBursts = 8;

  function fire(): void {
    if (burst >= totalBursts) return;
    const rx = Math.floor(Math.random() * board.width);
    const ry = Math.floor(Math.random() * board.height);
    const { px, py } = cellCenter(rx, ry);
    spawnParticles(px, py, "win");
    burst++;
    setTimeout(fire, 220 + Math.random() * 180);
  }

  fire();
}


// ============================================================================
// SECTION 9 — TOAST
// ============================================================================

let toastTimer: ReturnType<typeof setTimeout> | null = null;

function showToast(message: string, style: "" | "ok" | "wall" | "gold" = "", duration = 1800): void {
  const t = dom.toast;
  if (toastTimer) clearTimeout(toastTimer);
  t.textContent = message;
  t.className = `toast show${style ? " " + style : ""}`;
  toastTimer = setTimeout(() => t.classList.remove("show"), duration);
}


// ============================================================================
// SECTION 10 — API CONNECTIVITY INDICATOR
// ============================================================================

/** Shows a warning banner when the API is unavailable (offline mode). */
function setApiStatus(online: boolean): void {
  session!.apiOnline = online;
  // Show a persistent toast on first check
  if (!online) {
    showToast("⚠️ API offline — running in offline mode (rules only, no session saved)", "wall", 5000);
  }
}


// ============================================================================
// SECTION 11 — HINT PANEL
// ============================================================================

function resetHints(): void {
  session!.hintsUsed = 0;
  dom.hintText.innerHTML = '<p class="hint-placeholder">Need help? Ask the guide for a hint.</p>';
  dom.hintCounter.textContent = "3 hints left";
  dom.hintExhausted.classList.add("hidden");
  (dom.btnHint as HTMLButtonElement).disabled = false;
}

/**
 * Requests the next hint.
 * If the API is online it asks the server (which tracks hint usage in SQLite).
 * Falls back to the local hints array when offline.
 */
async function useHint(): Promise<void> {
  if (!session) return;
  const levelData = LEVELS[session.levelIndex];
  const hintIndex = session.hintsUsed;

  if (hintIndex >= levelData.hints.length) return;

  let hintText = levelData.hints[hintIndex];  // local fallback
  let remaining = levelData.hints.length - hintIndex - 1;

  // Prefer server-side hint tracking when the API is running
  if (session.apiOnline && session.sessionId) {
    try {
      const res = await getHint(session.sessionId);
      hintText  = res.hint;
      remaining = res.hintsRemaining;
      session.hintsUsed = res.hintsUsed;
    } catch {
      // Fall through to local hint if API fails mid-game
      session.hintsUsed++;
    }
  } else {
    session.hintsUsed++;
  }

  // Inject the hint entry with slide-in animation
  const entry = document.createElement("div");
  entry.className = "hint-entry";
  entry.textContent = hintText;
  dom.hintText.innerHTML = "";
  dom.hintText.appendChild(entry);

  dom.hintCounter.textContent = `${remaining} hint${remaining !== 1 ? "s" : ""} left`;

  if (remaining === 0) {
    (dom.btnHint as HTMLButtonElement).disabled = true;
    dom.hintExhausted.classList.remove("hidden");
  }
}


// ============================================================================
// SECTION 12 — LEVEL LIFECYCLE
// ============================================================================

/**
 * Starts (or restarts) a level by index.
 * Creates a server session (if the API is online), builds the board DOM,
 * and switches to the game screen.
 */
async function startLevel(index: number): Promise<void> {
  const levelData = LEVELS[index];
  const board     = levelData.board;

  // Check API health once per level start (don't block UI on result)
  const apiOnline = await checkHealth();

  // Initialise fresh session state using the local rules
  session = {
    levelIndex:  index,
    board,
    state:       initialState(board),
    sessionId:   null,
    hintsUsed:   0,
    apiOnline,
    pendingMove: false,
    visited:     new Set([`${board.start.x},${board.start.y}`]), // start cell already visited
  };

  // Create a server-side session so moves are persisted in SQLite
  if (apiOnline) {
    try {
      const res = await createSession(board);
      session.sessionId = res.sessionId;
      // Sync state from server (should match initial state)
      session.state = res.state;
    } catch (err) {
      showToast(`⚠️ Could not create server session: ${String(err)}`, "wall", 3000);
      session.apiOnline = false;
    }
  } else {
    setApiStatus(false);
  }

  // Update header
  dom.levelTitle.textContent = `Level ${index + 1}: ${board.name}`;
  dom.levelStory.textContent = levelData.story;

  // Build board grid
  buildBoard();

  // Place player at start
  movePlayer(session.state.position.x, session.state.position.y);
  dom.player.classList.remove("bounce");

  // Reset sidebar
  updateStats();
  resetHints();

  // Hide next-level button on the last level
  (dom.btnNextLevel as HTMLButtonElement).style.display =
    index < LEVELS.length - 1 ? "" : "none";

  // Clear any open modals
  dom.winModal.classList.add("hidden");
  dom.lossModal.classList.add("hidden");

  // Clear particles
  particles = [];
  if (particleRAF) { cancelAnimationFrame(particleRAF); particleRAF = null; }

  showScreen("game-screen");
}

function goToMenu(): void {
  showScreen("title-screen");
  dom.winModal.classList.add("hidden");
  dom.lossModal.classList.add("hidden");
}


// ============================================================================
// SECTION 13 — MOVE HANDLER
// ============================================================================

/**
 * Handles one player move:
 *   1. Runs local rules immediately for optimistic visual feedback
 *   2. Posts the action to the API and syncs the authoritative state
 */
async function handleMove(direction: Direction): Promise<void> {
  if (!session || session.state.status !== "playing" || session.pendingMove) return;

  const action = { type: "move" as const, direction };

  // ---- Phase 1: Optimistic local evaluation ----
  const collectedBefore = new Set(session.state.collected);
  const localResult = evaluate(session.board, session.state, action);

  if (!localResult.accepted) {
    // Show instant rejection feedback (shake + toast)
    if (localResult.reason === "WALL") {
      triggerBoardShake();
      const { px, py } = cellCenter(session.state.position.x, session.state.position.y);
      spawnParticles(px, py, "wall");
      showToast("🧱 Blocked by a wall!", "wall", 1200);
    } else if (localResult.reason === "EDGE") {
      triggerBoardShake();
      showToast("🌊 That way is the abyss!", "wall", 1200);
    }
    return;
  }

  // Optimistically update the UI before the API responds
  session.state       = localResult.state;
  session.pendingMove = true;

  // Stamp bush on this cell if first visit
  const visitKey = `${session.state.position.x},${session.state.position.y}`;
  if (!session.visited.has(visitKey)) {
    session.visited.add(visitKey);
    stampVisited(session.state.position.x, session.state.position.y);
  }

  movePlayer(session.state.position.x, session.state.position.y);
  triggerPlayerBounce();

  // Show treasure collect animation — diff collected IDs before vs after
  const newlyCollected = session.board.treasures.filter(
    t => localResult.state.collected.includes(t.id) && !collectedBefore.has(t.id)
  );
  for (const t of newlyCollected) {
    const { px, py } = cellCenter(t.x, t.y);
    spawnParticles(px, py, "treasure");
    popTreasureGem(t.id);
    showToast(`💎 Relic collected! +${t.value} points`, "gold", 1800);
  }

  updateBoard();

  // ---- Phase 2: API round-trip (authoritative) ----
  if (session.apiOnline && session.sessionId) {
    try {
      const apiResult: ActionResponse = await submitAction(session.sessionId, action);
      // Sync to authoritative server state (corrects any drift)
      session.state = apiResult.state;
      updateBoard();
    } catch (err) {
      if (err instanceof ApiError) {
        // The server rejected a move the client accepted — revert
        showToast(`⚠️ Server disagreed: ${err.code}`, "wall", 2000);
        // Reload fresh state from server
        // (don't block — just show the discrepancy)
      } else {
        showToast("⚠️ API error — continuing offline", "wall", 2000);
        session.apiOnline = false;
      }
    }
  }

  session.pendingMove = false;

  // ---- Check game outcome ----
  if (session.state.status === "won") {
    setTimeout(() => showWinModal(), 350);
  } else if (session.state.status === "lost") {
    setTimeout(() => showLossModal(), 350);
  } else if (session.state.movesRemaining <= 3) {
    showToast(`⚠️ Only ${session.state.movesRemaining} move${session.state.movesRemaining === 1 ? "" : "s"} left!`, "wall", 1500);
  }
}

/** Triggers the gem pop animation in the sidebar for a collected treasure. */
function popTreasureGem(id: string): void {
  const gem = dom.treasureProgress.querySelector<HTMLElement>(`[data-treasure-id="${id}"]`);
  if (!gem) return;
  gem.classList.add("found", "popping");
  gem.addEventListener("animationend", () => gem.classList.remove("popping"), { once: true });
}


// ============================================================================
// SECTION 14 — WIN / LOSS MODALS
// ============================================================================

function calculateRating(movesUsed: number, initialMoves: number): string {
  const fraction = movesUsed / initialMoves;
  if (fraction <= 0.60) return "★★★";
  if (fraction <= 0.80) return "★★";
  return "★";
}

function showWinModal(): void {
  const board  = session!.board;
  const state  = session!.state;
  const used   = board.initialMoves - state.movesRemaining;
  const rating = calculateRating(used, board.initialMoves);

  dom.winScore.textContent     = String(state.score);
  dom.winMovesUsed.textContent = String(used);
  dom.winRating.textContent    = rating;
  dom.winMessage.textContent   =
    rating === "★★★" ? "Flawless expedition! An explorer of legend!" :
    rating === "★★"  ? "Great work, adventurer! The relics are safe." :
                       "You escaped! A little rough around the edges, but it counts!";

  dom.winModal.classList.remove("hidden");
  launchWinFireworks();
}

function showLossModal(): void {
  const board  = session!.board;
  const state  = session!.state;

  dom.lossScore.textContent     = String(state.score);
  dom.lossTreasures.textContent = `${state.collected.length} / ${board.treasures.length}`;
  dom.lossMessage.textContent   =
    state.collected.length === 0
      ? "You didn't collect a single treasure. Try again!"
      : `You found ${state.collected.length} treasure${state.collected.length > 1 ? "s" : ""} but couldn't reach the exit in time.`;

  dom.lossModal.classList.remove("hidden");
}


// ============================================================================
// SECTION 15 — EVENT LISTENERS
// ============================================================================

document.addEventListener("keydown", (e: KeyboardEvent) => {
  const dirMap: Record<string, Direction> = {
    ArrowUp:   "north", KeyW: "north",
    ArrowDown: "south", KeyS: "south",
    ArrowLeft: "west",  KeyA: "west",
    ArrowRight:"east",  KeyD: "east",
  };
  const dir = dirMap[e.code];
  if (dir) {
    e.preventDefault();
    void handleMove(dir);
  }
});

document.getElementById("dpad")!.addEventListener("click", (e: Event) => {
  const btn = (e.target as HTMLElement).closest<HTMLElement>(".dpad-btn");
  if (!btn) return;
  const dir = btn.dataset["dir"] as Direction | undefined;
  if (dir) {
    btn.classList.add("pressed");
    setTimeout(() => btn.classList.remove("pressed"), 150);
    void handleMove(dir);
  }
});

dom.btnBack.addEventListener("click", goToMenu);
dom.btnRestart.addEventListener("click", () => { void startLevel(session!.levelIndex); });
dom.btnHint.addEventListener("click", () => { void useHint(); });

dom.btnNextLevel.addEventListener("click", () => {
  dom.winModal.classList.add("hidden");
  void startLevel(session!.levelIndex + 1);
});
dom.btnReplayWin.addEventListener("click", () => {
  dom.winModal.classList.add("hidden");
  void startLevel(session!.levelIndex);
});
dom.btnMenuWin.addEventListener("click", () => {
  dom.winModal.classList.add("hidden");
  goToMenu();
});

dom.btnRetry.addEventListener("click", () => {
  dom.lossModal.classList.add("hidden");
  void startLevel(session!.levelIndex);
});
dom.btnHintRetry.addEventListener("click", () => {
  dom.lossModal.classList.add("hidden");
  void startLevel(session!.levelIndex).then(() => setTimeout(() => void useHint(), 400));
});
dom.btnMenuLoss.addEventListener("click", () => {
  dom.lossModal.classList.add("hidden");
  goToMenu();
});

window.addEventListener("resize", resizeCanvas);


// ============================================================================
// SECTION 16 — BOOT
// ============================================================================

function init(): void {
  buildTitleBackground();
  buildLevelCards();
  showScreen("title-screen");
  console.log("[TreasureHunt] Ready — click an expedition card to begin.");
}

init();
