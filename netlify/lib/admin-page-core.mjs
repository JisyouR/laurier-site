// 管理画面のページとデータを、パスワードつきで返す
// ・IDとパスワード（環境変数 ADMIN_BASIC_USER / ADMIN_BASIC_PASS）を、管理画面の入力欄で確認する
//   （ブラウザの Basic認証の入力画面は出ないことがあるため、自前の入力画面にした。Basic認証のヘッダーでも通る）
// ・通ったら、この管理画面の中だけで使う Cookie（12時間有効）を付ける
// ・データ（/<管理画面>/api/stats）は、さらに ADMIN_EMAILS のメールでログインしている人にだけ出す
import crypto from 'node:crypto';
import { handleAdmin } from './admin-core.mjs';

const COOKIE = 'ls_adm';
const HOURS = 12;
const same = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
const sign = (user, pass, exp) => crypto.createHmac('sha256', 'laurier-admin:' + user + ':' + pass).update(String(exp)).digest('base64url');
const cookieOf = req => { const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)')); return m ? m[1] : ''; };
const headers = extra => ({ 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', ...extra });
const notFound = () => new Response('Not Found', { status: 404, headers: headers({ 'content-type': 'text/plain; charset=utf-8' }) });
const sleep = ms => new Promise(r => setTimeout(r, ms));

function okCookie(req, user, pass) {
  const [exp, sig] = cookieOf(req).split('.');
  return !!exp && !!sig && Number(exp) > Date.now() && same(sig, sign(user, pass, exp));
}
function okBasic(req, user, pass) {
  const m = (req.headers.get('authorization') || '').match(/^Basic\s+(.+)$/i);
  if (!m) return false;
  const dec = Buffer.from(m[1], 'base64').toString('utf8'), i = dec.indexOf(':');
  return i > 0 && (same(dec.slice(0, i), user) & same(dec.slice(i + 1), pass)) === 1;
}

const LOGIN_HTML = base => `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><title>管理</title>
<style>body{margin:0;background:#f4f6fb;font-family:"Hiragino Sans","Noto Sans JP",system-ui,sans-serif;color:#1f1d2e}
form{max-width:340px;margin:12vh auto 0;background:#fff;border-radius:16px;padding:24px 20px;box-shadow:0 2px 10px rgba(31,29,46,.08);display:flex;flex-direction:column;gap:10px}
h1{font-size:18px;margin:0 0 6px}label{font-size:13px;font-weight:700}
input{height:46px;border:2px solid #d6dff0;border-radius:10px;padding:0 12px;font-size:16px;font-family:inherit}input:focus{outline:none;border-color:#2f63b8}
button{height:48px;border:0;border-radius:10px;background:#2f63b8;color:#fff;font-size:15px;font-weight:800;font-family:inherit;cursor:pointer;margin-top:6px}
button[disabled]{opacity:.5}#m{color:#b42318;font-size:13px;font-weight:700;min-height:1em}</style></head><body>
<form id="f"><h1>管理画面</h1><label for="u">ID</label><input id="u" autocomplete="username" required>
<label for="p">パスワード</label><input id="p" type="password" autocomplete="current-password" required>
<button id="b">開く</button><div id="m"></div></form>
<script>document.getElementById('f').addEventListener('submit',function(e){e.preventDefault();var b=document.getElementById('b'),m=document.getElementById('m');b.disabled=true;m.textContent='';
fetch(${JSON.stringify(base + 'login')},{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({user:document.getElementById('u').value,pass:document.getElementById('p').value})})
.then(function(r){if(r.ok)location.reload();else{b.disabled=false;m.textContent='IDかパスワードが違います'}}).catch(function(){b.disabled=false;m.textContent='通信できませんでした'})});
document.getElementById('u').focus();</script></body></html>`;

export async function handleAdminPage(req, { db, admins, user, pass, html, base, hook }) {
  if (!user || !pass) return notFound();          // 設定がないときは管理画面ごと「ない」ことにする
  const p = new URL(req.url).pathname;

  if (p === base + 'login' && req.method === 'POST') {
    const from = req.headers.get('origin');
    if (from && from !== new URL(req.url).origin) return notFound();
    const b = await req.json().catch(() => ({}));
    if (!(same(b.user || '', user) & same(b.pass || '', pass))) { await sleep(1200); return new Response('NG', { status: 401, headers: headers() }); }
    const exp = Date.now() + HOURS * 3600e3;
    return new Response('OK', { headers: headers({ 'set-cookie': `${COOKIE}=${exp}.${sign(user, pass, exp)}; Path=${base}; HttpOnly; Secure; SameSite=Strict; Max-Age=${HOURS * 3600}` }) });
  }

  const ok = okCookie(req, user, pass) || okBasic(req, user, pass);
  if (p === base + 'api/stats') {
    if (!ok) return new Response('{"error":"auth"}', { status: 401, headers: headers({ 'content-type': 'application/json' }) });
    return handleAdmin(new Request(new URL('/api/admin/stats', req.url), { headers: req.headers }), { db, admins });
  }
  // 記事（メディア）の読み書き。管理画面のパスワードを通ったうえで、さらに管理者のメールでログインしている人だけ
  if (p === base + 'api/articles' || p === base + 'api/articles/delete') {
    if (!ok) return new Response('{"error":"auth"}', { status: 401, headers: headers({ 'content-type': 'application/json' }) });
    const to = new URL('/api/admin/' + p.slice((base + 'api/').length) + new URL(req.url).search, req.url);
    const init = { method: req.method, headers: req.headers };
    if (req.method === 'POST') init.body = await req.text();
    return handleAdmin(new Request(to, init), { db, admins, hook });
  }
  if (p === base || p === base.slice(0, -1)) {
    return new Response(ok ? html : LOGIN_HTML(base), { headers: headers({ 'content-type': 'text/html; charset=utf-8' }) });
  }
  return notFound();
}
