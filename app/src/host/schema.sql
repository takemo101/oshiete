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

-- 招待モード（access: 'invite'）。既存の表は、変えない（新しい表だけ）。
-- survey_access：行があれば、招待のアンケート（なければ、パスワード）。
CREATE TABLE IF NOT EXISTS survey_access (
  survey_id TEXT PRIMARY KEY,
  access TEXT NOT NULL CHECK (access IN ('invite'))
);

-- invites：招待者。token（URL の秘密）は、SHA-256 のハッシュだけ（平文は、発行した瞬間の応答だけ）。
-- 回答は、responses.pid = invites.id（記名）。
CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  survey_id TEXT NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  first_opened_at TEXT,
  last_opened_at TEXT,
  open_count INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT,
  UNIQUE (survey_id, name)
);

CREATE INDEX IF NOT EXISTS invites_by_survey ON invites (survey_id, created_at);

-- API キー（`/mcp` に入る鍵）。既存の表は、変えない（新しい表だけ）。
-- 秘密（osk_…）は、SHA-256 のハッシュだけ（平文は、作った応答だけ）。prefix は、一覧で見分けるための先頭。
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('full', 'read')),
  created_at TEXT NOT NULL,
  expires_at TEXT,
  last_used_at TEXT
);
