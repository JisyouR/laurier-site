// お気に入り（ログインした会員だけ）。カードは card_key（カードページの場所）で覚える
import { memberOf } from './auth-core.mjs';

const MAX = 500;          // 1人が登録できる数
const MAX_QTY = 9999;     // 所持数の上限
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const okKey = k => typeof k === 'string' && /^[0-9A-Za-z_-]+(\/[0-9A-Za-z_-]+){1,5}$/.test(k) && k.length <= 120;

export async function handleFav(req, { db, origin }) {
  const route = new URL(req.url).pathname.replace(/^\/api\/fav\/?/, '').replace(/\/$/, '');
  if (req.method === 'POST') {
    const from = req.headers.get('origin');
    if (from && from !== origin) return json({ error: 'forbidden' }, 403);
    if (!/application\/json/.test(req.headers.get('content-type') || '')) return json({ error: 'bad request' }, 400);
  }
  const m = await memberOf(db, req);
  if (!m) return json({ error: 'ログインしてください' }, 401);
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

  if (route === '' && req.method === 'GET') {
    const rows = await db`SELECT card_key, qty, created_at FROM favorites WHERE member_id = ${m.id} ORDER BY created_at DESC`;
    return json({ items: rows.map(r => ({ k: r.card_key, q: r.qty, t: r.created_at })) });
  }
  if (route === 'set' && req.method === 'POST') {
    if (!okKey(body.k)) return json({ error: 'bad key' }, 400);
    if (body.on) {
      const [{ n }] = await db`SELECT count(*)::int AS n FROM favorites WHERE member_id = ${m.id}`;
      if (n >= MAX) return json({ error: `お気に入りは${MAX}枚までです` }, 400);
      await db`INSERT INTO favorites (member_id, card_key) VALUES (${m.id}, ${body.k}) ON CONFLICT DO NOTHING`;
    } else {
      await db`DELETE FROM favorites WHERE member_id = ${m.id} AND card_key = ${body.k}`;
    }
    return json({ ok: true, on: !!body.on });
  }
  if (route === 'qty' && req.method === 'POST') {
    const q = Math.max(0, Math.min(MAX_QTY, Math.floor(Number(body.q) || 0)));
    if (!okKey(body.k)) return json({ error: 'bad key' }, 400);
    const r = await db`UPDATE favorites SET qty = ${q} WHERE member_id = ${m.id} AND card_key = ${body.k} RETURNING qty`;
    return r.length ? json({ ok: true, q }) : json({ error: 'not found' }, 404);
  }
  return json({ error: 'not found' }, 404);
}
