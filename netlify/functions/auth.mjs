// /api/auth/* ：ログイン（メールに届くURL・コード）
// 必要な環境変数（Netlify の「Project configuration → Environment variables」で設定）
//   RESEND_API_KEY … メール送信サービス Resend の APIキー
//   MAIL_FROM      … 送信元（例：ローリエ本舗 <no-reply@laurier-shop.com>）。省略時はこの例のとおり
import { getDatabase } from '@netlify/database';
import { handle } from '../lib/auth-core.mjs';

const ORIGIN = 'https://laurier-shop.com';

async function sendMail(to, { subject, text, html }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY が設定されていません');
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: process.env.MAIL_FROM || 'ローリエ本舗 <no-reply@laurier-shop.com>', to: [to], subject, text, html }),
  });
  if (!r.ok) throw new Error('Resend ' + r.status + ' ' + (await r.text()).slice(0, 200));
}

export default async (req, context) => {
  const db = getDatabase();
  const origin = new URL(req.url).origin === ORIGIN ? ORIGIN : new URL(req.url).origin;   // プレビュー用のURLでも動くように
  try {
    return await handle(req, { db: db.sql, sendMail, origin, ip: (context && context.ip) || '' });
  } catch (e) {
    console.error('auth', e);
    return new Response(JSON.stringify({ error: 'エラーが起きました。時間をおいてもう一度お試しください' }), {
      status: 500, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }
};

export const config = { path: '/api/auth/*' };
