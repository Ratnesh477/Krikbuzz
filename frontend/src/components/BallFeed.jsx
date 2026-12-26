import { useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { formatDismissal } from '../lib/scorecard.js';

const REACTION_EMOJIS = ['🔥', '👏', '💔', '🎉'];

function pillLabel(b) {
  if (b.is_wicket) return 'W';
  if (b.extra_type === 'wide') return 'Wd';
  if (b.extra_type === 'noball') return 'Nb';
  return String(b.runs);
}

function rowClass(b) {
  if (b.is_wicket) return 'ball-row wicket';
  if (b.runs === 6) return 'ball-row six';
  if (b.runs === 4) return 'ball-row four';
  return 'ball-row';
}

export function BallFeed({ balls, matchId, token, reactions = {}, onReacted }) {
  const [filter, setFilter] = useState('all');

  const counts = useMemo(
    () => ({
      all: balls.length,
      wickets: balls.filter((b) => b.is_wicket).length,
      boundaries: balls.filter((b) => b.runs === 4 || b.runs === 6).length,
    }),
    [balls]
  );

  const filtered = useMemo(() => {
    const list =
      filter === 'wickets'
        ? balls.filter((b) => b.is_wicket)
        : filter === 'boundaries'
          ? balls.filter((b) => b.runs === 4 || b.runs === 6)
          : balls;
    return list.slice(-30).reverse();
  }, [balls, filter]);

  async function handleReact(seq, emoji) {
    if (!token || !matchId) return;
    try {
      const res = await api.reactBall(matchId, token, seq, emoji);
      onReacted?.(res.seq, res.emoji, res.count);
    } catch {
      // ignore transient errors
    }
  }

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0 }}>Ball by ball</h2>
        <div className="filter-pills" role="group" aria-label="Filter deliveries">
          <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
            All ({counts.all})
          </button>
          <button className={filter === 'wickets' ? 'active' : ''} onClick={() => setFilter('wickets')}>
            Wickets ({counts.wickets})
          </button>
          <button className={filter === 'boundaries' ? 'active' : ''} onClick={() => setFilter('boundaries')}>
            4s &amp; 6s ({counts.boundaries})
          </button>
        </div>
      </div>
      {filtered.length === 0 ? (
        <div className="empty-state">
          {balls.length === 0 ? 'No deliveries yet — the feed will fill in as the match goes live.' : 'No deliveries match this filter yet.'}
        </div>
      ) : (
        <div className="feed" aria-live="polite">
          {filtered.map((b) => {
            const ballReacts = reactions[b.seq] || {};
            return (
              <div className={rowClass(b)} key={`${b.innings}-${b.seq}`}>
                <div className="pill" aria-hidden="true">{pillLabel(b)}</div>
                <div className="body">
                  <div className="over-label">
                    Inn {b.innings} · {b.over_num}.{b.ball_in_over} · {b.bowler ?? 'Bowler'} to {b.batsman ?? 'Batsman'}
                  </div>
                  {b.is_wicket ? (
                    <div style={{ fontSize: '0.78rem', color: 'var(--danger)', fontWeight: 700, marginTop: 2 }}>
                      OUT · {b.batsman ?? 'Batsman'} ({formatDismissal(b)})
                    </div>
                  ) : null}
                  {b.commentary ? (
                    <div className="commentary">{b.commentary}</div>
                  ) : (
                    <div className="commentary skeleton" style={{ width: '70%', height: 12 }} />
                  )}
                  <div className="reaction-bar">
                    {REACTION_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        className="reaction-btn"
                        onClick={() => handleReact(b.seq, emoji)}
                        aria-label={`React ${emoji} to ball ${b.seq}`}
                      >
                        {emoji}
                        {ballReacts[emoji] ? <span>{ballReacts[emoji]}</span> : null}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
