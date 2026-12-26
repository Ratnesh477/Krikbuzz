import WebSocket from 'ws';

const ws1 = new WebSocket('ws://localhost:4000/ws?matchId=demo&since=0');
let count = 0;
ws1.on('message', (data) => {
  const msg = JSON.parse(data);
  if (msg.type === 'replay_complete') {
    console.log(`[client1] replay complete, lastSeq=${msg.lastSeq}, balls replayed=${count}`);
  } else if (msg.type === 'ball') {
    count++;
  }
});

setTimeout(() => {
  console.log('[client1] closing after replay check');
  ws1.close();

  // Reconnect with since = current lastSeq to verify only new balls come through
  setTimeout(() => {
    const ws2 = new WebSocket(`ws://localhost:4000/ws?matchId=demo&since=${global.lastSeq || 0}`);
    ws2.on('message', (data) => {
      const msg = JSON.parse(data);
      console.log('[client2]', msg.type, msg.seq ?? '');
      if (msg.type === 'replay_complete') {
        setTimeout(() => { ws2.close(); process.exit(0); }, 4000);
      }
    });
  }, 500);
}, 1000);
