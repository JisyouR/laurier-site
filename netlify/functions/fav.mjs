// /api/fav/* ：お気に入り（一覧・登録/解除・所持数）
import { getDatabase } from '@netlify/database';
import { handleFav } from '../lib/fav-core.mjs';

export default async (req) => {
  try {
    return await handleFav(req, { db: getDatabase().sql, origin: new URL(req.url).origin });
  } catch (e) {
    console.error('fav', e);
    return new Response(JSON.stringify({ error: 'エラーが起きました。時間をおいてもう一度お試しください' }), {
      status: 500, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  }
};

export const config = { path: ['/api/fav', '/api/fav/*'] };
