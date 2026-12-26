import { completeText } from './provider.js';

// G2: AI innings summary with 3 highlights when an innings ends. Same
// grounding discipline as ask.js -- we hand the model only the computed
// scorecard, ask for exactly 3 highlight bullet strings, and fall back to
// a deterministic template if no provider is configured.

function ruleBasedHighlights(scorecard) {
  const top = scorecard.batsmen.slice().sort((a, b) => b.runs - a.runs)[0];
  const topBowler = scorecard.bowlers.slice().sort((a, b) => b.wickets - a.wickets)[0];
  const highlights = [];
  highlights.push(`Innings total: ${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs} overs (run rate ${scorecard.runRate}).`);
  if (top) highlights.push(`Top scorer: ${top.name} with ${top.runs} off ${top.balls} balls.`);
  if (topBowler && topBowler.wickets > 0) {
    highlights.push(`Best bowling: ${topBowler.name} with ${topBowler.wickets} wicket${topBowler.wickets === 1 ? '' : 's'} for ${topBowler.runsConceded}.`);
  } else {
    highlights.push(`Extras in the innings: ${scorecard.extras}.`);
  }
  return highlights.slice(0, 3);
}

export async function generateInningsSummary(scorecard) {
  const prompt = `Given this cricket innings data (runs ${scorecard.runs}, wickets ${scorecard.wickets}, overs ${scorecard.overs}, run rate ${scorecard.runRate}, top batsmen ${JSON.stringify(scorecard.batsmen.slice(0, 3))}, bowlers ${JSON.stringify(scorecard.bowlers)}), write exactly 3 short highlight bullet points (max 15 words each) using ONLY these numbers, no invented stats. Return as a JSON array of 3 strings, nothing else.`;
  const raw = await completeText(prompt, { json: false });
  if (raw) {
    try {
      const parsed = JSON.parse(raw.replace(/^```json\s*|```$/g, ''));
      if (Array.isArray(parsed) && parsed.length) return parsed.slice(0, 3);
    } catch {
      // fall through to rule-based
    }
  }
  return ruleBasedHighlights(scorecard);
}
