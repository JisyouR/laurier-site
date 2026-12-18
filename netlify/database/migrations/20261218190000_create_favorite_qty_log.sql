-- お気に入りの所持数の記録（資産推移のグラフ用）
-- 「その日の終わりに何枚だったか」を1日1行で覚える（同じ日に何度変えても最後の枚数だけ残る）。day は日本時間の日付
CREATE TABLE favorite_qty_log (
  member_id  BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  card_key   TEXT NOT NULL,
  day        DATE NOT NULL,
  qty        INTEGER NOT NULL,
  PRIMARY KEY (member_id, card_key, day)
);
-- すでに登録されているお気に入りは「追加した日から今の枚数」として記録を始める
INSERT INTO favorite_qty_log (member_id, card_key, day, qty)
SELECT member_id, card_key, (created_at AT TIME ZONE 'Asia/Tokyo')::date, qty FROM favorites;
