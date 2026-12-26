const BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function handle(res) {
  let body = null;
  try {
    body = await res.json();
  } catch {
    // no body
  }
  if (!res.ok) {
    const err = new Error(body?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

export const api = {
  health: () => fetch(`${BASE}/health`).then(handle),

  signup: (email, password, name) =>
    fetch(`${BASE}/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, name }),
    }).then(handle),

  login: (email, password) =>
    fetch(`${BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }).then(handle),

  getMatches: () => fetch(`${BASE}/matches`).then(handle),

  getMatch: (id) => fetch(`${BASE}/matches/${id}`).then(handle),

  getBallsSince: (id, since) => fetch(`${BASE}/matches/${id}/balls?since=${since}`).then(handle),

  getLeaderboard: (id) => fetch(`${BASE}/matches/${id}/leaderboard`).then(handle),

  getChatHistory: (id) => fetch(`${BASE}/matches/${id}/chat`).then(handle),

  sendChat: (id, token, text) =>
    fetch(`${BASE}/matches/${id}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
      body: JSON.stringify({ text }),
    }).then(handle),

  sendPrediction: (id, token, innings, over, bucket) =>
    fetch(`${BASE}/matches/${id}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
      body: JSON.stringify({ innings, over, bucket }),
    }).then(handle),

  askMatch: (id, token, question) =>
    fetch(`${BASE}/matches/${id}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
      body: JSON.stringify({ question }),
    }).then(handle),

  simulateBall: (id, token, fields) =>
    fetch(`${BASE}/matches/${id}/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
      body: JSON.stringify(fields),
    }).then(handle),

  createMatch: (token, fields) =>
    fetch(`${BASE}/matches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
      body: JSON.stringify(fields),
    }).then(handle),

  getMyPredictions: (id, token) =>
    fetch(`${BASE}/matches/${id}/predictions/me`, {
      headers: { ...authHeaders(token) },
    }).then(handle),

  getReactions: (id) => fetch(`${BASE}/matches/${id}/reactions`).then(handle),

  reactBall: (id, token, seq, emoji) =>
    fetch(`${BASE}/matches/${id}/balls/${seq}/react`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
      body: JSON.stringify({ emoji }),
    }).then(handle),

  status: () => fetch(`${BASE}/status`).then(handle),
};
