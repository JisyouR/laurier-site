// メディア（速報）の記事：保存・一覧・公開ぶんの取り出し・サイトの作り直しの合図
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
const str = (v, max) => String(v == null ? '' : v).replace(/\u0000/g, '').trim().slice(0, max);
const TYPES = ['p', 'h2', 'h3', 'ul', 'ol', 'table', 'img', 'btn', 'card'];
export const RELATED = ['', 'honten/', 'honten/ua/', 'akiba2/ua/', 'akiba2/pokeca/'];

// 送られてきた記事を、保存してよい形に整える（余計な項目は捨てる）
export function cleanArticle(b) {
  const body = (Array.isArray(b.body) ? b.body : []).slice(0, 200).filter(x => x && TYPES.includes(x.t)).map(x => {
    const o = { t: x.t };
    if (x.x != null) o.x = str(x.x, 8000);
    if (x.u != null) o.u = str(x.u, 600);
    if (x.l != null) o.l = str(x.l, 80);
    if (x.c != null) o.c = str(x.c, 200);
    return o;
  });
  const status = b.status === 'published' ? 'published' : 'draft';
  let at = b.publish_at ? new Date(b.publish_at) : null;
  if (at && isNaN(at)) at = null;
  if (status === 'published' && !at) at = new Date();
  return { title: str(b.title, 120), category: str(b.category, 30), thumb: str(b.thumb, 600), summary: str(b.summary, 200),
    related: RELATED.includes(b.related) ? b.related : '', body, status, publish_at: at ? at.toISOString() : null };
}

// サイトの作り直しを Netlify に頼む（環境変数 MEDIA_BUILD_HOOK にビルドフックのURLを入れておく）
export async function rebuild(hook, title) {
  if (!/^https:\/\/api\.netlify\.com\/build_hooks\/\w+$/.test(String(hook || ''))) return 'nohook';
  try {
    const r = await fetch(hook + '?trigger_title=' + encodeURIComponent(title || '記事の更新'), { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
    return r.ok ? 'ok' : 'fail';
  } catch (e) { console.error('media rebuild', e); return 'fail'; }
}

// 本文は文字列で保存しているので、渡すときにブロックの並びに戻す
const withBody = a => { let body = []; try { body = typeof a.body === 'string' ? JSON.parse(a.body) : a.body; } catch (e) {} return { ...a, id: Number(a.id), body: Array.isArray(body) ? body : [] }; };

// 管理画面から（admin-core.mjs で管理者と確認できたあとに呼ばれる）
//   GET  articles            一覧
//   GET  articles?id=1       1件
//   POST articles            保存（id があれば上書き）
//   POST articles/delete     削除
export async function handleMediaAdmin(req, { db, me, hook, route }) {
  const url = new URL(req.url);
  if (route === 'articles' && req.method === 'GET') {
    const id = Number(url.searchParams.get('id'));
    if (id) {
      const [a] = await db`SELECT id, title, category, thumb, summary, related, body, status, publish_at, updated_at FROM articles WHERE id = ${id}`;
      return a ? json({ article: withBody(a) }) : json({ error: 'not found' }, 404);
    }
    const items = await db`SELECT id, title, category, thumb, status, publish_at, updated_at FROM articles ORDER BY updated_at DESC LIMIT 500`;
    return json({ items: items.map(x => ({ ...x, id: Number(x.id) })), now: new Date().toISOString(), hook: /^https:\/\/api\.netlify\.com\/build_hooks\/\w+$/.test(String(hook || '')) });
  }
  if (req.method !== 'POST') return json({ error: 'not found' }, 404);
  const from = req.headers.get('origin');
  if (from && from !== url.origin) return json({ error: 'not found' }, 404);   // ほかのサイトからの書き込みは受けない
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== 'object') return json({ error: 'bad request' }, 400);

  if (route === 'articles') {
    const a = cleanArticle(b);
    if (!a.title) return json({ error: 'title', message: 'タイトルを入れてください' }, 400);
    const bodyJson = JSON.stringify(a.body);
    if (bodyJson.length > 300000) return json({ error: 'size', message: '本文が長すぎます' }, 400);
    const id = Number(b.id) || 0;
    let row, before = null;
    if (id) {
      [before] = await db`SELECT status, publish_at FROM articles WHERE id = ${id}`;
      if (!before) return json({ error: 'not found' }, 404);
      [row] = await db`UPDATE articles SET title = ${a.title}, category = ${a.category}, thumb = ${a.thumb}, summary = ${a.summary}, related = ${a.related},
        body = ${bodyJson}, status = ${a.status}, publish_at = ${a.publish_at}, updated_at = now() WHERE id = ${id} RETURNING id`;
    } else {
      [row] = await db`INSERT INTO articles (title, category, thumb, summary, related, body, status, publish_at, author)
        VALUES (${a.title}, ${a.category}, ${a.thumb}, ${a.summary}, ${a.related}, ${bodyJson}, ${a.status}, ${a.publish_at}, ${String(me || '')}) RETURNING id`;
    }
    // サイトに出ている（出るべき）記事が変わったときだけ、サイトを作り直す。予約（公開日時が先）は、その時刻になってから
    const liveNow = a.status === 'published' && new Date(a.publish_at) <= new Date();
    const liveBefore = !!before && before.status === 'published' && new Date(before.publish_at) <= new Date();
    let rb = 'none';
    if (liveNow || liveBefore) {
      rb = await rebuild(hook, '記事の更新：' + a.title);
      if (rb === 'ok') await db`UPDATE articles SET built_at = now() WHERE id = ${row.id}`;
    }
    return json({ ok: true, id: Number(row.id), rebuild: rb, scheduled: a.status === 'published' && !liveNow });
  }
  if (route === 'articles/delete') {
    const id = Number(b.id) || 0;
    const [gone] = await db`DELETE FROM articles WHERE id = ${id} RETURNING status, publish_at, title`;
    if (!gone) return json({ error: 'not found' }, 404);
    const wasLive = gone.status === 'published' && new Date(gone.publish_at) <= new Date();
    return json({ ok: true, rebuild: wasLive ? await rebuild(hook, '記事の削除：' + gone.title) : 'none' });
  }
  return json({ error: 'not found' }, 404);
}

// サイトを作るとき用：公開ぶんだけ（下書き・予約は出さない）。中身はどれもサイトに載る内容
export async function publicArticles(db) {
  const articles = await db`SELECT id, title, category, thumb, summary, related, body, publish_at, updated_at FROM articles
    WHERE status = 'published' AND publish_at <= now() ORDER BY publish_at DESC, id DESC LIMIT 300`;
  return json({ articles: articles.map(withBody) });
}

// 1時間ごと：予約の時刻が来た記事があれば、サイトを作り直す
export async function mediaCron(db, hook) {
  const due = await db`SELECT id, title FROM articles WHERE status = 'published' AND publish_at <= now() AND (built_at IS NULL OR built_at < publish_at) LIMIT 20`;
  if (!due.length) return { due: 0 };
  const rb = await rebuild(hook, '予約した記事の公開：' + due[0].title);
  if (rb === 'ok') for (const a of due) await db`UPDATE articles SET built_at = now() WHERE id = ${a.id}`;
  return { due: due.length, rebuild: rb };
}
