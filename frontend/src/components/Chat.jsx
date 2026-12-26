import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';

export function Chat({ matchId, token, liveMessages }) {
  const [history, setHistory] = useState([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);

  useEffect(() => {
    api.getChatHistory(matchId).then((r) => setHistory(r.messages)).catch(() => {});
  }, [matchId]);

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [history, liveMessages]);

  const all = [...history, ...liveMessages.filter((m) => !history.some((h) => h.id === m.id))];

  async function send(e) {
    e.preventDefault();
    if (!text.trim()) return;
    if (!token) {
      setError('Log in to chat.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.sendChat(matchId, token, text.trim());
      setText('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Fan chat</h2>
      <div className="chat-list" ref={listRef} aria-live="polite">
        {all.length === 0 && <div className="empty-state">No messages yet — say hello!</div>}
        {all.map((m) => (
          <div className="chat-msg" key={m.id}>
            <b>{m.name}:</b> {m.text}
          </div>
        ))}
      </div>
      <form className="chat-input-row" onSubmit={send}>
        <input
          aria-label="Chat message"
          placeholder="Send a message…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
        />
        <button type="submit" disabled={busy}>
          Send
        </button>
      </form>
      {error && <div className="auth-error" style={{ marginTop: 6 }} role="alert">{error}</div>}
    </div>
  );
}
