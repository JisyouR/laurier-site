// ログイン機能の中身（メールに届くURL・6桁コードでログイン。パスワードは持たない）
// db：sql タグ付きテンプレート（@netlify/database の db.sql）、sendMail：メール送信、origin：サイトのURL
import crypto from 'node:crypto';

export const COOKIE = 'ls_sess';
const SESSION_DAYS = 90;        // 一度ログインしたら、その端末では90日間ログインしたまま
const LINK_MINUTES = 15;        // ログインURL・コードの有効期限
const MAX_TRIES = 5;            // コードの入力ミスは5回まで（超えたらそのコードは無効）
const PER_EMAIL = 3;            // 同じメールアドレスへの送信は10分に3回まで
const PER_IP = 10;              // 同じ接続元からの送信は1時間に10回まで

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const rand = n => crypto.randomBytes(n).toString('base64url');
const code6 = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const normEmail = e => String(e || '').trim().toLowerCase();
const okEmail = e => e.length <= 254 && /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z0-9-]{2,}$/i.test(e);

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
const cookieOf = (req, name) => {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : '';
};
const setCookie = (val, maxAge) => `${COOKIE}=${val}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
// 画面の表示切り替え用の目印（中身はただの 1。ログインの証明には使わない）
const markCookie = on => `ls_in=${on ? 1 : ''}; Path=/; Secure; SameSite=Lax; Max-Age=${on ? SESSION_DAYS * 86400 : 0}`;
const withCookies = (res, on, tok) => { res.headers.append('set-cookie', setCookie(on ? tok : '', on ? SESSION_DAYS * 86400 : 0)); res.headers.append('set-cookie', markCookie(on)); return res; };

export function mailBody(origin, token, code) {
  const url = `${origin}/login/verify/#t=${token}`;
  const text = `ローリエ本舗のログイン用メールです。

下のURLを開くとログインできます（${LINK_MINUTES}分間有効・1回のみ）。
${url}

ログイン画面でコードを入れる場合はこちら：
${code}

このメールに心当たりがない場合は、何もせずに削除してください。ログインはされません。

ローリエ本舗（株式会社woorth）
${origin}/`;
  const html = `<div style="font-family:'Hiragino Sans','Noto Sans JP',sans-serif;max-width:480px;margin:0 auto;padding:24px 16px;color:#1f1d2e">
<p style="font-size:18px;font-weight:bold;margin:0 0 16px">ローリエ本舗 ログイン</p>
<p style="font-size:14px;line-height:1.8;margin:0 0 20px">下のボタンを押すとログインできます。<br>（${LINK_MINUTES}分間有効・1回のみ使えます）</p>
<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#2f63b8;color:#fff;text-decoration:none;font-weight:bold;font-size:15px;padding:14px 28px;border-radius:10px">ログインする</a></p>
<p style="font-size:13px;color:#5b5675;margin:0 0 6px">ログイン画面でコードを入れる場合：</p>
<p style="font-size:28px;font-weight:bold;letter-spacing:.3em;margin:0 0 24px">${code}</p>
<p style="font-size:12px;color:#7a7494;line-height:1.7;margin:0">このメールに心当たりがない場合は、何もせずに削除してください。ログインはされません。<br>ローリエ本舗（株式会社woorth）</p></div>`;
  return { subject: `【ローリエ本舗】ログイン用URL（コード ${code}）`, text, html };
}

async function newSession(db, memberId) {
  const tok = rand(32);
  await db`INSERT INTO sessions (member_id, token_hash, expires_at) VALUES (${memberId}, ${sha(tok)}, now() + make_interval(days => ${SESSION_DAYS}))`;
  await db`UPDATE members SET last_login_at = now() WHERE id = ${memberId}`;
  return withCookies(json({ ok: true }), true, tok);
}
export async function memberOf(db, req) {
  const tok = cookieOf(req, COOKIE);
  if (!tok) return null;
  const [m] = await db`SELECT m.id, m.email, m.created_at, s.id AS sid FROM sessions s JOIN members m ON m.id = s.member_id
    WHERE s.token_hash = ${sha(tok)} AND s.expires_at > now()`;
  if (m) await db`UPDATE sessions SET last_seen_at = now() WHERE id = ${m.sid}`;
  return m || null;
}

// ルート：POST /api/auth/request, POST /api/auth/verify, GET /api/auth/me, POST /api/auth/logout, POST /api/auth/delete
export async function handle(req, { db, sendMail, origin, ip = '' }) {
  const route = new URL(req.url).pathname.replace(/^\/api\/auth\/?/, '').replace(/\/$/, '');
  if (req.method === 'POST') {
    // よそのサイトからの送信は受け付けない
    const from = req.headers.get('origin');
    if (from && from !== origin) return json({ error: 'forbidden' }, 403);
    if (!/application\/json/.test(req.headers.get('content-type') || '')) return json({ error: 'bad request' }, 400);
  }
  const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

  if (route === 'request' && req.method === 'POST') {
    const email = normEmail(body.email);
    if (!okEmail(email)) return json({ error: 'メールアドレスの形を確認してください' }, 400);
    const [{ n: byEmail }] = await db`SELECT count(*)::int AS n FROM login_codes WHERE email = ${email} AND created_at > now() - interval '10 minutes'`;
    const [{ n: byIp }] = ip ? await db`SELECT count(*)::int AS n FROM login_codes WHERE ip = ${ip} AND created_at > now() - interval '1 hour'` : [{ n: 0 }];
    if (byEmail >= PER_EMAIL || byIp >= PER_IP) return json({ error: '送信回数が多すぎます。しばらく待ってからもう一度お試しください' }, 429);
    const token = rand(32), code = code6();
    await db`INSERT INTO login_codes (email, token_hash, code_hash, ip, expires_at)
      VALUES (${email}, ${sha(token)}, ${sha(email + ':' + code)}, ${ip || null}, now() + make_interval(mins => ${LINK_MINUTES}))`;
    try { await sendMail(email, mailBody(origin, token, code)); }
    catch (e) { console.error('mail', e && e.message); return json({ error: 'メールを送れませんでした。時間をおいてもう一度お試しください' }, 502); }
    return json({ ok: true });
  }

  if (route === 'verify' && req.method === 'POST') {
    let row;
    if (body.token) {
      [row] = await db`UPDATE login_codes SET used_at = now() WHERE token_hash = ${sha(body.token)} AND used_at IS NULL AND expires_at > now() RETURNING email`;
    } else if (body.email && body.code) {
      const email = normEmail(body.email), code = String(body.code).replace(/\D/g, '');
      const [last] = await db`SELECT id, code_hash, tries FROM login_codes WHERE email = ${email} AND used_at IS NULL AND expires_at > now() ORDER BY created_at DESC LIMIT 1`;
      if (last && last.tries < MAX_TRIES) {
        if (last.code_hash === sha(email + ':' + code)) [row] = await db`UPDATE login_codes SET used_at = now() WHERE id = ${last.id} AND used_at IS NULL RETURNING email`;
        else await db`UPDATE login_codes SET tries = tries + 1 WHERE id = ${last.id}`;
      }
    }
    if (!row) return json({ error: 'URLまたはコードが正しくないか、期限が切れています。もう一度メールを送ってください' }, 400);
    const [m] = await db`INSERT INTO members (email) VALUES (${row.email}) ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING id`;
    return newSession(db, m.id);
  }

  if (route === 'me' && req.method === 'GET') {
    const m = await memberOf(db, req);
    return m ? json({ email: m.email, since: m.created_at }) : withCookies(json({ error: 'not logged in' }, 401), false);
  }

  if (route === 'logout' && req.method === 'POST') {
    const tok = cookieOf(req, COOKIE);
    if (tok) await db`DELETE FROM sessions WHERE token_hash = ${sha(tok)}`;
    return withCookies(json({ ok: true }), false);
  }

  if (route === 'delete' && req.method === 'POST') {   // 退会：会員とログイン中の端末をすべて消す
    const m = await memberOf(db, req);
    if (!m) return json({ error: 'not logged in' }, 401);
    await db`DELETE FROM login_codes WHERE email = ${m.email}`;
    await db`DELETE FROM members WHERE id = ${m.id}`;
    return withCookies(json({ ok: true }), false);
  }

  return json({ error: 'not found' }, 404);
}
