import { db } from './db/index.js';
import { broadcastBall, broadcastEvent } from './ws/hub.js';
import { generateCommentary } from './ai/commentary.js';
import { scoreCompletedOver } from './predictions.js';

// Shared core used by both the always-on demo simulator (simulator.js) and
// the admin-only POST /api/matches/:id/simulate endpoint, so a single ball
// is always recorded, sequenced, scored and broadcast the same way
// regardless of who/what produced it.

const insertBall = db.prepare(`
  INSERT INTO balls (match_id, seq, innings, over_num, ball_in_over, is_legal, extra_type, runs, is_wicket, wicket_type, batsman, bowler, fielder, commentary, created_at)
  VALUES (@match_id, @seq, @innings, @over_num, @ball_in_over, @is_legal, @extra_type, @runs, @is_wicket, @wicket_type, @batsman, @bowler, @fielder, @commentary, @created_at)
`);
const updateCommentary = db.prepare('UPDATE balls SET commentary = ? WHERE match_id = ? AND seq = ?');
const getMaxSeq = db.prepare('SELECT COALESCE(MAX(seq), 0) as maxSeq FROM balls WHERE match_id = ?');

export function nextSeq(matchId) {
  return getMaxSeq.get(matchId).maxSeq + 1;
}

export function recordBall(matchId, fields) {
  const seq = fields.seq ?? nextSeq(matchId);
  const row = {
    match_id: matchId,
    seq,
    innings: fields.innings ?? 1,
    over_num: fields.over_num ?? 0,
    ball_in_over: fields.ball_in_over ?? 1,
    is_legal: fields.is_legal ?? 1,
    extra_type: fields.extra_type ?? null,
    runs: fields.runs ?? 0,
    is_wicket: fields.is_wicket ? 1 : 0,
    wicket_type: fields.wicket_type ?? null,
    batsman: fields.batsman ?? null,
    bowler: fields.bowler ?? null,
    fielder: fields.fielder ?? null,
    commentary: null,
    created_at: Date.now(),
  };

  insertBall.run(row);
  broadcastBall(matchId, row);

  generateCommentary(row)
    .then((line) => {
      updateCommentary.run(line, matchId, row.seq);
      broadcastEvent(matchId, { type: 'commentary', seq: row.seq, text: line });
    })
    .catch((e) => console.warn('[ballEngine] commentary failed', e.message));

  if (row.is_legal && (row.ball_in_over ?? 0) >= 6) {
    scoreCompletedOver(matchId, row.innings, row.over_num);
  }

  return row;
}
