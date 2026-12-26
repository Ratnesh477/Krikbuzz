import { db } from './db/index.js';
import { broadcastEvent } from './ws/hub.js';
import { generateInningsSummary } from './ai/summary.js';
import { computeScorecard } from './scorecard.js';
import { recordBall, nextSeq } from './ballEngine.js';

const TICK_MS = 3000;
const DEMO_MATCH_ID = 'demo';
const OVERS_LIMIT = 20;
const TEAM_A = 'Mumbai Mavericks';
const TEAM_B = 'Delhi Daredevils';

const BATSMEN_A = [
  'R. Sharma', 'S. Gill', 'V. Kohli', 'S. Iyer', 'K.L. Rahul',
  'H. Pandya', 'R. Jadeja', 'R. Ashwin', 'K. Yadav', 'M. Shami', 'J. Bumrah',
];
const BATSMEN_B = [
  'D. Warner', 'P. Shaw', 'M. Marsh', 'R. Pant', 'A. Rahane',
  'A. Russell', 'K. Pandya', 'L. Yadav', 'K. Rabada', 'A. Nortje', 'K. Ahmed',
];
const BOWLERS_A = ['J. Bumrah', 'T. Boult', 'K. Yadav', 'R. Jadeja', 'H. Pandya'];
const BOWLERS_B = ['K. Rabada', 'A. Nortje', 'A. Russell', 'K. Ahmed', 'A. Mishra'];

const RUN_OUTCOMES = [0, 0, 0, 1, 1, 1, 2, 2, 3, 4, 4, 6]; // weighted distribution

const clearMatchData = db.transaction((matchId) => {
  db.prepare('DELETE FROM balls WHERE match_id = ?').run(matchId);
  db.prepare('DELETE FROM predictions WHERE match_id = ?').run(matchId);
  db.prepare('DELETE FROM chat_messages WHERE match_id = ?').run(matchId);
});
const upsertMatch = db.prepare(`
  INSERT INTO matches (id, title, team_a, team_b, overs_limit, status, created_at)
  VALUES (@id, @title, @team_a, @team_b, @overs_limit, @status, @created_at)
  ON CONFLICT(id) DO UPDATE SET status = @status
`);
const setMatchStatus = db.prepare('UPDATE matches SET status = ? WHERE id = ?');

function ensureDemoMatch() {
  const existing = db.prepare('SELECT * FROM matches WHERE id = ?').get(DEMO_MATCH_ID);
  if (!existing) {
    upsertMatch.run({
      id: DEMO_MATCH_ID,
      title: `${TEAM_A} vs ${TEAM_B}`,
      team_a: TEAM_A,
      team_b: TEAM_B,
      overs_limit: OVERS_LIMIT,
      status: 'live',
      created_at: Date.now(),
    });
  } else if (existing.status !== 'live') {
    setMatchStatus.run('live', DEMO_MATCH_ID);
  }
}

function freshState() {
  return {
    innings: 1,
    overNum: 0,
    ballInOverLegal: 0,
    wickets: 0,
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatsmanIdx: 2,
    bowlerIdx: 0,
    paused: false,
  };
}

function resumeStateFromDb() {
  const balls = db.prepare('SELECT * FROM balls WHERE match_id = ? ORDER BY seq ASC').all(DEMO_MATCH_ID);
  if (balls.length === 0) return freshState();

  const innings = balls.at(-1).innings;
  const innBalls = balls.filter((b) => b.innings === innings);
  const s = { ...freshState(), innings };
  for (const b of innBalls) {
    if (b.is_wicket) {
      s.wickets += 1;
      s.strikerIdx = s.nextBatsmanIdx;
      s.nextBatsmanIdx += 1;
    } else if (b.runs % 2 === 1) {
      [s.strikerIdx, s.nonStrikerIdx] = [s.nonStrikerIdx, s.strikerIdx];
    }
    if (b.is_legal) {
      s.ballInOverLegal += 1;
    }
    if (s.ballInOverLegal >= 6) {
      s.overNum += 1;
      s.ballInOverLegal = 0;
      s.bowlerIdx += 1;
      [s.strikerIdx, s.nonStrikerIdx] = [s.nonStrikerIdx, s.strikerIdx];
    }
  }
  return s;
}

const battingLineup = (innings) => (innings === 1 ? BATSMEN_A : BATSMEN_B);
const bowlingLineup = (innings) => (innings === 1 ? BOWLERS_B : BOWLERS_A);
const fieldingLineup = (innings) => (innings === 1 ? BATSMEN_B : BATSMEN_A);

function pickOutcome() {
  const r = Math.random();
  if (r < 0.06) return { type: 'wicket' };
  if (r < 0.12) return { type: 'wide' };
  if (r < 0.15) return { type: 'noball' };
  const runs = RUN_OUTCOMES[Math.floor(Math.random() * RUN_OUTCOMES.length)];
  return { type: 'runs', runs };
}

export class Simulator {
  constructor() {
    this.state = freshState();
    this.timer = null;
  }

  start() {
    ensureDemoMatch();
    this.state = resumeStateFromDb();
    this.timer = setInterval(() => this.tick().catch((e) => console.error('[simulator] tick error', e)), TICK_MS);
    console.log(`[simulator] started, one ball every ${TICK_MS / 1000}s for match "${DEMO_MATCH_ID}"`);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    const s = this.state;
    if (s.paused) return;

    const outcome = pickOutcome();
    const batsmen = battingLineup(s.innings);
    const bowlers = bowlingLineup(s.innings);
    const batsman = batsmen[s.strikerIdx % batsmen.length];
    const bowler = bowlers[s.bowlerIdx % bowlers.length];

    const fields = {
      seq: nextSeq(DEMO_MATCH_ID),
      innings: s.innings,
      over_num: s.overNum,
      ball_in_over: s.ballInOverLegal + 1,
      is_legal: 1,
      extra_type: null,
      runs: 0,
      is_wicket: false,
      wicket_type: null,
      batsman,
      bowler,
      fielder: null,
    };

    if (outcome.type === 'wide' || outcome.type === 'noball') {
      fields.is_legal = 0;
      fields.extra_type = outcome.type;
      fields.runs = 1;
    } else if (outcome.type === 'wicket') {
      fields.is_wicket = true;
      fields.wicket_type = ['bowled', 'caught', 'lbw', 'run out'][Math.floor(Math.random() * 4)];
      if (fields.wicket_type === 'caught' || fields.wicket_type === 'run out') {
        const fielders = fieldingLineup(s.innings);
        fields.fielder = fielders[Math.floor(Math.random() * fielders.length)];
      }
    } else {
      fields.runs = outcome.runs;
    }

    const row = recordBall(DEMO_MATCH_ID, fields); // handles insert, broadcast, commentary, over-scoring

    if (row.is_wicket) {
      s.wickets += 1;
      s.strikerIdx = s.nextBatsmanIdx;
      s.nextBatsmanIdx += 1;
    } else if (row.runs % 2 === 1) {
      [s.strikerIdx, s.nonStrikerIdx] = [s.nonStrikerIdx, s.strikerIdx];
    }
    if (row.is_legal) {
      s.ballInOverLegal += 1;
    }
    if (s.ballInOverLegal >= 6) {
      s.overNum += 1;
      s.ballInOverLegal = 0;
      s.bowlerIdx += 1;
      [s.strikerIdx, s.nonStrikerIdx] = [s.nonStrikerIdx, s.strikerIdx];
    }

    const inningsDone = s.wickets >= 10 || s.overNum >= OVERS_LIMIT;
    if (inningsDone) {
      await this.finishInnings();
    }
  }

  async finishInnings() {
    const s = this.state;
    const balls = db.prepare('SELECT * FROM balls WHERE match_id = ?').all(DEMO_MATCH_ID);
    const { innings } = computeScorecard(balls, OVERS_LIMIT);
    const thisInningsCard = innings.find((i) => i.innings === s.innings);

    if (thisInningsCard) {
      generateInningsSummary(thisInningsCard)
        .then((highlights) => {
          broadcastEvent(DEMO_MATCH_ID, { type: 'innings_summary', innings: s.innings, highlights });
        })
        .catch((e) => console.warn('[simulator] innings summary failed', e.message));
    }

    if (s.innings === 1) {
      broadcastEvent(DEMO_MATCH_ID, { type: 'innings_break', nextInnings: 2 });
      this.state = { ...freshState(), innings: 2 };
    } else {
      setMatchStatus.run('completed', DEMO_MATCH_ID);
      broadcastEvent(DEMO_MATCH_ID, { type: 'match_completed' });
      // "Always-live demo match ... looping forever": after a short pause,
      // wipe this match's data and start a brand new game under the same
      // id, so there is always a live match for fans to watch.
      this.state.paused = true;
      setTimeout(() => {
        clearMatchData(DEMO_MATCH_ID);
        setMatchStatus.run('live', DEMO_MATCH_ID);
        this.state = freshState();
        broadcastEvent(DEMO_MATCH_ID, { type: 'match_reset' });
      }, TICK_MS * 4);
    }
  }
}

export function startSimulator() {
  const sim = new Simulator();
  sim.start();
  return sim;
}
