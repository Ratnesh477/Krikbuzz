import { WebSocketServer } from 'ws';
import { randomUUID } from 'node:crypto';
import { db } from '../db/index.js';

// --- In-memory fan-out hub, with an optional Redis pub/sub backbone -------
//
// Single-instance path (no REDIS_URL set): identical to before — a ball is
// delivered to every locally-connected socket for its match the instant
// it's broadcast, no polling, no batching delay.
//
// G1 (scale the hub across instances): when REDIS_URL is set, every
// broadcast is ALSO published to a shared Redis channel. Every instance
// (the publisher included) subscribes to that channel; each delivers the
// message only to the sockets it personally holds, so a fan connected to
// instance B still gets every ball recorded by instance A, with no extra
// code at the call site (simulator.js / ballEngine.js never need to know
// whether Redis is in the picture). The publishing instance skips its own
// echo (it already delivered locally, synchronously, for lowest latency)
// using a per-process origin id.
//
// Correctness carries over unchanged: replay-on-reconnect still reads from
// SQLite/Postgres, which is already the single shared source of truth
// regardless of how many API/WS instances are running.

const INSTANCE_ID = randomUUID();
const CHANNEL = 'krikbuzz:events';
const matchRooms = new Map(); // matchId -> Set<ws>

let redisPub = null;
let redisSub = null;

async function setupRedis() {
  const url = process.env.REDIS_URL;
  if (!url) return;
  try {
    const { default: Redis } = await import('ioredis');
    redisPub = new Redis(url);
    redisSub = new Redis(url);
    await redisSub.subscribe(CHANNEL);
    redisSub.on('message', (_channel, raw) => {
      try {
        const { matchId, payload, origin } = JSON.parse(raw);
        if (origin === INSTANCE_ID) return; // already delivered locally
        deliverLocal(matchId, payload);
      } catch (e) {
        console.warn('[hub] bad redis message', e.message);
      }
    });
    console.log('[hub] Redis pub/sub enabled — hub can scale across instances');
  } catch (e) {
    console.warn('[hub] Redis configured but unavailable, falling back to single-instance mode:', e.message);
    redisPub = null;
    redisSub = null;
  }
}
setupRedis();

function room(matchId) {
  let r = matchRooms.get(matchId);
  if (!r) {
    r = new Set();
    matchRooms.set(matchId, r);
  }
  return r;
}

function deliverLocal(matchId, payload) {
  for (const ws of room(matchId)) {
    if (ws.readyState === ws.OPEN) ws.send(payload);
  }
}

function publish(matchId, payload) {
  deliverLocal(matchId, payload);
  if (redisPub) {
    redisPub.publish(CHANNEL, JSON.stringify({ matchId, payload, origin: INSTANCE_ID })).catch((e) => {
      console.warn('[hub] redis publish failed (continuing with local-only delivery):', e.message);
    });
  }
}

export function broadcastBall(matchId, ball) {
  publish(matchId, JSON.stringify({ type: 'ball', seq: ball.seq, matchId, ball }));
}

export function broadcastEvent(matchId, event) {
  publish(matchId, JSON.stringify({ type: event.type, matchId, ...event }));
}

export function connectedCount(matchId) {
  return room(matchId).size;
}

export function hubStatus() {
  return { mode: redisPub ? 'redis-pubsub' : 'single-instance', instanceId: INSTANCE_ID };
}

export function getRedisClient() {
  return redisPub;
}

export function attachWebSocketHub(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://localhost');
    const matchId = url.searchParams.get('matchId');
    const since = Number(url.searchParams.get('since') || '0');

    if (!matchId) {
      ws.send(JSON.stringify({ type: 'error', error: 'matchId is required' }));
      ws.close();
      return;
    }

    // Replay missed balls, in order, before joining the live room.
    const missed = db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
      .all(matchId, Number.isFinite(since) ? since : 0);

    for (const ball of missed) {
      ws.send(JSON.stringify({ type: 'ball', seq: ball.seq, matchId, ball, replay: true }));
    }
    ws.send(JSON.stringify({ type: 'replay_complete', matchId, lastSeq: missed.at(-1)?.seq ?? since }));

    room(matchId).add(ws);

    ws.on('close', () => {
      room(matchId).delete(ws);
    });
    ws.on('error', () => {
      room(matchId).delete(ws);
    });
  });

  return wss;
}
