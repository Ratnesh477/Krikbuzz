import { test } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const WS_BASE = process.env.WS_URL || 'ws://localhost:4000';
const CLIENT_COUNT = 50;

function connectClient(since = 0) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${since}`);
    const replayed = [];
    let replayDone = false;
    const onBallListeners = [];

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'replay_complete') {
        replayDone = true;
        resolve({
          ws,
          replayed,
          lastReplaySeq: msg.lastSeq,
          waitForBall: (minSeq = 0) =>
            new Promise((resBall, rejBall) => {
              const timer = setTimeout(() => rejBall(new Error(`Timed out waiting for ball > ${minSeq}`)), 6000);
              onBallListeners.push((b) => {
                if (b.seq > minSeq) {
                  clearTimeout(timer);
                  resBall({ seq: b.seq, receivedAt: Date.now() });
                }
              });
            }),
        });
      } else if (msg.type === 'ball') {
        if (!replayDone) {
          replayed.push(msg);
        } else {
          for (const fn of onBallListeners) fn(msg);
        }
      }
    });

    ws.on('error', reject);
  });
}

test('50 WebSocket clients receive live ball within 1s and reconnect replay works', async () => {
  const clients = await Promise.all(Array.from({ length: CLIENT_COUNT }, () => connectClient(0)));
  const baselineSeq = clients[0].lastReplaySeq || 0;

  try {
    // Wait for the next simulator ball across all 50 clients simultaneously
    const deliveries = await Promise.all(clients.map((c) => c.waitForBall(baselineSeq)));
    const firstSeq = deliveries[0].seq;
    assert.ok(firstSeq > baselineSeq, 'seq must strictly increase');
    for (const d of deliveries) {
      assert.equal(d.seq, firstSeq, 'all 50 clients must receive the same ball seq');
    }

    const times = deliveries.map((d) => d.receivedAt);
    const spreadMs = Math.max(...times) - Math.min(...times);
    assert.ok(spreadMs < 1000, `expected fan-out spread < 1000ms across 50 clients, got ${spreadMs}ms`);

    // Disconnect client 0 at firstSeq, wait for another ball on client 1, then reconnect client 0
    clients[0].ws.close();
    const nextDelivery = await clients[1].waitForBall(firstSeq);
    assert.ok(nextDelivery.seq > firstSeq);

    const reconnected = await connectClient(firstSeq);
    try {
      assert.ok(reconnected.replayed.length >= 1, 'reconnected client must receive missed balls');
      assert.ok(
        reconnected.replayed.some((m) => m.seq === nextDelivery.seq && m.replay === true),
        'missed ball must be replayed in order'
      );
      for (let i = 1; i < reconnected.replayed.length; i++) {
        assert.ok(reconnected.replayed[i].seq > reconnected.replayed[i - 1].seq, 'replayed balls must be strictly ordered');
      }
    } finally {
      reconnected.ws.close();
    }
  } finally {
    for (const c of clients) {
      if (c.ws.readyState === WebSocket.OPEN) c.ws.close();
    }
  }
});
