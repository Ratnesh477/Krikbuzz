import { useState } from 'react';
import { api } from '../lib/api.js';

// Only rendered for role === 'admin'. Lets a match operator manually
// inject a delivery via the admin-only POST /api/matches/:id/simulate
// endpoint — handy for steering the demo live during a walkthrough
// (force a six, force a wicket) instead of waiting on the random simulator.
export function AdminPanel({ matchId, token, onMatchCreated }) {
  const [runs, setRuns] = useState(1);
  const [isWicket, setIsWicket] = useState(false);
  const [wicketType, setWicketType] = useState('bowled');
  const [fielder, setFielder] = useState('');
  const [extraType, setExtraType] = useState('');
  const [batsman, setBatsman] = useState('');
  const [bowler, setBowler] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const [teamA, setTeamA] = useState('');
  const [teamB, setTeamB] = useState('');
  const [oversLimit, setOversLimit] = useState(20);
  const [createStatus, setCreateStatus] = useState('');
  const [creating, setCreating] = useState(false);

  async function inject(e) {
    e.preventDefault();
    setBusy(true);
    setStatus('');
    try {
      await api.simulateBall(matchId, token, {
        runs: extraType ? 1 : Number(runs),
        is_wicket: isWicket,
        wicket_type: isWicket ? wicketType : null,
        fielder: isWicket && (wicketType === 'caught' || wicketType === 'run out') ? fielder.trim() || null : null,
        extra_type: extraType || null,
        is_legal: extraType ? 0 : 1,
        batsman: batsman || undefined,
        bowler: bowler || undefined,
      });
      setStatus('Ball injected and broadcast to all connected fans.');
      setIsWicket(false);
      setFielder('');
      setExtraType('');
    } catch (err) {
      setStatus(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function createMatch(e) {
    e.preventDefault();
    if (!teamA.trim() || !teamB.trim()) return;
    setCreating(true);
    setCreateStatus('');
    try {
      const res = await api.createMatch(token, {
        teamA: teamA.trim(),
        teamB: teamB.trim(),
        oversLimit: Number(oversLimit) || 20,
      });
      setCreateStatus(`Created match "${res.match.title}" (${res.match.id}).`);
      setTeamA('');
      setTeamB('');
      onMatchCreated?.(res.match);
    } catch (err) {
      setCreateStatus(err.message);
    } finally {
      setCreating(false);
    }
  }

  return (
    <>
      <div className="card">
        <h2>Admin: inject a delivery ({matchId})</h2>
        <form onSubmit={inject} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <label style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
            Runs
            <select value={runs} onChange={(e) => setRuns(e.target.value)} disabled={!!extraType} style={selectStyle}>
              {[0, 1, 2, 3, 4, 6].map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
            Extra
            <select value={extraType} onChange={(e) => setExtraType(e.target.value)} style={selectStyle}>
              <option value="">None (legal delivery)</option>
              <option value="wide">Wide</option>
              <option value="noball">No ball</option>
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
            <input type="checkbox" checked={isWicket} onChange={(e) => setIsWicket(e.target.checked)} />
            Wicket
          </label>
          {isWicket && (
            <>
              <label style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                Wicket type
                <select value={wicketType} onChange={(e) => setWicketType(e.target.value)} style={selectStyle}>
                  <option value="bowled">Bowled</option>
                  <option value="caught">Caught</option>
                  <option value="lbw">LBW</option>
                  <option value="run out">Run out</option>
                </select>
              </label>
              {(wicketType === 'caught' || wicketType === 'run out') && (
                <input
                  placeholder={wicketType === 'caught' ? 'Catch taken by (fielder name)' : 'Run out by (fielder name)'}
                  value={fielder}
                  onChange={(e) => setFielder(e.target.value)}
                />
              )}
            </>
          )}
          <input placeholder="Batsman name (optional)" value={batsman} onChange={(e) => setBatsman(e.target.value)} />
          <input placeholder="Bowler name (optional)" value={bowler} onChange={(e) => setBowler(e.target.value)} />
          <button className="primary" type="submit" disabled={busy}>
            {busy ? 'Sending…' : 'Inject ball'}
          </button>
        </form>
        {status && <div className="predict-status">{status}</div>}
      </div>

      <div className="card">
        <h2>Admin: create new match</h2>
        <form onSubmit={createMatch} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <input placeholder="Team A (e.g. Royal Challengers)" value={teamA} onChange={(e) => setTeamA(e.target.value)} required />
          <input placeholder="Team B (e.g. Chennai Kings)" value={teamB} onChange={(e) => setTeamB(e.target.value)} required />
          <label style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
            Overs limit
            <input
              type="number"
              min="1"
              max="50"
              value={oversLimit}
              onChange={(e) => setOversLimit(e.target.value)}
              style={selectStyle}
            />
          </label>
          <button className="primary" type="submit" disabled={creating}>
            {creating ? 'Creating…' : 'Create match'}
          </button>
        </form>
        {createStatus && <div className="predict-status">{createStatus}</div>}
      </div>
    </>
  );
}

const selectStyle = {
  display: 'block',
  width: '100%',
  marginTop: 4,
  padding: 10,
  borderRadius: 10,
  border: '1px solid #2d3f33',
  background: 'var(--card-2)',
  color: 'var(--text)',
};
