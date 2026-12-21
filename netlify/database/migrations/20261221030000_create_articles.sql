-- メディア（速報）の記事。管理画面で書いて、サイトの作り直しのときにページになる
-- body は「ブロック」の並び（JSONの文字列）。status は draft（下書き）か published（公開。publish_at が先の日時なら予約）
CREATE TABLE articles (
  id         BIGSERIAL PRIMARY KEY,
  title      TEXT NOT NULL,
  category   TEXT NOT NULL DEFAULT '',
  thumb      TEXT NOT NULL DEFAULT '',
  summary    TEXT NOT NULL DEFAULT '',
  related    TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL DEFAULT '[]',
  status     TEXT NOT NULL DEFAULT 'draft',
  publish_at TIMESTAMPTZ,
  built_at   TIMESTAMPTZ,
  author     TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX articles_pub_idx ON articles (status, publish_at DESC);
