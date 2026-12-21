// 公開中の記事の一覧（サイトを作るときに build.mjs が読む）。下書き・予約は出さない
import { getDatabase } from '@netlify/database';
import { publicArticles } from '../lib/media-core.mjs';
export default async () => {
  try { return await publicArticles(getDatabase().sql); }
  catch (e) { console.error('media', e); return new Response('{"articles":[],"error":true}', { status: 500, headers: { 'content-type': 'application/json' } }); }
};
export const config = { path: '/api/media' };
