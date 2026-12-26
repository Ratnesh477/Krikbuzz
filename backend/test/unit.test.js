import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeScorecard, currentOverState, runsInOver, bucketForRuns, formatDismissal } from '../src/scorecard.js';
import { matchIntent, sameNumbers } from '../src/ai/ask.js';

test('computeScorecard counts only legal balls in overs and computes run rate', () => {
  const balls = [
    { innings: 1, over_num: 0, ball_in_over: 1, is_legal: 1, extra_type: null, runs: 4, is_wicket: 0, batsman: 'R. Sharma', bowler: 'K. Rabada' },
    { innings: 1, over_num: 0, ball_in_over: 2, is_legal: 0, extra_type: 'wide', runs: 1, is_wicket: 0, batsman: 'R. Sharma', bowler: 'K. Rabada' },
    { innings: 1, over_num: 0, ball_in_over: 2, is_legal: 1, extra_type: null, runs: 6, is_wicket: 0, batsman: 'R. Sharma', bowler: 'K. Rabada' },
    { innings: 1, over_num: 0, ball_in_over: 3, is_legal: 1, extra_type: null, runs: 0, is_wicket: 1, batsman: 'R. Sharma', bowler: 'K. Rabada' },
  ];

  const { innings } = computeScorecard(balls, 20);
  assert.equal(innings.length, 1);
  assert.equal(innings[0].runs, 11);
  assert.equal(innings[0].wickets, 1);
  assert.equal(innings[0].legalBalls, 3);
  assert.equal(innings[0].overs, '0.3');
  assert.equal(innings[0].extras, 1);
  assert.equal(innings[0].runRate, 22);
});

test('currentOverState locks over once first legal ball is bowled', () => {
  const beforeStart = [];
  assert.deepEqual(currentOverState(beforeStart, 1), { overNum: 0, ballInOver: 0, overStarted: false });

  const midOver = [{ innings: 1, is_legal: 1 }, { innings: 1, is_legal: 0 }];
  assert.deepEqual(currentOverState(midOver, 1), { overNum: 0, ballInOver: 1, overStarted: true });

  const sixLegal = Array.from({ length: 6 }, () => ({ innings: 1, is_legal: 1 }));
  assert.deepEqual(currentOverState(sixLegal, 1), { overNum: 1, ballInOver: 0, overStarted: false });
});

test('runsInOver and bucketForRuns map runs to 0-5, 6-10, 11+', () => {
  const balls = [
    { innings: 1, over_num: 0, runs: 4 },
    { innings: 1, over_num: 0, runs: 2 },
    { innings: 1, over_num: 1, runs: 6 },
    { innings: 1, over_num: 1, runs: 6 },
  ];
  assert.equal(runsInOver(balls, 1, 0), 6);
  assert.equal(bucketForRuns(0), '0-5');
  assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10');
  assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+');
});

test('sameNumbers guardrail rejects invented numbers', () => {
  const source = 'Current score: 42/2 in 5.0 overs.';
  assert.equal(sameNumbers('The score stands at 42 for 2 after 5.0 overs.', source), true);
  assert.equal(sameNumbers('The score is 42/2 in 5.0 overs with 3 sixes.', source), false);
});

test('matchIntent handles player stats, boundaries, chase, and refuses unknown queries', () => {
  const facts = {
    totalBalls: 12,
    sixes: 2,
    fours: 3,
    allBatsmen: [{ name: 'V. Kohli', runs: 28, balls: 10 }],
    allBowlers: [{ name: 'J. Bumrah', wickets: 2, runsConceded: 14, legalBalls: 12 }],
    current: { runs: 100, wickets: 2, overs: '10.0', runRate: 10 },
    chase: { target: 150, needed: 50, ballsLeft: 60, rrr: 5 },
    topScorer: { name: 'V. Kohli', runs: 28, balls: 10 },
    topWicketTaker: { name: 'J. Bumrah', wickets: 2, runsConceded: 14 },
    lastBall: { over_num: 9, ball_in_over: 6, runs: 4, is_wicket: 0 },
  };

  assert.match(matchIntent('How many runs did Kohli score?', facts).answer, /28 runs off 10 balls/);
  assert.match(matchIntent("What are Bumrah's bowling figures?", facts).answer, /2 wickets for 14 runs/);
  assert.match(matchIntent('How many sixes and fours?', facts).answer, /2 sixes and 3 fours/);
  assert.match(matchIntent('What is the target needed to win?', facts).answer, /Target is 150: 50 runs needed/);
  assert.equal(matchIntent('Who won the toss?', facts).matched, false);
});

test('formatDismissal and computeScorecard handle caught, run out, and bowler wickets', () => {
  const caughtBall = {
    innings: 1, over_num: 0, ball_in_over: 1, is_legal: 1, runs: 0,
    is_wicket: 1, wicket_type: 'caught', batsman: 'R. Sharma', bowler: 'K. Rabada', fielder: 'D. Warner',
  };
  const runOutBall = {
    innings: 1, over_num: 0, ball_in_over: 2, is_legal: 1, runs: 1,
    is_wicket: 1, wicket_type: 'run out', batsman: 'S. Gill', bowler: 'K. Rabada', fielder: 'R. Pant',
  };

  assert.equal(formatDismissal(caughtBall), 'c D. Warner b K. Rabada');
  assert.equal(formatDismissal(runOutBall), 'run out (R. Pant)');

  const { innings } = computeScorecard([caughtBall, runOutBall], 20);
  const sharma = innings[0].batsmen.find((b) => b.name === 'R. Sharma');
  const gill = innings[0].batsmen.find((b) => b.name === 'S. Gill');
  const rabada = innings[0].bowlers.find((b) => b.name === 'K. Rabada');

  assert.equal(sharma.dismissal, 'c D. Warner b K. Rabada');
  assert.equal(gill.dismissal, 'run out (R. Pant)');
  // Run out does not credit the bowler with a wicket
  assert.equal(rabada.wickets, 1);
});
