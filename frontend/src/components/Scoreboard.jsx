export function Scoreboard({ match, innings, connected }) {
  if (!match) {
    return (
      <div className="card scoreboard">
        <h2>Scoreboard</h2>
        <div className="skeleton" style={{ width: '60%', marginBottom: 8 }} />
        <div className="skeleton" style={{ width: '40%' }} />
      </div>
    );
  }

  const chase = (() => {
    if (innings.length < 2) return null;
    const inn1 = innings[0];
    const inn2 = innings[1];
    const target = inn1.runs + 1;
    const needed = Math.max(0, target - inn2.runs);
    const ballsLeft = Math.max(0, (inn2.oversLimit || 20) * 6 - (inn2.legalBalls || 0));
    const rrr = ballsLeft > 0 ? (needed / (ballsLeft / 6)).toFixed(2) : '0.00';
    return { target, needed, ballsLeft, rrr };
  })();

  return (
    <div className="card scoreboard">
      <h2>
        {connected ? 'Live' : 'Reconnecting…'} · {match.teamA} vs {match.teamB}
      </h2>
      {chase && (
        <div className="chase-banner" role="status">
          {chase.needed === 0
            ? `Target ${chase.target} reached!`
            : `Target ${chase.target} · Need ${chase.needed} run${chase.needed === 1 ? '' : 's'} off ${chase.ballsLeft} ball${chase.ballsLeft === 1 ? '' : 's'} · RRR ${chase.rrr}`}
        </div>
      )}
      {innings.length === 0 && <div className="empty-state">Play hasn't started yet. First ball incoming…</div>}
      {innings.map((inn) => (
        <div className="innings-row" key={inn.innings}>
          <div>
            <div className="score">
              {inn.runs}/{inn.wickets}
            </div>
            <div className="meta">Innings {inn.innings}</div>
          </div>
          <div className="meta">
            {inn.overs} / {inn.oversLimit} overs
            <br />
            RR {inn.runRate}
            {inn.extras > 0 && (
              <>
                <br />
                Extras {inn.extras}
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
