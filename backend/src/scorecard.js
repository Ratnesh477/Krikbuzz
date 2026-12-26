// Pure, stateless scorecard computation from a list of ball rows.
// Kept separate from storage so both the REST layer and "Ask the match"
// (M6b) derive numbers from the exact same code path -> no drift, no
// invented stats.

export function formatDismissal(b) {
  if (!b?.is_wicket) return 'not out';
  const type = b.wicket_type || 'out';
  const bowler = b.bowler || 'Bowler';
  if (type === 'caught') {
    if (b.fielder && b.fielder === b.bowler) return `c & b ${bowler}`;
    return `c ${b.fielder || 'sub'} b ${bowler}`;
  }
  if (type === 'run out') return `run out (${b.fielder || 'Fielder'})`;
  if (type === 'bowled') return `b ${bowler}`;
  if (type === 'lbw') return `lbw b ${bowler}`;
  if (type === 'stumped') return `st ${b.fielder || 'wk'} b ${bowler}`;
  return b.bowler ? `${type} b ${bowler}` : type;
}

export function computeScorecard(balls, oversLimit = 20) {
  const byInnings = {};
  for (const b of balls) {
    const inn = (byInnings[b.innings] ??= {
      innings: b.innings,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      extras: 0,
      batsmen: {},
      bowlers: {},
    });

    inn.runs += b.runs;
    if (b.is_wicket) inn.wickets += 1;
    if (b.is_legal) inn.legalBalls += 1;
    if (b.extra_type) inn.extras += 1;

    if (b.batsman) {
      const bs = (inn.batsmen[b.batsman] ??= { name: b.batsman, runs: 0, balls: 0, out: false, dismissal: 'not out' });
      bs.runs += b.runs;
      if (b.is_legal) bs.balls += 1;
      if (b.is_wicket) {
        bs.out = true;
        bs.dismissal = formatDismissal(b);
      }
    }
    if (b.bowler) {
      const bw = (inn.bowlers[b.bowler] ??= { name: b.bowler, runsConceded: 0, legalBalls: 0, wickets: 0 });
      bw.runsConceded += b.runs;
      if (b.is_legal) bw.legalBalls += 1;
      if (b.is_wicket && b.wicket_type !== 'run out') bw.wickets += 1;
    }
  }

  const innings = Object.values(byInnings)
    .sort((a, b) => a.innings - b.innings)
    .map((inn) => {
      const completeOvers = Math.floor(inn.legalBalls / 6);
      const ballsInCurrentOver = inn.legalBalls % 6;
      const oversStr = `${completeOvers}.${ballsInCurrentOver}`;
      const oversDecimal = completeOvers + ballsInCurrentOver / 6;
      const runRate = oversDecimal > 0 ? +(inn.runs / oversDecimal).toFixed(2) : 0;
      return {
        innings: inn.innings,
        runs: inn.runs,
        wickets: inn.wickets,
        overs: oversStr,
        legalBalls: inn.legalBalls,
        oversLimit,
        extras: inn.extras,
        runRate,
        batsmen: Object.values(inn.batsmen).sort((a, b) => b.runs - a.runs),
        bowlers: Object.values(inn.bowlers),
      };
    });

  return { innings };
}

// Which over a prediction is "for" -- the over about to start, i.e. the
// over number of the next legal ball not yet bowled, 0-indexed.
export function currentOverState(balls, innings) {
  const legalInInnings = balls.filter((b) => b.innings === innings && b.is_legal);
  const legalCount = legalInInnings.length;
  const overNum = Math.floor(legalCount / 6); // over currently in progress / about to start
  const ballInOver = legalCount % 6; // legal balls already bowled in this over
  return { overNum, ballInOver, overStarted: ballInOver > 0 };
}

export function runsInOver(balls, innings, overNum) {
  return balls
    .filter((b) => b.innings === innings && b.over_num === overNum)
    .reduce((sum, b) => sum + b.runs, 0);
}

export function bucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}
