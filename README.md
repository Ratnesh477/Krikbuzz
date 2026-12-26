# Krikbuzz Live

A real-time cricket match centre: live scoreboard, ball-by-ball feed with AI
commentary, over-by-over predictions with a leaderboard, fan chat with AI
moderation, and "Ask the match" grounded Q&A — built for the "Krikbuzz
Live" full-stack brief.

## Stack

- **Backend**: Node.js (>=22.13) + Express, native `ws` WebSockets, SQLite
  via Node's built-in `node:sqlite` module for persistence (no native
  compile step — nothing to build, no Visual Studio/Xcode/build-essential
  needed on any OS), JWT auth with bcrypt password hashing.
- **Frontend**: React (Vite), mobile-first, no UI framework — hand-rolled
  CSS tuned for a phone screen first.
- **AI**: a pluggable provider layer (Groq / OpenRouter / Gemini, your
  choice) with a fully-functional rule-based fallback, so the whole app —
  commentary, moderation, Ask-the-match, innings summaries — runs and
  passes every requirement with **zero API keys configured**.

SQLite stands in for "Postgres or MongoDB": same relational shape as a
Postgres schema (see `backend/src/db/schema.sql`), zero infra to stand up
for local grading. Swapping the driver for `pg` is a day-one change if
you need a shared/scaled database; nothing above the `db` module needs to
change.

## Quick start

Requires **Node.js 22.13+** (the backend uses Node's built-in `node:sqlite`,
which needs no separate install, no native compiler, and no build tools on
any OS — just a recent enough Node). Check with `node --version`.

```bash
# Terminal 1 — backend (serves the API + WebSocket hub, seeds and drives
# the always-live "demo" match, one ball every 3s, forever)
cd backend
npm install
npm start                # listens on :4000

# Terminal 2 — frontend
cd frontend
npm install
npm run dev               # listens on :5173, proxies /api and /ws to :4000
```

Open http://localhost:5173, sign up (the **first** account ever created
becomes `admin`; every account after that is a `fan`), and watch the
"demo" match play itself.

To enable a real LLM: copy `backend/.env.example` to `backend/.env`, set
`AI_PROVIDER=groq` (or `openrouter` / `gemini`) and the matching API key.
No restart-time dependency: the app works identically either way, just
with LLM-written commentary/summaries instead of templated ones, and an
LLM-backed layer added on top of the chat moderation wordlist.

### Running the contract tests

```bash
cd backend
npm start &              # needs a live server to test against
sleep 2
npm test
```

7 tests cover: health, signup/login + bearer auth, matches/balls shape,
prediction auth + validation, chat auth + rate limit (5/10s) + moderation
(422), grounded vs. refused "ask the match" answers, and the admin-only
simulate endpoint.

## Required contract

All endpoints in the brief are implemented exactly as specified:

- `GET /api/health`
- `POST /api/auth/signup`, `POST /api/auth/login` → `{ token, user }`, bearer auth
- `GET /api/matches`, `GET /api/matches/:id/balls?since=<seq>`
- `WebSocket /ws?matchId=<id>&since=<seq>` — every ball as `{ type: "ball", seq, ... }`
- `POST /api/matches/:id/predictions { innings, over, bucket }`
- `GET /api/matches/:id/leaderboard`, `POST /api/matches/:id/chat { text }`, `POST /api/matches/:id/ask { question }`
- `POST /api/matches/:id/simulate` — admin only

(A few read-only extras were added for the frontend: `GET /api/matches/:id`
for the full scorecard, and `GET /api/matches/:id/chat` for chat history —
neither changes or conflicts with the required contract above.)

## How each mandatory requirement is met

**M1 — Auth & roles.** Signup/login issue a JWT carrying `role`
(`fan`/`admin`); `authRequired` middleware verifies it on every
write, `requireRole('admin')` gates `/simulate`. The first signup becomes
admin automatically (convenience for local grading) — there's no
client-settable role field anywhere.

**M2 — Live feed.** Every delivery is a row in `balls` with a strictly
increasing `seq` per match (`backend/src/ballEngine.js`). The scoreboard
(`backend/src/scorecard.js`, mirrored client-side in
`frontend/src/lib/scorecard.js` for instant re-render) counts only legal
balls into overs, so wides/no-balls never corrupt the over count, and run
rate is recomputed from the exact same ball list — there's only one source
of truth for "what happened."

**M3 — Realtime.** `backend/src/ws/hub.js` keeps an in-memory `Set` of
live sockets per match and pushes a ball the instant it's inserted — no
polling, no batching, so fan-out is bounded by `JSON.stringify` + socket
write time, not by a timer (comfortably under 1s even at hundreds of
connections on one box; see the scaling note below for 50k+). On
connect, the server reads `?since=<seq>` and replays every missed ball
from SQLite, in order, **before** the socket joins the live broadcast
set — so there's no gap and no duplicate between "replay" and "live."
The frontend's `useMatchSocket` hook reconnects with exponential backoff
and always resumes from the last `seq` it actually saw.

**M4 — Predictions.** A prediction is only accepted for the over that
hasn't started yet (`currentOverState` in `scorecard.js`, checked against
the client's claimed `over`); the DB's
`UNIQUE(match_id, user_id, innings, over_num)` constraint makes "one
prediction per fan per over" a hard guarantee, not just an app-level
check. The instant the 6th legal ball of an over is recorded,
`scoreCompletedOver` (in `predictions.js`) scores every unscored
prediction for that over (10 exact bucket / 3 adjacent / 0 otherwise) and
broadcasts a fresh leaderboard over the same WebSocket.

**M5 — Fan chat.** Per-user-per-match in-memory sliding window, 5
messages / 10s (`backend/src/routes/chatHandler.js`); rejects with 429
over the limit. Every message is checked by `ai/moderation.js` — a
synchronous word-pattern check that always runs, plus an LLM classifier
layered on top when a provider key is set — and a 422 is returned for
anything blocked, with nothing written to the DB or broadcast.

**M6 — AI.**
- *(a) Commentary*: generated **after** the ball is already broadcast
  (`ballEngine.js`), entirely fire-and-forget — a slow or down LLM can
  never delay a ball reaching fans. The result streams to clients
  separately as a `commentary` event and backfills the ball row.
- *(b) Ask the match*: every number in an answer is computed
  deterministically from the stored balls (`ai/ask.js`) — the LLM, when
  configured, is only allowed to *rephrase* a precomputed sentence, and
  the rephrase is rejected (falling back to the plain template) if it
  contains any number not already present in the source sentence. A
  question that doesn't match a known, data-backed intent (score, run
  rate, wickets, top scorer, top wicket-taker, last ball) is refused
  outright rather than answered speculatively.

**M7 — Product quality.** Mobile-first CSS (`frontend/src/styles.css`),
bottom tab nav sized for thumbs, skeleton loading states, explicit empty
states ("no deliveries yet", "no messages yet"), inline error states,
`aria-live` on the feed/chat so screen readers announce new content,
labelled form inputs, and a visible connect/reconnect indicator.

## Good-to-haves implemented

- **G1 — scaling the hub across instances**: actually implemented, not
  just designed. Set `REDIS_URL` in `backend/.env` and run two or more
  backend processes behind a load balancer — `ws/hub.js` publishes every
  ball/event to a shared Redis channel, and every instance delivers it to
  its own locally-connected sockets, so a fan on instance B still gets
  every ball recorded on instance A. Leave `REDIS_URL` unset (the
  default) and the hub runs exactly as before, single-instance, with
  zero extra infrastructure. `GET /api/status` reports which mode is
  active (`single-instance` or `redis-pubsub`) and the current connection
  count for the demo match.
- **G2 — AI innings summary**: `ai/summary.js` generates 3 highlights
  from the closed innings' scorecard the instant it ends, broadcast as an
  `innings_summary` event and shown as a banner in the UI.

## Extra features beyond the brief

Added on top of the mandatory + good-to-have scope:

- **Full scorecard tab** (`FullScorecard.jsx`): complete batting and
  bowling tables per innings (strike rate, economy), not just the single
  top scorer/wicket-taker shown in "Ask the match".
- **Run-progression ("worm") chart** (`WormChart.jsx`): an inline SVG
  plotting cumulative runs per over for each innings, computed client-side
  from the same ball stream the scoreboard uses.
- **Admin control panel** (`AdminPanel.jsx`, admin role only): manually
  inject a delivery (runs, wicket, wide/no-ball, custom batsman/bowler)
  through the existing admin-only `POST /simulate` endpoint — lets a
  match operator steer the live demo (force a six, force a wicket) for a
  walkthrough instead of waiting on the random simulator.
- **Push-style notifications** (bonus: "push notifications for
  wickets"): a bell toggle requests browser `Notification` permission;
  wickets and sixes then raise a system notification even if the tab is
  backgrounded, driven straight off the live ball stream.
- **Sound effects**: short WebAudio beeps (no audio files, so they work
  offline too) for sixes, fours and wickets, with a mute toggle.
- **Offline-capable PWA** (bonus: "a PWA that works offline for the
  scorecard"): `public/manifest.json` + `public/sw.js` make the app
  installable; the service worker caches the app shell (cache-first,
  background revalidate) and the last-fetched scorecard per match
  (network-first, cache fallback), so reopening the app offline still
  shows the last score it saw instead of a blank error.
- **Voice "Ask the match"** (bonus): a mic button
  (`useVoiceInput.js`) wraps the standard Web Speech API — speak a
  question instead of typing it, on browsers that support
  `SpeechRecognition` (hidden automatically where it isn't supported, no
  dead button).

## Walkthrough answers

**How does a reconnecting fan get missed balls?** They never lose their
place: the client remembers the last `seq` it rendered and reconnects to
`/ws?matchId=demo&since=<lastSeq>`. The server's very first action on
that socket is a synchronous SQLite read of every ball with
`seq > since`, replayed in order, followed by a `replay_complete` marker
— only then does the socket join the live broadcast set, so there's
provably no gap (new balls can't be emitted until this handler returns,
since Node is single-threaded) and no duplicate (the client's
`seq`-keyed de-dupe in `useMatchSocket` is a second line of defence).

**How do you stop the AI from inventing stats?** Two layers: (1) the
model never computes a number — `ai/ask.js` and `ai/summary.js` compute
every figure from `scorecard.js` first and only ever ask the LLM to
rephrase a sentence that already contains the number; (2) that rephrase
is checked — every number in the LLM's output must already appear in the
source sentence, or the rephrase is discarded and the deterministic
template is used instead. Commentary (`ai/commentary.js`) is prompted
with only that single ball's structured fields and asked to describe —
not predict or embellish — so there's nothing for it to invent beyond
flavour text.

**What breaks first at 100,000 fans?**
1. **The WebSocket hub, first.** One Node process holding 100k open
   sockets and `JSON.stringify`-ing + writing the same message 100k times
   per ball (every 3s) is CPU- and fd-bound long before 100k connections
   — a single box runs out of event-loop headroom in the tens of
   thousands. Fix: shard fans across N instances behind a load balancer,
   each instance keeping only its own sockets in `matchRooms`, and
   replace the direct iterate-and-send in `hub.js` with "publish to a
   Redis channel for this match; every instance's subscriber fans out to
   its local sockets." The replay-then-join logic is unchanged since it
   already reads from the shared SQLite/Postgres.
2. **SQLite itself, second.** `node:sqlite` is single-writer; it's fine
   for one simulator thread but would need to become Postgres (the
   schema is already written in Postgres-compatible SQL) the moment more
   than one process needs to write balls, or read volume climbs with
   100k dashboard polls. Reads (scorecard, leaderboard) should also move
   behind a short-TTL cache (a few hundred ms) once polled by tens of
   thousands of fans instead of pushed to them.
3. **The chat rate limiter, third** — it's an in-memory `Map` today, so
   it would need to move to Redis (`INCR` + `EXPIRE`) the moment chat
   write traffic is spread across more than one instance, or two fans on
   different instances could each get their own private 5-message
   allowance.
4. **The LLM calls, fourth** — commentary/moderation/ask are already
   async and non-blocking per request, but at 100k concurrent chat
   messages or ask-the-match calls, provider rate limits (not our code)
   become the bottleneck; the rule-based fallback paths exist precisely
   so the product degrades gracefully (plain commentary, wordlist-only
   moderation) rather than queuing or failing when that happens.

## Project layout

```
backend/
  src/
    db/            SQLite schema + connection
    ws/hub.js       WebSocket fan-out + reconnect replay (+ optional Redis pub/sub, G1)
    ai/             provider.js, commentary.js, ask.js, moderation.js, summary.js
    routes/         auth.js, matches.js, chatHandler.js
    scorecard.js    pure scoring/overs/run-rate math (shared by API + simulator + ask)
    ballEngine.js   single place a ball is ever recorded/broadcast/scored
    simulator.js    always-on demo match generator (1 ball / 3s, loops forever)
    auth.js         JWT sign/verify + role middleware
    server.js       wiring (also serves GET /api/status — hub mode + connection count)
  test/contract.test.js
frontend/
  public/           manifest.json, sw.js (offline PWA), pwa-icon.svg
  src/
    components/     Scoreboard, BallFeed, FullScorecard, WormChart, Predictions,
                    Leaderboard, Chat, AskMatch, AdminPanel, AuthScreen
    hooks/          useAuth, useMatchSocket (reconnect/replay client), useVoiceInput
    lib/            api.js, scorecard.js (mirrors backend math client-side), effects.js (sound + notifications)
    App.jsx, styles.css
```
