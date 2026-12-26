// Pluggable LLM provider. Works with zero configuration (rule-based
// fallback, so the demo always runs), and upgrades automatically to a real
// LLM the moment the user sets an API key in .env. Supports Groq,
// OpenRouter and Gemini because they're the ones named in the brief that
// are reachable with a plain HTTPS call and no SDK/cloud project setup.

const PROVIDER = (process.env.AI_PROVIDER || 'none').toLowerCase();

async function callGroq(prompt, { json = false } = {}) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.4,
      max_tokens: 150,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Groq error ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() ?? '';
}

async function callOpenRouter(prompt, { json = false } = {}) {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
    },
    body: JSON.stringify({
      model: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.4,
      max_tokens: 150,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!res.ok) throw new Error(`OpenRouter error ${res.status}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() ?? '';
}

async function callGemini(prompt) {
  const model = process.env.GEMINI_MODEL || 'gemini-1.5-flash';
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    }
  );
  if (!res.ok) throw new Error(`Gemini error ${res.status}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
}

// Returns a string, or null if no provider is configured / call failed.
// Callers MUST treat null as "fall back to rule-based" -- never block the
// live feed on this (see M6a: "never blocking the live feed").
export async function completeText(prompt, opts = {}) {
  try {
    if (PROVIDER === 'groq' && process.env.GROQ_API_KEY) return await callGroq(prompt, opts);
    if (PROVIDER === 'openrouter' && process.env.OPENROUTER_API_KEY) return await callOpenRouter(prompt, opts);
    if (PROVIDER === 'gemini' && process.env.GEMINI_API_KEY) return await callGemini(prompt);
    return null; // no provider configured -> fallback path
  } catch (err) {
    console.warn('[ai] provider call failed, falling back:', err.message);
    return null;
  }
}

export const aiConfigured = PROVIDER !== 'none';
