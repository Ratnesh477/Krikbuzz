-- Krikbuzz Live schema (SQLite via better-sqlite3)
-- Chosen as a zero-infra embedded stand-in for Postgres/MongoDB: same
-- relational shape, so porting to Postgres is a matter of swapping the
-- driver + running this DDL through a Postgres-compatible migration.

CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  email       TEXT UNIQUE NOT NULL,
  password    TEXT NOT NULL,       -- bcrypt hash
  name        TEXT NOT NULL,
  role        TEXT NOT NULL DEFAULT 'fan', -- 'fan' | 'admin'
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS matches (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  team_a      TEXT NOT NULL,
  team_b      TEXT NOT NULL,
  overs_limit INTEGER NOT NULL DEFAULT 20,
  status      TEXT NOT NULL DEFAULT 'live', -- 'scheduled' | 'live' | 'completed'
  created_at  INTEGER NOT NULL
);

-- Every delivery (ball) ever bowled, with a strictly increasing seq per match.
CREATE TABLE IF NOT EXISTS balls (
  match_id    TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  innings     INTEGER NOT NULL,
  over_num    INTEGER NOT NULL,     -- 0-indexed over
  ball_in_over INTEGER NOT NULL,    -- 1..6 legal balls (extras don't increment this strictly, see notes)
  is_legal    INTEGER NOT NULL DEFAULT 1, -- 0 for wide/no-ball (doesn't count toward 6 legal balls)
  extra_type  TEXT,                 -- null | 'wide' | 'noball' | 'bye' | 'legbye'
  runs        INTEGER NOT NULL DEFAULT 0,
  is_wicket   INTEGER NOT NULL DEFAULT 0,
  wicket_type TEXT,
  batsman     TEXT,
  bowler      TEXT,
  fielder     TEXT,
  commentary  TEXT,                 -- AI-generated one-liner, filled async
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (match_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);

CREATE TABLE IF NOT EXISTS predictions (
  id          TEXT PRIMARY KEY,
  match_id    TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  innings     INTEGER NOT NULL,
  over_num    INTEGER NOT NULL,     -- the over being predicted (next over to start)
  bucket      TEXT NOT NULL,        -- '0-5' | '6-10' | '11+'
  actual_runs INTEGER,              -- filled once the over completes
  points      INTEGER,              -- 10 / 3 / 0, filled once scored
  created_at  INTEGER NOT NULL,
  UNIQUE(match_id, user_id, innings, over_num)
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id          TEXT PRIMARY KEY,
  match_id    TEXT NOT NULL,
  user_id     TEXT NOT NULL,
  text        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_match ON chat_messages(match_id, created_at);

CREATE TABLE IF NOT EXISTS ball_reactions (
  match_id    TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  emoji       TEXT NOT NULL,
  count       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (match_id, seq, emoji)
);
