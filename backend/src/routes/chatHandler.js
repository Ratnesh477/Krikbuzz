import { randomUUID } from 'node:crypto';
import { db } from '../db/index.js';
import { moderateMessage } from '../ai/moderation.js';
import { broadcastEvent, getRedisClient } from '../ws/hub.js';

// M5: rate limit 5 messages / 10 seconds per fan. Uses Redis sorted-set
// sliding window when REDIS_URL is configured (G1 multi-instance consistency),
// falling back to an in-memory Map for single-instance mode.
const windows = new Map(); // `${matchId}:${userId}` -> timestamps[]
const WINDOW_MS = 10_000;
const MAX_MESSAGES = 5;

async function rateLimited(key) {
  const now = Date.now();
  const redis = getRedisClient();
  if (redis) {
    try {
      const rKey = `ratelimit:chat:${key}`;
      const member = `${now}-${randomUUID()}`;
      const results = await redis
        .multi()
        .zremrangebyscore(rKey, 0, now - WINDOW_MS)
        .zadd(rKey, now, member)
        .zcard(rKey)
        .pexpire(rKey, WINDOW_MS)
        .exec();
      const count = results?.[2]?.[1];
      if (typeof count === 'number') return count > MAX_MESSAGES;
    } catch (e) {
      console.warn('[chat] redis rate limit failed, falling back to memory:', e.message);
    }
  }
  const arr = (windows.get(key) || []).filter((t) => now - t < WINDOW_MS);
  arr.push(now);
  windows.set(key, arr);
  return arr.length > MAX_MESSAGES;
}

export async function chatHandler(req, res) {
  const matchId = req.params.id;
  const { text } = req.body || {};
  if (!text || typeof text !== 'string' || !text.trim()) {
    return res.status(400).json({ error: 'text is required' });
  }
  if (text.length > 500) {
    return res.status(400).json({ error: 'Message too long (max 500 characters)' });
  }

  const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
  if (!match) return res.status(404).json({ error: 'Match not found' });

  const key = `${matchId}:${req.user.id}`;
  if (await rateLimited(key)) {
    return res.status(429).json({ error: 'Rate limit exceeded: max 5 messages per 10 seconds' });
  }

  const moderation = await moderateMessage(text);
  if (moderation.blocked) {
    return res.status(422).json({ error: moderation.reason || 'Message blocked by moderation' });
  }

  const id = randomUUID();
  const createdAt = Date.now();
  db.prepare('INSERT INTO chat_messages (id, match_id, user_id, text, created_at) VALUES (?, ?, ?, ?, ?)').run(
    id,
    matchId,
    req.user.id,
    text,
    createdAt
  );

  const message = { id, matchId, userId: req.user.id, name: req.user.name, text, createdAt };
  broadcastEvent(matchId, { type: 'chat', message });

  res.status(201).json({ message });
}
