// Contract tests per the brief's "Required contract (our tests use it)".
// Run against a live server instance (start it separately, or let
// package.json's pretest do it) at BASE_URL (default http://localhost:4000).
import { test } from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL || 'http://localhost:4000';
const rand = () => Math.random().toString(36).slice(2, 10);

async function json(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* no body */
  }
  return { status: res.status, body };
}

test('GET /api/health', async () => {
  const { status, body } = await json('/api/health');
  assert.equal(status, 200);
  assert.deepEqual(body, { status: 'ok' });
});

test('signup + login round trip, bearer auth', async () => {
  const email = `fan-${rand()}@test.com`;
  const signup = await json('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'password123', name: 'Test Fan' }),
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.body.token);
  assert.equal(signup.body.user.email, email);

  const login = await json('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'password123' }),
  });
  assert.equal(login.status, 200);
  assert.ok(login.body.token);

  // duplicate signup should fail
  const dup = await json('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'password123', name: 'Test Fan' }),
  });
  assert.equal(dup.status, 409);

  // wrong password should fail
  const badLogin = await json('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'wrongpass' }),
  });
  assert.equal(badLogin.status, 401);
});

test('GET /api/matches and /api/matches/:id/balls contract shape', async () => {
  const { status, body } = await json('/api/matches');
  assert.equal(status, 200);
  assert.ok(Array.isArray(body.matches));
  const demo = body.matches.find((m) => m.id === 'demo');
  assert.ok(demo, 'demo match should exist (simulator seeds it)');

  const balls = await json('/api/matches/demo/balls?since=0');
  assert.equal(balls.status, 200);
  assert.ok(Array.isArray(balls.body.balls));
});

test('predictions require auth and enforce bucket validation', async () => {
  const noAuth = await json('/api/matches/demo/predictions', {
    method: 'POST',
    body: JSON.stringify({ innings: 1, over: 0, bucket: '0-5' }),
  });
  assert.equal(noAuth.status, 401);

  const email = `fan-${rand()}@test.com`;
  const { body: signupBody } = await json('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'password123', name: 'Predictor' }),
  });
  const token = signupBody.token;

  const badBucket = await json('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ innings: 1, over: 0, bucket: 'nope' }),
  });
  assert.equal(badBucket.status, 400);
});

test('chat requires auth, enforces rate limit and moderation', async () => {
  const email = `fan-${rand()}@test.com`;
  const { body: signupBody } = await json('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'password123', name: 'Chatter' }),
  });
  const token = signupBody.token;
  const auth = { Authorization: `Bearer ${token}` };

  const noAuth = await json('/api/matches/demo/chat', { method: 'POST', body: JSON.stringify({ text: 'hi' }) });
  assert.equal(noAuth.status, 401);

  // 5 allowed, 6th within the same 10s window should be rate limited
  for (let i = 0; i < 5; i++) {
    const r = await json('/api/matches/demo/chat', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ text: `message ${i} ${rand()}` }),
    });
    assert.equal(r.status, 201, `message ${i} should be accepted`);
  }
  const sixth = await json('/api/matches/demo/chat', {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ text: `message 6 ${rand()}` }),
  });
  assert.equal(sixth.status, 429);

  const abusive = await json('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${(await json('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email: `fan-${rand()}@test.com`, password: 'password123', name: 'X' }) })).body.token}` },
    body: JSON.stringify({ text: 'you are a fucking idiot' }),
  });
  assert.equal(abusive.status, 422);
});

test('ask the match refuses ungrounded questions', async () => {
  const email = `fan-${rand()}@test.com`;
  const { body: signupBody } = await json('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'password123', name: 'Asker' }),
  });
  const token = signupBody.token;

  const scoreQ = await json('/api/matches/demo/ask', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ question: 'what is the current score?' }),
  });
  assert.equal(scoreQ.status, 200);
  assert.ok(scoreQ.body.answer.length > 0);

  const randomQ = await json('/api/matches/demo/ask', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ question: 'what is the weather like in Paris?' }),
  });
  assert.equal(randomQ.status, 200);
  // Either refused outright, or (if the simulator hasn't recorded its first
  // ball yet in a freshly-started test run) told there's no data at all —
  // both are correct "don't invent an answer" outcomes.
  assert.match(randomQ.body.answer, /can('t| not)|only answer|hasn't started/i);
});

test('simulate endpoint is admin-only', async () => {
  const email = `fan-${rand()}@test.com`;
  const { body: signupBody } = await json('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'password123', name: 'NotAdmin' }),
  });
  const r = await json('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${signupBody.token}` },
    body: JSON.stringify({ runs: 4 }),
  });
  assert.equal(r.status, 403);
});
