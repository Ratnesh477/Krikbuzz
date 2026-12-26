import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { db } from '../db/index.js';
import { authRequired, requireRole } from '../auth.js';
import { computeScorecard, currentOverState } from '../scorecard.js';
import { getLeaderboard } from '../predictions.js';
import { recordBall, nextSeq } from '../ballEngine.js';
import { broadcastEvent } from '../ws/hub.js';

export const matchesRouter = Router();

const ALLOWED_REACTION_EMOJIS = new Set(['🔥', '👏', '💔', '🎉']);

matchesRouter.get('/', (_req, res) => {
  const rows = db.prepare('SELECT * FROM matches ORDER BY created_at DESC').all();
  res.json({
    matches: rows.map((m) => ({
      id: m.id,
      title: m.title,
      teamA: m.team_a,
      teamB: m.team_b,
      oversLimit: m.overs_limit,
      status: m.status,
    })),
  });
});

matchesRouter.get('/:id', (req, res) => {
  const m = db.prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
  if (!m) return res.status(404).json({ error: 'Match not found' });
  const balls = db.prepare('SELECT * FROM balls WHERE match_id = ? ORDER BY seq ASC').all(m.id);
  const { innings } = computeScorecard(balls, m.overs_limit);
  res.json({
    id: m.id,
    title: m.title,
    teamA: m.team_a,
    teamB: m.team_b,
    oversLimit: m.overs_limit,
    status: m.status,
    innings,
    lastSeq: balls.at(-1)?.seq ?? 0,
  });
});

matchesRouter.get('/:id/balls', (req, res) => {
  const since = Number(req.query.since || 0);
  const balls = db
    .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
    .all(req.params.id, Number.isFinite(since) ? since : 0);
  res.json({ balls });
});

matchesRouter.get('/:id/leaderboard', (req, res) => {
  res.json({ leaderboard: getLeaderboard(req.params.id) });
});

matchesRouter.post('/:id/predictions', authRequired, (req, res) => {
  const matchId = req.params.id;
  const { innings, over, bucket } = req.body || {};
  if (!innings || over === undefined || !['0-5', '6-10', '11+'].includes(bucket)) {
    return res.status(400).json({ error: 'innings, over and a valid bucket (0-5, 6-10, 11+) are required' });
  }

  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return res.status(404).json({ error: 'Match not found' });

  const balls = db.prepare('SELECT * FROM balls WHERE match_id = ?').all(matchId);
  const { overNum, overStarted } = currentOverState(balls, Number(innings));

  if (Number(over) !== overNum) {
    return res.status(409).json({ error: `Predictions are only open for the upcoming over (${overNum}).` });
  }
  if (overStarted) {
    return res.status(409).json({ error: 'This over has already started; predictions are locked.' });
  }

  const existing = db
    .prepare('SELECT id FROM predictions WHERE match_id = ? AND user_id = ? AND innings = ? AND over_num = ?')
    .get(matchId, req.user.id, innings, over);
  if (existing) {
    return res.status(409).json({ error: 'You already have a prediction for this over.' });
  }

  const id = `${matchId}-${req.user.id}-${innings}-${over}`;
  db.prepare(
    'INSERT INTO predictions (id, match_id, user_id, innings, over_num, bucket, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, matchId, req.user.id, innings, over, bucket, Date.now());

  res.status(201).json({ id, matchId, innings: Number(innings), over: Number(over), bucket });
});

matchesRouter.get('/:id/chat', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const rows = db
    .prepare(
      `SELECT c.id, c.match_id as matchId, c.user_id as userId, u.name, c.text, c.created_at as createdAt
       FROM chat_messages c JOIN users u ON u.id = c.user_id
       WHERE c.match_id = ? ORDER BY c.created_at DESC LIMIT ?`
    )
    .all(req.params.id, limit);
  res.json({ messages: rows.reverse() });
});

matchesRouter.post('/:id/chat', authRequired, async (req, res) => {
  const { chatHandler } = await import('./chatHandler.js');
  return chatHandler(req, res);
});

matchesRouter.post('/:id/ask', authRequired, async (req, res) => {
  const { askTheMatch } = await import('../ai/ask.js');
  const { question } = req.body || {};
  if (!question || typeof question !== 'string') {
    return res.status(400).json({ error: 'question is required' });
  }
  const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
  if (!match) return res.status(404).json({ error: 'Match not found' });

  const result = await askTheMatch(req.params.id, question);
  res.json({ answer: result.answer });
});

matchesRouter.post('/:id/simulate', authRequired, requireRole('admin'), (req, res) => {
  const matchId = req.params.id;
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return res.status(404).json({ error: 'Match not found' });

  const body = req.body || {};
  const balls = db.prepare('SELECT * FROM balls WHERE match_id = ?').all(matchId);
  const { overNum, ballInOver } = currentOverState(balls, Number(body.innings ?? 1));

  const row = recordBall(matchId, {
    seq: nextSeq(matchId),
    innings: body.innings ?? 1,
    over_num: body.over_num ?? overNum,
    ball_in_over: body.ball_in_over ?? ballInOver + 1,
    is_legal: body.is_legal ?? 1,
    extra_type: body.extra_type ?? null,
    runs: body.runs ?? 0,
    is_wicket: !!body.is_wicket,
    wicket_type: body.wicket_type ?? null,
    batsman: body.batsman ?? null,
    bowler: body.bowler ?? null,
    fielder: body.fielder ?? null,
  });

  res.status(201).json({ ball: row });
});

matchesRouter.post('/', authRequired, requireRole('admin'), (req, res) => {
  const { id, title, teamA, teamB, oversLimit } = req.body || {};
  if (!teamA || !teamB) {
    return res.status(400).json({ error: 'teamA and teamB are required' });
  }
  const matchId = (id && String(id).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-')) || `match-${randomUUID().slice(0, 8)}`;
  const existing = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
  if (existing) return res.status(409).json({ error: 'Match ID already exists' });

  const limit = Math.max(1, Math.min(50, Number(oversLimit) || 20));
  const matchTitle = title || `${teamA} vs ${teamB}`;
  db.prepare(
    'INSERT INTO matches (id, title, team_a, team_b, overs_limit, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(matchId, matchTitle, teamA, teamB, limit, 'live', Date.now());

  res.status(201).json({
    match: { id: matchId, title: matchTitle, teamA, teamB, oversLimit: limit, status: 'live' },
  });
});

matchesRouter.get('/:id/predictions/me', authRequired, (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, innings, over_num as over, bucket, actual_runs as actualRuns, points, created_at as createdAt
       FROM predictions
       WHERE match_id = ? AND user_id = ?
       ORDER BY innings DESC, over_num DESC
       LIMIT 30`
    )
    .all(req.params.id, req.user.id);
  res.json({ predictions: rows });
});

matchesRouter.get('/:id/reactions', (req, res) => {
  const rows = db
    .prepare('SELECT seq, emoji, count FROM ball_reactions WHERE match_id = ?')
    .all(req.params.id);
  const reactions = {};
  for (const r of rows) {
    (reactions[r.seq] ??= {})[r.emoji] = r.count;
  }
  res.json({ reactions });
});

matchesRouter.post('/:id/balls/:seq/react', authRequired, (req, res) => {
  const matchId = req.params.id;
  const seq = Number(req.params.seq);
  const { emoji } = req.body || {};
  if (!Number.isInteger(seq) || seq <= 0) {
    return res.status(400).json({ error: 'Valid seq is required' });
  }
  if (!ALLOWED_REACTION_EMOJIS.has(emoji)) {
    return res.status(400).json({ error: 'Unsupported reaction emoji' });
  }
  const ball = db.prepare('SELECT seq FROM balls WHERE match_id = ? AND seq = ?').get(matchId, seq);
  if (!ball) return res.status(404).json({ error: 'Ball not found' });

  db.prepare(
    `INSERT INTO ball_reactions (match_id, seq, emoji, count) VALUES (?, ?, ?, 1)
     ON CONFLICT(match_id, seq, emoji) DO UPDATE SET count = count + 1`
  ).run(matchId, seq, emoji);

  const row = db
    .prepare('SELECT count FROM ball_reactions WHERE match_id = ? AND seq = ? AND emoji = ?')
    .get(matchId, seq, emoji);

  broadcastEvent(matchId, { type: 'ball_reaction', seq, emoji, count: row.count });
  res.json({ seq, emoji, count: row.count });
});
