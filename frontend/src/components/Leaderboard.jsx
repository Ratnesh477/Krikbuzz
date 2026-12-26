export function Leaderboard({ leaderboard }) {
  return (
    <div className="card">
      <h2>Leaderboard</h2>
      {!leaderboard || leaderboard.length === 0 ? (
        <div className="empty-state">No predictions scored yet. Be the first on the board!</div>
      ) : (
        leaderboard.map((row, i) => (
          <div className="leaderboard-row" key={row.userId}>
            <span>
              <span className="rank">{i + 1}.</span> {row.name}
            </span>
            <span>{row.totalPoints} pts</span>
          </div>
        ))
      )}
    </div>
  );
}
