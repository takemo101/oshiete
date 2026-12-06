-- oshiete ホスト型の D1 スキーマ。何度流しても、同じ結果になる（deploy のたびに適用する）。
-- 回答者は匿名：responses には pid（ランダムな ID）だけを持つ。名前・IP は、回答と結びつけない。

CREATE TABLE IF NOT EXISTS surveys (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  share TEXT NOT NULL CHECK (share IN ('distribute', 'collaborate')),
  definition TEXT NOT NULL,
  hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'closed', 'hidden')),
  close_message TEXT NOT NULL DEFAULT '',
  deadline TEXT,
  password_hash TEXT,
  password_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS responses (
  survey_id TEXT NOT NULL,
  pid TEXT NOT NULL,
  sheet TEXT NOT NULL,
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  submitted_at TEXT,
  PRIMARY KEY (survey_id, pid)
);

CREATE TABLE IF NOT EXISTS attempts (
  key TEXT NOT NULL,
  at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS attempts_key_at ON attempts (key, at_ms);
