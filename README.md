# ローリエ本舗 サイト（laurier-shop.com）

買取表のデータ（GAS・スプレッドシート）から、検索エンジン向けのページを自動で作る仕組みです。
Netlify が `node build.mjs` を実行し、`src/` をもとに `public/` を作って公開します。

## 作られるページ

| ページ | URL の例 | 中身 |
|---|---|---|
| 買取表TOP | `/akiba2/ua/` | タイトル一覧・高額買取カード TOP20 を最初からHTMLに |
| 作品ページ | `/akiba2/ua/t/4wru0q/` | その作品のカード名・型番・買取価格をすべてHTMLに |
| **カードページ（新規）** | `/akiba2/ua/c/10429/` | 1枚ごとの買取価格・推移グラフ・他店舗の価格・同作品の高額カード |
| 価格変動 | `/akiba2/ua/changes/` | 専用のタイトル・説明文 |
| 相場まとめ記事 | `/souba/ua/2026-12-06/` | 見出し・要点・ランキングをHTMLに（毎週の新しい記事も自動で） |
| sitemap.xml | `/sitemap.xml` | 上のページをすべて掲載 |
| 404 | 存在しないURL | 買取表への案内 |

カードページの価格は、開いたときに最新の価格に自動で差し替わります（GASから取得）。

## フォルダの中身

- `src/` … サイトの元ファイル（デザインや文章を直すときはここ）
- `build.mjs` … ページを作るスクリプト
- `netlify.toml` … Netlify の設定（ビルドコマンドと公開フォルダ）
- `tools/gas-netlify-trigger.gs` … 定期的にサイトを作り直すためのGASコード
- `tools/fixture/` … 動作確認用のテストデータ

## 初回セットアップ（1回だけ）

1. **GitHub** にログイン（アカウントが無ければ作成）→ 右上「＋」→ New repository
   - 名前：`laurier-site`、**Private** を選んで作成
   - 「uploading an existing file」から、このフォルダの中身（`src` フォルダ・`build.mjs`・`netlify.toml`・`package.json`・`tools`・`README.md`・`.gitignore`）をまとめてドラッグ → Commit changes
2. **Netlify** で今のサイト（laurier-shop.com）を開く → Project configuration → Build & deploy → Continuous deployment → **Link repository** → GitHub → `laurier-site` を選ぶ
   - Build command・Publish directory は `netlify.toml` から自動で入ります（`node build.mjs` / `public`）
3. Deploys 画面で最初のビルドを確認。ログの最後に「完了：作品ページ ○／カードページ ○ …」と出れば成功
4. Netlify：Build & deploy → **Build hooks** → Add build hook（名前は「GAS」など）→ 出てきたURLをコピー
5. **GAS**：買取表のGASプロジェクトに `tools/gas-netlify-trigger.gs` の中身を貼り付け → `NETLIFY_BUILD_HOOK` にURLを貼る → `setupNetlifyTriggers` を1回実行
6. **Google Search Console**：サイトマップ（`https://laurier-shop.com/sitemap.xml`）を送信し直す

## Netlify の料金について（大事）

Netlify のクレジット制プランは、本番公開1回ごとに **15クレジット** 使います（アクセス数でも少し使います）。
今は **Personal プラン（月1,000クレジット）** なので、自動更新は **毎日1回**（月およそ450クレジット）にしています。
GitHub でファイルを直して公開した分もクレジットを使います。残りは Netlify の「Usage & billing」で確認できます。

## これからサイトを直すとき

これまでのようにフォルダを Netlify にドラッグする代わりに、GitHub の `src/` の中のファイルを差し替えます（GitHub上でファイルを開いて編集、または Add file → Upload files）。保存すると Netlify が自動で作り直して公開します。

## テスト（パソコンで動作確認したいとき）

```
FIXTURE_DIR=tools/fixture node build.mjs
```
GASの代わりにテストデータで `public/` を作ります。
