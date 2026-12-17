-- ログイン機能（メールに届くURL・コードでログイン。パスワードは持たない）

-- 会員：保存するのはメールアドレスだけ
CREATE TABLE members (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_login_at TIMESTAMPTZ
);

-- ログイン用の使い捨てURL・コード（ハッシュだけ保存。15分で期限切れ、1回使ったら無効）
CREATE TABLE login_codes (
  id         BIGSERIAL PRIMARY KEY,
  email      TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  code_hash  TEXT NOT NULL,
  tries      INTEGER NOT NULL DEFAULT 0,
  ip         TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ
);
CREATE INDEX login_codes_email_idx ON login_codes (email, created_at);
CREATE INDEX login_codes_ip_idx ON login_codes (ip, created_at);

-- ログイン中の端末（Cookie の値のハッシュだけ保存）
CREATE TABLE sessions (
  id           BIGSERIAL PRIMARY KEY,
  member_id    BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  token_hash   TEXT NOT NULL UNIQUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX sessions_member_idx ON sessions (member_id);
