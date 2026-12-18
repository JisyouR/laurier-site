// 管理画面のページとデータを、Basic認証つきで返す
// ・Basic認証（環境変数 ADMIN_BASIC_USER / ADMIN_BASIC_PASS）が通らないと、ページもデータも出さない
// ・データ（/<管理画面>/api/stats）は、さらに ADMIN_EMAILS のメールでログインしている人にだけ出す
import crypto from 'node:crypto';
import { handleAdmin } from './admin-core.mjs';

const same = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
const notFound = () => new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

export async function handleAdminPage(req, { db, admins, user, pass, html, base }) {
  if (!user || !pass) return notFound();          // 設定がないときは管理画面ごと「ない」ことにする
  const m = (req.headers.get('authorization') || '').match(/^Basic\s+(.+)$/i);
  let ok = false;
  if (m) {
    const dec = Buffer.from(m[1], 'base64').toString('utf8'), i = dec.indexOf(':');
    ok = i > 0 && same(dec.slice(0, i), user) & same(dec.slice(i + 1), pass);
  }
  if (!ok) return new Response('認証が必要です', { status: 401, headers: {
    'www-authenticate': 'Basic realm="laurier-admin", charset="UTF-8"', 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  const p = new URL(req.url).pathname;
  if (p === base + 'api/stats') {
    const r = new Request(new URL('/api/admin/stats', req.url), { headers: req.headers });
    return handleAdmin(r, { db, admins });
  }
  if (p === base || p === base.slice(0, -1)) {
    return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY' } });
  }
  return notFound();
}
