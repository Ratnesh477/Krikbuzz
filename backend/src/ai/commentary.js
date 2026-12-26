import { completeText } from './provider.js';

// M6a: one line of commentary per ball, generated from the ball data ONLY,
// and never blocking the live feed. The ball is broadcast to fans the
// instant it's recorded (see simulator.js); this function is always called
// *after* that broadcast, fire-and-forget, and separately pushes a
// 'commentary' event over the socket when it resolves. Even the rule-based
// fallback path is synchronous-cheap, but we still route everything through
// the same async, non-blocking call site so a slow LLM can never stall a
// ball.

function ruleBasedLine(ball) {
  if (ball.is_wicket) {
    const bat = ball.batsman ?? 'Batsman';
    const bowl = ball.bowler ?? 'the bowler';
    if (ball.wicket_type === 'caught') {
      return `WICKET! ${bat} is caught by ${ball.fielder ?? 'the fielder'} off ${bowl}! Huge blow.`;
    }
    if (ball.wicket_type === 'run out') {
      return `WICKET! ${bat} is run out by ${ball.fielder ?? 'sharp fielding'}!`;
    }
    if (ball.wicket_type === 'bowled') {
      return `WICKET! ${bat} is clean bowled by ${bowl}!`;
    }
    if (ball.wicket_type === 'lbw') {
      return `WICKET! ${bat} is trapped LBW by ${bowl}!`;
    }
    return `WICKET! ${bat} falls${ball.wicket_type ? ` (${ball.wicket_type})` : ''} to ${bowl}.`;
  }
  if (ball.extra_type === 'wide') return `Wide down leg, umpire signals extra. Bowler will want that one back.`;
  if (ball.extra_type === 'noball') return `No ball! Free hit coming up, the bowler overstepped.`;
  if (ball.runs === 6) return `SIX! That's launched into the stands, what a strike from ${ball.batsman ?? 'the batsman'}!`;
  if (ball.runs === 4) return `FOUR! Cracked through the gap, races to the boundary.`;
  if (ball.runs === 0) return `Dot ball. Tight bowling, the batting side has to work for every run.`;
  return `${ball.runs} run${ball.runs > 1 ? 's' : ''} taken, good running between the wickets.`;
}

export async function generateCommentary(ball) {
  const wicketInfo = ball.is_wicket
    ? `${ball.wicket_type || 'yes'}${ball.fielder ? `, fielder: ${ball.fielder}` : ''}`
    : 'no';
  const prompt = `You are a lively cricket commentator. In ONE short sentence (max 20 words), describe this single ball of cricket. Facts only, no invented details: over ${ball.over_num}.${ball.ball_in_over}, ${ball.is_legal ? 'legal delivery' : `extra (${ball.extra_type})`}, runs scored: ${ball.runs}, wicket: ${wicketInfo}, batsman: ${ball.batsman || 'unknown'}, bowler: ${ball.bowler || 'unknown'}. Output only the sentence.`;

  const aiLine = await completeText(prompt);
  if (aiLine) return aiLine.replace(/^"|"$/g, '').slice(0, 220);
  return ruleBasedLine(ball);
}
