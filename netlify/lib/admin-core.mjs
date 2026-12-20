// 管理画面のデータ（会員数など）。見られるのは環境変数 ADMIN_EMAILS に書いたメールアドレスでログインしている人だけ
// それ以外の人には「ない」と答える（管理画面があること自体を知られないように）
import { memberOf } from './auth-core.mjs';
import { handleMediaAdmin } from './media-core.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
const notFound = () => json({ error: 'not found' }, 404);

export async function handleAdmin(req, { db, admins, hook }) {
  const route = new URL(req.url).pathname.replace(/^\/api\/admin\/?/, '').replace(/\/$/, '');
  const list = String(admins || '').split(/[,\s]+/).map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return notFound();
  const m = await memberOf(db, req);
  if (!m || !list.includes(String(m.email).toLowerCase())) return notFound();

  if (route === 'articles' || route === 'articles/delete') return handleMediaAdmin(req, { db, me: m.email, hook, route });

  if (route === 'stats' && req.method === 'GET') {
    const JST = 'Asia/Tokyo';
    const [c] = await db`SELECT
      count(*)::int AS total,
      count(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE ${JST}) AT TIME ZONE ${JST})::int AS today,
      count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS d7,
      count(*) FILTER (WHERE created_at > now() - interval '30 days')::int AS d30
      FROM members`;
    const [a] = await db`SELECT
      count(DISTINCT member_id) FILTER (WHERE last_seen_at > now() - interval '1 day')::int AS a1,
      count(DISTINCT member_id) FILTER (WHERE last_seen_at > now() - interval '7 days')::int AS a7,
      count(DISTINCT member_id) FILTER (WHERE last_seen_at > now() - interval '30 days')::int AS a30
      FROM sessions`;
    const [l] = await db`SELECT
      count(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE ${JST}) AT TIME ZONE ${JST})::int AS mails_today,
      count(*) FILTER (WHERE used_at >= date_trunc('day', now() AT TIME ZONE ${JST}) AT TIME ZONE ${JST})::int AS logins_today,
      count(*) FILTER (WHERE created_at > now() - interval '7 days')::int AS mails7,
      count(*) FILTER (WHERE used_at > now() - interval '7 days')::int AS logins7
      FROM login_codes`;
    const daily = await db`SELECT to_char(created_at AT TIME ZONE ${JST}, 'YYYY-MM-DD') AS day, count(*)::int AS n
      FROM members WHERE created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1`;
    const recent = await db`SELECT email, created_at, last_login_at FROM members ORDER BY created_at DESC LIMIT 50`;
    // お気に入り：誰が何を登録しているか（新しい順。人気のカード・会員ごとの集計は画面側でまとめる）
    const [fs] = await db`SELECT count(*)::int AS n, count(DISTINCT member_id)::int AS members, coalesce(sum(qty), 0)::int AS qty FROM favorites`;
    const favs = await db`SELECT m.email, f.card_key AS k, f.qty AS q, f.created_at AS t
      FROM favorites f JOIN members m ON m.id = f.member_id ORDER BY f.created_at DESC LIMIT 5000`;
    return json({ me: m.email, now: new Date().toISOString(), members: c, active: a, logins: l, daily, recent, fav: fs, favs });
  }
  return notFound();
}
