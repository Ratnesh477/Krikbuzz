import { useEffect, useRef, useState } from 'react';

// Drives the live match centre: connects to /ws?matchId=&since=<lastSeq>,
// and on any drop (network blip, backgrounded tab, server restart)
// reconnects with the last seq it saw so the server replays exactly what
// was missed, in order, before resuming live balls (M3).
export function useMatchSocket(matchId) {
  const [connected, setConnected] = useState(false);
  const [balls, setBalls] = useState([]); // ordered by seq
  const [events, setEvents] = useState([]); // non-ball events: commentary, innings_break, chat, leaderboard_update...
  const lastSeqRef = useRef(0);
  const wsRef = useRef(null);
  const retryRef = useRef(0);
  const closedByUsRef = useRef(false);

  useEffect(() => {
    if (!matchId) return;
    closedByUsRef.current = false;
    setBalls([]);
    setEvents([]);
    lastSeqRef.current = 0;
    retryRef.current = 0;

    function connect() {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const wsBase = (import.meta.env.VITE_WS_URL || `${proto}://${window.location.host}/ws`).replace(/\/+$/, '');
      const url = `${wsBase}?matchId=${encodeURIComponent(matchId)}&since=${lastSeqRef.current}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        retryRef.current = 0;
      };

      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'ball') {
          lastSeqRef.current = Math.max(lastSeqRef.current, msg.seq);
          setBalls((prev) => {
            if (prev.some((b) => b.seq === msg.seq)) return prev; // de-dupe on reconnect races
            return [...prev, msg.ball].sort((a, b) => a.seq - b.seq);
          });
        } else if (msg.type === 'commentary') {
          setBalls((prev) => prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.text } : b)));
        } else if (msg.type === 'match_reset') {
          setBalls([]);
          lastSeqRef.current = 0;
          setEvents((prev) => [...prev, msg]);
        } else if (msg.type !== 'replay_complete') {
          setEvents((prev) => [...prev.slice(-49), msg]);
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (closedByUsRef.current) return;
        const delay = Math.min(1000 * 2 ** retryRef.current, 10000);
        retryRef.current += 1;
        setTimeout(connect, delay);
      };

      ws.onerror = () => ws.close();
    }

    connect();
    return () => {
      closedByUsRef.current = true;
      wsRef.current?.close();
    };
  }, [matchId]);

  return { connected, balls, events };
}
