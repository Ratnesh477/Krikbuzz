import { completeText } from './provider.js';

// M5: AI moderation blocks abuse with HTTP 422. Works with zero config via
// a profanity/abuse wordlist (fast, synchronous, always on), and layers an
// LLM classifier on top when a provider key is configured for softer cases
// (harassment, slurs phrased without flagged words, threats).

const BLOCKED_PATTERNS = [
  /\bf+u+c+k+/i,
  /\bs+h+i+t+/i,
  /\bb+i+t+c+h+/i,
  /\ba+s+s+h+o+l+e+/i,
  /\bc+u+n+t+/i,
  /\bb+a+s+t+a+r+d+/i,
  /\bk+i+l+l+ *y+o+u+r*s*e*l*f*/i,
  /\bk+y+s\b/i,
  /\bn+i+g+g+/i, // racial slur family, covers common variants
  /\bretard+(ed)?\b/i,
];

function ruleBasedCheck(text) {
  return BLOCKED_PATTERNS.some((re) => re.test(text));
}

async function llmCheck(text) {
  const prompt = `Is the following chat message abusive, hateful, threatening, or harassing? Reply with exactly one word: "BLOCK" or "ALLOW". Message: "${text.replace(/"/g, "'")}"`;
  const result = await completeText(prompt);
  if (!result) return null; // provider unavailable, don't let this gate anything
  return /block/i.test(result);
}

// Returns { blocked: boolean, reason?: string }
export async function moderateMessage(text) {
  if (ruleBasedCheck(text)) {
    return { blocked: true, reason: 'Message contains disallowed language.' };
  }
  const llmVerdict = await llmCheck(text);
  if (llmVerdict === true) {
    return { blocked: true, reason: 'Message flagged as abusive by AI moderation.' };
  }
  return { blocked: false };
}
