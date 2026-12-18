-- お気に入りのカード（ログインした会員だけ）
-- card_key はカードページの場所（例：akiba2/ua/c/10429）、qty は所持数
CREATE TABLE favorites (
  member_id  BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  card_key   TEXT NOT NULL,
  qty        INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, card_key)
);
