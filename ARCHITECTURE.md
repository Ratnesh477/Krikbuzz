# Krikbuzz Live — Architecture

## Overview

Krikbuzz Live is a real-time cricket match centre split into two decoupled applications:

- **Frontend (`frontend/`)**: A mobile-first React + Vite single-page application communicating over REST (`/api/*`) and WebSockets (`/ws`).
- **Backend (`backend/`)**: A Node.js (`>=22.13.0`) Express + `ws` WebSocket server backed by embedded SQLite (`node:sqlite`), with optional Redis pub/sub for horizontal WebSocket scaling and a pluggable LLM layer with rule-based fallbacks.

```mermaid
flowchart LR
  Client["React + Vite Frontend"] -->|REST /api/*| API["Express Routes"]
  Client <-->|WebSocket /ws?matchId&since| Hub["WS Hub (ws)"]
  Sim["Ball Simulator / Admin Simulate"] --> Engine["ballEngine.recordBall()"]
  Engine --> DB[("SQLite (node:sqlite)")]
  Engine --> Hub
  Engine -.->|async, non-blocking| AI["AI Layer (Groq / OpenRouter / Gemini / Fallback)"]
  API --> DB
  Hub <-->|optional REDIS_URL| Redis[("Redis Pub/Sub")]
```

---

## Backend (`backend/src/`)

### Entry Point & Server (`server.js`)
- Creates an Express app with CORS and JSON parsing, exposing `/api/health`, `/api/status`, `/api/auth`, and `/api/matches`.
- Wraps Express in `http.createServer(app)`, attaches the WebSocket hub (`attachWebSocketHub`), and starts the always-on demo match simulator (`startSimulator`) unless `DISABLE_SIMULATOR=true`.

### Ball Pipeline & Simulator (`ballEngine.js`, `simulator.js`)
- Both the automated match simulator and the admin-only `POST /api/matches/:id/simulate` endpoint call the same `recordBall(matchId, fields)` function.
- Each delivery gets a strictly increasing `seq` per match (`MAX(seq) + 1`), is written to SQLite, and is immediately broadcast to connected clients.
- Async post-ball work (AI commentary generation and `scoreCompletedOver` prediction scoring) runs without blocking live ball delivery.

### WebSocket Hub & Reconnect Replay (`ws/hub.js`)
- Clients connect to `/ws?matchId=<id>&since=<lastSeq>`.
- On connect, the hub queries SQLite for any balls with `seq > since` and replays them in order before streaming live events.
- **Single-instance mode** (default): Fans receive balls directly from the in-memory `matchRooms` map.
- **Multi-instance mode** (`REDIS_URL` set): Broadcasts are also published to the `krikbuzz:events` Redis channel via `ioredis`. Each instance subscribes and delivers to its local sockets, skipping its own echo via a per-process `INSTANCE_ID`.

### Database (`db/index.js`, `db/schema.sql`)
- Uses Node's built-in `node:sqlite` (`DatabaseSync`) with WAL mode (`PRAGMA journal_mode = WAL`) and foreign keys enabled.
- Tables:
  - `users`: `id`, `email`, `password` (bcrypt hash), `name`, `role` (`fan` | `admin`)
  - `matches`: match metadata, `overs_limit`, and `status`
  - `balls`: composite primary key `(match_id, seq)`, delivery stats, and async `commentary`
  - `predictions`: per-user over bucket (`0-5`, `6-10`, `11+`) and scored `points`
  - `chat_messages`: match fan chat history
  - `ball_reactions`: emoji reaction counts per `(match_id, seq, emoji)`

### Authentication (`auth.js`, `routes/auth.js`)
- Passwords are hashed with `bcryptjs`.
- `signToken` issues 7-day JWTs signed with `JWT_SECRET`.
- The first registered user in the database is assigned `admin`; all subsequent signups are `fan`.

### Pluggable AI Layer (`ai/`)
- `provider.js` exposes `completeText(prompt, opts)` supporting `groq`, `openrouter`, and `gemini` via `AI_PROVIDER`.
- If `AI_PROVIDER=none`, no key is configured, or an upstream call fails, `completeText` returns `null`.
- Callers (`commentary.js`, `ask.js`, `moderation.js`, `summary.js`) treat `null` as a signal to use deterministic, rule-based implementations so the live feed is never blocked.

---

## Frontend (`frontend/src/`)

- **API Client (`lib/api.js`)**: Reads `VITE_API_URL` (defaulting to `/api` for the Vite dev proxy) and attaches bearer tokens from auth state.
- **WebSocket Hook (`hooks/useMatchSocket.js`)**: Reads `VITE_WS_URL` (defaulting to `ws(s)://<host>/ws`), tracks `lastSeqRef`, deduplicates incoming balls by `seq`, and reconnects with backoff.
- **UI Components (`components/`)**: `AuthScreen`, `Scoreboard`, `BallFeed`, `FullScorecard`, `WormChart`, `Predictions`, `Leaderboard`, `Chat`, `AskMatch`, and `AdminPanel`.

---

## Production Deployment

- **Frontend**: Deployed as a static Vite build on **Vercel** (`Root Directory: frontend`), configured with `VITE_API_URL` and `VITE_WS_URL`.
- **Backend**: Deployed on a persistent Node.js host (**Render**) to support long-lived `ws` WebSocket connections, the in-process ball simulator, and SQLite persistence.
