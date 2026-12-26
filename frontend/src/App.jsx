import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './hooks/useAuth.js';
import { useMatchSocket } from './hooks/useMatchSocket.js';
import { api } from './lib/api.js';
import { computeScorecard, formatDismissal } from './lib/scorecard.js';
import { playSix, playFour, playWicket, primeAudio, requestNotificationPermission, notify } from './lib/effects.js';
import { AuthScreen } from './components/AuthScreen.jsx';
import { Scoreboard } from './components/Scoreboard.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { Predictions } from './components/Predictions.jsx';
import { Leaderboard } from './components/Leaderboard.jsx';
import { Chat } from './components/Chat.jsx';
import { AskMatch } from './components/AskMatch.jsx';
import { FullScorecard } from './components/FullScorecard.jsx';
import { WormChart } from './components/WormChart.jsx';
import { AdminPanel } from './components/AdminPanel.jsx';

export default function App() {
  const { token, user, login, signup, logout } = useAuth();
  const [matchId, setMatchId] = useState('demo');
  const [matches, setMatches] = useState([]);
  const { connected, balls, events } = useMatchSocket(matchId);
  const [match, setMatch] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [reactions, setReactions] = useState({});
  const [tab, setTab] = useState('match');
  const [apiError, setApiError] = useState('');
  const [soundOn, setSoundOn] = useState(true);
  const [notifPermission, setNotifPermission] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const lastEffectSeq = useRef(0);
  const effectsInitialized = useRef(false);

  const TABS = useMemo(() => {
    const base = [
      { id: 'match', label: 'Match' },
      { id: 'scorecard', label: 'Scorecard' },
      { id: 'predict', label: 'Predict' },
      { id: 'chat', label: 'Chat' },
      { id: 'ask', label: 'Ask' },
    ];
    if (user?.role === 'admin') base.push({ id: 'admin', label: 'Admin' });
    return base;
  }, [user]);

  useEffect(() => {
    api
      .getMatches()
      .then((r) => setMatches(r.matches || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    effectsInitialized.current = false;
    lastEffectSeq.current = 0;
    setMatch(null);
    setReactions({});
    api
      .getMatch(matchId)
      .then(setMatch)
      .catch((e) => setApiError(e.message));
    api
      .getLeaderboard(matchId)
      .then((r) => setLeaderboard(r.leaderboard))
      .catch(() => {});
    api
      .getReactions(matchId)
      .then((r) => setReactions(r.reactions || {}))
      .catch(() => {});
  }, [matchId]);

  useEffect(() => {
    if (events.some((e) => e.type === 'match_reset')) {
      effectsInitialized.current = false;
      lastEffectSeq.current = 0;
      setReactions({});
    }
  }, [events]);

  useEffect(() => {
    const scored = events.some((e) => e.type === 'over_scored' || e.type === 'leaderboard_update');
    if (scored) {
      api.getLeaderboard(matchId).then((r) => setLeaderboard(r.leaderboard)).catch(() => {});
    }
  }, [events, matchId]);

  useEffect(() => {
    const latest = events.at(-1);
    if (latest?.type === 'ball_reaction') {
      setReactions((prev) => ({
        ...prev,
        [latest.seq]: { ...(prev[latest.seq] || {}), [latest.emoji]: latest.count },
      }));
    }
  }, [events]);

  // Bonus: sound effects + push notifications on six/wicket, driven
  // straight off the live ball stream (no extra network round trip).
  useEffect(() => {
    if (balls.length === 0) return;
    // First batch landing is the reconnect/initial replay burst — catch the
    // baseline up silently so the user isn't hit with a dozen beeps/
    // notifications for history they already know about.
    if (!effectsInitialized.current) {
      effectsInitialized.current = true;
      lastEffectSeq.current = balls.at(-1).seq;
      return;
    }
    const fresh = balls.filter((b) => b.seq > lastEffectSeq.current);
    if (fresh.length === 0) return;
    lastEffectSeq.current = balls.at(-1)?.seq ?? lastEffectSeq.current;
    for (const b of fresh) {
      if (b.is_wicket) {
        if (soundOn) playWicket();
        notify('Wicket!', `${b.batsman ?? 'Batsman'} is out (${formatDismissal(b)}).`);
      } else if (b.runs === 6) {
        if (soundOn) playSix();
        notify('SIX!', `${b.batsman ?? 'The batsman'} smashes it for six.`);
      } else if (b.runs === 4) {
        if (soundOn) playFour();
      }
    }
  }, [balls, soundOn]);

  async function enableNotifications() {
    const perm = await requestNotificationPermission();
    setNotifPermission(perm);
  }

  const innings = useMemo(() => computeScorecard(balls, match?.oversLimit ?? 20), [balls, match]);
  const currentInnings = innings.at(-1)?.innings ?? 1;
  const inningsNumbers = innings.map((i) => i.innings);

  const chatMessages = useMemo(
    () => events.filter((e) => e.type === 'chat').map((e) => e.message),
    [events]
  );

  const banner = useMemo(() => {
    const last = [...events].reverse().find((e) =>
      ['innings_break', 'innings_summary', 'match_completed', 'match_reset'].includes(e.type)
    );
    if (!last) return null;
    if (last.type === 'innings_break') return `Innings break — ${last.nextInnings === 2 ? 'second' : 'next'} innings starting.`;
    if (last.type === 'innings_summary') return `Innings ${last.innings} summary: ${last.highlights?.join(' ')}`;
    if (last.type === 'match_completed') return 'Match completed! A new match will begin shortly.';
    if (last.type === 'match_reset') return 'A brand new match has just kicked off.';
    return null;
  }, [events]);

  if (!user) {
    return <AuthScreen onLogin={login} onSignup={signup} />;
  }

  return (
    <div className="app" onClickCapture={primeAudio}>
      <header className="topbar">
        <div className="brand">
          🏏 Krikbuzz Live <span className={`status-dot ${connected ? 'live' : ''}`} aria-label={connected ? 'Live' : 'Reconnecting'} />
        </div>
        <div className="user">
          <button
            className="link"
            onClick={() => setSoundOn((s) => !s)}
            aria-label={soundOn ? 'Mute sound effects' : 'Unmute sound effects'}
            title={soundOn ? 'Sound on' : 'Sound off'}
          >
            {soundOn ? '🔊' : '🔇'}
          </button>
          {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
            <button className="link" onClick={enableNotifications} title="Get notified on wickets and sixes">
              🔔
            </button>
          )}
          {user.name}
          <button className="link" onClick={logout}>
            Log out
          </button>
        </div>
      </header>

      <main>
        {matches.length > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label htmlFor="match-select" style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
              Match:
            </label>
            <select
              id="match-select"
              className="match-select"
              value={matchId}
              onChange={(e) => setMatchId(e.target.value)}
            >
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.status})
                </option>
              ))}
            </select>
          </div>
        )}
        {apiError && <div className="error-state">{apiError}</div>}
        {banner && (
          <div className="card" style={{ background: 'var(--green-dark)', fontSize: '0.88rem' }}>
            {banner}
          </div>
        )}

        {tab === 'match' && (
          <>
            <Scoreboard match={match} innings={innings} connected={connected} />
            <WormChart balls={balls} inningsNumbers={inningsNumbers} />
            <BallFeed
              balls={balls}
              matchId={matchId}
              token={token}
              reactions={reactions}
              onReacted={(seq, emoji, count) =>
                setReactions((prev) => ({
                  ...prev,
                  [seq]: { ...(prev[seq] || {}), [emoji]: count },
                }))
              }
            />
          </>
        )}

        {tab === 'scorecard' && <FullScorecard innings={innings} />}

        {tab === 'predict' && (
          <>
            <Predictions matchId={matchId} token={token} balls={balls} currentInnings={currentInnings} events={events} />
            <Leaderboard leaderboard={leaderboard} />
          </>
        )}

        {tab === 'chat' && <Chat matchId={matchId} token={token} liveMessages={chatMessages} />}

        {tab === 'ask' && <AskMatch matchId={matchId} token={token} />}

        {tab === 'admin' && user.role === 'admin' && (
          <AdminPanel
            matchId={matchId}
            token={token}
            onMatchCreated={(m) => {
              setMatches((prev) => [m, ...prev]);
              setMatchId(m.id);
            }}
          />
        )}
      </main>

      <nav className="tabs" aria-label="Match centre sections">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
