// =====================================================================
//  ローリエ本舗 サイト生成スクリプト（Netlify のビルドで毎回実行）
//
//  src/ のページをもとに、GAS（スプレッドシート）の最新データを使って
//  検索エンジン向けのページを public/ に作ります。
//
//   ・各買取表TOP …… タイトル一覧・高額買取カードを最初からHTMLに書き込む
//   ・作品ページ  …… /xxx/t/ID/  カード名・型番・買取価格をHTMLに書き込む
//   ・カードページ …… /xxx/c/ID/  1枚ごとの買取価格・推移グラフ・関連カード
//   ・価格変動ページ …… /xxx/changes/
//   ・相場まとめ記事 …… /souba/ua/日付/ ・ /souba/pokeca/日付/
//   ・sitemap.xml   …… 上のページをすべて載せて作り直す
//
//  使い方：  node build.mjs
//  テスト：  FIXTURE_DIR=tools/fixture node build.mjs   （GASの代わりに保存したJSONを使う）
//  GASからデータが取れなかったときはエラーで止まる（＝Netlify は前回の公開内容をそのまま残す）
// =====================================================================
import fs from 'node:fs';
import path from 'node:path';

const SRC = 'src';
const OUT = 'public';
const ORIGIN = 'https://laurier-shop.com';
const FIXTURE_DIR = process.env.FIXTURE_DIR || '';
const NOW = new Date();
const TODAY = new Date(NOW.getTime() + 9 * 3600e3).toISOString().slice(0, 10); // 日本時間の今日

// ---------- 小道具 ----------
const read = p => fs.readFileSync(p, 'utf8');
function write(p, s) { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const yen = n => '¥' + Math.round(n).toLocaleString('ja-JP');
const fmtPrice = p => (p === '' || p == null) ? '' : typeof p === 'number' ? yen(p) : String(p);
const jdate = d => d.replace(/-/g, '/');
const md = d => Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10));
const mdj = d => Number(d.slice(5, 7)) + '月' + Number(d.slice(8, 10)) + '日';
const OFFICIAL = 'https://www.unionarena-tcg.com/jp/images/cardlist/card/';
function fullUrl(u) {
  u = String(u || '');
  if (u[0] === '~') return OFFICIAL + u.slice(1);
  if (u[0] === '@') return 'https://lh3.googleusercontent.com/d/' + u.slice(1);
  return u;
}
function small(u, w) {
  u = fullUrl(u);
  if (!/^https?:\/\//.test(u)) return u;
  if (/^https:\/\/lh3\.googleusercontent\.com\/d\/[^=?#\/]+$/.test(u)) return u + '=w' + w + '-rw';
  return 'https://wsrv.nl/?url=' + encodeURIComponent(u.replace(/^https?:\/\//, '')) + '&w=' + w + '&output=webp&q=80';
}
// 置き換え（見つからなければ止める：テンプレートが変わったことに気づけるように）
function sub1(s, re, rep, label) {
  let n = 0;
  const out = s.replace(re, (...m) => { n++; return typeof rep === 'function' ? rep(...m) : rep; });
  if (n !== 1) throw new Error(`テンプレートの置き換えに失敗（${label}）：${n}件`);
  return out;
}
function setHead(s, { title, desc, url, image, type }) {
  s = sub1(s, /<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`, 'title');
  s = sub1(s, /<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(desc)}">`, 'description');
  s = sub1(s, /<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${ORIGIN}${url}">`, 'canonical');
  s = sub1(s, /<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${ORIGIN}${url}">`, 'og:url');
  s = sub1(s, /<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(title)}">`, 'og:title');
  s = sub1(s, /<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(desc)}">`, 'og:description');
  if (type) s = sub1(s, /<meta property="og:type" content="[^"]*">/, `<meta property="og:type" content="${type}">`, 'og:type');
  if (image) {
    s = s.replace(/<meta property="og:image" content="[^"]*">/, `<meta property="og:image" content="${esc(image)}">`)
      .replace(/<meta name="twitter:image" content="[^"]*">/, `<meta name="twitter:image" content="${esc(image)}">`);
  }
  return s;
}
const setLd = (s, id, obj) => sub1(s, new RegExp(`<script type="application/ld\\+json" id="${id}">[\\s\\S]*?</script>`),
  `<script type="application/ld+json" id="${id}">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`, 'ld ' + id);
const crumbsLd = items => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, url], i) => ({ '@type': 'ListItem', position: i + 1, name, item: ORIGIN + url })) });
const crumbsHtml = items => items.map(([name, url], i) => i < items.length - 1
  ? `<li><a href="${esc(url)}">${i === 0 ? HOME_ICON : ''}${esc(name)}</a></li>` : `<li><span aria-current="page">${esc(name)}</span></li>`).join('');
const HOME_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2 12h3v8h5v-5h4v5h5v-8h3z"/></svg>';
// h1 ⇔ div の入れ替え（data-h1 の見出し。表示されている画面の見出しだけ h1 にする）
const h1ToDiv = (s, open, label) => sub1(s, new RegExp(open.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([\\s\\S]*?)</h1>'),
  (m, inner) => '<div' + open.slice(3) + inner + '</div>', label);
const divToH1 = (s, open, text, label) => sub1(s, new RegExp(open.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s\\S]*?</div>'),
  '<h1' + open.slice(4) + esc(text) + '</h1>', label);

// カード個別ページのID（src の買取表の cardSlug() と同じ計算）
function keyOf(c) {
  return c.id != null ? 'ID:' + c.id : [c.model, c.rarity, c.name].map(v => String(v ?? '').trim()).join('|') + (c.dk ? '|' + c.dk : '');
}
function cardSlug(c) {
  if (c.id != null) return String(c.id);
  const k = [c.model, c.rarity, c.name].map(v => String(v ?? '').trim()).join('|') + (c.dk ? '|' + c.dk : '');
  let h = 0x811c9dc5;
  for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return 'k' + h.toString(36);
}

// ---------- データ取得 ----------
const API_URL = (read(path.join(SRC, 'akiba2/ua/index.html')).match(/window\.API_URL = '([^']+)'/) || [])[1];
async function getJSON(query) {
  if (FIXTURE_DIR) {
    const f = path.join(FIXTURE_DIR, query.replace(/[^0-9A-Za-z_-]+/g, '_') + '.json');
    if (!fs.existsSync(f)) throw new Error('テストデータがありません: ' + f);
    return JSON.parse(read(f));
  }
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(API_URL + '?' + query, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (j && j.error) throw new Error('GAS: ' + j.error);
      return j;
    } catch (e) { last = e; console.warn(`  取得失敗（${query}）${i + 1}回目：${e.message}`); await new Promise(r => setTimeout(r, 5000 * (i + 1))); }
  }
  throw new Error(`GASからデータを取得できませんでした（${query}）：${last && last.message}`);
}
function normalize(raw) {
  const titles = (raw.titles || []).map(t => ({ name: t[0], img: fullUrl(t[1]), id: t[2] != null && t[2] !== '' ? String(t[2]) : '' }));
  const seen = {};
  titles.forEach(t => { if (t.id) seen[t.id] = (seen[t.id] || 0) + 1; });
  titles.forEach(t => { t.slug = t.id && seen[t.id] === 1 ? t.id : t.name; t.urlSafe = /^[0-9A-Za-z_-]+$/.test(t.slug); });
  const cards = {};
  Object.keys(raw.cards || {}).forEach(cat => {
    cards[cat] = raw.cards[cat].map(c => ({ name: c[0], rarity: c[1], model: c[2], price: c[3], imageUrl: fullUrl(c[4]), cat,
      dk: typeof c[5] === 'number' ? '' : (c[5] || ''), id: typeof c[5] === 'number' ? c[5] : null }));
  });
  return { updated: raw.updated ? new Date(raw.updated) : null, titles, cards };
}

// 前回公開した「今まで載ったカードの一覧」を読み込む。
// 初めて（404）なら空から。読み込みに失敗したときは止める（掲載外カードのページが消えないように）
async function loadArchive() {
  const empty = { v: 1, shops: {} };
  if (FIXTURE_DIR) {
    const f = path.join(FIXTURE_DIR, 'card-archive.json');
    return fs.existsSync(f) ? JSON.parse(read(f)) : empty;
  }
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(ORIGIN + '/data/card-archive.json', { signal: AbortSignal.timeout(60000), headers: { 'cache-control': 'no-cache' } });
      if (r.status === 404) { console.log('  カード一覧（アーカイブ）はまだありません。今回から作ります'); return empty; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      if (!j || !j.shops) throw new Error('形式が違います');
      return j;
    } catch (e) { last = e; await new Promise(r => setTimeout(r, 4000 * (i + 1))); }
  }
  throw new Error('前回のカード一覧（アーカイブ）を読み込めませんでした：' + (last && last.message));
}

// 検索に出すレアリティ（★付き・OBC・UR・PR・SP・AP・SR・Pc〜）。R・U・C・空欄などは検索に出さない（noindex）
function indexRarity(r) {
  r = String(r || '').trim();
  if (!r) return false;
  if (/[★☆]/.test(r) || /^Pc/i.test(r)) return true;
  return ['OBC', 'UR', 'PR', 'SP', 'AP', 'SR'].includes(r.toUpperCase());
}

// ---------- 店舗（買取表）の設定は src のページから読み取る ----------
const SHOP_DIRS = ['honten/', 'honten/ua/', 'akiba2/ua/', 'akiba2/pokeca/'];
function shopConfig(dir) {
  const tpl = read(path.join(SRC, dir, 'index.html'));
  const c = name => (tpl.match(new RegExp(`const ${name} = '([^']*)'`)) || [])[1];
  const api = (tpl.match(/window\.__data = fetch\(window\.API_URL \+ '\?(api=[^']+)'/) || [])[1];
  const hist = (tpl.match(/fetch\(window\.API_URL \+ '\?(api=history[^']*)'/) || [])[1];
  const cfg = { dir, base: c('BASE'), shop: c('SHOP'), page: c('PAGE_NAME'), genre: c('GENRE') ?? '', api, hist, tpl,
    game: dir.includes('ua') ? 'ユニアリ（ユニオンアリーナ）' : 'ポケカ', short: dir.includes('ua') ? 'ユニアリ' : (dir === 'honten/' ? '' : 'ポケカ'),
    store: dir.startsWith('honten') ? '本店' : '2号店',
    topTitle: tpl.match(/<title>([\s\S]*?)<\/title>/)[1],
    topDesc: tpl.match(/<meta name="description" content="([^"]*)">/)[1],
    topH1: tpl.match(/<h1 class="sr" id="topH1" data-h1>([\s\S]*?)<\/h1>/)[1] };
  for (const k of ['base', 'shop', 'page', 'api', 'hist']) if (!cfg[k]) throw new Error(`${dir}: 設定（${k}）を読み取れません`);
  return cfg;
}

// =====================================================================
async function main() {
  console.log('ローリエ本舗 サイト生成', TODAY, FIXTURE_DIR ? '（テストデータ）' : '');
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.cpSync(SRC, OUT, { recursive: true });

  const shops = SHOP_DIRS.map(shopConfig);
  // データをまとめて取得（失敗したらここで止まる）
  await Promise.all(shops.map(async s => {
    s.data = normalize(await getJSON(s.api));
    s.histData = await getJSON(s.hist).catch(e => { console.warn('  推移データなし：', s.dir, e.message); return null; });
  }));
  const soubaList = await getJSON('api=souba').catch(e => { console.warn('  相場まとめ一覧なし：', e.message); return null; });
  // ユニアリの全カード（master）。取れなければ、マスターだけのカードのページは今回は作らない
  const masterData = await getJSON('api=master').catch(e => { console.warn('  master なし：', e.message); return null; });

  const sitemap = [];   // [path, lastmod, changefreq, priority]
  sitemap.push(['/', TODAY, 'daily', '1.0']);

  // カードの検索用（他店舗・相場記事からカードページへリンクするため）
  for (const s of shops) {
    s.byKey = new Map(); s.byMRN = new Map(); s.list = [];
    for (const t of s.data.titles) for (const c of (s.data.cards[t.name] || [])) {
      c.slug = cardSlug(c); c.title = t;
      if (s.byKey.has(c.slug)) continue;            // 同じカードが2つのタイトルにあるときは最初の方
      s.byKey.set(c.slug, c); s.list.push(c);
      s.byMRN.set([c.model, c.rarity, c.name].map(v => String(v ?? '').trim()).join('|'), c);
    }
  }

  // 今まで一度でも買取表に載ったカード（買取表から外れてもページを残すため）
  const archive = await loadArchive();
  for (const s of shops) {
    const upd = s.data.updated && !isNaN(s.data.updated) ? new Date(s.data.updated.getTime() + 9 * 3600e3).toISOString().slice(0, 10) : TODAY;
    const a = archive.shops[s.dir] || (archive.shops[s.dir] = {});
    for (const c of s.list) {
      const prev = a[c.slug];
      a[c.slug] = { n: c.name, r: c.rarity, m: c.model, img: c.imageUrl || (prev && prev.img) || '', id: c.id, dk: c.dk, t: c.title.name,
        p: c.price, last: upd, first: (prev && prev.first) || upd };
    }
    s.retired = Object.keys(a).filter(slug => !s.byKey.has(slug)).map(slug => {
      const e = a[slug];
      const t = s.data.titles.find(x => x.name === e.t) || { name: e.t || s.page, urlSafe: false };
      return { slug, name: e.n, rarity: e.r, model: e.m, imageUrl: e.img, id: e.id ?? null, dk: e.dk || '', price: e.p, title: t,
        retired: true, lastDate: e.last };
    });
  }
  if (masterData && masterData.cards) {
    const s = shops.find(x => x.dir === 'akiba2/ua/');
    const have = new Set(s.list.map(c => c.slug).concat(s.retired.map(c => c.slug)));
    s.catalog = [];
    for (const m of masterData.cards) {
      const [id, name, rarity, model, cat, img] = m;
      const c = { id: typeof id === 'number' ? id : null, name, rarity, model, imageUrl: fullUrl(img), dk: '' };
      if (c.id == null) continue;
      c.slug = cardSlug(c);
      if (have.has(c.slug)) continue;
      have.add(c.slug);
      c.title = s.data.titles.find(x => x.name === cat) || { name: cat || s.page, urlSafe: false };
      c.retired = true; c.catalog = true; c.noindex = !indexRarity(rarity);
      s.catalog.push(c);
    }
  }
  archive.updated = NOW.toISOString();
  write(path.join(OUT, 'data/card-archive.json'), JSON.stringify(archive));

  let nCards = 0, nTitles = 0, nRetired = 0;
  for (const s of shops) {
    const r = buildShop(s, shops, sitemap);
    nCards += r.cards; nTitles += r.titles; nRetired += r.retired;
  }
  const nArts = await buildSouba(shops, soubaList, sitemap);
  buildHome(shops, soubaList);
  build404(shops[2]);

  // sitemap.xml
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    sitemap.map(([p, lm, cf, pr]) => `  <url><loc>${esc(ORIGIN + p)}</loc><lastmod>${lm}</lastmod><changefreq>${cf}</changefreq><priority>${pr}</priority></url>`).join('\n') +
    '\n</urlset>\n';
  write(path.join(OUT, 'sitemap.xml'), xml);
  console.log(`完了：作品ページ ${nTitles}／カードページ ${nCards}（うち掲載外 ${nRetired}）／相場記事 ${nArts}／サイトマップ ${sitemap.length}件`);
}

// ---------- 1店舗分（買取表TOP・作品・価格変動・カード） ----------
function buildShop(s, shops, sitemap) {
  const { base, shop, page, genre, data } = s;
  const all = s.list;
  const priced = all.filter(c => typeof c.price === 'number' && c.price > 0).sort((a, b) => b.price - a.price);
  const top = priced[0];
  const updated = data.updated && !isNaN(data.updated) ? new Date(data.updated.getTime() + 9 * 3600e3).toISOString().slice(0, 10) : TODAY;
  const titlesWithCards = data.titles.filter(t => (data.cards[t.name] || []).length);

  // 共通：TOPの説明文に件数と最高買取を入れる（JS が戻すときも同じ文になるように DEFAULT_DESC も書き換える）
  const topDesc = s.topDesc.replace(/。?$/, '。') + (all.length ? `掲載${all.length.toLocaleString('ja-JP')}種${top ? `・最高買取${yen(top.price)}（${top.name}）` : ''}。` : '');
  let tpl = sub1(s.tpl, /const DEFAULT_DESC = "[^"]*";/, `const DEFAULT_DESC = ${JSON.stringify(topDesc)};`, 'DEFAULT_DESC');
  // 隠れている画面のサイトマップ（タイトル一覧）は全ページ共通で最初から入れておく
  tpl = sub1(tpl, /<details id="sitemapTitles" hidden>/, '<details id="sitemapTitles">', 'sitemapTitles');
  tpl = sub1(tpl, /<span class="n" id="sitemapCount"><\/span>/, `<span class="n" id="sitemapCount">（${titlesWithCards.length}）</span>`, 'sitemapCount');
  tpl = sub1(tpl, /<div class="tl" id="sitemapList"><\/div>/, `<div class="tl" id="sitemapList">${titlesWithCards.map(t =>
    `<a href="${esc(titleUrl(s, t))}">${esc(t.name)}</a>`).join('')}</div>`, 'sitemapList');
  tpl = sub1(tpl, /<p class="updated" id="updated"><\/p>/, `<p class="updated" id="updated">価格更新：${jdate(updated)}</p>`, 'updated');

  // ---- 買取表TOP ----
  let topHtml = setHead(tpl, { title: s.topTitle, desc: topDesc, url: base });
  topHtml = sub1(topHtml, /<div class="grid" id="titles"><\/div>/, `<div class="grid" id="titles">${data.titles.map((t, i) =>
    `<a class="card" href="${esc(titleUrl(s, t))}"><div class="thumb">${t.img ? `<img src="${esc(small(t.img, 480))}" alt="${esc(t.name)}"${i < 6 ? '' : ' loading="lazy"'} decoding="async">` : ''}</div><div class="name"><span class="t">${esc(t.name)}</span></div></a>`).join('')}</div>` +
    hotSection(s, priced.slice(0, 20), `高額買取カード TOP${Math.min(20, priced.length)}`, base + 'changes/', '値上がり・値下がりを見る ›'), 'titles grid');
  write(path.join(OUT, s.dir, 'index.html'), topHtml);
  sitemap.push([base, TODAY, 'daily', '0.9']);

  // ---- 価格変動 ----
  {
    const t = `価格変動（値上がり・値下がり）｜${page}｜${shop}`;
    const d = `${shop}の${page}で、最近買取価格が上がったカード・下がったカードの一覧です。`;
    let h = setHead(tpl, { title: t, desc: d, url: base + 'changes/' });
    h = h1ToDiv(h, '<h1 class="sr" id="topH1" data-h1>', 'changes topH1');
    h = divToH1(h, '<div data-h1>', '価格変動', 'changes h1');
    h = sub1(h, /<div id="topView">/, '<div id="topView" hidden>', 'changes topView');
    h = sub1(h, /<div id="changesView" hidden>/, '<div id="changesView">', 'changes view');
    h = setLd(h, 'ldCrumbs', crumbsLd([['TOP', '/'], [page, base], ['価格変動', base + 'changes/']]));
    write(path.join(OUT, s.dir, 'changes/index.html'), h);
    sitemap.push([base + 'changes/', TODAY, 'daily', '0.6']);
  }

  // ---- 作品ページ ----
  let titles = 0;
  for (const t of data.titles) {
    const list = data.cards[t.name] || [];
    if (!t.urlSafe || !list.length) continue;       // 英数字IDが無いタイトルは従来どおり（_redirects で表示）
    const url = titleUrl(s, t);
    const tp = list.filter(c => typeof c.price === 'number' && c.price > 0).sort((a, b) => b.price - a.price)[0];
    const title = `${t.name} ${s.short ? s.short : ''}買取表${genre && genre !== s.short ? '｜' + genre : ''}｜${shop}`;
    const desc = `${t.name}${genre ? '（' + genre + '）' : ''}の最新買取価格を掲載中（${list.length}種）。` +
      (tp ? `最高買取は${tp.name}${tp.rarity ? '（' + tp.rarity + '）' : ''}の${fmtPrice(tp.price)}。` : '') +
      `秋葉原のトレカ専門店 ${shop}。カード名・型番で検索、価格順の並べ替えもできます。`;
    const intro = `${shop}では、${genre ? genre + '「' + t.name + '」' : '「' + t.name + '」'}のカードを買取しています。` +
      `このページでは${list.length}種のカードの最新買取価格を掲載中です。買取価格は相場・在庫状況・カードの状態により変わる場合があります。`;
    let h = setHead(tpl, { title, desc, url, image: t.img || undefined });
    h = h1ToDiv(h, '<h1 class="sr" id="topH1" data-h1>', 'title topH1');
    h = divToH1(h, '<div class="detail-title" id="detailTitle" data-h1>', t.name + ' 買取表', 'title h1');
    h = sub1(h, /<div id="topView">/, '<div id="topView" hidden>', 'title topView');
    h = sub1(h, /<div id="detailView" hidden>/, '<div id="detailView">', 'title detailView');
    h = sub1(h, /<p class="intro" id="detailIntro" hidden><\/p>/, `<p class="intro" id="detailIntro">${esc(intro)}</p>`, 'intro');
    h = sub1(h, /<div class="detail-hero" id="detailHero"><\/div>/, `<div class="detail-hero" id="detailHero">${t.img ? `<img src="${esc(small(t.img, 480))}" alt="${esc(t.name)}">` : ''}</div>`, 'hero');
    h = sub1(h, /<span id="count"><\/span>/, `<span id="count">全${list.length}件</span>`, 'count');
    h = sub1(h, /<div class="cards" id="cards"><\/div>/, `<div class="cards" id="cards">${list.map((c, i) => cardHtml(s, c, i)).join('')}</div>`, 'cards');
    h = setLd(h, 'ldCrumbs', crumbsLd([['TOP', '/'], [page, base], [t.name + ' 買取表', url]]));
    write(path.join(OUT, url, 'index.html'), h);
    sitemap.push([url, TODAY, 'daily', '0.8']);
    titles++;
  }

  // ---- カードページ ----
  const assetCss = writeSharedCss(s);
  for (const c of all) {
    write(path.join(OUT, base, 'c', c.slug, 'index.html'), cardPage(s, shops, c, updated, assetCss));
    sitemap.push([base + 'c/' + c.slug + '/', TODAY, 'daily', '0.5']);
  }
  for (const c of s.retired) {
    write(path.join(OUT, base, 'c', c.slug, 'index.html'), cardPage(s, shops, c, updated, assetCss));
    sitemap.push([base + 'c/' + c.slug + '/', c.lastDate || TODAY, 'weekly', '0.3']);
  }
  for (const c of (s.catalog || [])) {
    write(path.join(OUT, base, 'c', c.slug, 'index.html'), cardPage(s, shops, c, updated, assetCss));
    if (!c.noindex) sitemap.push([base + 'c/' + c.slug + '/', TODAY, 'monthly', '0.3']);
  }
  const nCat = (s.catalog || []).length;
  return { cards: all.length + s.retired.length + nCat, titles, retired: s.retired.length + nCat };
}

function titleUrl(s, t) { return s.base + 't/' + encodeURIComponent(t.slug) + '/'; }
function cardUrl(s, c) { return s.base + 'c/' + c.slug + '/'; }
function cardHtml(s, c, i) {
  return `<div class="cd"><div class="img">${c.imageUrl ? `<img src="${esc(small(c.imageUrl, 300))}" alt="${esc(c.name)}" class="ok"${i < 12 ? '' : ' loading="lazy"'} decoding="async">` : ''}</div>` +
    `<div class="info"><div class="model">${esc(c.model)}</div><div class="name2"><a href="${cardUrl(s, c)}">${esc(c.name)}${c.rarity ? '（' + esc(c.rarity) + '）' : ''}</a></div>` +
    `<div class="price">${esc(fmtPrice(c.price))}</div></div></div>`;
}
function hotSection(s, list, heading, moreUrl, moreText) {
  if (!list.length) return '';
  return `<section class="seo-hot"><h2>${esc(heading)}</h2><ol>${list.map(c =>
    `<li><a href="${cardUrl(s, c)}">${esc(c.name)}${c.rarity ? '（' + esc(c.rarity) + '）' : ''}<small>${esc(c.title.name)}｜${esc(c.model)}</small></a><b>${esc(fmtPrice(c.price))}</b></li>`).join('')}</ol>` +
    (moreUrl ? `<a class="more" href="${moreUrl}">${moreText}</a>` : '') + '</section>';
}

// カードページは軽くするため、買取表の CSS を1つのファイルにして共有する
const cssWritten = new Map();
function writeSharedCss(s) {
  const css = s.tpl.match(/<style>([\s\S]*?)<\/style>/)[1] + CARD_CSS;
  const name = '/assets/site-' + (s.dir.includes('pokeca') || s.dir === 'honten/' ? 'pk' : 'ua') + '.css';
  if (!cssWritten.has(name)) { write(path.join(OUT, name), css); cssWritten.set(name, true); }
  return name;
}
const CARD_CSS = `
/* ===== カード個別ページ ===== */
.cp { padding: 4px 16px 24px; }
.cp-top { display: grid; grid-template-columns: 220px minmax(0, 1fr); grid-template-areas: "img info" "img buy"; grid-template-rows: auto 1fr; column-gap: 16px; align-items: start; align-content: start; }
.cp-img { grid-area: img; aspect-ratio: 5 / 7; background: #fff; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; }
.cp-info { grid-area: info; }
.cp-buy { grid-area: buy; min-width: 0; }
@media (max-width: 560px) {
  .cp-top { grid-template-columns: 112px minmax(0, 1fr); grid-template-areas: "img info" "buy buy"; grid-template-rows: auto auto; column-gap: 12px; row-gap: 4px; }
  .cp h1 { font-size: 17px; }
  .cp-price { margin-top: 10px; display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .cp-price b { font-size: 26px; }
}
.cp-img img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cp-cat { font-size: 12px; } .cp-cat a { color: #2563eb; text-decoration: none; }
.cp h1 { font-size: 19px; line-height: 1.4; margin: 4px 0 2px; overflow-wrap: anywhere; }
.cp-model { font-size: 12px; color: #64748b; overflow-wrap: anywhere; }
.cp-price { margin-top: 12px; background: #fff; border: 1px solid #fecaca; border-radius: 10px; padding: 10px 12px; }
.cp-price span { display: block; font-size: 11px; color: #64748b; }
.cp-price b { font-size: 28px; color: #dc2626; letter-spacing: .01em; }
.cp-upd { font-size: 11px; color: #64748b; margin-top: 6px; }
.cp-price.cp-off { border-color: #cbd5e1; background: #f8fafc; }
.cp-price.cp-off span { color: #475569; font-weight: bold; font-size: 12px; }
.cp-price.cp-off b { color: #475569; font-size: 22px; }
.cp-price.cp-off small { display: block; width: 100%; font-size: 11.5px; color: #64748b; margin-top: 4px; line-height: 1.5; }
.cp-mv { display: inline-block; margin-top: 6px; font-size: 12px; font-weight: bold; padding: 1px 8px; border-radius: 999px; color: #fff; }
.cp-mv.up { background: #dc2626; } .cp-mv.down { background: #2563eb; }
.cp-sec { margin-top: 18px; background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 12px 14px; }
.cp-sec h2 { font-size: 16px; margin: 0 0 8px; }
.cp-tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
.cp-tbl th, .cp-tbl td { text-align: left; padding: 7px 4px; border-top: 1px solid #f1f5f9; vertical-align: top; overflow-wrap: anywhere; }
.cp-tbl tr:first-child th, .cp-tbl tr:first-child td { border-top: 0; }
.cp-tbl th { width: 7em; color: #64748b; font-weight: normal; }
.cp-tbl a { color: #2563eb; text-decoration: none; }
.cp-chart svg { width: 100%; height: auto; display: block; }
.cp-chart p { font-size: 12.5px; color: #475569; margin-top: 6px; line-height: 1.6; }
.cp-other { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 13px; color: inherit; text-decoration: none; }
.cp-other b { color: #dc2626; white-space: nowrap; }
.cp-rel { list-style: none; }
.cp-rel li { display: flex; gap: 8px; align-items: center; padding: 6px 0; border-top: 1px solid #f1f5f9; font-size: 13px; }
.cp-rel li:first-child { border-top: 0; }
.cp-rel img { width: 36px; aspect-ratio: 5 / 7; object-fit: cover; border-radius: 3px; background: #f1f5f9; flex: 0 0 auto; }
.cp-rel a { color: #1e293b; text-decoration: none; flex: 1; min-width: 0; overflow-wrap: anywhere; }
.cp-rel small { display: block; color: #64748b; font-size: 11px; }
.cp-rel b { color: #dc2626; white-space: nowrap; }
.cp-cta { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 12px; min-height: 52px; padding: 9px 16px; border-radius: 12px; background: #1e293b; color: #fff; text-decoration: none; font-size: 14px; font-weight: bold; line-height: 1.35; }
.cp-cta small { display: block; font-size: 11px; font-weight: normal; color: #cbd5e1; margin-top: 2px; }
.cp-cta > span:last-child { font-size: 22px; }
.cp-same { margin-top: 18px; }
.cp-same-h { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.cp-same-h h2 { font-size: 16px; margin: 0; }
.cp-same-h a { font-size: 12px; font-weight: bold; color: #2563eb; text-decoration: none; white-space: nowrap; }
.cp-strip { display: flex; gap: 8px; overflow-x: auto; margin: 8px -16px 0; padding: 2px 16px 8px; scrollbar-width: thin; }
.cp-strip a { flex: 0 0 112px; background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden; color: #1e293b; text-decoration: none; display: flex; flex-direction: column; }
.cp-strip .im { aspect-ratio: 5 / 7; background: #f1f5f9; }
.cp-strip .im img { width: 100%; height: 100%; object-fit: cover; display: block; }
.cp-strip .n { padding: 6px 7px 0; font-size: 11px; line-height: 1.35; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.cp-strip b { padding: 2px 7px 8px; font-size: 13px; color: #dc2626; }
.cp-strip a.all { justify-content: center; align-items: center; text-align: center; gap: 6px; padding: 10px; background: #1e293b; color: #fff; border-color: #1e293b; }
.cp-strip a.all span { font-size: 11px; color: #cbd5e1; line-height: 1.4; }
.cp-strip a.all b { color: #fff; padding: 0; font-size: 13px; }
@media (min-width: 720px) { .cp-strip { margin: 8px 0 0; padding: 2px 0 8px; } }
.cp-note ul { padding-left: 1.2em; font-size: 12px; line-height: 1.7; color: #475569; }
.cp-btns { display: grid; gap: 8px; margin-top: 16px; }
.cp-btns a { display: block; text-align: center; padding: 11px; border-radius: 10px; font-size: 14px; font-weight: bold; text-decoration: none; background: #1e293b; color: #fff; }
.cp-btns a.sub { background: #fff; color: #1e293b; border: 1px solid #cbd5e1; }
`;

// 推移グラフ（SVG）。h = [[日付の番号, 価格]...]、days = 日付の一覧
function historySvg(h, days, now) {
  const pts = h.map(([di, p]) => [new Date(days[di] + 'T00:00:00+09:00').getTime(), p]);
  const todayMs = new Date(TODAY + 'T00:00:00+09:00').getTime();
  if (typeof now === 'number' && (!pts.length || pts[pts.length - 1][0] < todayMs)) pts.push([todayMs, now]);
  if (pts.length < 2) return '';
  const W = 360, H = 170, L = 62, R = 10, T = 12, B = 24;
  const x0 = pts[0][0], x1 = pts[pts.length - 1][0] || x0 + 1, vals = pts.map(p => p[1]);
  let mn = Math.min(...vals), mx = Math.max(...vals); if (mn === mx) { mn = mn * 0.9; mx = mx * 1.1 || 1; }
  const X = t => L + (t - x0) / ((x1 - x0) || 1) * (W - L - R), Y = v => T + (1 - (v - mn) / (mx - mn)) * (H - T - B);
  let d = '';
  pts.forEach(([t, v], i) => { d += i ? ` H${X(t).toFixed(1)} V${Y(v).toFixed(1)}` : `M${X(t).toFixed(1)} ${Y(v).toFixed(1)}`; }); // 階段状（価格が変わった日に切り替わる）
  const last = pts[pts.length - 1], col = last[1] >= pts[0][1] ? '#dc2626' : '#2563eb';
  const fmtD = t => { const s = new Date(t + 9 * 3600e3).toISOString().slice(0, 10); return md(s); };
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="買取価格の推移グラフ">` +
    `<line x1="${L}" y1="${Y(mx).toFixed(1)}" x2="${W - R}" y2="${Y(mx).toFixed(1)}" stroke="#e5e7eb"/>` +
    `<line x1="${L}" y1="${Y(mn).toFixed(1)}" x2="${W - R}" y2="${Y(mn).toFixed(1)}" stroke="#e5e7eb"/>` +
    `<text x="${L - 6}" y="${(Y(mx) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">${yen(mx)}</text>` +
    `<text x="${L - 6}" y="${(Y(mn) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#64748b">${yen(mn)}</text>` +
    `<path d="${d}" fill="none" stroke="${col}" stroke-width="2.2" stroke-linejoin="round"/>` +
    `<circle cx="${X(last[0]).toFixed(1)}" cy="${Y(last[1]).toFixed(1)}" r="4" fill="${col}"/>` +
    `<text x="${L}" y="${H - 6}" font-size="11" fill="#64748b">${fmtD(x0)}</text>` +
    `<text x="${W - R}" y="${H - 6}" text-anchor="end" font-size="11" fill="#64748b">${fmtD(x1)}</text></svg>`;
}
function priceAt(h, days, dateStr) {  // dateStr 時点の価格（それ以前の最後の記録）
  let p = null;
  for (const [di, v] of h) { if (days[di] <= dateStr) p = v; else break; }
  return p;
}
function daysBefore(n) { const d = new Date(TODAY + 'T00:00:00+09:00'); d.setDate(d.getDate() - n); return new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10); }

// ---------- カード1枚のページ ----------
function cardPage(s, shops, c, updated, cssPath) {
  const { base, shop, page, tpl } = s;
  const t = c.title;
  const nameR = c.name + (c.rarity ? '（' + c.rarity + '）' : '');
  const url = cardUrl(s, c);
  const tUrl = t.urlSafe ? titleUrl(s, t) : base;
  const priceStr = fmtPrice(c.price) || '要問い合わせ';
  const title = `${nameR} ${c.model} 買取価格｜${s.game}｜${shop}`;
  const H = s.histData && s.histData.cards && s.histData.cards[keyOf(c)];
  const days = s.histData && s.histData.days;
  let moveTxt = '', badge = '';
  const R = !!c.retired;
  const lastStr = fmtPrice(c.price);
  if (R && !c.catalog && H && H.length) {
    const first = H[0];
    moveTxt = `記録開始（${jdate(days[first[0]])}）から、買取表に載っていた最後の日（${jdate(c.lastDate)}）までの推移です。`;
  } else if (H && H.length && typeof c.price === 'number') {
    const w = priceAt(H, days, daysBefore(7));
    if (w != null && w !== c.price) {
      const d = c.price - w;
      badge = `<span class="cp-mv ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} 1週間で${d > 0 ? '+' : '−'}${yen(Math.abs(d))}</span>`;
    }
    const first = H[0];
    if (first && first[1] !== c.price) {
      const d = c.price - first[1];
      moveTxt = `記録開始（${jdate(days[first[0]])}）の${yen(first[1])}から、現在は${yen(c.price)}（${d > 0 ? '+' : '−'}${yen(Math.abs(d))}）です。`;
    } else if (first) moveTxt = `記録開始（${jdate(days[first[0]])}）から買取価格は${yen(c.price)}で変わっていません。`;
  }
  const desc = c.catalog
    ? `${nameR}（${c.model}）は${t.name}のカードです。現在、${shop}の買取表には掲載していませんが、お持ちの方は店頭で査定します。秋葉原のトレカ専門店 ${shop}。`
    : R
    ? `${nameR}（${c.model}）は現在、${shop}の買取表に掲載していません。最終買取価格は${lastStr || '—'}（${jdate(c.lastDate)}時点）。お持ちの方は店頭で査定します。買取価格の推移グラフも掲載しています。`
    : `${nameR}（${c.model}）の買取価格は${priceStr}（${jdate(updated)}時点）。${t.name}のカードです。秋葉原のトレカ専門店 ${shop}で買取中。買取価格の推移グラフも掲載しています。`;
  const chart = H && days ? historySvg(H, days, R ? undefined : c.price) : '';
  // 同じタイトルの高額カード
  const sameAll = s.data.cards[t.name] || [];
  const rel = sameAll.filter(x => x !== c && x.slug !== c.slug)
    .sort((a, b) => (typeof b.price === 'number' ? b.price : -1) - (typeof a.price === 'number' ? a.price : -1)).slice(0, 20);
  let head = cardHead(tpl, { title, desc, url, image: c.imageUrl ? small(c.imageUrl, 600) : '', cssPath,
    ld: crumbsLd([['TOP', '/'], [page, base], [t.name + ' 買取表', tUrl], [nameR, url]]) });
  if (c.noindex) head = head.replace('</head>', '<meta name="robots" content="noindex,follow">\n</head>');
  const header = tpl.match(/<header class="g-head">[\s\S]*?<\/header>/)[0];
  const footer = tpl.match(/<footer class="g-foot"[\s\S]*?<\/footer>/)[0].replace(/<button type="button" id="installBtn">[\s\S]*?<\/button>/, '');
  const notice = (tpl.match(/<div class="notice">[\s\S]*?<ul>([\s\S]*?)<\/ul>/) || [])[1] || '';
  return `${head}
<body>
${header}
<nav class="crumbs" aria-label="現在地"><ol id="crumbs">${crumbsHtml([['TOP', '/'], [page, base], [t.name, tUrl], [nameR, url]])}</ol></nav>
<main class="cp">
  <div class="cp-top">
    <div class="cp-img">${c.imageUrl ? `<img src="${esc(small(c.imageUrl, 440))}" alt="${esc(nameR)}" fetchpriority="high" onerror="if(this.src!=='${esc(c.imageUrl)}')this.src='${esc(c.imageUrl)}'">` : ''}</div>
    <div class="cp-info">
      <p class="cp-cat"><a href="${tUrl}">${esc(t.name)}</a></p>
      <h1>${esc(nameR)} 買取価格</h1>
      <p class="cp-model">${esc(c.model)}</p>
    </div>
    <div class="cp-buy">
      ${c.catalog ? `<div class="cp-price cp-off" id="cpBox"><span id="cpLabel">現在は買取表に掲載していません</span><b id="cpPrice">店頭で査定します</b><small id="cpOffNote">お持ちの方は、店頭へお持ち込みください。買取価格をその場でお伝えします。</small></div>`
      : R ? `<div class="cp-price cp-off" id="cpBox"><span id="cpLabel">現在は買取表に掲載していません</span><b id="cpPrice">最終 ${esc(lastStr || '—')}</b><small id="cpOffNote">${jdate(c.lastDate)}時点の買取価格です。お持ちの方は店頭で査定します。</small></div>
      <p class="cp-upd" id="cpUpd">${jdate(c.lastDate)} まで掲載</p>`
      : `<div class="cp-price" id="cpBox"><span id="cpLabel">${esc(shop)} の買取価格</span><b id="cpPrice">${esc(priceStr)}</b></div>
      ${badge}
      <p class="cp-upd" id="cpUpd">${jdate(updated)} 更新</p>`}
      <a class="cp-cta" href="${tUrl}"><span>${esc(t.name)}の買取表を見る<small>全${sameAll.length}種のカードを掲載</small></span><span aria-hidden="true">›</span></a>
    </div>
  </div>
  ${rel.length ? `<section class="cp-same" aria-labelledby="cpSameH"><div class="cp-same-h"><h2 id="cpSameH">同じ作品のカードの買取価格</h2><a href="${tUrl}">すべて見る ›</a></div>
    <div class="cp-strip">${rel.map(x => `<a href="${cardUrl(s, x)}"><span class="im">${x.imageUrl ? `<img src="${esc(small(x.imageUrl, 200))}" alt="${esc(x.name)}" loading="lazy" decoding="async">` : ''}</span>` +
      `<span class="n">${esc(x.name)}${x.rarity ? '（' + esc(x.rarity) + '）' : ''}</span><b>${esc(fmtPrice(x.price) || '要問い合わせ')}</b></a>`).join('')}` +
      `<a class="all" href="${tUrl}"><span>${esc(t.name)}</span><b>全${sameAll.length}種を見る ›</b></a></div></section>` : ''}
  <section class="cp-sec"><h2>カード情報</h2><table class="cp-tbl">
    <tr><th>カード名</th><td>${esc(c.name)}</td></tr>
    ${c.rarity ? `<tr><th>レアリティ</th><td>${esc(c.rarity)}</td></tr>` : ''}
    ${c.model ? `<tr><th>型番</th><td>${esc(c.model)}</td></tr>` : ''}
    <tr><th>収録・区分</th><td><a href="${tUrl}">${esc(t.name)}</a></td></tr>
    <tr><th>買取店舗</th><td>${esc(shop)}</td></tr>
    <tr><th>買取価格</th><td><b id="cpPrice2">${c.catalog ? '掲載なし（店頭で査定）' : R ? '掲載なし（最終 ' + esc(lastStr || '—') + '・' + jdate(c.lastDate) + '時点）' : esc(priceStr)}</b></td></tr>
  </table></section>
  <section class="cp-sec cp-chart"><h2>買取価格の推移</h2>${chart || '<p>まだ推移の記録がありません。毎日の買取価格を記録しています。</p>'}${moveTxt ? `<p>${esc(moveTxt)}</p>` : ''}</section>
  <section class="cp-sec cp-note"><h2>買取について</h2><ul>${notice}</ul></section>
  <div class="cp-btns">
    <a href="${tUrl}">${esc(t.name)}の買取表を見る</a>
    <a class="sub" href="${base}">${esc(page)}のTOPへ</a>
    <a class="sub" href="${base}changes/">価格変動（値上がり・値下がり）</a>
  </div>
</main>
${footer}
<script>
  // 最新の買取価格に差し替える（このページは数日ごとに作り直すため。取得できなければ表示のまま）
  (function () {
    var API = ${JSON.stringify(API_URL)}, Q = ${JSON.stringify(s.api)}, SLUG = ${JSON.stringify(c.slug)}, TITLE = ${JSON.stringify(t.name)};
    function slugOf(c) {
      if (typeof c[5] === 'number') return String(c[5]);
      var k = [c[2], c[1], c[0]].map(function (v) { return String(v == null ? '' : v).trim(); }).join('|') + (c[5] ? '|' + c[5] : '');
      var h = 0x811c9dc5;
      for (var i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
      return 'k' + h.toString(36);
    }
    fetch(API + '?' + Q, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (raw) {
      var lists = raw.cards || {}, hit = null;
      (lists[TITLE] || []).concat([].concat.apply([], Object.keys(lists).map(function (k) { return lists[k]; }))).some(function (c) { return slugOf(c) === SLUG && (hit = c); });
      if (!hit) return;
      var p = hit[3], txt = typeof p === 'number' ? '¥' + p.toLocaleString('ja-JP') : (p ? String(p) : '要問い合わせ');
      document.getElementById('cpPrice').textContent = txt;
      document.getElementById('cpPrice2').textContent = txt;
      var box = document.getElementById('cpBox'), note = document.getElementById('cpOffNote');
      if (box && box.classList.contains('cp-off')) { box.classList.remove('cp-off'); document.getElementById('cpLabel').textContent = ${JSON.stringify(shop + ' の買取価格')}; if (note) note.remove(); }
      if (raw.updated && document.getElementById('cpUpd')) document.getElementById('cpUpd').textContent = new Date(raw.updated).toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' }) + ' 更新';
    }).catch(function () {});
  })();
</script>
<script>try { gtag('event', 'page_view', { page_title: document.title, page_location: location.href, store: ${JSON.stringify(s.store)}, page_kind: 'カード' }); } catch (e) {}</script>
</body>
</html>
`;
}
// カードページの <head>：買取表の head から、データの先読みと大きな CSS を外したもの
function cardHead(tpl, { title, desc, url, image, cssPath, ld }) {
  let h = tpl.slice(0, tpl.indexOf('</head>'));
  h = h.replace(/<!-- ===== 設定：GASのウェブアプリURL[\s\S]*?<\/script>\s*/, '');
  h = h.replace(/<script>\s*window\.API_URL[\s\S]*?<\/script>\s*/, '');
  h = h.replace(/<style>[\s\S]*?<\/style>/, `<link rel="stylesheet" href="${cssPath}">`);
  h = h.replace(/<link rel="preconnect" href="https:\/\/script\.google(usercontent)?\.com">\s*/g, '');
  h = h.replace(/<link rel="manifest"[^>]*>\s*/, '');
  h = setHead(h, { title, desc, url, image: image || undefined, type: 'article' });
  h = h.replace(/<script type="application\/ld\+json" id="ldCrumbs">[\s\S]*?<\/script>/, `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);
  return h + '</head>';
}

// ---------- 相場まとめ ----------
async function buildSouba(shops, list, sitemap) {
  const sp = path.join(SRC, 'souba/index.html');
  const tpl = read(sp);
  sitemap.push(['/souba/', TODAY, 'weekly', '0.8']);
  if (!list || !list.articles) return 0;
  const artUrl = id => '/souba/' + id.replace(/^(\w+)-/, '$1/') + '/';
  const SHOP = { ua: 'ローリエ本舗 AKIHABARA 2号店', pokeca: 'ローリエ本舗 AKIHABARA 本店' };
  const shopOfBase = b => shops.find(s => s.base === b);
  const link = x => {       // 記事のカード → カードページ
    const s = shopOfBase(x.bs); if (!s) return null;
    const c = s.byMRN.get([x.m, x.r, x.n].map(v => String(v ?? '').trim()).join('|'));
    return c ? cardUrl(s, c) : null;
  };
  const row = (x, kind) => {
    const u = link(x);
    const name = `${esc(x.n)}${x.r ? '（' + esc(x.r) + '）' : ''}`;
    const diff = kind !== 'high' && x.d ? `（${x.d > 0 ? '+' : '−'}${yen(Math.abs(x.d))}）` : '';
    return `<li>${u ? `<a href="${u}">${name}</a>` : name}<small>${esc(x.ct)}｜${esc(x.m)}</small> <b>${yen(x.p)}</b>${diff}</li>`;
  };

  // 一覧ページ
  let lst = setLd(tpl, 'ldMain', { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'トレカ買取相場まとめ', url: ORIGIN + '/souba/', publisher: { '@type': 'Organization', name: 'ローリエ本舗' } });
  lst = setLd(lst, 'ldCrumbs', crumbsLd([['TOP', '/'], ['相場まとめ', '/souba/']]));
  lst = sub1(lst, /<main id="app">[\s\S]*?<\/main>/, '<main id="app"><section class="hero"><small>LAURIER MARKET REPORT</small><h1>トレカ買取相場まとめ</h1>' +
    '<p>ローリエ本舗の毎日の買取価格の記録から、1週間の値上がり・値下がりを毎週月曜にまとめてお届けします。</p></section>' +
    `<div class="msg">読み込み中…</div><ul class="seo-list">${list.articles.map(a => `<li><a href="${artUrl(a.id)}">${esc(a.title)}</a>（${jdate(a.published)} 公開）</li>`).join('')}</ul></main>`, 'souba app');
  write(path.join(OUT, 'souba/index.html'), lst);

  let n = 0;
  for (const meta of list.articles) {
    let a;
    try { a = await getJSON('api=souba&id=' + encodeURIComponent(meta.id)); } catch (e) { console.warn('  記事の取得失敗：', meta.id, e.message); continue; }
    if (!a || a.error || !a.start) continue;
    const p = artUrl(a.id), shop = SHOP[a.stream] || 'ローリエ本舗';
    const full = `${a.label} 買取相場まとめ｜${a.start.slice(0, 4)}年${mdj(a.start)}〜${mdj(a.end)}`;
    const desc = `${shop}の${a.label}の買取相場（${md(a.start)}〜${md(a.end)}）。` + (a.summary || []).join('。') + '。値上がり・値下がりランキングとタイトル別の動きをまとめました。';
    let h = setHead(tpl, { title: `${full}｜ローリエ本舗`, desc, url: p, type: 'article' });
    h = setLd(h, 'ldMain', { '@context': 'https://schema.org', '@type': 'Article', headline: full, description: desc, datePublished: a.published, dateModified: a.published,
      mainEntityOfPage: ORIGIN + p, image: [ORIGIN + '/img/ogp-souba.jpg'], author: { '@type': 'Organization', name: shop, url: ORIGIN + a.base },
      publisher: { '@type': 'Organization', name: 'ローリエ本舗', logo: { '@type': 'ImageObject', url: ORIGIN + '/icons/icon-512.png' } } });
    const crumb = `${a.short} ${md(a.start)}〜${md(a.end)}`;
    h = setLd(h, 'ldCrumbs', crumbsLd([['TOP', '/'], ['相場まとめ', '/souba/'], [crumb, p]]));
    h = sub1(h, /<ol id="crumbs">[\s\S]*?<\/ol>/, `<ol id="crumbs"><li><a href="/">TOP</a></li><li><a href="/souba/">相場まとめ</a></li><li><span aria-current="page">${esc(crumb)}</span></li></ol>`, 'souba crumbs');
    const tl = (a.titles || []).filter(x => x.slug && /^[0-9A-Za-z_-]+$/.test(x.slug)).slice(0, 30);
    h = sub1(h, /<main id="app">[\s\S]*?<\/main>/, `<main id="app"><article class="art"><h1>${esc(full)}</h1>` +
      `<div class="by"><span>${jdate(a.published)} 公開</span><span>${esc(shop)}</span></div>` +
      `<section class="sum"><h2>この記事のポイント</h2><ul>${(a.summary || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>` +
      `<div class="msg">読み込み中…</div>` +
      `<div class="seo-static">` +
      ((a.up || []).length ? `<h2>1. 今週の値上がりランキング</h2><ol>${a.up.map(x => row(x, 'up')).join('')}</ol>` : '') +
      ((a.down || []).length ? `<h2>2. 今週の値下がりランキング</h2><ol>${a.down.map(x => row(x, 'down')).join('')}</ol>` : '') +
      ((a.high || []).length ? `<h2>3. 高額買取ランキング</h2><ol>${a.high.map(x => row(x, 'high')).join('')}</ol>` : '') +
      (tl.length ? `<h2>4. タイトル別の動き</h2><ul>${tl.map(x => `<li><a href="${esc(x.base + 't/' + x.slug + '/')}">${esc(x.name)}</a>：値上がり${x.up}・値下がり${x.down}</li>`).join('')}</ul>` : '') +
      `</div></article></main>`, 'article app');
    write(path.join(OUT, p, 'index.html'), h);
    sitemap.push([p, a.published, 'monthly', '0.7']);
    n++;
  }
  return n;
}

// ---------- サイトのトップページ：値上がりカード・高額買取ランキング・人気の作品 ----------
// 店舗どうしの価格は並べない（1枚に出すのは1店舗だけ）
function buildHome(shops, souba) {
  const p = path.join(OUT, 'index.html');
  let h = read(p);
  if (!h.includes('<div id="homeSeo"></div>')) { console.warn('  トップページに homeSeo がありません'); return; }
  const by = dir => shops.find(s => s.dir === dir);
  const nigoUa = by('akiba2/ua/'), honUa = by('honten/ua/'), honPk = by('honten/');
  const shopTag = s => `<span class="hs-shop ${s.store === '本店' ? 'h' : 'n'}">${s.store}</span>`;
  const nameR = c => esc(c.name) + (c.rarity ? '（' + esc(c.rarity) + '）' : '');
  const priced = s => s ? s.list.filter(c => typeof c.price === 'number' && c.price > 0).sort((a, b) => b.price - a.price) : [];
  let out = '';

  // 1) 今週の値上がりカード（相場まとめの最新の週から）：ユニオンアリーナ／ポケカのタブ
  const lat = (souba && souba.latest) || {};
  const upRow = (k, defShop, id, hidden) => {
    const items = ((lat[k] && lat[k].up) || []).slice(0, 10).map(x => {
      const s = shops.find(o => o.base === x.bs) || defShop;
      if (!s) return '';
      const c = s.byMRN.get([x.m, x.r, x.n].map(v => String(v ?? '').trim()).join('|'));
      return `<a class="hs-up" href="${c ? cardUrl(s, c) : s.base}"><span class="im">${x.img ? `<img src="${esc(small(x.img, 280))}" alt="${esc(x.n)}" loading="lazy" decoding="async">` : ''}<span class="d">▲ +${yen(x.d)}</span></span>` +
        `<span class="tx"><span class="t">${esc(x.ct || '')}</span><span class="n">${esc(x.n)}${x.r ? '（' + esc(x.r) + '）' : ''}</span><span class="p">${yen(x.p)}</span>${shopTag(s)}</span></a>`;
    }).join('');
    return `<div class="hs-row" id="${id}"${hidden ? ' hidden' : ''}>${items || '<p class="hs-note">今週は値上がりしたカードがありませんでした。</p>'}</div>`;
  };
  if ((lat.ua && lat.ua.up && lat.ua.up.length) || (lat.pokeca && lat.pokeca.up && lat.pokeca.up.length)) {
    out += `<section class="hs" aria-labelledby="hs-up"><div class="hs-h"><h2 id="hs-up">今週の値上がりカード</h2><a href="/souba/">相場まとめ ›</a></div>` +
      `<div class="hs-tabs" role="group" aria-label="種類"><button type="button" data-tab="hsUpUa" aria-pressed="true">ユニオンアリーナ</button><button type="button" data-tab="hsUpPk" aria-pressed="false">ポケカ</button></div>` +
      upRow('ua', nigoUa, 'hsUpUa', false) + upRow('pokeca', honPk, 'hsUpPk', true) + `</section>`;
  }

  // 2) 高額買取ランキング：ユニオンアリーナ（2号店）／ポケカ（本店）
  const rank = (s, id, hidden) => {
    const list = priced(s).slice(0, 5);
    return `<ol class="hs-rank" id="${id}"${hidden ? ' hidden' : ''}>${list.map((c, i) => `<li><span class="no">${i + 1}</span>` +
      `${c.imageUrl ? `<img src="${esc(small(c.imageUrl, 120))}" alt="" loading="lazy" decoding="async">` : '<img alt="">'}` +
      `<a href="${cardUrl(s, c)}"><span class="n">${nameR(c)}</span><span class="m">${esc(c.title.name)}｜${esc(c.model)}</span>${shopTag(s)}</a><b>${esc(fmtPrice(c.price))}</b></li>`).join('')}</ol>`;
  };
  if (nigoUa || honPk) {
    out += `<section class="hs" aria-labelledby="hs-rank"><div class="hs-h"><h2 id="hs-rank">高額買取ランキング</h2></div><div class="hs-box">` +
      `<div class="hs-tabs" role="group" aria-label="種類"><button type="button" data-tab="hsRankUa" aria-pressed="true">ユニオンアリーナ</button><button type="button" data-tab="hsRankPk" aria-pressed="false">ポケカ</button></div>` +
      `<p class="hs-note">買取価格の上位5枚（${jdate(TODAY)} 更新）</p>` + rank(nigoUa, 'hsRankUa', false) + rank(honPk, 'hsRankPk', true) + `</div></section>`;
  }

  // 3) 人気の作品から探す（店舗タブ。カードの種類が多い順）
  const works = list => list.slice(0, 6).map(({ s, t, n }) => `<a href="${titleUrl(s, t)}"><span class="n">${esc(t.name)}</span><span class="c">${n}種のカードを買取中</span></a>`).join('');
  const top = (...ss) => ss.filter(Boolean).flatMap(s => s.data.titles.filter(t => t.urlSafe).map(t => ({ s, t, n: (s.data.cards[t.name] || []).length })))
    .filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  const wN = top(nigoUa), wH = top(honPk, honUa);
  if (wN.length || wH.length) {
    out += `<section class="hs" aria-labelledby="hs-works"><div class="hs-h"><h2 id="hs-works">人気の作品から探す</h2></div>` +
      `<div class="hs-tabs st" role="group" aria-label="店舗"><button type="button" data-tab="hsWorksN" aria-pressed="true">2号店（ユニアリ）</button><button type="button" data-tab="hsWorksH" aria-pressed="false">本店（ユニアリ・ポケカ）</button></div>` +
      `<div class="hs-works" id="hsWorksN">${works(wN)}</div><div class="hs-works" id="hsWorksH" hidden>${works(wH)}</div></section>`;
  }

  h = h.replace('<div id="homeSeo"></div>', `<div id="homeSeo">${out}</div>`);
  write(p, h);
}

// ---------- 404 ページ ----------
function build404(s) {
  const head = cardHead(s.tpl, { title: 'ページが見つかりません｜ローリエ本舗', desc: 'お探しのページは見つかりませんでした。', url: '/404/', cssPath: writeSharedCss(s),
    ld: crumbsLd([['TOP', '/']]) }).replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex">');
  const header = s.tpl.match(/<header class="g-head">[\s\S]*?<\/header>/)[0];
  const footer = s.tpl.match(/<footer class="g-foot"[\s\S]*?<\/footer>/)[0].replace(/<button type="button" id="installBtn">[\s\S]*?<\/button>/, '');
  write(path.join(OUT, '404.html'), `${head}<body>${header}<main class="cp"><section class="cp-sec"><h1>ページが見つかりません</h1>` +
    `<p style="font-size:13px;margin-top:8px;line-height:1.7">買取が終了したカードや、URLが変わったページの可能性があります。下の買取表からお探しください。</p></section>` +
    `<div class="cp-btns"><a href="/akiba2/ua/">2号店 ユニアリ買取表</a><a class="sub" href="/honten/ua/">本店 ユニアリ買取表</a><a class="sub" href="/honten/">本店 ポケカ・PSA買取表</a><a class="sub" href="/">TOPページ</a></div></main>${footer}</body></html>`);
}

main().catch(e => { console.error('\n生成に失敗しました：', e.message); process.exit(1); });
