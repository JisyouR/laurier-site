// /api/admin/* ：管理画面のデータ
// 環境変数 ADMIN_EMAILS … 管理画面を見られる人のメールアドレス（複数ならカンマ区切り）
import { getDatabase } from '@netlify/database';
import { handleAdmin } from '../lib/admin-core.mjs';

export default async (req) => {
  try {
    return await handleAdmin(req, { db: getDatabase().sql, admins: process.env.ADMIN_EMAILS });
  } catch (e) {
    console.error('admin', e);
    return new Response(JSON.stringify({ error: 'エラーが起きました' }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }
};

export const config = { path: '/api/admin/*' };
