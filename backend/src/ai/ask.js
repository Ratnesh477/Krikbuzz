import { db } from '../db/index.js';
import { computeScorecard } from '../scorecard.js';
import { completeText } from './provider.js';

// M6b: "Ask the match" must never invent a number. Strategy: every number
// in any answer is computed here, deterministically, straight from SQLite.
// The LLM (when configured) is only ever asked to pick which precomputed
// fact answers the question and to phrase it in one sentence -- it is
// explicitly forbidden from adding any number of its own, and we verify
// that by templating the number back in ourselves rather than trusting the
// LLM's prose for the figure. If no fact matches the question, we refuse
// rather than guess.

function buildFacts(matchId) {
  const balls = db.prepare('SELECT * FROM balls WHERE match_id = ? ORDER BY seq ASC').all(matchId);
  const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId);
  if (!match) return null;

  const oversLimit = match.oversLimit ?? match.overs_limit ?? 20;
  const { innings } = computeScorecard(balls, oversLimit);
  const current = innings.at(-1);

  const allBatsmen = innings.flatMap((i) => i.batsmen.map((b) => ({ ...b, innings: i.innings })));
  const allBowlers = innings.flatMap((i) => i.bowlers.map((b) => ({ ...b, innings: i.innings })));

  const topScorer = allBatsmen.slice().sort((a, b) => b.runs - a.runs)[0] || null;
  const topWicketTaker = allBowlers.slice().sort((a, b) => b.wickets - a.wickets)[0] || null;
  const lastBall = balls.at(-1) || null;
  const sixes = balls.filter((b) => b.runs === 6).length;
  const fours = balls.filter((b) => b.runs === 4).length;

  let chase = null;
  if (innings.length >= 2) {
    const target = innings[0].runs + 1;
    const inn2 = innings[1];
    const needed = Math.max(0, target - inn2.runs);
    const ballsLeft = Math.max(0, oversLimit * 6 - inn2.legalBalls);
    const rrr = ballsLeft > 0 ? +(needed / (ballsLeft / 6)).toFixed(2) : 0;
    chase = { target, needed, ballsLeft, rrr };
  }

  return { match, innings, current, allBatsmen, allBowlers, topScorer, topWicketTaker, lastBall, sixes, fours, chase, totalBalls: balls.length };
}

function findPlayer(questionLower, players) {
  return players.find((p) => {
    const full = p.name.toLowerCase();
    if (questionLower.includes(full)) return true;
    const parts = full.split(/[\s.]+/).filter((t) => t.length >= 3);
    return parts.some((part) => questionLower.includes(part));
  });
}

export function matchIntent(question, facts) {
  const q = question.toLowerCase();

  if (!facts || facts.totalBalls === 0) {
    return { answer: "The match hasn't started yet, so there's no data to answer that from.", matched: facts !== null };
  }

  // Player-specific batting or bowling stats
  const matchedBat = findPlayer(q, facts.allBatsmen || []);
  const matchedBowl = findPlayer(q, facts.allBowlers || []);
  if (matchedBowl && /wicket|bowl|figure|conceded|economy/.test(q)) {
    const overs = `${Math.floor(matchedBowl.legalBalls / 6)}.${matchedBowl.legalBalls % 6}`;
    return {
      answer: `${matchedBowl.name} has taken ${matchedBowl.wickets} wicket${matchedBowl.wickets === 1 ? '' : 's'} for ${matchedBowl.runsConceded} runs in ${overs} overs.`,
      matched: true,
    };
  }
  if (matchedBat && /how.*out|dismiss|who.*got.*out|wicket/.test(q)) {
    return {
      answer: matchedBat.out
        ? `${matchedBat.name} was dismissed (${matchedBat.dismissal}) after scoring ${matchedBat.runs} off ${matchedBat.balls} balls.`
        : `${matchedBat.name} is still not out on ${matchedBat.runs} off ${matchedBat.balls} balls.`,
      matched: true,
    };
  }
  if (matchedBat && /run|score|ball|bat|strike|how many|stat/.test(q)) {
    const sr = matchedBat.balls > 0 ? +((matchedBat.runs / matchedBat.balls) * 100).toFixed(1) : 0;
    return {
      answer: `${matchedBat.name} has scored ${matchedBat.runs} run${matchedBat.runs === 1 ? '' : 's'} off ${matchedBat.balls} ball${matchedBat.balls === 1 ? '' : 's'} (strike rate ${sr}).`,
      matched: true,
    };
  }

  if (/target|need.*win|chase|required.*rate|rrr/.test(q)) {
    if (!facts.chase) {
      return { answer: 'The chase has not started yet — still in the 1st innings.', matched: true };
    }
    if (facts.chase.needed === 0) {
      return { answer: `The target of ${facts.chase.target} has already been reached!`, matched: true };
    }
    return {
      answer: `Target is ${facts.chase.target}: ${facts.chase.needed} run${facts.chase.needed === 1 ? '' : 's'} needed off ${facts.chase.ballsLeft} ball${facts.chase.ballsLeft === 1 ? '' : 's'} (required run rate ${facts.chase.rrr}).`,
      matched: true,
    };
  }

  if (/six|four|boundar/.test(q)) {
    return {
      answer: `There have been ${facts.sixes} six${facts.sixes === 1 ? '' : 'es'} and ${facts.fours} four${facts.fours === 1 ? '' : 's'} hit in the match so far.`,
      matched: true,
    };
  }

  if (/top scor|highest scor|most runs|leading scorer|who.*scored.*most/.test(q)) {
    if (!facts.topScorer) return { answer: 'No batting data is recorded yet for this match.', matched: true };
    return {
      answer: `The top scorer so far is ${facts.topScorer.name} with ${facts.topScorer.runs} run${facts.topScorer.runs === 1 ? '' : 's'} off ${facts.topScorer.balls} ball${facts.topScorer.balls === 1 ? '' : 's'}.`,
      matched: true,
    };
  }

  if (/most wicket|top bowler|best bowler|leading wicket/.test(q)) {
    if (!facts.topWicketTaker || facts.topWicketTaker.wickets === 0) {
      return { answer: 'No wickets have fallen yet, so there is no leading wicket-taker.', matched: true };
    }
    return {
      answer: `${facts.topWicketTaker.name} leads the wickets column with ${facts.topWicketTaker.wickets} for ${facts.topWicketTaker.runsConceded}.`,
      matched: true,
    };
  }

  if (/run rate|crr/.test(q)) {
    if (!facts.current) return { answer: 'No overs have been completed yet, so a run rate cannot be calculated.', matched: true };
    return { answer: `The current run rate is ${facts.current.runRate} runs per over.`, matched: true };
  }

  if (/score|how many run|current total/.test(q)) {
    if (!facts.current) return { answer: 'No runs have been scored yet.', matched: true };
    return {
      answer: `Current score: ${facts.current.runs}/${facts.current.wickets} in ${facts.current.overs} overs.`,
      matched: true,
    };
  }

  if (/wicket/.test(q)) {
    if (!facts.current) return { answer: 'No wickets have fallen yet.', matched: true };
    return { answer: `${facts.current.wickets} wicket${facts.current.wickets === 1 ? '' : 's'} have fallen so far.`, matched: true };
  }

  if (/over|how far/.test(q)) {
    if (!facts.current) return { answer: 'The innings has not started yet.', matched: true };
    return { answer: `${facts.current.overs} overs have been bowled in the current innings.`, matched: true };
  }

  if (/last ball|what happened|latest/.test(q)) {
    if (!facts.lastBall) return { answer: 'No balls have been bowled yet.', matched: true };
    const b = facts.lastBall;
    let desc = `${b.runs} run${b.runs === 1 ? '' : 's'}`;
    if (b.is_wicket) {
      if (b.wicket_type === 'caught') desc = `a wicket (${b.batsman ?? 'Batsman'} caught by ${b.fielder ?? 'fielder'} off ${b.bowler ?? 'bowler'})`;
      else if (b.wicket_type === 'run out') desc = `a wicket (${b.batsman ?? 'Batsman'} run out by ${b.fielder ?? 'fielder'})`;
      else desc = `a wicket (${b.batsman ?? 'Batsman'} ${b.wicket_type || 'out'} by ${b.bowler ?? 'bowler'})`;
    }
    return { answer: `The last ball (over ${b.over_num}.${b.ball_in_over}) resulted in ${desc}.`, matched: true };
  }

  return { answer: null, matched: false };
}

export async function askTheMatch(matchId, question) {
  const facts = buildFacts(matchId);
  const { answer, matched } = matchIntent(question, facts);

  if (!matched || answer === null) {
    return {
      answer: "I can only answer from the match data I have (score, run rate, wickets, top scorer, top wicket-taker, last ball). I can't answer that one from what's recorded.",
      grounded: true,
      refused: true,
    };
  }

  // Optionally ask the LLM to rephrase more naturally, but the number-bearing
  // answer string itself is the source of truth; we instruct it not to add
  // any figure not already present in the given sentence, and then verify
  // that independently rather than trusting the instruction alone.
  const prompt = `Rephrase this cricket match fact in one friendly sentence. Do NOT add, change, or invent any number that isn't already in the sentence below. Sentence: "${answer}"`;
  const aiRephrase = await completeText(prompt);

  if (aiRephrase && sameNumbers(aiRephrase, answer)) {
    return { answer: aiRephrase, grounded: true, refused: false };
  }
  return { answer, grounded: true, refused: false };
}

function extractNumbers(text) {
  return (text.match(/\d+(\.\d+)?/g) || []).map(Number);
}

// Guard against the LLM inventing a figure during rephrase: every number in
// its output must already appear in the deterministic source sentence.
export function sameNumbers(aiText, sourceText) {
  const aiNums = extractNumbers(aiText);
  const sourceNums = new Set(extractNumbers(sourceText));
  return aiNums.every((n) => sourceNums.has(n));
}
