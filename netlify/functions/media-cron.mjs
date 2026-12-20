// 1時間ごとに動く：予約した記事の公開時刻が来ていたら、サイトを作り直す（来ていなければ何もしない）
import { getDatabase } from '@netlify/database';
import { mediaCron } from '../lib/media-core.mjs';
export default async () => {
  try { console.log('media-cron', JSON.stringify(await mediaCron(getDatabase().sql, process.env.MEDIA_BUILD_HOOK))); }
  catch (e) { console.error('media-cron', e); }
  return new Response('ok');
};
export const config = { schedule: '@hourly' };
