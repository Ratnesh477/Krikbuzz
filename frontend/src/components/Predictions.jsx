import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { currentOverState } from '../lib/scorecard.js';

const BUCKETS = ['0-5', '6-10', '11+'];

export function Predictions({ matchId, token, balls, currentInnings, events = [] }) {
  const [selected, setSelected] = useState(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState([]);

  const { overNum, overStarted } = useMemo(
    () => currentOverState(balls, currentInnings || 1),
    [balls, currentInnings]
  );

  const loadHistory = useCallback(() => {
    if (!token || !matchId) return;
    api
      .getMyPredictions(matchId, token)
      .then((r) => setHistory(r.predictions || []))
      .catch(() => {});
  }, [matchId, token]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (events.some((e) => e.type === 'over_scored' || e.type === 'match_reset')) {
      loadHistory();
    }
  }, [events, loadHistory]);

  async function submit(bucket) {
    if (!token) {
      setStatus('Log in to make predictions.');
      return;
    }
    setSelected(bucket);
    setBusy(true);
    setStatus('');
    try {
      await api.sendPrediction(matchId, token, currentInnings || 1, overNum, bucket);
      setStatus(`Locked in: ${bucket} runs for over ${overNum}.`);
      loadHistory();
    } catch (err) {
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  }

  const locked = overStarted || busy;
  const totalPts = history.reduce((sum, p) => sum + (p.points || 0), 0);

  return (
    <>
      <div className="card">
        <h2>Predict over {overNum}</h2>
        <p style={{ marginTop: -4, color: 'var(--text-dim)', fontSize: '0.85rem' }}>
          How many runs will come off this over?
        </p>
        <div className="predict-buckets">
          {BUCKETS.map((b) => (
            <button
              key={b}
              className={selected === b ? 'selected' : ''}
              disabled={locked}
              onClick={() => submit(b)}
            >
              {b}
            </button>
          ))}
        </div>
        <div className="predict-status">
          {overStarted ? 'Predictions are locked — this over is already underway.' : status || '10 pts exact bucket, 3 pts adjacent.'}
        </div>
      </div>

      <div className="card">
        <h2>My predictions ({totalPts} pts)</h2>
        {history.length === 0 ? (
          <div className="empty-state">You haven't made any predictions in this match yet.</div>
        ) : (
          <div className="history-list">
            {history.map((p) => (
              <div className="leaderboard-row" key={p.id}>
                <span>
                  Inn {p.innings} · Over {p.over} · <b>{p.bucket}</b>
                </span>
                <span style={{ color: p.points === 10 ? '#3ddc74' : p.points === 3 ? 'var(--accent)' : 'var(--text-dim)' }}>
                  {p.points === null ? 'Pending…' : `${p.actualRuns} runs (+${p.points} pts)`}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
