/*
 * =============================================================================
 * TREASURE HUNT — Game Engine
 * =============================================================================
 *
 * Architecture overview
 * ---------------------
 *   LEVELS[]       — board data for each expedition (pure data, no DOM)
 *   Rules           — pure move-evaluation functions (matches the TypeScript/C# contract)
 *   GameState       — the live mutable game state (position, score, moves left …)
 *   Board renderer  — builds and updates DOM cells from the current state
 *   Player renderer — moves the player element via CSS custom properties
 *   Particle system — canvas-based sparkle / firework effects
 *   Hint engine     — tiered hints (vague → specific → solution path)
 *   Event handlers  — keyboard, D-pad buttons, modal buttons
 *
 * Move contract (mirrors TypeScript rules.ts / C# Rules.cs from P4):
 *   - status !== "playing"                      → reject GAME_COMPLETE
 *   - missing/invalid action                    → reject INVALID_ACTION
 *   - off the board edge                        → reject EDGE
 *   - into a wall cell                          → reject WALL
 *   - accepted: move, deduct one move, collect uncollected treasure (+value)
 *   - win if on exit with ALL treasures (checked before zero-budget loss)
 *   - lost if movesRemaining === 0 without winning
 * =============================================================================
 */

"use strict";

/* ============================================================================
   SECTION 1 — LEVEL DATA
   ============================================================================
   Each level is a "Board" object matching the shared game contract.
   The hint array holds three entries: vague hint, medium hint, full solution.
   All positions use {x, y} where x is the column (east = x+1) and
   y is the row (south = y+1).
   ============================================================================ */

const LEVELS = [
  {
    // ---- Level 1: The Cave ----
    // A 3×3 starter map. One treasure top-right; exit bottom-right.
    // Optimal path: E→E→S→S (4 moves). Budget is 6, giving 2 spare moves.
    id: "level1",
    name: "The Cave",
    width: 3, height: 3,
    start:     { x: 0, y: 0 },
    walls:     [{ x: 1, y: 1 }],
    treasures: [{ id: "t1", x: 2, y: 0, value: 10 }],
    exit:      { x: 2, y: 2 },
    initialMoves: 6,
    story: "An ancient cave hides a forgotten relic. Find it and escape before your torch burns out!",
    hints: [
      "🔍 There is a treasure hidden to the east of your starting position. Can you reach it?",
      "💡 After collecting the treasure, the exit is in the bottom-right corner of the cave. You MUST have all treasures before the exit will count!",
      "🗺️ Full solution: East → East (collect gem!) → South → South → Exit! That's only 4 of your 6 moves."
    ]
  },
  {
    // ---- Level 2: The Ruins ----
    // A 4×4 map with two treasures and two walls that force a detour.
    // Optimal path: S→E→E→E→N (T1) → S→S→S→W→W→W (T2) → E→E→E→Exit = 14 moves.
    id: "level2",
    name: "The Ruins",
    width: 4, height: 4,
    start:     { x: 0, y: 0 },
    walls:     [{ x: 2, y: 0 }, { x: 1, y: 2 }],
    treasures: [
      { id: "t1", x: 3, y: 0, value: 8 },
      { id: "t2", x: 0, y: 3, value: 6 }
    ],
    exit:      { x: 3, y: 3 },
    initialMoves: 14,
    story: "Crumbling ruins conceal two relics of immense power. Navigate the broken walls to claim both!",
    hints: [
      "🔍 Two relics await you — one to the far east, one to the far south. Collect both before heading for the exit.",
      "💡 A wall blocks the top path, so you can't walk east from the start. Try going south first to get around it.",
      "🗺️ Solution: S→E→E→E→N (relic!) → S→S→S→W→W→W (relic!) → E→E→E→Exit. That uses all 14 moves perfectly."
    ]
  },
  {
    // ---- Level 3: The Labyrinth ----
    // A 5×5 map with three treasures scattered around internal walls.
    // Optimal path takes 16 moves; budget is 20 for some margin.
    // Walls at (2,1), (4,2), (1,3) create a winding corridor.
    //
    // Verified path:
    //   E×4→(4,0)[T1]  S→(4,1)  W→(3,1)[T3]
    //   S→(3,2)  W×3→(0,2)  S×2→(0,4)  E→(1,4)[T2]
    //   E×3→(4,4)[EXIT] = 16 moves total
    id: "level3",
    name: "The Labyrinth",
    width: 5, height: 5,
    start:     { x: 0, y: 0 },
    walls:     [{ x: 2, y: 1 }, { x: 4, y: 2 }, { x: 1, y: 3 }],
    treasures: [
      { id: "t1", x: 4, y: 0, value: 6 },
      { id: "t3", x: 3, y: 1, value: 7 },
      { id: "t2", x: 1, y: 4, value: 5 }
    ],
    exit:      { x: 4, y: 4 },
    initialMoves: 20,
    story: "A legendary labyrinth guards three artifacts. Only the most cunning explorer can claim them all and escape!",
    hints: [
      "🔍 Three artifacts are hidden: two clustered in the top-right area, one in the bottom area. Try to grab the nearby pair in one sweep.",
      "💡 After collecting the top-right pair, head west along row 2 all the way to the left edge, then drop south to the bottom treasure. The wall at (1,3) forces you to stay on the left column.",
      "🗺️ Solution: E×4(T1) → S → W(T3) → S → W×3 → S×2 → E(T2) → E×3 → Exit. That's 16 moves — 4 to spare!"
    ]
  }
];


/* ============================================================================
   SECTION 2 — PURE GAME RULES
   ============================================================================
   These functions are pure (no DOM / no side-effects) and mirror the TypeScript
   engine from P4 (rules.ts). They implement the shared game contract exactly.
   ============================================================================ */

/** Direction deltas — east is +x, south is +y (y grows downward). */
const DIRECTION_DELTA = {
  north: { dx:  0, dy: -1 },
  east:  { dx:  1, dy:  0 },
  south: { dx:  0, dy:  1 },
  west:  { dx: -1, dy:  0 }
};

/** Builds the initial GameState for a board (player at start, full move budget, score 0). */
function initialState(board) {
  return {
    position:       { x: board.start.x, y: board.start.y },
    movesRemaining: board.initialMoves,
    score:          0,
    collected:      [],   // IDs of collected treasures
    status:         "playing"
  };
}

/**
 * Returns a shallow copy of a GameState (collected is cloned to avoid mutation).
 * We never mutate the caller's state — a new object is always returned.
 */
function copyState(state) {
  return {
    position:       { x: state.position.x, y: state.position.y },
    movesRemaining: state.movesRemaining,
    score:          state.score,
    collected:      [...state.collected],
    status:         state.status
  };
}

/** Returns a rejected MoveResult with an unchanged copy of the current state. */
function reject(state, reason) {
  return { accepted: false, reason, state: copyState(state) };
}

/**
 * Evaluates one move action against the board and current state.
 * Returns { accepted, reason, state } — identical shape to the TypeScript/C# contract.
 *
 * @param {object} board   — the level Board object
 * @param {object} state   — current GameState (never mutated)
 * @param {object} action  — { type: "move", direction: "east" } (or null/incomplete)
 * @returns {{ accepted: boolean, reason: string|null, state: object }}
 */
function evaluateMove(board, state, action) {
  // Rule: reject any action when the game is already finished
  if (state.status !== "playing") {
    return reject(state, "GAME_COMPLETE");
  }

  // Rule: reject missing, wrong-type, or unknown-direction actions
  if (!action || action.type !== "move" || !DIRECTION_DELTA[action.direction]) {
    return reject(state, "INVALID_ACTION");
  }

  const { dx, dy } = DIRECTION_DELTA[action.direction];
  const nx = state.position.x + dx;
  const ny = state.position.y + dy;

  // Rule: reject movement off the board
  if (nx < 0 || ny < 0 || nx >= board.width || ny >= board.height) {
    return reject(state, "EDGE");
  }

  // Rule: reject movement into a wall cell
  if (board.walls.some(w => w.x === nx && w.y === ny)) {
    return reject(state, "WALL");
  }

  // The move is accepted — build the new state
  const next = copyState(state);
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

  // Check win condition: all treasures collected AND on the exit cell
  const allCollected = board.treasures.every(t => next.collected.includes(t.id));

  // Win is checked BEFORE the zero-move loss so a final-move win counts (spec rule F07)
  if (nx === board.exit.x && ny === board.exit.y && allCollected) {
    next.status = "won";
  } else if (next.movesRemaining === 0) {
    next.status = "lost";
  }

  return { accepted: true, reason: null, state: next, newlyCollected };
}


/* ============================================================================
   SECTION 3 — GAME STATE (live, mutable)
   ============================================================================ */

/** The single mutable game session. null until a level is started. */
let gs = {
  board:      null,   // current Board object from LEVELS[]
  levelIndex: 0,      // index into LEVELS[]
  visited:    new Set(), // "x,y" strings — cells the player has stepped on
  state:      null,   // current GameState
  hintsUsed:  0       // how many hints the player has requested this run
};


/* ============================================================================
   SECTION 4 — DOM REFERENCES
   ============================================================================ */

const $ = id => document.getElementById(id);

const dom = {
  titleScreen:    $("title-screen"),
  gameScreen:     $("game-screen"),
  levelCards:     $("level-cards"),
  board:          $("board"),
  boardWrapper:   $("board-wrapper"),
  player:         $("player"),
  canvas:         $("particle-canvas"),
  levelTitle:     $("level-title"),
  levelStory:     $("level-story"),
  movesRemaining: $("moves-remaining"),
  score:          $("score"),
  treasuresStatus:$("treasures-status"),
  treasureProgress: $("treasure-progress"),
  hintText:       $("hint-text"),
  hintCounter:    $("hint-counter"),
  hintExhausted:  $("hint-exhausted"),
  btnHint:        $("btn-hint"),
  btnBack:        $("btn-back"),
  btnRestart:     $("btn-restart"),
  winModal:       $("win-modal"),
  lossModal:      $("loss-modal"),
  apiStatus:      $("api-status"),
  playerName:     $("player-name"),
  btnConfirmName: $("btn-confirm-name"),
  nameStatus:     $("name-status"),
  levelCards:     $("level-cards"),
  winScore:       $("win-score"),
  winMovesUsed:   $("win-moves-used"),
  winRating:      $("win-rating"),
  winMessage:     $("win-message"),
  lossScore:      $("loss-score"),
  lossTreasures:  $("loss-treasures"),
  lossMessage:    $("loss-message"),
  btnNextLevel:   $("btn-next-level"),
  btnReplayWin:   $("btn-replay-win"),
  btnMenuWin:     $("btn-menu-win"),
  btnRetry:       $("btn-retry"),
  btnHintRetry:   $("btn-hint-retry"),
  btnMenuLoss:    $("btn-menu-loss"),
  toast:          $("toast"),
  bubbles:        $("bubbles"),
  lightRays:      $("light-rays")
};


/* ============================================================================
   SECTION 5 — SCREEN TRANSITIONS
   ============================================================================ */

/** Shows the given screen (by id suffix), hides all others. */
function showScreen(id) {
  document.querySelectorAll(".screen").forEach(s => s.classList.remove("active"));
  document.getElementById(id).classList.add("active");
}


/* ============================================================================
   SECTION 6 — TITLE SCREEN DECORATIONS
   ============================================================================
   Animated background bubbles and light rays to give the ocean-depth feel.
   ============================================================================ */

/** Builds the animated bubble and light-ray elements on the title screen. */
function buildTitleBackground() {
  const bubbles = dom.bubbles;
  const rays    = dom.lightRays;
  if (!bubbles || !rays) return;

  // Create 18 bubbles at random horizontal positions with varied sizes and durations
  for (let i = 0; i < 18; i++) {
    const b = document.createElement("div");
    b.className = "bubble";
    const size = 10 + Math.random() * 40;             // 10–50 px
    b.style.cssText = `
      left: ${Math.random() * 95}%;
      width: ${size}px;
      height: ${size}px;
      animation-duration: ${6 + Math.random() * 10}s;
      animation-delay: ${-Math.random() * 12}s;
    `;
    bubbles.appendChild(b);
  }

  // Create 6 faint light-ray shafts at random horizontal positions
  for (let i = 0; i < 6; i++) {
    const r = document.createElement("div");
    r.className = "light-ray";
    r.style.cssText = `
      left: ${10 + Math.random() * 80}%;
      transform: rotate(${-10 + Math.random() * 20}deg);
      animation-delay: ${-Math.random() * 8}s;
      animation-duration: ${4 + Math.random() * 4}s;
    `;
    rays.appendChild(r);
  }
}

/** Builds and injects the level selection cards into the title screen. */
function buildLevelCards() {
  dom.levelCards.innerHTML = "";
  LEVELS.forEach((level, index) => {
    const card = document.createElement("div");
    card.className = "level-card";
    card.innerHTML = `
      <div class="card-number">EXPEDITION ${index + 1}</div>
      <div class="card-name">${level.name}</div>
      <div class="card-desc">${level.story}</div>
      <div class="card-meta">
        <span class="card-tag">${level.width}×${level.height} grid</span>
        <span class="card-tag">${level.treasures.length} treasure${level.treasures.length > 1 ? "s" : ""}</span>
        <span class="card-tag">${level.initialMoves} moves</span>
      </div>
    `;
    card.addEventListener("click", () => startLevel(index));
    dom.levelCards.appendChild(card);
  });
}


/* ============================================================================
   SECTION 7 — BOARD BUILDER & RENDERER
   ============================================================================ */

/**
 * Builds the DOM grid of cells for the current level and sets CSS sizing vars.
 * Called once per level load; updateBoard() refreshes visual state on each move.
 */
function buildBoard() {
  const board = gs.board;
  dom.board.innerHTML = "";

  // Tell CSS how many columns and rows the grid has
  dom.board.style.setProperty("--cols", board.width);
  dom.board.style.setProperty("--rows", board.height);

  // Size the particle canvas to match the board wrapper
  resizeCanvas();

  // Create one <div> per cell, tagged with data attributes for easy lookup
  for (let y = 0; y < board.height; y++) {
    for (let x = 0; x < board.width; x++) {
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.dataset.x = x;
      cell.dataset.y = y;

      // Classify the cell's initial type
      if (board.walls.some(w => w.x === x && w.y === y)) {
        cell.classList.add("cell-wall");
        // Decorative lock/stone icon on walls
        cell.textContent = "🧱";

      } else if (board.treasures.some(t => t.x === x && t.y === y)) {
        // Treasure is HIDDEN — looks like a normal empty cell until the player steps on it.

      } else if (board.exit.x === x && board.exit.y === y) {
        cell.classList.add("cell-exit");
        cell.innerHTML = '<span class="exit-icon">🚪</span>';

      } else if (board.start.x === x && board.start.y === y) {
        cell.classList.add("cell-start");
        // Faint "S" marker so the start tile is identifiable
        cell.innerHTML = '<span style="font-size:0.6rem;opacity:0.35;color:#00d4ff">START</span>';
      }

      dom.board.appendChild(cell);
    }
  }

  // Initialise the treasure progress icons in the sidebar
  buildTreasureProgress();

  // Stamp the start cell — player is already here
  stampVisited(board.start.x, board.start.y);
}

/** Returns the cell <div> for the given (x, y) coordinate. */
function getCell(x, y) {
  return dom.board.querySelector(`[data-x="${x}"][data-y="${y}"]`);
}

/**
 * Stamps a bush marker on a visited cell.
 * Skipped for wall cells and the exit so they keep their own look.
 */
function stampVisited(x, y) {
  const cell = getCell(x, y);
  if (!cell) return;
  if (cell.classList.contains("cell-wall")) return;
  if (cell.classList.contains("cell-exit")) return;
  cell.classList.add("cell-visited");
}

/**
 * Refreshes cell classes and sidebar stats to match the current GameState.
 * Called after every accepted move.
 */
function updateBoard() {
  const { board, state } = gs;

  // Mark collected treasure cells as "collected" (triggers CSS flash animation)
  for (const id of state.collected) {
    const t = board.treasures.find(tr => tr.id === id);
    if (!t) continue;
    const cell = getCell(t.x, t.y);
    if (cell && !cell.classList.contains("cell-collected")) {
      cell.classList.remove("cell-treasure");
      cell.classList.add("cell-collected");
      cell.innerHTML = "";   // remove gem icon once collected
    }
  }

  // Update sidebar stats
  updateStats();
}

/** Builds the row of gem icons in the sidebar that track collection progress. */
function buildTreasureProgress() {
  dom.treasureProgress.innerHTML = "";
  gs.board.treasures.forEach((t, i) => {
    const gem = document.createElement("span");
    gem.className = "treasure-gem";
    gem.dataset.treasureId = t.id;
    gem.textContent = "💎";
    gem.title = `Treasure ${i + 1} — worth ${t.value} points`;
    dom.treasureProgress.appendChild(gem);
  });
}

/** Updates sidebar stat numbers and treasure gem states. */
function updateStats() {
  const { board, state } = gs;

  // Moves remaining — flash danger red when low (≤ 3)
  dom.movesRemaining.textContent = state.movesRemaining;
  dom.movesRemaining.classList.toggle("danger", state.movesRemaining <= 3);

  // Score
  dom.score.textContent = state.score;

  // Treasure count
  const collected = state.collected.length;
  const total     = board.treasures.length;
  dom.treasuresStatus.textContent = `${collected} / ${total}`;

  // Gem icons — light up collected ones
  dom.treasureProgress.querySelectorAll(".treasure-gem").forEach(gem => {
    const id = gem.dataset.treasureId;
    if (state.collected.includes(id)) {
      gem.classList.add("found");
    }
  });
}


/* ============================================================================
   SECTION 8 — PLAYER RENDERER
   ============================================================================ */

/** Moves the player element to (x, y) via CSS custom properties. */
function movePlayer(x, y) {
  dom.player.style.setProperty("--player-x", x);
  dom.player.style.setProperty("--player-y", y);
}

/**
 * Triggers the one-shot "bounce" landing animation on the player inner circle.
 * Re-triggering requires removing and re-adding the class so CSS restarts.
 */
function triggerPlayerBounce() {
  dom.player.classList.remove("bounce");
  // Force a reflow so the browser registers the class removal before re-adding
  void dom.player.offsetWidth;
  dom.player.classList.add("bounce");
}

/**
 * Triggers the board shake animation (wall hit or edge hit).
 */
function triggerBoardShake() {
  dom.board.classList.remove("shake");
  void dom.board.offsetWidth;
  dom.board.classList.add("shake");
  // Remove the class after the animation completes so it can be re-triggered
  dom.board.addEventListener("animationend", () => dom.board.classList.remove("shake"), { once: true });
}


/* ============================================================================
   SECTION 9 — PARTICLE SYSTEM
   ============================================================================
   A simple canvas-based particle emitter for three effect types:
     "treasure" — golden sparkles burst from a collected gem cell
     "wall"     — dusty impact puff when the player hits a wall
     "win"      — colourful firework rockets from random board positions
   ============================================================================ */

const ctx = dom.canvas.getContext("2d");
let particles = [];
let particleRAF = null; // requestAnimationFrame handle

/** Resizes the particle canvas to match the board wrapper. */
function resizeCanvas() {
  // Wait one frame so the DOM has finished laying out the board
  requestAnimationFrame(() => {
    const rect = dom.boardWrapper.getBoundingClientRect();
    dom.canvas.width  = rect.width;
    dom.canvas.height = rect.height;
  });
}

/**
 * Spawns particles at pixel coordinate (px, py) for a given effect type.
 * @param {number} px    — X pixel position relative to the canvas
 * @param {number} py    — Y pixel position relative to the canvas
 * @param {"treasure"|"wall"|"win"} type
 */
function spawnParticles(px, py, type) {
  const configs = {
    treasure: {
      count: 14, speed: 4.0, colors: ["#ffd84d","#ffec8b","#ffa500","#ffffff"],
      sizeRange: [2, 5], gravity: 0.20, decayRange: [0.025, 0.040]
    },
    wall: {
      count:  8, speed: 2.5, colors: ["#4a6a8a","#2a4a6a","#8aaabb"],
      sizeRange: [2, 4], gravity: 0.28, decayRange: [0.05, 0.07]
    },
    win: {
      count: 28, speed: 6.0, colors: ["#00d4ff","#1e90ff","#00ffcc","#ffd84d"],
      sizeRange: [2, 6], gravity: 0.14, decayRange: [0.015, 0.022]
    }
  };
  const cfg = configs[type] || configs.treasure;

  for (let i = 0; i < cfg.count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = cfg.speed * (0.4 + Math.random() * 0.9);
    particles.push({
      x: px, y: py,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - (type === "win" ? 3 : 0), // win particles shoot upward
      size:  cfg.sizeRange[0] + Math.random() * (cfg.sizeRange[1] - cfg.sizeRange[0]),
      life:  1,
      decay: cfg.decayRange[0] + Math.random() * (cfg.decayRange[1] - cfg.decayRange[0]),
      color: cfg.colors[Math.floor(Math.random() * cfg.colors.length)],
      gravity: cfg.gravity,
      /* Win particles have a trailing sparkle tail */
      tail: type === "win" && Math.random() > 0.5
    });
  }

  if (!particleRAF) animateParticles();
}

/** Returns the pixel centre of a board cell relative to the canvas. */
function cellCenter(x, y) {
  const cellSize = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--cell-size")) || 78;
  const gap      = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--gap"))       || 5;
  return {
    px: x * (cellSize + gap) + cellSize / 2,
    py: y * (cellSize + gap) + cellSize / 2
  };
}

/** Animation loop for the particle system (runs only while particles exist). */
function animateParticles() {
  ctx.clearRect(0, 0, dom.canvas.width, dom.canvas.height);

  particles = particles.filter(p => p.life > 0);

  for (const p of particles) {
    // Apply physics
    p.x  += p.vx;
    p.y  += p.vy;
    p.vy += p.gravity;   // gravity pulls down
    p.vx *= 0.98;        // slight air resistance
    p.life -= p.decay;

    // Draw the particle circle
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    ctx.fill();

    // Optional: draw a small glint "star" cross on larger particles
    if (p.size > 5 && p.life > 0.5) {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 0.8;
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

/**
 * Launches a multi-burst win celebration — several volleys of firework particles
 * fired from random positions across the board.
 */
function launchWinFireworks() {
  const board = gs.board;
  let burst = 0;
  const totalBursts = 8;

  function fireBurst() {
    if (burst >= totalBursts) return;
    // Pick a random cell on the board as the origin for this burst
    const rx = Math.floor(Math.random() * board.width);
    const ry = Math.floor(Math.random() * board.height);
    const { px, py } = cellCenter(rx, ry);
    spawnParticles(px, py, "win");
    burst++;
    setTimeout(fireBurst, 220 + Math.random() * 180);
  }

  fireBurst();
}


/* ============================================================================
   SECTION 10 — TOAST NOTIFICATIONS
   ============================================================================ */

let toastTimer = null;

/**
 * Shows a brief toast message at the bottom of the screen.
 * @param {string} message — text to show
 * @param {"ok"|"wall"|"gold"|""} style — colour variant
 * @param {number} duration — ms before it fades, default 1800
 */
function showToast(message, style = "", duration = 1800) {
  const t = dom.toast;
  if (toastTimer) clearTimeout(toastTimer);

  t.textContent = message;
  t.className   = "toast show" + (style ? ` ${style}` : "");

  toastTimer = setTimeout(() => {
    t.classList.remove("show");
  }, duration);
}


/* ============================================================================
   SECTION 11 — HINT ENGINE
   ============================================================================
   Three tiered hints per level.
   Each call to useHint() advances to the next tier.
   ============================================================================ */

/** Resets the hint panel for a fresh run of the current level. */
function resetHints() {
  gs.hintsUsed = 0;
  dom.hintText.innerHTML = '<p class="hint-placeholder">Need help? Ask the guide for a hint.</p>';
  dom.hintCounter.textContent = "3 hints left";
  dom.hintExhausted.classList.add("hidden");
  dom.btnHint.disabled = false;
}

/**
 * Displays the next hint tier in the hint panel.
 * On the third call, disables the hint button and shows the exhaustion message.
 */
function useHint() {
  const level = gs.board && LEVELS[gs.levelIndex];
  if (!level) return;

  const hintIndex = gs.hintsUsed;
  if (hintIndex >= level.hints.length) return;

  // Build and animate in the hint entry
  const entry = document.createElement("div");
  entry.className = "hint-entry";
  entry.textContent = level.hints[hintIndex];
  dom.hintText.innerHTML = "";
  dom.hintText.appendChild(entry);

  gs.hintsUsed++;
  const remaining = level.hints.length - gs.hintsUsed;
  dom.hintCounter.textContent = remaining + " hint" + (remaining !== 1 ? "s" : "") + " left";

  if (gs.hintsUsed >= level.hints.length) {
    dom.btnHint.disabled = true;
    dom.hintExhausted.classList.remove("hidden");
  }
}


/* ============================================================================
   SECTION 12 — LEVEL LIFECYCLE
   ============================================================================ */

/**
 * Starts (or restarts) a level by index.
 * Builds the board DOM, resets all state, and switches to the game screen.
 */
function startLevel(index) {
  gs.levelIndex = index;
  gs.board      = LEVELS[index];
  gs.state      = initialState(gs.board);
  gs.hintsUsed  = 0;
  gs.visited    = new Set();
  // Mark the starting cell as visited immediately
  gs.visited.add(`${gs.board.start.x},${gs.board.start.y}`);

  // --- Update header ---
  dom.levelTitle.textContent = `Level ${index + 1}: ${gs.board.name}`;
  dom.levelStory.textContent = gs.board.story;

  // --- Rebuild board grid ---
  buildBoard();

  // --- Place player at start position ---
  movePlayer(gs.state.position.x, gs.state.position.y);
  dom.player.classList.remove("bounce");

  // --- Reset sidebar ---
  updateStats();
  resetHints();

  // --- Next level button: hide if this is the last level ---
  dom.btnNextLevel.style.display = (index < LEVELS.length - 1) ? "" : "none";

  // --- Hide any open modals ---
  dom.winModal.classList.add("hidden");
  dom.lossModal.classList.add("hidden");

  // --- Stop any running particles ---
  particles = [];
  if (particleRAF) { cancelAnimationFrame(particleRAF); particleRAF = null; }

  // --- Show the game screen ---
  showScreen("game-screen");
}

/** Returns to the title/level-select screen. */
function goToMenu() {
  showScreen("title-screen");
  dom.winModal.classList.add("hidden");
  dom.lossModal.classList.add("hidden");
}


/* ============================================================================
   SECTION 13 — MOVE HANDLER
   ============================================================================
   Central function that processes one player move, updates state, and
   triggers all visual feedback (animation, particles, toast, modals).
   ============================================================================ */

/**
 * Attempts to move the player in the given direction.
 * @param {"north"|"east"|"south"|"west"} direction
 */
function handleMove(direction) {
  if (!gs.state || gs.state.status !== "playing") return;

  const action = { type: "move", direction };
  const result = evaluateMove(gs.board, gs.state, action);

  if (!result.accepted) {
    // ---- Rejected move ----
    if (result.reason === "WALL") {
      triggerBoardShake();
      const { px, py } = cellCenter(gs.state.position.x, gs.state.position.y);
      spawnParticles(px, py, "wall");
      showToast("🧱 Blocked by a wall!", "wall", 1200);
    } else if (result.reason === "EDGE") {
      triggerBoardShake();
      showToast("🌊 That way is the abyss!", "wall", 1200);
    }
    return;
  }

  // ---- Accepted move — update state ----
  gs.state = result.state;

  // Record this cell as visited and stamp the bush marker on it
  const key = `${gs.state.position.x},${gs.state.position.y}`;
  if (!gs.visited.has(key)) {
    gs.visited.add(key);
    stampVisited(gs.state.position.x, gs.state.position.y);
  }

  // Slide the player to the new cell
  movePlayer(gs.state.position.x, gs.state.position.y);
  triggerPlayerBounce();

  // If a treasure was just collected, trigger particles + gem progress pop
  if (result.newlyCollected && result.newlyCollected.length > 0) {
    for (const t of result.newlyCollected) {
      const { px, py } = cellCenter(t.x, t.y);
      spawnParticles(px, py, "treasure");

      // Pop the sidebar gem icon
      const gem = dom.treasureProgress.querySelector(`[data-treasure-id="${t.id}"]`);
      if (gem) {
        gem.classList.add("found", "popping");
        gem.addEventListener("animationend", () => gem.classList.remove("popping"), { once: true });
      }

      showToast(`💎 Treasure collected! +${t.value} points`, "gold", 1800);
    }
  }

  // Update board cell states + stat numbers
  updateBoard();

  // ---- Check game outcome ----
  if (gs.state.status === "won") {
    setTimeout(() => showWinModal(), 350);  // small delay so player slide finishes
  } else if (gs.state.status === "lost") {
    setTimeout(() => showLossModal(), 350);
  } else if (gs.state.movesRemaining <= 3) {
    // Warning when only a few moves remain
    showToast(`⚠️ Only ${gs.state.movesRemaining} move${gs.state.movesRemaining === 1 ? "" : "s"} left!`, "wall", 1500);
  }
}


/* ============================================================================
   SECTION 14 — WIN / LOSS MODALS
   ============================================================================ */

/**
 * Rates the player's performance as 1–3 stars based on moves used vs. budget.
 * Under 60 % budget used → ★★★, under 80 % → ★★, otherwise → ★
 */
function calculateRating(movesUsed, initialMoves) {
  const fraction = movesUsed / initialMoves;
  if (fraction <= 0.60) return "★★★";
  if (fraction <= 0.80) return "★★";
  return "★";
}

/** Populates and reveals the win modal, then launches fireworks. */
function showWinModal() {
  const board   = gs.board;
  const state   = gs.state;
  const used    = board.initialMoves - state.movesRemaining;
  const rating  = calculateRating(used, board.initialMoves);

  dom.winScore.textContent     = state.score;
  dom.winMovesUsed.textContent = used;
  dom.winRating.textContent    = rating;
  dom.winMessage.textContent   =
    rating === "★★★" ? "Flawless expedition! An explorer of legend!" :
    rating === "★★"  ? "Great work, adventurer! The relics are safe." :
                       "You escaped! A little rough around the edges, but it counts!";

  dom.winModal.classList.remove("hidden");
  launchWinFireworks();

  // Save score to SQLite via the Node server, then load leaderboard.
  // Falls back silently when running without the server (file:// or npx serve).
  // Read explorer name from the title screen input (trim whitespace, fall back to "Explorer")
  const playerName = (dom.playerName?.value || "").trim() || "Explorer";

  saveScoreAndLoadLeaderboard({
    playerName,
    levelId:    board.id,
    levelName:  board.name,
    score:      state.score,
    movesUsed:  used,
    movesTotal: board.initialMoves,
    rating,
  });
}

/**
 * POSTs the score to /api/scores, then fetches the top-10 for this level
 * and renders them in the leaderboard table inside the win modal.
 * All errors are silently swallowed so a missing server never breaks the UI.
 */
async function saveScoreAndLoadLeaderboard({ playerName, levelId, levelName, score, movesUsed, movesTotal, rating }) {
  const tbody = document.getElementById("leaderboard-body");

  // 1. Save the score
  try {
    await fetch("/api/scores", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ playerName, levelId, levelName, score, movesUsed, movesTotal, rating }),
    });
  } catch (_) {
    // Server not running — that's fine, skip the leaderboard
    if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="lb-empty">Start the server with npm run dev to save scores.</td></tr>`;
    return;
  }

  // Refresh the header badge so the stored count updates immediately
  checkApiStatus();

  // 2. Fetch top scores for this level
  try {
    const res  = await fetch(`/api/scores/level/${encodeURIComponent(levelId)}`);
    const rows = await res.json();

    if (!tbody) return;
    if (!rows.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="lb-empty">No scores yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = rows.map((r, i) => `
      <tr class="${i === 0 ? "lb-first" : ""}">
        <td>${i + 1}</td>
        <td>${escapeHtml(r.player_name)}</td>
        <td class="lb-score">${r.score}</td>
        <td>${r.moves_used}</td>
        <td>${r.rating}</td>
      </tr>
    `).join("");
  } catch (_) {
    if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="lb-empty">Could not load scores.</td></tr>`;
  }
}

/** Escapes HTML special chars to prevent XSS from stored player names. */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Populates and reveals the loss modal. */
function showLossModal() {
  const board  = gs.board;
  const state  = gs.state;

  dom.lossScore.textContent     = state.score;
  dom.lossTreasures.textContent = `${state.collected.length} / ${board.treasures.length}`;
  dom.lossMessage.textContent   =
    state.collected.length === 0
      ? "You didn't collect a single treasure. Try again!"
      : `You found ${state.collected.length} treasure${state.collected.length > 1 ? "s" : ""} but couldn't reach the exit in time.`;

  dom.lossModal.classList.remove("hidden");
}


/* ============================================================================
   SECTION 15 — EVENT LISTENERS
   ============================================================================ */

/** Keyboard handler — Arrow Keys and WASD. */
document.addEventListener("keydown", e => {
  const dirMap = {
    ArrowUp:   "north", KeyW: "north",
    ArrowDown: "south", KeyS: "south",
    ArrowLeft: "west",  KeyA: "west",
    ArrowRight:"east",  KeyD: "east"
  };
  const dir = dirMap[e.code];
  if (dir) {
    e.preventDefault();   // prevent page scrolling from arrow keys
    handleMove(dir);
  }
});

/** D-Pad click handler (delegated from the dpad container). */
$("dpad").addEventListener("click", e => {
  const btn = e.target.closest(".dpad-btn");
  if (!btn) return;
  const dir = btn.dataset.dir;
  if (dir) {
    // Visual press feedback
    btn.classList.add("pressed");
    setTimeout(() => btn.classList.remove("pressed"), 150);
    handleMove(dir);
  }
});

/** Back button — return to level select. */
dom.btnBack.addEventListener("click", goToMenu);

/** Restart current level. */
dom.btnRestart.addEventListener("click", () => startLevel(gs.levelIndex));

/** Hint button. */
dom.btnHint.addEventListener("click", useHint);

/* --- Win modal buttons --- */
dom.btnNextLevel.addEventListener("click", () => {
  dom.winModal.classList.add("hidden");
  startLevel(gs.levelIndex + 1);
});

dom.btnReplayWin.addEventListener("click", () => {
  dom.winModal.classList.add("hidden");
  startLevel(gs.levelIndex);
});

dom.btnMenuWin.addEventListener("click", () => {
  dom.winModal.classList.add("hidden");
  goToMenu();
});

/* --- Loss modal buttons --- */
dom.btnRetry.addEventListener("click", () => {
  dom.lossModal.classList.add("hidden");
  startLevel(gs.levelIndex);
});

dom.btnHintRetry.addEventListener("click", () => {
  // Restart with the first hint already revealed
  dom.lossModal.classList.add("hidden");
  startLevel(gs.levelIndex);
  setTimeout(useHint, 400);   // slight delay so the hint panel is visible
});

dom.btnMenuLoss.addEventListener("click", () => {
  dom.lossModal.classList.add("hidden");
  goToMenu();
});

/** Resize: re-sync the particle canvas when the window is resized. */
window.addEventListener("resize", resizeCanvas);


/* ============================================================================
   SECTION 16 — BOOT
   ============================================================================ */

/**
 * Name validation flow:
 *  1. Level cards start locked (class "locked") — player cannot choose a level.
 *  2. Player types a name and clicks "Confirm →".
 *  3. We hit GET /api/names/check?name=... on the server.
 *     • Name taken  → show red "Name already taken" message, stay locked.
 *     • Name free   → show green "Ready to explore!", unlock level cards.
 *     • Server down → still unlock (name saved as-is, no uniqueness check possible).
 *  4. If the player edits the name after confirming, the cards lock again.
 */
function setupNameEntry() {
  const input   = dom.playerName;
  const btn     = dom.btnConfirmName;
  const status  = dom.nameStatus;
  const cards   = dom.levelCards;

  if (!input || !btn || !cards) return;  // elements not in DOM

  // Start locked
  cards.classList.add("locked");

  // Re-lock if the player edits the name after confirming
  input.addEventListener("input", () => {
    cards.classList.add("locked");
    status.className = "name-status";
    status.textContent = "";
  });

  // Allow pressing Enter in the name box to trigger confirm
  input.addEventListener("keydown", e => {
    if (e.key === "Enter") btn.click();
  });

  btn.addEventListener("click", async () => {
    const name = input.value.trim();

    // Empty name
    if (!name) {
      status.className = "name-status empty";
      status.textContent = "⚠ Please enter a name before playing.";
      return;
    }

    // Show checking state
    btn.disabled = true;
    status.className = "name-status checking";
    status.textContent = "Checking…";

    try {
      const res  = await fetch(`/api/names/check?name=${encodeURIComponent(name)}`,
                               { signal: AbortSignal.timeout(2000) });
      const data = await res.json();

      if (data.taken) {
        // Name already in the leaderboard — ask them to pick another
        status.className = "name-status taken";
        status.textContent = `✗ "${name}" is already taken — choose a different name.`;
        input.focus();
        input.select();
      } else {
        // Unique name — unlock the level cards
        status.className = "name-status ok";
        status.textContent = `✓ Welcome, ${name}! Choose your expedition below.`;
        cards.classList.remove("locked");
      }
    } catch (_) {
      // Server not running — allow play anyway, name will be saved when server is up
      status.className = "name-status ok";
      status.textContent = `✓ ${name} — server offline, scores won't be saved.`;
      cards.classList.remove("locked");
    } finally {
      btn.disabled = false;
    }
  });
}

/**
 * Checks whether the Node score server is reachable by hitting GET /api/scores.
 * Updates the small status badge in the game header:
 *   • Green pulse + "API + SQLite ✓"  → server is running and DB is live
 *   • Red       + "Offline (no scores)" → server not found (file:// or not started)
 *
 * This runs once at boot and gives you visible proof that the API + SQLite
 * backend is actually connected, not just assumed.
 */
async function checkApiStatus() {
  const el    = dom.apiStatus;
  const label = el?.querySelector(".api-label");
  if (!el || !label) return;

  try {
    const res = await fetch("/api/scores", { signal: AbortSignal.timeout(2000) });
    if (!res.ok) throw new Error("non-ok");
    const rows = await res.json();              // array from SQLite
    el.classList.add("connected");
    el.classList.remove("offline");
    // Show record count so you can SEE the DB has real data
    label.textContent = `API + SQLite ✓  (${rows.length} score${rows.length === 1 ? "" : "s"} stored)`;
    console.log(`[TreasureHunt] Score API connected — ${rows.length} record(s) in SQLite`);
  } catch {
    el.classList.add("offline");
    el.classList.remove("connected");
    label.textContent = "Offline (scores disabled)";
    console.warn("[TreasureHunt] Score API not reachable — run: npm run dev");
  }
}

/** Initialises the game on page load. */
function init() {
  buildTitleBackground();   // animated background bubbles + rays
  buildLevelCards();        // inject level cards into title screen
  showScreen("title-screen");
  setupNameEntry();         // lock level cards until a unique name is confirmed
  checkApiStatus();         // probe the Node/SQLite backend and update the status badge
  console.log("[TreasureHunt] Ready — choose an expedition to begin!");
}

// Run on DOM ready (the script tag is deferred to end of <body>)
init();
