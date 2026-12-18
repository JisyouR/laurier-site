// Supabase の中身（表の名前・列・件数・最初の1行）を表示する。抽選情報を組み込む前の確認用
// 使い方：SUPABASE_URL=https://xxxx.supabase.co SUPABASE_KEY=（anon か service_role のキー） node tools/supabase-schema.mjs
const URL_ = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), KEY = process.env.SUPABASE_KEY || '';
if (!URL_ || !KEY) { console.error('SUPABASE_URL と SUPABASE_KEY を指定してください'); process.exit(1); }
const h = { apikey: KEY, authorization: 'Bearer ' + KEY };
const spec = await fetch(URL_ + '/rest/v1/', { headers: h }).then(r => r.json());
const defs = spec.definitions || {};
for (const [name, d] of Object.entries(defs)) {
  const r = await fetch(`${URL_}/rest/v1/${name}?select=*&limit=1`, { headers: { ...h, prefer: 'count=exact' } });
  const n = (r.headers.get('content-range') || '').split('/')[1] || '?';
  const row = r.ok ? (await r.json())[0] : null;
  console.log(`\n■ ${name}（${n}件）`);
  for (const [c, p] of Object.entries(d.properties || {})) console.log(`  ${c}: ${p.format || p.type}${/Foreign Key/.test(p.description || '') ? '  → ' + (p.description.match(/table='([^']+)'/) || [])[1] : ''}`);
  if (row) console.log('  例：' + JSON.stringify(row).slice(0, 400));
}
