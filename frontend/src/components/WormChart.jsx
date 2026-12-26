function cumulativeByOver(balls, innings) {
  const perOver = {};
  for (const b of balls) {
    if (b.innings !== innings) continue;
    perOver[b.over_num] = (perOver[b.over_num] || 0) + b.runs;
  }
  const overs = Object.keys(perOver).map(Number).sort((a, b) => a - b);
  let running = 0;
  return overs.map((o) => {
    running += perOver[o];
    return { over: o + 1, cumulative: running };
  });
}

const COLORS = ['#f4b728', '#3ddc74'];

export function WormChart({ balls, inningsNumbers }) {
  const series = inningsNumbers.map((n) => cumulativeByOver(balls, n));
  const allPoints = series.flat();
  if (allPoints.length === 0) {
    return (
      <div className="card">
        <h2>Run progression</h2>
        <div className="empty-state">The worm chart will appear once a few overs are bowled.</div>
      </div>
    );
  }

  const width = 300;
  const height = 140;
  const padding = 24;
  const maxOver = Math.max(...allPoints.map((p) => p.over), 1);
  const maxRuns = Math.max(...allPoints.map((p) => p.cumulative), 10);

  const x = (over) => padding + ((width - padding * 1.5) * (over - 1)) / Math.max(maxOver - 1, 1);
  const y = (runs) => height - padding - ((height - padding * 1.6) * runs) / maxRuns;

  return (
    <div className="card">
      <h2>Run progression</h2>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label="Cumulative runs by over for each innings">
        <line x1={padding} y1={height - padding} x2={width - 10} y2={height - padding} stroke="#2d3f33" strokeWidth="1" />
        <line x1={padding} y1={10} x2={padding} y2={height - padding} stroke="#2d3f33" strokeWidth="1" />
        {series.map((pts, i) => {
          if (pts.length === 0) return null;
          const path = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${x(p.over)} ${y(p.cumulative)}`).join(' ');
          return (
            <g key={i}>
              <path d={path} fill="none" stroke={COLORS[i % COLORS.length]} strokeWidth="2.5" />
              {pts.map((p) => (
                <circle key={p.over} cx={x(p.over)} cy={y(p.cumulative)} r="2.5" fill={COLORS[i % COLORS.length]} />
              ))}
            </g>
          );
        })}
      </svg>
      <div style={{ display: 'flex', gap: 14, fontSize: '0.78rem', color: 'var(--text-dim)' }}>
        {inningsNumbers.map((n, i) => (
          <span key={n} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: COLORS[i % COLORS.length], display: 'inline-block' }} />
            Innings {n}
          </span>
        ))}
      </div>
    </div>
  );
}
