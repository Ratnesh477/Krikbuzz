export function FullScorecard({ innings }) {
  if (innings.length === 0) {
    return (
      <div className="card">
        <h2>Full scorecard</h2>
        <div className="empty-state">No innings data yet — the scorecard fills in as balls are bowled.</div>
      </div>
    );
  }

  return (
    <>
      {innings.map((inn) => (
        <div className="card" key={inn.innings}>
          <h2>
            Innings {inn.innings} · {inn.runs}/{inn.wickets} ({inn.overs} ov)
          </h2>

          <div style={{ marginBottom: 14 }}>
            <div className="table-head">Batting</div>
            {inn.batsmen.length === 0 ? (
              <div className="empty-state" style={{ padding: '8px 0' }}>No batsmen yet.</div>
            ) : (
              <table className="score-table">
                <thead>
                  <tr>
                    <th>Batsman</th>
                    <th>R</th>
                    <th>B</th>
                    <th>SR</th>
                  </tr>
                </thead>
                <tbody>
                  {inn.batsmen.map((b) => (
                    <tr key={b.name}>
                      <td>
                        <div>{b.name}</div>
                        <div style={{ fontSize: '0.72rem', color: b.out ? 'var(--text-dim)' : '#3ddc74' }}>
                          {b.dismissal || 'not out'}
                        </div>
                      </td>
                      <td>{b.runs}</td>
                      <td>{b.balls}</td>
                      <td>{b.balls > 0 ? ((b.runs / b.balls) * 100).toFixed(1) : '0.0'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div>
            <div className="table-head">Bowling</div>
            {inn.bowlers.length === 0 ? (
              <div className="empty-state" style={{ padding: '8px 0' }}>No bowlers yet.</div>
            ) : (
              <table className="score-table">
                <thead>
                  <tr>
                    <th>Bowler</th>
                    <th>O</th>
                    <th>R</th>
                    <th>W</th>
                    <th>Econ</th>
                  </tr>
                </thead>
                <tbody>
                  {inn.bowlers.map((b) => {
                    const overs = `${Math.floor(b.legalBalls / 6)}.${b.legalBalls % 6}`;
                    const oversDecimal = Math.floor(b.legalBalls / 6) + (b.legalBalls % 6) / 6;
                    const econ = oversDecimal > 0 ? (b.runsConceded / oversDecimal).toFixed(2) : '0.00';
                    return (
                      <tr key={b.name}>
                        <td>{b.name}</td>
                        <td>{overs}</td>
                        <td>{b.runsConceded}</td>
                        <td>{b.wickets}</td>
                        <td>{econ}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ))}
    </>
  );
}
