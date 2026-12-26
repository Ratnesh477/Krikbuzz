import { db } from './db/index.js';
import { runsInOver, bucketForRuns } from './scorecard.js';
import { broadcastEvent } from './ws/hub.js';

const BUCKET_RANK = { '0-5': 0, '6-10': 1, '11+': 2 };

// M4: score every unscored prediction for an over that has just completed.
// Called by the simulator the instant the 6th legal ball of an over lands.
export function scoreCompletedOver(matchId, innings, overNum) {
  const balls = db.prepare('SELECT * FROM balls WHERE match_id = ?').all(matchId);
  const actualRuns = runsInOver(balls, innings, overNum);
  const actualBucket = bucketForRuns(actualRuns);

  const preds = db
    .prepare(
      'SELECT * FROM predictions WHERE match_id = ? AND innings = ? AND over_num = ? AND points IS NULL'
    )
    .all(matchId, innings, overNum);

  if (preds.length === 0) return;

  const update = db.prepare('UPDATE predictions SET actual_runs = ?, points = ? WHERE id = ?');
  const tx = db.transaction((rows) => {
    for (const p of rows) {
      const diff = Math.abs(BUCKET_RANK[p.bucket] - BUCKET_RANK[actualBucket]);
      const points = diff === 0 ? 10 : diff === 1 ? 3 : 0;
      update.run(actualRuns, points, p.id);
    }
  });
  tx(preds);

  broadcastEvent(matchId, { type: 'over_scored', innings, overNum, actualRuns, actualBucket });
  broadcastEvent(matchId, { type: 'leaderboard_update', leaderboard: getLeaderboard(matchId) });
}

export function getLeaderboard(matchId, limit = 50) {
  return db
    .prepare(
      `SELECT u.id as userId, u.name, COALESCE(SUM(p.points), 0) as totalPoints,
              COUNT(p.id) as predictionsMade
       FROM users u
       JOIN predictions p ON p.user_id = u.id AND p.match_id = ?
       GROUP BY u.id
       ORDER BY totalPoints DESC, predictionsMade DESC
       LIMIT ?`
    )
    .all(matchId, limit);
}
