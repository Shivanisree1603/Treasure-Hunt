/*
 * =============================================================================
 * api.ts — REST API client
 * =============================================================================
 *
 * Thin typed wrappers around the .NET backend (Api/Program.cs).
 * All requests target http://localhost:5055 (the default .NET Kestrel port).
 *
 * API surface (see Api/Program.cs for the server-side implementation):
 *   POST   /api/sessions                  — create a new game session
 *   POST   /api/sessions/:id/actions      — submit a move
 *   GET    /api/sessions/:id              — read current session state
 *   GET    /api/sessions/:id/hint         — request the next hint
 *   GET    /health                        — liveness check
 *
 * Error handling strategy:
 *   - 4xx responses are returned as ApiError so the caller can show the user
 *     the rejection reason (WALL, EDGE, INVALID_ACTION, GAME_COMPLETE).
 *   - 5xx or network errors throw an Error so the UI can display a toast.
 * =============================================================================
 */

import type {
  Board,
  CreateSessionResponse,
  ActionRequest,
  ActionResponse,
  SessionResponse,
  HintResponse,
} from "./types.js";

/** Base URL for all API calls. Change this if the API runs on a different port. */
export const API_BASE = "http://localhost:5055";

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

/** Represents a 4xx API rejection (rule violation, bad request, etc.). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name   = "ApiError";
    this.status = status;
    this.code   = code;
  }
}

// ---------------------------------------------------------------------------
// Low-level fetch helper
// ---------------------------------------------------------------------------

/**
 * Makes a JSON fetch request and returns the parsed response.
 * Throws ApiError on 4xx (rule rejections) and Error on 5xx / network failure.
 */
async function request<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown
): Promise<T> {
  const url = `${API_BASE}${path}`;

  const init: RequestInit = {
    method,
    headers: { "Content-Type": "application/json" },
  };

  if (body !== undefined) {
    init.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (err) {
    // Network failure (API not running, CORS blocked, etc.)
    throw new Error(`Network error — is the API server running? (${String(err)})`);
  }

  if (response.ok) {
    // 200–299: parse and return JSON body
    return (await response.json()) as T;
  }

  if (response.status >= 400 && response.status < 500) {
    // 4xx: rule rejection or bad request — parse the error body
    let code = "UNKNOWN";
    let message = `HTTP ${response.status}`;
    try {
      const err = (await response.json()) as { code?: string; message?: string };
      code    = err.code    ?? code;
      message = err.message ?? message;
    } catch {
      /* ignore JSON parse errors on error responses */
    }
    throw new ApiError(response.status, code, message);
  }

  // 5xx: server error
  throw new Error(`Server error: HTTP ${response.status} from ${path}`);
}

// ---------------------------------------------------------------------------
// API methods
// ---------------------------------------------------------------------------

/**
 * Creates a new game session for the given board.
 * The board data is stored server-side in SQLite; subsequent calls only need the session ID.
 */
export async function createSession(board: Board): Promise<CreateSessionResponse> {
  return request<CreateSessionResponse>("POST", "/api/sessions", { board });
}

/**
 * Submits a move action for the given session.
 * The server loads the stored state, runs the C# rules, persists the new state, and responds.
 *
 * HTTP status codes from the API (matching the contract):
 *   200  accepted move
 *   400  INVALID_ACTION
 *   409  WALL, EDGE, or GAME_COMPLETE
 */
export async function submitAction(
  sessionId: string,
  action: ActionRequest
): Promise<ActionResponse> {
  return request<ActionResponse>("POST", `/api/sessions/${sessionId}/actions`, action);
}

/**
 * Fetches the current session state from the server.
 * Useful after a page reload to restore the game.
 */
export async function getSession(sessionId: string): Promise<SessionResponse> {
  return request<SessionResponse>("GET", `/api/sessions/${sessionId}`);
}

/**
 * Requests the next tiered hint for the session.
 * The server advances the hint index and returns the hint text.
 */
export async function getHint(sessionId: string): Promise<HintResponse> {
  return request<HintResponse>("GET", `/api/sessions/${sessionId}/hint`);
}

/**
 * Checks whether the API server is reachable.
 * Returns true if the server is healthy, false otherwise.
 */
export async function checkHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/health`);
    return res.ok;
  } catch {
    return false;
  }
}
