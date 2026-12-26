import { useState } from 'react';
import { api } from '../lib/api.js';
import { useVoiceInput } from '../hooks/useVoiceInput.js';

const SUGGESTIONS = ['Who is the top scorer?', 'What is the current score?', 'What is the run rate?'];

export function AskMatch({ matchId, token }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Bonus: voice "Ask the match" — speak a question instead of typing it.
  const voice = useVoiceInput((transcript) => {
    setQuestion(transcript);
    ask(transcript);
  });

  async function ask(q) {
    const finalQ = q ?? question;
    if (!finalQ.trim()) return;
    if (!token) {
      setError('Log in to ask the match.');
      return;
    }
    setBusy(true);
    setError('');
    setAnswer('');
    try {
      const res = await api.askMatch(matchId, token, finalQ);
      setAnswer(res.answer);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Ask the match</h2>
      <form
        className="ask-row"
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
      >
        <input
          aria-label="Ask the match a question"
          placeholder="e.g. who is the top scorer?"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
        />
        <button type="submit" disabled={busy}>
          {busy ? '…' : 'Ask'}
        </button>
        {voice.supported && (
          <button
            type="button"
            onClick={voice.listening ? voice.stop : voice.start}
            aria-label={voice.listening ? 'Stop voice input' : 'Ask by voice'}
            style={{
              background: voice.listening ? 'var(--danger)' : 'var(--card-2)',
              color: voice.listening ? '#fff' : 'var(--text)',
              border: '1px solid #2d3f33',
              borderRadius: 10,
              padding: '10px 12px',
            }}
          >
            🎤
          </button>
        )}
      </form>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => {
              setQuestion(s);
              ask(s);
            }}
            style={{
              fontSize: '0.78rem',
              padding: '6px 10px',
              borderRadius: 20,
              border: '1px solid #2d3f33',
              background: 'var(--card-2)',
              color: 'var(--text-dim)',
            }}
          >
            {s}
          </button>
        ))}
      </div>
      {error && <div className="auth-error" style={{ marginTop: 8 }} role="alert">{error}</div>}
      {answer && <div className="ask-answer">{answer}</div>}
    </div>
  );
}
