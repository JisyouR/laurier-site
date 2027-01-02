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
import { mediaRender, mediaToc, mediaImg, mediaUrl, MEDIA_CSS } from './netlify/lib/media-render.mjs';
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
async function getJSON(query, tries = 4) {
  if (FIXTURE_DIR) {
    const f = path.join(FIXTURE_DIR, query.replace(/[^0-9A-Za-z_-]+/g, '_') + '.json');
    if (!fs.existsSync(f)) throw new Error('テストデータがありません: ' + f);
    return JSON.parse(read(f));
  }
  let last;
  for (let i = 0; i < tries; i++) {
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
  // 郵送買取に出すカード（スプシ「郵送買取」）。取れなければ2号店の買取表と同じカードを出す
  const yusoSheet = await getYusoSheet();
  const yusoData = yusoSheet ? null : await getJSON('api=yuso').catch(e => { console.warn('  郵送買取シートなし：', e.message); return null; });
  const masterData = await getJSON('api=master').catch(e => { console.warn('  master なし：', e.message); return null; });
  const stockData = await getJSON('api=stock', 1).catch(e => { console.warn('  店頭在庫なし：', e.message); return null; });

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
  // 本店と2号店で同じユニアリのカード・作品は、検索には2号店のページを出す（重複の整理）
  {
    const n2 = shops.find(x => x.dir === 'akiba2/ua/'), hu = shops.find(x => x.dir === 'honten/ua/');
    if (n2 && hu) {
      for (const c of hu.list) if (n2.byKey.has(c.slug)) c.canon = cardUrl(n2, n2.byKey.get(c.slug));
      for (const c of hu.retired) if (n2.byKey.has(c.slug)) c.canon = cardUrl(n2, n2.byKey.get(c.slug));
      // 2号店で掲載外・カタログのページで、本店が載せているカードは本店のページを出す
      for (const c of n2.retired.concat(n2.catalog || [])) if (hu.byKey.has(c.slug)) c.canon = cardUrl(hu, hu.byKey.get(c.slug));
      for (const t of hu.data.titles) {
        const t2 = n2.data.titles.find(x => x.name === t.name && x.urlSafe && (n2.data.cards[x.name] || []).length);
        if (t2) t.canon = titleUrl(n2, t2);
      }
    }
  }
  setupStock(shops, stockData);
  archive.updated = NOW.toISOString();
  write(path.join(OUT, 'data/card-archive.json'), JSON.stringify(archive));

  let nCards = 0, nTitles = 0, nRetired = 0;
  for (const s of shops) {
    const r = buildShop(s, shops, sitemap);
    nCards += r.cards; nTitles += r.titles; nRetired += r.retired;
  }
  const nArts = await buildSouba(shops, soubaList, sitemap);
  buildHome(shops, soubaList, await getNotice());
  build404(shops[2]);
  buildAbout(shops.find(x => x.dir === 'akiba2/ua/'), sitemap);
  buildAccount(shops.find(x => x.dir === 'akiba2/ua/'));
  buildAdmin();
  await buildLottery(shops.find(x => x.dir === 'akiba2/ua/'), sitemap);
  const articles = await getArticles();
  buildArticles(shops.find(x => x.dir === 'akiba2/ua/'), shops, articles, sitemap);
  buildMedia(shops.find(x => x.dir === 'akiba2/ua/'), soubaList, sitemap, articles);
  buildStock(shops, sitemap);
  buildKaitori(shops.find(x => x.dir === 'akiba2/ua/'), sitemap);
  buildLp(shops, sitemap);
  buildYuso(shops.find(x => x.dir === 'akiba2/ua/'), sitemap, yusoData, yusoSheet);

  // sitemap.xml
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    sitemap.map(([p, lm, cf, pr]) => `  <url><loc>${esc(ORIGIN + p)}</loc><lastmod>${lm}</lastmod><changefreq>${cf}</changefreq><priority>${pr}</priority></url>`).join('\n') +
    '\n</urlset>\n';
  write(path.join(OUT, 'sitemap.xml'), xml);
  writeFavData();
  buildFavorites(shops.find(x => x.dir === 'akiba2/ua/'));
  addAccountLinks();
  addChrome();
  console.log(`完了：作品ページ ${nTitles}／ランキング ${shops.reduce((a, s) => a + (s.nRank || 0), 0)}／キャラ ${shops.reduce((a, s) => a + (s.nChara || 0), 0)}／PSA10別 ${shops.reduce((a, s) => a + (s.nPsa || 0), 0)}／カードページ ${nCards}（うち掲載外 ${nRetired}）／相場記事 ${nArts}／サイトマップ ${sitemap.length}件`);
}

// ---------- 作品の略称（検索で使われる呼び方）。作品名にこの文字が含まれていれば付ける ----------
const TITLE_ALIASES = [
  ['Re:ゼロから始める異世界生活', ['リゼロ']], ['僕のヒーローアカデミア', ['ヒロアカ']], ['鬼滅の刃', ['鬼滅']], ['呪術廻戦', ['呪術']],
  ['HUNTER×HUNTER', ['ハンターハンター', 'ハンター']], ['BLEACH', ['ブリーチ']], ['転生したらスライムだった件', ['転スラ']],
  ['俺だけレベルアップな件', ['俺レベ']], ['ソードアート・オンライン', ['SAO']], ['コードギアス', ['ギアス']], ['魔法少女まどか☆マギカ', ['まどマギ', 'まどかマギカ']],
  ['学園アイドルマスター', ['学マス']], ['アイドルマスター シャイニーカラーズ', ['シャニマス']], ['アイドルマスター シンデレラガールズ', ['デレマス']],
  ['勝利の女神：NIKKE', ['ニケ']], ['ブルーロック', ['ブルロ']], ['鋼の錬金術師', ['ハガレン']], ['幽☆遊☆白書', ['幽白', '幽遊白書']],
  ['るろうに剣心', ['るろ剣']], ['進撃の巨人', ['進撃']], ['シュタインズ・ゲート', ['シュタゲ']], ['〈物語〉シリーズ', ['物語シリーズ', '化物語']],
  ['ヱヴァンゲリヲン新劇場版', ['エヴァ', 'エヴァンゲリオン']], ['To LOVEる', ['とらぶる']], ['東京喰種', ['東京グール']],
  ['陰の実力者になりたくて', ['陰実', '影の実力者']], ['魔都精兵のスレイブ', ['まとスレ']], ['シャングリラ・フロンティア', ['シャンフロ']],
  ['君のことが大大大大大好きな100人の彼女', ['100カノ']], ['2.5次元の誘惑', ['にごりり']], ['アンデッドアンラック', ['アンデラ']],
  ['ブラッククローバー', ['ブラクロ']], ['天元突破グレンラガン', ['グレンラガン']], ['D.Gray-man', ['Dグレ', 'ディーグレイマン', 'Dグレイマン']],
  ['WIND BREAKER', ['ウィンブレ', 'ウィンドブレイカー']], ['SAKAMOTO DAYS', ['サカモトデイズ']], ['Dr.STONE', ['ドクスト', 'ドクターストーン']],
  ['ワンパンマン', ['ワンパン']], ['怪獣８号', ['怪獣8号']], ['Tales of ARISE', ['テイルズオブアライズ', 'アライズ']],
  ['SYNDUALITY Noir', ['シンデュアリティ']], ['GAMERA', ['ガメラ']], ['僕とロボコ', ['ロボコ']], ['鉄拳7', ['鉄拳']],
  // 検索データ（サーチコンソール）で実際に使われていた言い方
  ['ジョジョの奇妙な冒険', ['ジョジョ']], ['いちご100%', ['いちご100']], ['マクロス', ['マクロスF', 'マクロスフロンティア']],
];
const titleAliases = name => { const n = String(name || ''); const e = TITLE_ALIASES.find(([k]) => n.includes(k)); return (e ? e[1] : []).concat(/スタートデッキ/.test(n) ? ['スターターデッキ'] : []); };
const withAlias = name => { const a = titleAliases(name); return a.length ? `${name}（${a.join('・')}）` : name; };

// ---------- 1店舗分（買取表TOP・作品・価格変動・カード） ----------
function buildShop(s, shops, sitemap) {
  const { base, shop, page, genre, data } = s;
  const all = s.list;
  const priced = all.filter(c => typeof c.price === 'number' && c.price > 0).sort((a, b) => b.price - a.price);
  const top = priced[0];
  const updated = data.updated && !isNaN(data.updated) ? new Date(data.updated.getTime() + 9 * 3600e3).toISOString().slice(0, 10) : TODAY;
  const titlesWithCards = data.titles.filter(t => (data.cards[t.name] || []).length);
  rankSetup(s);
  charaSetup(s);
  psaSetup(s);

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
  if (!all.length) topHtml = topHtml.replace('</head>', '<meta name="robots" content="noindex,follow">\n</head>');   // 掲載0件の買取表は検索に出さない
  write(path.join(OUT, s.dir, 'index.html'), topHtml);
  if (all.length) sitemap.push([base, TODAY, 'daily', '0.9']);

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
    if (!all.length) h = h.replace('</head>', '<meta name="robots" content="noindex,follow">\n</head>');
    write(path.join(OUT, s.dir, 'changes/index.html'), h);
    if (all.length) sitemap.push([base + 'changes/', TODAY, 'daily', '0.6']);
  }

  // ---- 作品ページ ----
  let titles = 0;
  for (const t of data.titles) {
    const list = data.cards[t.name] || [];
    if (!t.urlSafe || !list.length) continue;       // 英数字IDが無いタイトルは従来どおり（_redirects で表示）
    const url = titleUrl(s, t);
    const tp = list.filter(c => typeof c.price === 'number' && c.price > 0).sort((a, b) => b.price - a.price)[0];
    const ta = s.dir.includes('ua') ? titleAliases(t.name) : [];
    // 検索で多い言い方（「◯◯ カード 買取」「ユニアリ ◯◯ 買取」）と、更新日を入れる
    const md = Number(TODAY.slice(5, 7)) + '/' + Number(TODAY.slice(8, 10));
    const title = s.dir.includes('ua')
      ? `${t.name}${ta.length ? '（' + ta.join('・') + '）' : ''} 買取表【${md}更新】ユニアリ（ユニオンアリーナ）カード買取価格｜${shop}`
      : `${t.name} ${s.short ? s.short : ''}買取表【${md}更新】${genre && genre !== s.short ? '｜' + genre : ''}｜${shop}`;
    const desc = `${t.name}${genre ? '（' + (ta.length ? ta.join('・') + '／' : '') + genre + '）' : ''}のカード買取価格を掲載中（${list.length}種・${md}更新）。` +
      (tp ? `最高買取は${tp.name}${tp.rarity ? '（' + tp.rarity + '）' : ''}の${fmtPrice(tp.price)}。` : '') +
      `秋葉原のトレカ専門店 ${shop}。カード名・型番で検索、価格順の並べ替えもできます。`;
    const intro = `${shop}では、${genre ? genre + '「' + t.name + '」' : '「' + t.name + '」'}${ta.length ? '（略称：' + ta.join('・') + '）' : ''}のカードを買取しています。` +
      `このページでは${list.length}種のカードの最新買取価格を掲載中です。買取価格は相場・在庫状況・カードの状態により変わる場合があります。`;
    let h = setHead(tpl, { title, desc, url: t.canon || url, image: t.img || undefined });
    // このページ自身を表示している間は、ここで書いたタイトル・説明・紹介文をそのまま使う（読み込み後のスクリプトが、略称や更新日のない文に書き戻してしまうため）
    h = sub1(h, /function setMeta\(title, desc, path\) \{/, `function setMeta(title, desc, path) { if (path === ${JSON.stringify(url)}) return;`, 'title setMeta');
    h = sub1(h, /\n    intro\.textContent = /, `\n    if (!(t && titleUrl(t) === ${JSON.stringify(url)})) intro.textContent = `, 'title intro');
    if (t.canon) h = h.replace(/<link rel="canonical" href="([^"]*)">/, '<link rel="canonical" href="$1" data-fixed="1">');
    h = h1ToDiv(h, '<h1 class="sr" id="topH1" data-h1>', 'title topH1');
    h = divToH1(h, '<div class="detail-title" id="detailTitle" data-h1>', t.name + ' 買取表', 'title h1');
    h = sub1(h, /<div id="topView">/, '<div id="topView" hidden>', 'title topView');
    h = sub1(h, /<div id="detailView" hidden>/, '<div id="detailView">', 'title detailView');
    h = sub1(h, /<p class="intro" id="detailIntro" hidden><\/p>/, `<p class="intro" id="detailIntro">${esc(intro)}</p>`, 'intro');
    if (rankUrl(s, t)) h = sub1(h, /<a class="rk-entry" id="rankLink" href="#" hidden>/, `<a class="rk-entry" id="rankLink" href="${rankUrl(s, t)}">`, 'rankLink');
    h = sub1(h, /<div class="detail-hero" id="detailHero"><\/div>/, `<div class="detail-hero" id="detailHero">${t.img ? `<img src="${esc(small(t.img, 480))}" alt="${esc(t.name)}">` : ''}</div>`, 'hero');
    h = sub1(h, /<span id="count"><\/span>/, `<span id="count">全${list.length}件</span>`, 'count');
    h = sub1(h, /<div class="cards" id="cards"><\/div>/, `<div class="cards" id="cards">${list.map((c, i) => cardHtml(s, c, i)).join('')}</div>`, 'cards');
    h = setLd(h, 'ldCrumbs', crumbsLd([['TOP', '/'], [page, base], [t.name + ' 買取表', url]]));
    write(path.join(OUT, url, 'index.html'), h);
    if (!t.canon) sitemap.push([url, TODAY, 'daily', '0.8']);
    titles++;
  }

  // ---- カードページ ----
  const assetCss = writeSharedCss(s);
  for (const c of all) {
    write(path.join(OUT, base, 'c', c.slug, 'index.html'), cardPage(s, shops, c, updated, assetCss));
    if (!c.canon) sitemap.push([base + 'c/' + c.slug + '/', TODAY, 'daily', '0.5']);
  }
  for (const c of s.retired) {
    write(path.join(OUT, base, 'c', c.slug, 'index.html'), cardPage(s, shops, c, updated, assetCss));
    if (!c.canon) sitemap.push([base + 'c/' + c.slug + '/', c.lastDate || TODAY, 'weekly', '0.3']);
  }
  for (const c of (s.catalog || [])) {
    write(path.join(OUT, base, 'c', c.slug, 'index.html'), cardPage(s, shops, c, updated, assetCss));
    if (!c.noindex && !c.canon) sitemap.push([base + 'c/' + c.slug + '/', TODAY, 'monthly', '0.3']);
  }
  s.nRank = buildRank(s, assetCss, sitemap);
  s.nChara = buildChara(s, assetCss, sitemap);
  s.nPsa = buildPsa(s, assetCss, sitemap);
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
  const css = s.tpl.match(/<style>([\s\S]*?)<\/style>/)[1] + CARD_CSS_BASE + RANK_CSS;
  const name = '/assets/site-' + (s.dir.includes('pokeca') || s.dir === 'honten/' ? 'pk' : 'ua') + '.css';
  if (!cssWritten.has(name)) {
    write(path.join(OUT, name), css);
    let h = 0x811c9dc5; for (let i = 0; i < css.length; i++) { h ^= css.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    cssWritten.set(name, name + '?v=' + h.toString(36));   // 中身が変わるとURLも変わる（長く保存してもらえるように）
  }
  return cssWritten.get(name);
}
const CARD_CSS_BASE = `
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
.cp-chart-top { margin-top: 12px; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 10px 12px; }
.cp-chart-top h2 { font-size: 14px; margin: 0 0 6px; }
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
/* ===== カード個別ページ：新しい見た目（紫ベース） ===== */
.cp { color: #1e1b2e; }
main.cp:not(.rk) { padding-top: 18px; }   /* パンくずとカード画像の間を、カード画像と価格の間と同じにする */
.cp-tbl a, .cp-same-h a { color: #5b3db3; }
.cp-cat a { display: inline-block; padding: 2px 10px; border-radius: 999px; background: #ede9fe; color: #5b3db3; font-weight: bold; font-size: 11.5px; }
.cp h1 { font-size: 20px; font-weight: 900; } .cp h1 span { font-size: 12px; font-weight: bold; color: #6b6780; white-space: nowrap; }
.cp-model { color: #6b6780; }
.cp-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; } .cp-tags span { padding: 2px 8px; border-radius: 6px; background: #f1eff7; font-size: 11px; font-weight: bold; }
.cp-img { border: 0; border-radius: 8px; box-shadow: 0 10px 24px rgba(30, 27, 46, .26); }
.cp-band { position: relative; margin-top: 14px; border-radius: 18px; background: linear-gradient(135deg, #5b3db3, #8b6fe0); color: #fff; padding: 14px 18px 16px; box-shadow: 0 8px 22px rgba(91, 61, 179, .28); }
.cp-band .cp-price { margin: 0; padding: 0; border: 0; background: none; display: block; }
.cp-band .cp-price span { font-size: 12px; font-weight: bold; color: #fff; }
.cp-band .cp-price b { display: block; font-size: 38px; font-weight: 900; line-height: 1.2; margin-top: 2px; color: #fff; font-variant-numeric: tabular-nums; }
.cp-band .cp-upd { position: absolute; top: 14px; right: 18px; margin: 0; font-size: 12px; font-weight: bold; color: #fff; }
.cp-band .cp-mv { margin-top: 8px; padding: 3px 10px; background: #fff; font-size: 12px; }
.cp-band .cp-mv.up { color: #dc2626; } .cp-band .cp-mv.down { color: #1f5aa8; }
.cp-fav { margin: 12px 0 0 !important; }
.cp-sts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
.cp-st { display: flex; align-items: center; gap: 6px; height: 44px; padding: 0 4px 0 8px; border-radius: 12px; background: #fff; border: 1px solid #e7e3f1; min-width: 0; }
.cp-st i { flex: none; font-style: normal; padding: 2px 9px; border-radius: 999px; color: #fff; font-size: 12px; font-weight: 900; } .cp-st i.h { background: #6d4aa6; } .cp-st i.n { background: #1f5aa8; }
.cp-st span { flex: 1; min-width: 0; font-size: 12px; font-weight: bold; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .cp-st span.on { color: #17694a; } .cp-st span.off { color: #6b6780; }
.cp-st a { flex: none; width: 36px; height: 36px; border-radius: 8px; background: #f1eff7; display: flex; align-items: center; justify-content: center; }
.cp-st a svg { width: 17px; height: 17px; fill: none; stroke: #3d3a52; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.cp-price.cp-off.cp-nq { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px 18px; border: 1.5px solid #d9d4e8; border-radius: 18px; background: #fff; text-align: left; }
.cp-price.cp-off.cp-nq > span { padding: 2px 9px; border-radius: 999px; background: #f1eff7; color: #6b6780; font-size: 11px; font-weight: bold; }
.cp-price.cp-off.cp-nq > b { color: #1e1b2e; font-size: 22px; line-height: 1.35; }
.cp-price.cp-off.cp-nq > small { margin: 0; font-size: 12.5px; line-height: 1.7; color: #3d3a52; }
.cp-price .cp-prev { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 10px; padding: 10px 12px; border-radius: 12px; background: #f8f6fc; }
.cp-prev i { flex: 1; min-width: 0; font-style: normal; font-size: 12px; color: #6b6780; line-height: 1.5; } .cp-prev u { display: block; text-decoration: none; font-size: 11px; } .cp-prev em { font-style: normal; font-size: 20px; font-weight: 900; color: #1e1b2e; white-space: nowrap; }
.cp-flow ol { list-style: none; margin: 10px 0 12px; padding: 0; counter-reset: fl; display: grid; gap: 10px; }
.cp-flow li { counter-increment: fl; position: relative; padding-left: 34px; min-height: 24px; } .cp-flow li:before { content: counter(fl); position: absolute; left: 0; top: 0; width: 24px; height: 24px; border-radius: 999px; background: #ede9fe; color: #5b3db3; font-size: 12px; font-weight: 900; display: flex; align-items: center; justify-content: center; }
.cp-flow li b { display: block; font-size: 13.5px; } .cp-flow li span { display: block; font-size: 12px; color: #6b6780; margin-top: 1px; line-height: 1.5; }
.cp-flow > a { display: flex; align-items: center; justify-content: center; height: 44px; border-radius: 12px; border: 1px solid #d9d4e8; color: #1e1b2e; font-size: 13px; font-weight: bold; text-decoration: none; }
.cp-stk { margin-top: 8px; border-radius: 14px; background: #fff; border: 1px solid #e7e3f1; overflow: hidden; }
.cp-stk .r { display: flex; align-items: center; gap: 8px; min-height: 50px; padding: 0 6px 0 10px; } .cp-stk .r + .r { border-top: 1px solid #f1eff7; }
.cp-stk .r > i { flex: none; font-style: normal; padding: 2px 9px; border-radius: 999px; color: #fff; font-size: 12px; font-weight: 900; } .cp-stk i.h { background: #6d4aa6; } .cp-stk i.n { background: #1f5aa8; }
.cp-stk .r > span { font-size: 12px; font-weight: bold; white-space: nowrap; } .cp-stk span.on { color: #17694a; } .cp-stk span.off { color: #6b6780; }
.cp-stk em { flex: 1; min-width: 0; display: flex; justify-content: flex-end; align-items: center; gap: 6px; font-style: normal; font-size: 11px; color: #6b6780; white-space: nowrap; }
.cp-stk em b { padding: 2px 9px; border-radius: 999px; font-size: 12px; } .cp-stk em b.in { background: #e3f4ec; color: #17694a; } .cp-stk em b.no { background: #f1eff7; color: #6b6780; font-weight: normal; }
.cp-stk .r > a { flex: none; width: 38px; height: 38px; border-radius: 8px; background: #f1eff7; display: flex; align-items: center; justify-content: center; }
.cp-stk svg { width: 17px; height: 17px; fill: none; stroke: #3d3a52; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.cp-stk p { margin: 0; padding: 8px 12px; background: #f8f6fc; border-top: 1px solid #f1eff7; font-size: 11px; color: #6b6780; line-height: 1.5; }
.cp-stk .lk { display: flex; align-items: center; gap: 8px; min-height: 46px; padding: 0 12px; border-top: 1px solid #f1eff7; color: #1e1b2e; font-size: 13px; font-weight: bold; text-decoration: none; }
.cp-stk .lk svg { stroke: #5b3db3; } .cp-stk .lk span { flex: 1; min-width: 0; } .cp-stk .lk i { font-style: normal; color: #9a96ab; font-size: 18px; }
.cp-chart-top, .cp-sec { border-color: #e7e3f1; border-radius: 16px; padding: 14px 16px; }
.cp-chart-top h2 { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; font-size: 16px; margin: 0 0 10px; }
.cp-chart-top h2 small { font-size: 11.5px; font-weight: normal; color: #6b6780; }
.cp-pd { display: flex; gap: 6px; margin-bottom: 8px; } .cp-pd button { flex: 1; height: 34px; border: 0; border-radius: 8px; background: #f1eff7; color: #3d3a52; font-size: 12px; font-weight: bold; font-family: inherit; cursor: pointer; }
.cp-pd button[aria-pressed="true"] { background: #6d4aa6; color: #fff; }
.cp-chart p { color: #3d3a52; }
.cp-tc { display: block; margin-top: 14px; border-radius: 14px; background: #fff; border: 1px solid #e7e3f1; overflow: hidden; color: #1e1b2e; text-decoration: none; box-shadow: 0 6px 20px rgba(91, 61, 179, .10); position: relative; }
.cp-tc img { display: block; width: 100%; aspect-ratio: 2.8 / 1; object-fit: cover; background: #e4e0ee; }
.cp-tc .tx { display: block; padding: 12px 60px 12px 14px; } .cp-tc b { display: block; font-size: 15px; font-weight: 900; line-height: 1.4; } .cp-tc small { display: block; font-size: 11px; color: #6b6780; margin-top: 2px; }
.cp-tc .ar { position: absolute; right: 14px; bottom: 14px; width: 36px; height: 36px; border-radius: 999px; background: linear-gradient(135deg, #5b3db3, #8b6fe0); color: #fff; font-size: 22px; font-weight: bold; display: flex; align-items: center; justify-content: center; line-height: 1; padding-bottom: 3px; box-sizing: border-box; }
.cp-strip a { border-color: #e7e3f1; border-radius: 12px; color: #1e1b2e; }
.cp-strip a.all, .cp-btns a:not(.sub) { background: linear-gradient(135deg, #5b3db3, #8b6fe0); border-color: transparent; } .cp-strip a.all span { color: rgba(255, 255, 255, .85); }
.cp-lk { margin-top: 6px; border-radius: 14px; background: #fff; border: 1px solid #e7e3f1; overflow: hidden; }
.cp-lk a { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 6px 14px; color: #1e1b2e; text-decoration: none; font-size: 13px; font-weight: bold; line-height: 1.45; }
.cp-lk a + a { border-top: 1px solid #f1eff7; } .cp-lk span { flex: 1; min-width: 0; } .cp-lk i { font-style: normal; color: #9a96ab; font-size: 18px; }
.cp-btns a { border-radius: 12px; } .cp-btns a.sub { color: #1e1b2e; border-color: #d9d4e8; }
.cp-tbl th { color: #6b6780; } .cp-tbl th, .cp-tbl td { border-top-color: #f1eff7; } .cp-note ul { color: #3d3a52; }
@media (max-width: 560px) {
  .cp-top { grid-template-columns: 120px minmax(0, 1fr); column-gap: 14px; align-items: center; }
  .cp-info { align-self: center; }
  .cp h1 { font-size: 19px; }
  .cp-band .cp-price { display: block; margin: 0; } .cp-band .cp-price b { font-size: 36px; }
}
`;

// （CARD_CSS は RANK_CSS を足したもの。下で定義）
// 推移グラフ（SVG）。h = [[日付の番号, 価格]...]、days = 日付の一覧
function historySvg(h, days, now, lastDays) {
  let pts = h.map(([di, p]) => [new Date(days[di] + 'T00:00:00+09:00').getTime(), p]);
  const todayMs = new Date(TODAY + 'T00:00:00+09:00').getTime();
  if (typeof now === 'number' && (!pts.length || pts[pts.length - 1][0] < todayMs)) pts.push([todayMs, now]);
  if (lastDays) {   // 直近 lastDays 日だけ。始まりの日の価格は、それより前の最後の記録を引き継ぐ
    const from = todayMs - lastDays * 864e5, before = pts.filter(p => p[0] <= from).pop();
    if (!before) return '';   // 記録がその期間より短い（「すべて」と同じになる）ので出さない
    pts = [[from, before[1]]].concat(pts.filter(p => p[0] > from));
  }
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
    `<path d="${d} V${(H - B).toFixed(1)} H${X(x0).toFixed(1)} Z" fill="${col}" opacity=".08"/>` +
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

// ---------- お気に入り：一覧ページ用のカードデータ（/data/fav/<番号>.json）----------
// キー＝カードページの場所（例：akiba2/ua/c/10429）。値＝[名前, レアリティ, 型番, 画像, 価格|null, 7日分の価格(8点), 店, ページ]
const FAV = new Map();
let FAV_START = Infinity;   // 価格の記録がいちばん古い日
const dayNum = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || '')); return m ? Math.round(Date.UTC(+m[1], m[2] - 1, +m[3]) / 864e5) : 0; };
function favHash(k) { let h = 5381; for (let i = 0; i < k.length; i++) h = ((h * 33) ^ k.charCodeAt(i)) >>> 0; return h % 64; }
function favCollect(s, c, H, days) {
  const key = cardUrl(s, c).replace(/^\/|\/$/g, '');
  const price = !c.retired && !c.catalog && typeof c.price === 'number' ? c.price : null;
  let sp = null;
  if (H && H.length && days) {
    sp = [];
    for (let i = 7; i >= 1; i--) sp.push(priceAt(H, days, daysBefore(i)));
    sp.push(price != null ? price : priceAt(H, days, TODAY));
  }
  // 9番目：価格が変わった日の記録 [[日の番号, 価格]...]（資産推移のグラフ用。日の番号＝1970/1/1からの日数）
  const hist = H && H.length && days ? H.map(([di, p]) => [dayNum(days[di]), p]).filter(x => x[0] > 0 && typeof x[1] === 'number') : null;
  if (hist && hist.length && hist[0][0] < FAV_START) FAV_START = hist[0][0];
  const row = [c.name, c.rarity || '', c.model || '', c.imageUrl ? small(c.imageUrl, 160) : '', price, sp, s.shop, s.page || ''];
  if (hist && hist.length) row.push(hist);
  FAV.set(key, row);
}
function writeFavData() {
  const shards = Array.from({ length: 64 }, () => ({}));
  for (const [k, v] of FAV) shards[favHash(k)][k] = v;
  shards.forEach((o, i) => write(path.join(OUT, 'data', 'fav', i + '.json'), JSON.stringify({ updated: TODAY, start: isFinite(FAV_START) ? FAV_START : dayNum(TODAY), cards: o })));
  console.log(`  お気に入り用データ：${FAV.size}枚`);
}
// カードページの「お気に入りに追加」ボタン
const FAV_BTN_JS = `(function(){var b=document.getElementById('cpFav');if(!b)return;var k=b.getAttribute('data-k'),on=false,inn=/(^|; )ls_in=1/.test(document.cookie);
function show(){document.getElementById('cpFavI').textContent=on?'♥':'♡';document.getElementById('cpFavT').textContent=on?'お気に入りに登録済み':'お気に入りに追加';b.style.background=on?'#d6336c':'#fff';b.style.color=on?'#fff':'#d6336c';}
if(inn){var c=null;try{c=JSON.parse(sessionStorage.getItem('favk')||'null')}catch(e){}
 var use=function(ks){on=ks.indexOf(k)>=0;show()};
 if(c&&Date.now()-c.t<300000)use(c.k);else fetch('/api/fav',{credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(j){if(!j)return;var ks=j.items.map(function(x){return x.k});try{sessionStorage.setItem('favk',JSON.stringify({t:Date.now(),k:ks}))}catch(e){}use(ks)}).catch(function(){});}
b.addEventListener('click',function(){
 if(!inn){if(window.Fav){Fav.login();return}try{localStorage.setItem('ls_next',location.pathname)}catch(e){}location.href='/login/?next='+encodeURIComponent(location.pathname);return}
 b.disabled=true;fetch('/api/fav/set',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({k:k,on:!on})}).then(function(r){return r.json().then(function(j){return[r,j]})}).then(function(x){b.disabled=false;
  if(x[0].status===401){location.href='/login/?next='+encodeURIComponent(location.pathname);return}
  if(!x[0].ok){document.getElementById('cpFavT').textContent=x[1].error||'エラーが起きました';return}on=x[1].on;show();try{sessionStorage.removeItem('favk')}catch(e){}}).catch(function(){b.disabled=false})});})();`;

// ---------- カード1枚のページ ----------
const MAP_URL = { h: 'https://www.google.com/maps/search/?api=1&query=%E3%83%AD%E3%83%BC%E3%83%AA%E3%82%A8%E6%9C%AC%E8%88%97AKIHABARA%20%E5%A4%96%E7%A5%9E%E7%94%B03-16-13', n: 'https://www.google.com/maps/search/?api=1&query=%E3%83%AD%E3%83%BC%E3%83%AA%E3%82%A8%E6%9C%AC%E8%88%97%20AKIHABARA2%E5%8F%B7%E5%BA%97' };   // トップページの「Googleマップ」と同じ行き先
function cardPage(s, shops, c, updated, cssPath) {
  const { base, shop, page, tpl } = s;
  const t = c.title;
  const nameR = c.name + (c.rarity ? '（' + c.rarity + '）' : '');
  const url = cardUrl(s, c);
  const tUrl = t.urlSafe ? titleUrl(s, t) : base;
  const priceStr = fmtPrice(c.price) || '要問い合わせ';
  const isUa = s.dir.includes('ua');
  const als = isUa ? aliasesOf(c) : [];
  const ch = charaOf(s, c);
  const isPsa = /PSA/.test(t.name);
  const pg = psaOf(s, c);
  const title = `${isUa ? titleName(c) : nameR} ${c.model}${isPsa ? ' PSA10' : ''} 買取価格｜${s.game}｜${shop}`;
  const H = s.histData && s.histData.cards && s.histData.cards[keyOf(c)];
  const days = s.histData && s.histData.days;
  let moveTxt = '', badge = '';
  const R = !!c.retired;
  const lastStr = fmtPrice(c.price);
  favCollect(s, c, H, days);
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
  const tAl = isUa ? titleAliases(t.name) : [];
  const descA = desc + (als.length ? `（${als.join('・')}）` : '') + (tAl.length ? `作品の略称：${tAl.join('・')}。` : '');
  const chart = H && days ? historySvg(H, days, R ? undefined : c.price) : '';
  // 期間の切り替え（7日・30日・90日・すべて）。記録がその期間より短いものは出さない
  const spans = chart && !R ? [[7, '7日'], [30, '30日'], [90, '90日']].map(([n, l]) => [n, l, historySvg(H, days, c.price, n)]).filter(x => x[2]) : [];
  const chartHtml = !chart ? '' : !spans.length ? chart
    : `<div class="cp-pd" role="group" aria-label="期間">${spans.map(([n, l]) => `<button type="button" data-p="${n}" aria-pressed="false">${l}</button>`).join('')}<button type="button" data-p="all" aria-pressed="true">すべて</button></div>` +
      `<div data-pc="all">${chart}</div>${spans.map(([n, , svg]) => `<div data-pc="${n}" hidden>${svg}</div>`).join('')}`;
  const hv = H && H.length ? H.map(x => x[1]).concat(typeof c.price === 'number' && !R ? [c.price] : []) : [];
  const hiLo = hv.length > 1 && Math.max(...hv) !== Math.min(...hv) ? `<small>最高 ${yen(Math.max(...hv))}／最低 ${yen(Math.min(...hv))}</small>` : '';
  // 本店・2号店のどちらで買取中か（同じ種類の買取表どうしで、型番・レアリティ・名前が同じカードを探す）
  const mrn = x => [x.model, x.rarity, x.name].map(v => String(v ?? '').trim()).join('|');
  const pairDir = { 'honten/': 'akiba2/pokeca/', 'akiba2/pokeca/': 'honten/', 'honten/ua/': 'akiba2/ua/', 'akiba2/ua/': 'honten/ua/' }[s.dir];
  const other = shops.find(o => o.dir === pairDir);
  const onHere = !R && !c.catalog, onOther = !!(other && other.byMRN && other.byMRN.has(mrn(c)));
  const stRow = [['本店', 'h', MAP_URL.h], ['2号店', 'n', MAP_URL.n]].map(([nm, k, map]) => {
    const on = (s.store === nm) ? onHere : onOther;
    return `<div class="cp-st"><i class="${k}">${nm}</i><span class="${on ? 'on' : 'off'}">${on ? '● 買取中' : '掲載なし'}</span><a href="${map}" target="_blank" rel="noopener" aria-label="${nm}への行き方（Googleマップ）"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.6"/></svg></a></div>`;
  }).join('');
  // ユニアリ：店頭在庫（在庫データがあるときだけ、買取の行に枚数を足す）
  const se = STOCK && s.dir.includes('ua') ? STOCK.map.get(c.slug) : null;
  const stT = STOCK && s.dir.includes('ua') ? (se ? se.t : STOCK.titles.find(x => x.name === t.name)) : null;
  const stk = STOCK && s.dir.includes('ua') ? `<div class="cp-stk" aria-label="店舗ごとの買取と在庫">` + [['本店', 'h', MAP_URL.h], ['2号店', 'n', MAP_URL.n]].map(([nm, k, map]) => {
    const on = (s.store === nm) ? onHere : onOther, q = se ? se[k] : 0;
    return `<div class="r"><i class="${k}">${nm}</i><span class="${on ? 'on' : 'off'}">${on ? '● 買取中' : '掲載なし'}</span><em>店頭在庫<b class="${q ? 'in' : 'no'}">${q ? q + '枚' : 'なし'}</b></em><a href="${map}" target="_blank" rel="noopener" aria-label="${nm}への行き方（Googleマップ）">${ZK_PIN}</a></div>`;
  }).join('') + `<p>在庫は${STOCK.when}時点。販売価格は店頭でご確認ください。</p><a class="lk" href="${stT ? stT.url : '/zaiko/'}">${ZK_BOX}<span>${stT ? esc(t.name) + 'の' : 'ユニアリの'}店頭在庫を見る</span><i aria-hidden="true">›</i></a></div>` : '';
  const links = [rankUrl(s, t) ? [rankUrl(s, t), `${t.name}の当たりランキングを見る`] : null, ch ? [ch.url, `${ch.name}のカードをすべて見る（全${ch.cards.length}種）`] : null,
    s.psa && isPsa ? [base + 'psa10/', 'PSA10 高額買取ランキングを見る'] : null].filter(Boolean).concat(pg.map(g => [g.url, `${g.key}のPSA10買取価格をすべて見る（全${g.cards.length}種）`]));
  // 同じタイトルの高額カード
  const sameAll = s.data.cards[t.name] || [];
  const rel = sameAll.filter(x => x !== c && x.slug !== c.slug)
    .sort((a, b) => (typeof b.price === 'number' ? b.price : -1) - (typeof a.price === 'number' ? a.price : -1)).slice(0, 20);
  // 買取表に載っていないカード：ほかに見るものを足す（APカードはほかの作品のAP、キャラのカードは同じキャラのほかのカード）
  let more = [], moreH = '', moreU = '';
  if (R && isUa) {
    if (isAP(c.rarity)) { more = s.list.filter(x => isAP(x.rarity) && x.title.name !== t.name && typeof x.price === 'number').sort((a, b) => b.price - a.price).slice(0, 12); moreH = 'ほかの作品のAPカード'; }
    else if (ch) { more = ch.cards.filter(x => x.slug !== c.slug).slice(0, 12); moreH = ch.name + 'のほかのカード'; moreU = ch.url; }
  }
  let head = cardHead(tpl, { title, desc: descA, url: c.canon || url, image: c.imageUrl ? small(c.imageUrl, 600) : '', cssPath,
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
      <h1>${esc(nameR)} <span>買取価格</span></h1>
      <p class="cp-model">${esc(c.model)}</p>
      <p class="cp-tags">${c.rarity ? `<span>${esc(c.rarity)}</span>` : ''}${isPsa ? '<span>PSA10</span>' : ''}<span>${esc(s.short || 'ポケカ')}</span></p>
    </div>
    <div class="cp-buy">
      ${R ? `<div class="cp-price cp-off cp-nq" id="cpBox"><span id="cpLabel">いまは買取表に掲載なし</span><b id="cpPrice">店頭で査定します</b><small id="cpOffNote">お持ちの方は、本店・2号店どちらでも査定できます（予約不要）。価格は、カードの状態と相場を見てその場でお伝えします。${!c.catalog && lastStr ? `<span class="cp-prev"><i>前回の買取価格<u>${jdate(c.lastDate)} まで掲載</u></i><em>${esc(lastStr)}</em></span>` : ''}</small></div>`
      : `<div class="cp-band"><div class="cp-price" id="cpBox"><span id="cpLabel">ローリエ本舗の買取価格</span><b id="cpPrice">${esc(priceStr)}</b></div>
      <p class="cp-upd" id="cpUpd">${jdate(updated)} 更新</p>${badge}</div>`}
      <button type="button" class="cp-fav" id="cpFav" data-k="${esc(cardUrl(s, c).replace(/^\/|\/$/g, ''))}" style="display:flex;align-items:center;justify-content:center;gap:6px;width:100%;height:46px;margin:10px 0 4px;border:1.5px solid #f0b4c0;border-radius:12px;background:#fff;color:#d6336c;font-size:15px;font-weight:800;font-family:inherit;cursor:pointer"><span id="cpFavI" aria-hidden="true">♡</span><span id="cpFavT">お気に入りに追加</span></button>
      ${stk || `<div class="cp-sts" aria-label="買取している店舗">${stRow}</div>`}
      ${chart || !c.catalog ? `<section class="cp-chart cp-chart-top" aria-labelledby="cpChartH"><h2 id="cpChartH">${R ? 'これまでの買取価格' : '買取価格の推移'}${hiLo}</h2>${chartHtml || '<p>まだ推移の記録がありません。毎日の買取価格を記録しています。</p>'}${moveTxt ? `<p>${esc(moveTxt)}</p>` : ''}</section>` : ''}
      <a class="cp-tc" href="${tUrl}">${t.img ? `<img src="${esc(small(t.img, 720))}" alt="${esc(t.name)}" loading="lazy" decoding="async" onerror="this.remove()">` : ''}<span class="tx"><b>${esc(t.name)}の買取表を見る</b><small>全${sameAll.length}種のカードを掲載</small></span><span class="ar" aria-hidden="true">›</span></a>
    </div>
  </div>
  ${rel.length ? `<section class="cp-same" aria-labelledby="cpSameH"><div class="cp-same-h"><h2 id="cpSameH">${R ? esc(t.name) + 'で、いま買取中のカード' : '同じ作品のカードの買取価格'}</h2><a href="${tUrl}">すべて見る ›</a></div>
    <div class="cp-strip">${rel.map(x => `<a href="${cardUrl(s, x)}"><span class="im">${x.imageUrl ? `<img src="${esc(small(x.imageUrl, 200))}" alt="${esc(x.name)}" loading="lazy" decoding="async">` : ''}</span>` +
      `<span class="n">${esc(x.name)}${x.rarity ? '（' + esc(x.rarity) + '）' : ''}</span><b>${esc(fmtPrice(x.price) || '要問い合わせ')}</b></a>`).join('')}` +
      `<a class="all" href="${tUrl}"><span>${esc(t.name)}</span><b>全${sameAll.length}種を見る ›</b></a></div>${links.length ? `<div class="cp-lk">${links.map(([u, l]) => `<a href="${u}"><span>${esc(l)}</span><i aria-hidden="true">›</i></a>`).join('')}</div>` : ''}</section>` : ''}
  ${!rel.length && links.length ? `<div class="cp-lk" style="margin-top:18px">${links.map(([u, l]) => `<a href="${u}"><span>${esc(l)}</span><i aria-hidden="true">›</i></a>`).join('')}</div>` : ''}
  ${more.length ? `<section class="cp-same" aria-labelledby="cpMoreH"><div class="cp-same-h"><h2 id="cpMoreH">${esc(moreH)}</h2>${moreU ? `<a href="${moreU}">すべて見る ›</a>` : ''}</div>
    <div class="cp-strip">${more.map(x => `<a href="${cardUrl(s, x)}"><span class="im">${x.imageUrl ? `<img src="${esc(small(x.imageUrl, 200))}" alt="${esc(x.name)}" loading="lazy" decoding="async">` : ''}</span>` +
      `<span class="n">${esc(isAP(x.rarity) ? titleName(x) : x.name + (x.rarity ? '（' + x.rarity + '）' : ''))}</span><b>${esc(fmtPrice(x.price) || '店頭で査定')}</b></a>`).join('')}</div></section>` : ''}
  ${R ? `<section class="cp-sec cp-flow"><h2>査定の流れ</h2><ol><li><b>お店に持ち込む</b><span>予約不要。本店・2号店どちらでも査定できます</span></li><li><b>その場で査定</b><span>カードの状態と相場を見て、価格をお伝えします</span></li><li><b>現金でお支払い</b><span>金額に納得いただけたら、その場でお支払いします（高額の場合は振込）</span></li></ol><a href="/kaitori/">買取の流れ・必要なものを見る ›</a></section>` : ''}
  <section class="cp-sec"><h2>カード情報</h2><table class="cp-tbl">
    <tr><th>カード名</th><td>${esc(c.name)}</td></tr>
    ${als.length ? `<tr><th>別の呼び方</th><td>${als.map(esc).join('／')}</td></tr>` : ''}
    ${ch ? `<tr><th>キャラ</th><td><a href="${ch.url}">${esc(ch.name)}のカード一覧（全${ch.cards.length}種）</a></td></tr>` : ''}
    ${pg.length ? `<tr><th>キャラ・ポケモン</th><td>${pg.map(g => `<a href="${g.url}">${esc(g.key)}のPSA10一覧</a>`).join('／')}</td></tr>` : ''}
    ${isPsa ? '<tr><th>状態</th><td>PSA10（鑑定品）</td></tr>' : ''}
    ${c.rarity ? `<tr><th>レアリティ</th><td>${esc(c.rarity)}</td></tr>` : ''}
    ${c.model ? `<tr><th>型番</th><td>${esc(c.model)}</td></tr>` : ''}
    <tr><th>収録・区分</th><td><a href="${tUrl}">${esc(isUa ? withAlias(t.name) : t.name)}</a></td></tr>
    <tr><th>買取店舗</th><td>${esc(shop)}</td></tr>
    ${STOCK && isUa ? `<tr><th>店頭在庫</th><td>${se ? [se.h ? '本店に' + se.h + '枚' : '', se.n ? '2号店に' + se.n + '枚' : ''].filter(Boolean).join('・') + '（' + STOCK.when + '時点）' : 'なし'}</td></tr>` : ''}
    <tr><th>買取価格</th><td><b id="cpPrice2">${c.catalog ? '掲載なし（店頭で査定）' : R ? '掲載なし（最終 ' + esc(lastStr || '—') + '・' + jdate(c.lastDate) + '時点）' : esc(priceStr)}</b></td></tr>
  </table></section>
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
      if (box && box.classList.contains('cp-off')) { box.classList.remove('cp-off'); document.getElementById('cpLabel').textContent = 'ローリエ本舗の買取価格'; if (note) note.remove(); }
      if (raw.updated && document.getElementById('cpUpd')) document.getElementById('cpUpd').textContent = new Date(raw.updated).toLocaleDateString('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit' }) + ' 更新';
    }).catch(function () {});
  })();
</script>
<script>(function(){var g=document.querySelector('.cp-pd');if(!g)return;g.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;var p=b.getAttribute('data-p');[].forEach.call(g.children,function(x){x.setAttribute('aria-pressed',x===b)});[].forEach.call(document.querySelectorAll('[data-pc]'),function(d){d.hidden=d.getAttribute('data-pc')!==p})})})();</script>
<script src="/fav.js"></script>
<script>${FAV_BTN_JS}</script>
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
  h = h.replace(/<script src="\/(analytics|search)\.js"><\/script>\s*/g, '');   // カード・ランキングのページでは使わない（読み込みを軽く）
  h = setHead(h, { title, desc, url, image: image || undefined, type: 'article' });
  h = h.replace(/<script type="application\/ld\+json" id="ldCrumbs">[\s\S]*?<\/script>/, `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`);
  return h + '</head>';
}

// ---------- 相場まとめ ----------
const SOUBA_ART = new Map();   // 記事ID → 記事の中身（トップの「今週の値上がりカード」で10枚出すのに使う）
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
    SOUBA_ART.set(meta.id, a);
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
// トップページ：店舗カードのすぐ下に出す「ユニアリの店頭在庫」
function homeStock() {
  const list = (STOCK.news.length >= 3 ? STOCK.news : [...STOCK.map.values()].sort((a, b) => a.d < b.d ? 1 : -1)).slice(0, 10);
  const pill = (nm, k, on) => `<i class="${k}${on ? '' : ' off'}">${nm}</i>`;
  return `<style>.hz{margin-top:26px;padding:16px;border-radius:20px;background:#fff;box-shadow:0 6px 20px rgba(91,61,179,.10)}.hz i{font-style:normal}
.hz-h{display:flex;align-items:center;gap:10px}.hz-ic{flex:none;width:40px;height:40px;border-radius:12px;background:linear-gradient(135deg,#5b3db3,#2f63b8);display:flex;align-items:center;justify-content:center}.hz-ic svg{width:22px;height:22px;fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.hz-h div{flex:1;min-width:0}.hz-h h2{margin:0;font-size:17px;color:#1e1b2e}.hz-h small{display:block;font-size:11px;color:#6b6780;margin-top:1px}.hz-h em{flex:none;font-style:normal;padding:3px 9px;border-radius:999px;background:#e3f4ec;color:#17694a;font-size:11px;font-weight:800;white-space:nowrap}
.hz-l{font-size:12px;font-weight:800;color:#3d3a52;margin:12px 0 8px}.hz-r{display:flex;gap:10px;overflow-x:auto;margin:0 -16px;padding:0 16px 4px;scrollbar-width:none}.hz-r::-webkit-scrollbar{display:none}
.hz-c{position:relative;flex:none;width:92px;display:flex;flex-direction:column;gap:5px;color:#1e1b2e;text-decoration:none}.hz-c .im{display:block;aspect-ratio:5/7;border-radius:8px;background:#f1eff7;overflow:hidden;box-shadow:0 3px 8px rgba(30,27,46,.12)}.hz-c img{width:100%;height:100%;object-fit:contain;display:block}
.hz-c u{position:absolute;top:5px;left:5px;padding:1px 6px;border-radius:5px;background:#dc2626;color:#fff;font-size:9px;font-weight:900;text-decoration:none}.hz-c b{font-size:11px;line-height:1.35;height:2.7em;overflow:hidden}.hz-c span.p{display:flex;gap:3px}
.hz-c i{padding:1px 6px;border-radius:999px;font-size:9px;font-weight:900;color:#fff;white-space:nowrap}.hz i.h{background:#6d4aa6}.hz i.n{background:#1f5aa8}.hz i.off{background:#f1eff7;color:#b4b0c4}
.hz-b{margin-top:12px;height:48px;display:flex;align-items:center;justify-content:center;gap:6px;border-radius:12px;background:linear-gradient(135deg,#5b3db3,#2f63b8);color:#fff !important;font-size:14px;font-weight:800;text-decoration:none}
@media(min-width:900px){.hz{margin-top:44px;padding:24px}.hz-h h2{font-size:22px}.hz-c{width:120px}.hz-b{max-width:360px;margin-left:auto;margin-right:auto}}</style>
<section class="hz" aria-labelledby="hz-h"><div class="hz-h"><span class="hz-ic">${ZK_BOX}</span><div><h2 id="hz-h">ユニアリの店頭在庫</h2><small>本店・2号店あわせて${STOCK.map.size.toLocaleString('ja-JP')}種</small></div><em>毎日更新</em></div>
<p class="hz-l">${STOCK.news.length >= 3 ? '新しく入ったカード' : '在庫のあるカード'}</p><div class="hz-r">${list.map(e => `<a class="hz-c" href="${esc(e.url)}"><span class="im">${e.c.imageUrl ? `<img src="${esc(small(e.c.imageUrl, 240))}" alt="${esc(e.c.name)}" loading="lazy" decoding="async">` : ''}</span>${e.isNew ? '<u>NEW</u>' : ''}<b>${esc(e.c.name)}${e.c.rarity ? '（' + esc(e.c.rarity) + '）' : ''}</b><span class="p">${pill('本店', 'h', e.h)}${pill('2号店', 'n', e.n)}</span></a>`).join('')}</div>
<a class="hz-b" href="/zaiko/">在庫をすべて見る ›</a></section>`;
}
function buildHome(shops, souba, notice) {
  const p = path.join(OUT, 'index.html');
  let h = read(p);
  if (!h.includes('<div id="homeSeo"></div>')) { console.warn('  トップページに homeSeo がありません'); return; }
  const by = dir => shops.find(s => s.dir === dir);
  const nigoUa = by('akiba2/ua/'), honUa = by('honten/ua/'), honPk = by('honten/');
  const shopTag = s => `<span class="hs-shop ${s.store === '本店' ? 'h' : 'n'}">${s.store}</span>`;
  const nameR = c => esc(c.name) + (c.rarity ? '（' + esc(c.rarity) + '）' : '');
  const priced = s => s ? s.list.filter(c => typeof c.price === 'number' && c.price > 0).sort((a, b) => b.price - a.price) : [];
  let out = STOCK ? homeStock() : '';   // 「はじめての方へ」「抽選」のバナーはトップから外した（入口は下のタブ・メニュー・フッター・買取表ページに置く）

  // 1) 今週の値上がりカード（相場まとめの最新の週から）：ユニオンアリーナ／ポケカのタブ
  const lat = (souba && souba.latest) || {};
  const upRow = (k, defShop, id, hidden) => {
    // 一覧の「最新」には上位3枚しか入っていないので、記事の中身（10枚）があればそちらを使う
    const short = (lat[k] && lat[k].up) || [], art = lat[k] && SOUBA_ART.get(lat[k].id);
    const src = art && (art.up || []).length > short.length ? art.up : short;
    const items = src.slice(0, 10).map(x => {
      const s = shops.find(o => o.base === x.bs) || defShop;
      if (!s) return '';
      const c = s.byMRN.get([x.m, x.r, x.n].map(v => String(v ?? '').trim()).join('|'));
      const img = x.img || (short.find(y => y.m === x.m && y.n === x.n && y.r === x.r) || {}).img || (c && c.imageUrl) || '';
      return `<a class="hs-up" href="${c ? cardUrl(s, c) : s.base}"><span class="im">${img ? `<img src="${esc(small(img, 280))}" alt="${esc(x.n)}" loading="lazy" decoding="async">` : ''}<span class="d">▲ +${yen(x.d)}</span></span>` +
        `<span class="tx"><span class="t">${esc(x.ct || '')}</span><span class="n">${esc(x.n)}${x.r ? '（' + esc(x.r) + '）' : ''}</span><span class="p">${yen(x.p)}</span></span></a>`;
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
    const img = (c, w) => c.imageUrl ? `<img src="${esc(small(c.imageUrl, w))}" alt="" loading="lazy" decoding="async">` : '<img alt="">';
    const meta = c => `<span class="m">${esc(c.title.name)}｜${esc(c.model)}</span>`;
    const [c1, ...rest] = list;
    const more = s && s.rank && s.rank.size ? `<a class="hs-more" href="${s.base}rank/">作品別の当たりランキングを見る ›</a>` : s && s.psa ? `<a class="hs-more" href="${s.base}psa10/">PSA10 高額買取ランキングを見る ›</a>` : '';
    return `<div id="${id}" class="hs-rk"${hidden ? ' hidden' : ''}>` +
      (c1 ? `<a class="hs-r1" href="${cardUrl(s, c1)}">${img(c1, 280)}<span class="tx"><span class="no">1位</span><span class="n">${nameR(c1)}</span>${meta(c1)}<b>${esc(fmtPrice(c1.price))}</b></span></a>` : '') +
      (rest.length ? `<div class="hs-box"><ol class="hs-rank" start="2">${rest.map((c, i) => `<li><span class="no">${i + 2}</span>${img(c, 120)}` +
        `<a href="${cardUrl(s, c)}"><span class="n">${nameR(c)}</span>${meta(c)}</a><b>${esc(fmtPrice(c.price))}</b></li>`).join('')}</ol></div>` : '') + more + `</div>`;
  };
  if (nigoUa || honPk) {
    out += `<section class="hs" aria-labelledby="hs-rank"><div class="hs-h"><h2 id="hs-rank">高額買取ランキング</h2><span class="hs-date">${jdate(TODAY)} 更新</span></div>` +
      `<div class="hs-tabs" role="group" aria-label="種類"><button type="button" data-tab="hsRankUa" aria-pressed="true">ユニオンアリーナ</button><button type="button" data-tab="hsRankPk" aria-pressed="false">ポケカ</button></div>` +
      rank(nigoUa, 'hsRankUa', false) + rank(honPk, 'hsRankPk', true) + `</section>`;
  }

  // 3) 人気の作品から探す（店舗タブ。カードの種類が多い順）
  const works = list => list.slice(0, 6).map(({ s, t, n }) => rankUrl(s, t)
    ? `<div class="hs-w"><a href="${titleUrl(s, t)}"><span class="n">${esc(t.name)}</span><span class="c">${n}種のカードを買取中</span></a><a class="rk" href="${rankUrl(s, t)}">当たりランキング ›</a></div>`
    : `<a href="${titleUrl(s, t)}"><span class="n">${esc(t.name)}</span><span class="c">${n}種のカードを買取中</span></a>`).join('');
  const top = (...ss) => ss.filter(Boolean).flatMap(s => s.data.titles.filter(t => t.urlSafe).map(t => ({ s, t, n: (s.data.cards[t.name] || []).length })))
    .filter(x => x.n > 0).sort((a, b) => b.n - a.n);
  const wN = top(nigoUa), wH = top(honPk, honUa);
  if (wN.length || wH.length) {
    out += `<section class="hs" aria-labelledby="hs-works"><div class="hs-h"><h2 id="hs-works">人気の作品から探す</h2></div>` +
      `<div class="hs-tabs st" role="group" aria-label="店舗"><button type="button" data-tab="hsWorksN" aria-pressed="true">2号店（ユニアリ）</button><button type="button" data-tab="hsWorksH" aria-pressed="false">本店（ユニアリ・ポケカ）</button></div>` +
      `<div class="hs-works" id="hsWorksN">${works(wN)}</div><div class="hs-works" id="hsWorksH" hidden>${works(wH)}</div></section>`;
  }

  h = h.replace('<div id="homeSeo"></div>', `<div id="homeSeo">${out}</div>`);
  // お知らせ（スプレッドシートに「表示」で書いた1件目だけ。無ければ帯ごと出さない）
  if (notice && notice.text) {
    const inner = `<span class="lb">お知らせ</span><span class="t">${esc(notice.text)}</span>`;
    const ext = /^https?:/.test(notice.url || '') && !String(notice.url).startsWith(ORIGIN);
    h = h.replace('<div id="homeNotice"></div>', `<div id="homeNotice">` + (notice.url
      ? `<a class="hs-nt" href="${esc(notice.url)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${inner}<i aria-hidden="true">›</i></a>` : `<div class="hs-nt">${inner}</div>`) + `</div>`);
  }
  write(p, h);
}

// ---------- 店頭在庫（ユニアリ）。POSの在庫をスプレッドシート経由で受け取る（api=stock） ----------
// 受け取るのは ［masterのID, 本店の枚数, 2号店の枚数, 入庫日］ だけ（販売金額・原価はスプレッドシートの外に出さない）
// 取れないとき・1週間以上古いときは、在庫ページも入口も作らない
let STOCK = null;
const ZK_NEW_DAYS = 3;   // 入庫からこの日数までを「新入荷」にする
const zkHash = k => { let h = 0x811c9dc5; for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return 'k' + h.toString(36); };
// レア度の高い順（一覧の並び用）。表にないレアリティは、★の数が多いほど前・★なしは後ろに置く
const ZK_RARE = ['OBC', 'UR', 'SP', 'SR★★★', 'SR★★', 'SR★', 'AP★★', 'AP★', 'SR', 'AP', 'R★★★', 'R★★', 'R★', 'U★★★', 'U★★', 'U★', 'C★★★', 'C★★', 'C★', 'PR', 'R', 'U', 'C'];
function zkRare(r) {
  r = String(r || '').trim().replace(/☆/g, '★').replace(/^Pc\s*/i, '');   // PcSR などは SR と同じ位置
  const i = ZK_RARE.indexOf(r);
  if (i >= 0) return i;
  if (!r) return 999;
  const stars = (r.match(/★/g) || []).length;
  return stars ? 9.5 - Math.min(stars, 3) * 0.1 : 19.5;   // ★つきは SR の前後、★なしは PR の前後
}
function setupStock(shops, raw) {
  if (!raw || !Array.isArray(raw.items) || !raw.items.length) { console.log('  店頭在庫：データなし（在庫ページは作りません）'); return; }
  const n2 = shops.find(x => x.dir === 'akiba2/ua/'), hu = shops.find(x => x.dir === 'honten/ua/');
  if (!n2) return;
  const upd = raw.updated && !isNaN(new Date(raw.updated)) ? new Date(raw.updated) : NOW;
  if (NOW - upd > 7 * 864e5) { console.warn('  店頭在庫：データが1週間以上前のものです（在庫ページは作りません）'); return; }
  const jst = new Date(upd.getTime() + 9 * 3600e3), day = jst.toISOString().slice(0, 10);
  const from = new Date(jst.getTime() - ZK_NEW_DAYS * 864e5).toISOString().slice(0, 10);
  const all = new Map();
  for (const c of [...n2.list, ...(n2.retired || []), ...(n2.catalog || [])]) all.set(c.slug, c);
  const map = new Map(), titles = new Map(); let lost = 0;
  for (const it of raw.items) {
    const slug = String(it[0]), h = Math.max(0, Math.floor(Number(it[1]) || 0)), n = Math.max(0, Math.floor(Number(it[2]) || 0));
    const own = all.has(slug) ? n2 : (hu && hu.byKey.has(slug) ? hu : null);
    if (!own) { lost++; continue; }
    if (h + n <= 0) continue;
    const c = own === n2 ? all.get(slug) : hu.byKey.get(slug), d = String(it[3] || '').slice(0, 10);
    const tn = (c.title && c.title.name) || 'そのほか';
    let t = titles.get(tn);
    if (!t) { const src = n2.data.titles.find(x => x.name === tn) || c.title || {};
      t = { name: tn, img: src.img || '', slug: src.urlSafe ? src.slug : zkHash(tn), kaitori: src.urlSafe && (n2.data.cards[tn] || []).length ? titleUrl(n2, src) : '', cards: [] };
      t.url = '/zaiko/' + t.slug + '/'; titles.set(tn, t); }
    const e = { slug, h, n, d, c, t, url: c.canon || cardUrl(own, c), isNew: !!d && d > from };
    map.set(slug, e); t.cards.push(e);
  }
  if (!map.size) { console.log('  店頭在庫：サイトのカードと結びつく在庫がありません'); return; }
  for (const t of titles.values()) { t.cards.sort((a, b) => zkRare(a.c.rarity) - zkRare(b.c.rarity) || (a.c.model < b.c.model ? -1 : a.c.model > b.c.model ? 1 : 0)); t.h = t.cards.filter(e => e.h).length; t.n = t.cards.filter(e => e.n).length; t.nw = t.cards.filter(e => e.isNew).length; }
  const wd = '日月火水木金土'[jst.getUTCDay()];
  // 作品の並びは買取表と同じ（タイトル一覧の番号の若い順）。買取表にない作品は、そのあとに在庫の多い順
  const tIdx = n => { const i = n2.data.titles.findIndex(x => x.name === n); return i < 0 ? 1e9 : i; };
  STOCK = { map, titles: [...titles.values()].sort((a, b) => tIdx(a.name) - tIdx(b.name) || b.cards.length - a.cards.length), upd, day,
    when: `${jst.getUTCMonth() + 1}/${jst.getUTCDate()}（${wd}）${jst.getUTCHours()}:${String(jst.getUTCMinutes()).padStart(2, '0')}`,
    news: [...map.values()].filter(e => e.isNew).sort((a, b) => a.d < b.d ? 1 : -1) };
  console.log(`  店頭在庫：${map.size}種（本店 ${[...map.values()].filter(e => e.h).length}／2号店 ${[...map.values()].filter(e => e.n).length}）・新入荷 ${STOCK.news.length}種・作品 ${titles.size}` +
    (lost ? `・サイトに無いID ${lost}件` : '') + (raw.miss ? `・masterと結びつかない商品 ${raw.miss}種` : ''));
  // ログイン中のメニューにも入口を足す
  const mf = path.join(OUT, 'menu.js');
  if (fs.existsSync(mf)) { const m = read(mf); if (m.includes('var ZAIKO = 0;')) write(mf, m.replace('var ZAIKO = 0;', 'var ZAIKO = 1;')); }
}
const ZK_PIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.6"/></svg>';
const ZK_BOX = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8l9-5 9 5v8l-9 5-9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>';
const zkQty = e => [['本店', 'h', e.h], ['2号店', 'n', e.n]].map(([nm, k, q]) => `<span><i class="${k}${q ? '' : ' off'}">${nm}</i><em${q ? '' : ' class="z"'}>${q ? q + '枚' : '－'}</em></span>`).join('');
const zkFlags = e => { const r = String(e.c.rarity || ''); return [e.isNew ? 'new' : '', /[★☆]/.test(r) ? 'star' : '', /^(SR|UR|SP|OBC)/i.test(r) ? 'sr' : '', /^AP/i.test(r) ? 'ap' : ''].filter(Boolean).join(' '); };
const zkCard = (e, i, w) => `<a class="zk-c" href="${esc(e.url)}" data-f="${zkFlags(e)}"><span class="im">${e.c.imageUrl ? `<img src="${esc(small(e.c.imageUrl, w || 360))}" alt="${esc(e.c.name)}"${i < 6 ? '' : ' loading="lazy"'} decoding="async">` : ''}${e.isNew ? '<u>NEW</u>' : ''}</span>` +
  `<b>${esc(e.c.name)}${e.c.rarity ? '（' + esc(e.c.rarity) + '）' : ''}</b><small>${esc(e.c.model)}</small><span class="st">${zkQty(e)}</span></a>`;
const ZK_CSS = `<style>
.zk{max-width:960px;margin:0 auto}.zk h1{font-size:22px;margin:4px 0 4px;color:#1e1b2e;line-height:1.4}.zk h1 small{font-size:14px;color:#6b6780;font-weight:800;margin-left:6px}.zk-lead{font-size:12.5px;color:#6b6780;margin:0 0 14px;line-height:1.7}
.zk i,.zk em,.zk u{font-style:normal;text-decoration:none}
.zk-bn{display:block;width:100%;height:auto;border-radius:14px;margin:0 0 14px;background:#ede9fe;box-shadow:0 6px 20px rgba(91,61,179,.10)}.zk-bn.t{aspect-ratio:2.8/1;object-fit:cover}
.zk-nt{display:flex;gap:8px;align-items:flex-start;padding:10px 12px;border-radius:12px;background:#fff;border:1px solid #e7e3f1;font-size:12px;line-height:1.6;color:#3d3a52;margin:0 0 14px}.zk-nt svg{flex:none;width:16px;height:16px;margin-top:2px;fill:none;stroke:#1f5aa8;stroke-width:1.8;stroke-linecap:round}
.zk-s{display:flex;align-items:center;gap:8px;height:48px;padding:0 14px;border-radius:12px;background:#fff;border:1px solid #d9d4e8;margin:0 0 18px}.zk-s svg{flex:none;width:18px;height:18px;fill:none;stroke:#6b6780;stroke-width:1.8;stroke-linecap:round}.zk-s input{flex:1;min-width:0;border:0;outline:0;background:transparent;font:inherit;font-size:16px;color:#1e1b2e}
.zk-h{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:20px 0 10px}.zk-h h2{font-size:16px;margin:0;color:#1e1b2e}.zk-h a,.zk-h span{font-size:12.5px;font-weight:800;color:#5b3db3;text-decoration:none;white-space:nowrap}.zk-h span{color:#6b6780;font-weight:500}
.zk-row{display:flex;gap:8px;overflow-x:auto;margin:0 -16px;padding:0 16px 6px;scrollbar-width:none}.zk-row::-webkit-scrollbar{display:none}.zk-row .zk-c{flex:none;width:132px}
.zk-g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}@media(min-width:700px){.zk-g{grid-template-columns:repeat(auto-fill,minmax(170px,1fr))}}
.zk-c{position:relative;display:flex;flex-direction:column;border-radius:12px;background:#fff;border:1px solid #e7e3f1;overflow:hidden;color:#1e1b2e;text-decoration:none;min-width:0}
.zk-c .im{position:relative;display:block;aspect-ratio:5/7;background:#f1eff7}.zk-c .im img{width:100%;height:100%;object-fit:contain;display:block}.zk-c u{position:absolute;top:6px;left:6px;padding:1px 7px;border-radius:6px;background:#dc2626;color:#fff;font-size:10px;font-weight:900}
.zk-c b{font-size:13px;line-height:1.4;margin:8px 10px 0;height:2.8em;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}.zk-c small{font-size:11px;color:#6b6780;margin:4px 10px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.zk-c .st{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 8px;margin:6px 10px 10px}.zk-c .st span{display:flex;align-items:center;gap:4px;white-space:nowrap}.zk-row .zk-c .st{flex-direction:column;gap:3px}.zk-row .zk-c .st span{justify-content:space-between}.zk-row .zk-c b{font-size:11.5px;margin:6px 8px 0}.zk-row .zk-c small{margin:3px 8px 0;font-size:10px}.zk-row .zk-c .st{margin:5px 8px 8px}
.zk-c .st i,.zk-t i,.zk-go i{padding:2px 7px;border-radius:999px;font-size:10px;font-weight:900;white-space:nowrap;color:#fff}.zk i.h{background:#6d4aa6}.zk i.n{background:#1f5aa8}.zk i.off{background:#f1eff7;color:#b4b0c4;text-decoration:line-through}
.zk-c .st em{font-size:13px;font-weight:800;white-space:nowrap}.zk-c .st em.z{color:#b4b0c4;font-weight:500}
.zk-ts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}@media(min-width:700px){.zk-ts{grid-template-columns:repeat(3,minmax(0,1fr))}}
.zk-t{display:flex;flex-direction:column;border-radius:12px;background:#fff;border:1px solid #e7e3f1;overflow:hidden;color:#1e1b2e;text-decoration:none;min-width:0}.zk-t .bn{display:block;aspect-ratio:2.4/1;background:linear-gradient(135deg,#c9d7f0,#e4e0ee)}.zk-t .bn img{width:100%;height:100%;object-fit:cover;display:block}
.zk-t .tx{padding:8px 10px 10px;display:flex;flex-direction:column;gap:5px}.zk-t .nm{display:flex;align-items:center;gap:6px}.zk-t b{flex:1;min-width:0;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.zk-t .nw{flex:none;padding:1px 6px;border-radius:6px;background:#fdecec;color:#dc2626;font-size:10px;font-weight:800}
.zk-t .ct{display:flex;gap:8px;font-size:11px;font-weight:800;flex-wrap:wrap}.zk-t .ct span{display:flex;align-items:center;gap:3px}
.zk-f{display:flex;gap:6px;overflow-x:auto;margin:0 -16px 12px;padding:0 16px;scrollbar-width:none}.zk-f::-webkit-scrollbar{display:none}.zk-f button{flex:none;height:36px;padding:0 14px;border-radius:999px;border:1px solid #d9d4e8;background:#fff;color:#1e1b2e;font:inherit;font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap}.zk-f button[aria-pressed=true]{background:#1e1b2e;border-color:#1e1b2e;color:#fff}
.zk-lk{display:flex;align-items:center;gap:10px;min-height:52px;padding:0 14px;border-radius:14px;background:#fff;border:1px solid #e7e3f1;color:#1e1b2e;font-size:13.5px;font-weight:800;text-decoration:none;margin-top:14px}.zk-lk svg{flex:none;width:18px;height:18px;fill:none;stroke:#5b3db3;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.zk-lk span{flex:1;min-width:0}.zk-lk:after{content:"›";color:#9a96ab;font-size:20px}
.zk-go{border-radius:16px;background:#fff;border:1px solid #e7e3f1;padding:14px 16px;margin-top:14px}.zk-go b{display:block;font-size:14px}.zk-go p{font-size:12px;line-height:1.6;color:#6b6780;margin:6px 0 10px}.zk-go div{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.zk-go a{height:46px;display:flex;align-items:center;justify-content:center;gap:6px;border-radius:12px;background:#fff;border:1px solid #d9d4e8;color:#1e1b2e;font-size:13px;font-weight:800;text-decoration:none}.zk-go svg{width:15px;height:15px;fill:none;stroke:#3d3a52;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.zk-none{font-size:13px;color:#6b6780;background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:18px;text-align:center}
</style>`;
// 「SR以上 12種・パラレル（★）8種」のような内訳（どちらも無ければ空）
const zkMix = t => { const c = k => t.cards.filter(e => (' ' + zkFlags(e) + ' ').includes(' ' + k + ' ')).length, sr = c('sr'), st = c('star'), a = [sr ? `SR以上 ${sr}種` : '', st ? `パラレル（★）${st}種` : ''].filter(Boolean); return a.length ? '。うち' + a.join('・') : ''; };
const zkNotice = () => `<p class="zk-nt"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span><b>${STOCK.when}時点</b>の在庫です。1日1回の更新のため、店頭で売り切れの場合があります。</span></p>`;
const zkGo = () => `<div class="zk-go"><b>価格は店頭でご確認ください</b><p>販売価格は、在庫のある店舗の店頭でご確認ください。</p><div><a href="${MAP_URL.h}" target="_blank" rel="noopener"><i class="h">本店</i>${ZK_PIN}行き方</a><a href="${MAP_URL.n}" target="_blank" rel="noopener"><i class="n">2号店</i>${ZK_PIN}行き方</a></div></div>`;
function buildStock(shops, sitemap) {
  if (!STOCK) return;
  const s = shops.find(x => x.dir === 'akiba2/ua/'), css = writeSharedCss(s), total = STOCK.map.size;
  const top = '/zaiko/', OG = ORIGIN + '/img/ogp.jpg';
  // 検索用のデータ（最初に検索したときだけ読み込む）
  write(path.join(OUT, 'zaiko/data.json'), JSON.stringify([...STOCK.map.values()].map(e => [e.url, e.c.name, e.c.rarity || '', e.c.model || '', e.c.imageUrl ? small(e.c.imageUrl, 360) : '', e.h, e.n, e.isNew ? 1 : 0, e.t.name])));
  const tile = t => `<a class="zk-t" href="${t.url}"><span class="bn">${t.img ? `<img src="${esc(small(t.img, 480))}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}</span><span class="tx"><span class="nm"><b>${esc(t.name)}</b>${t.nw ? `<span class="nw">新入荷 ${t.nw}</span>` : ''}</span>` +
    `<span class="ct"><span><i class="h${t.h ? '' : ' off'}">本店</i>${t.h ? t.h + '種' : '－'}</span><span><i class="n${t.n ? '' : ' off'}">2号店</i>${t.n ? t.n + '種' : '－'}</span></span></span></a>`;
  const news = STOCK.news.slice(0, 12);
  const JS = `(function(){var inp=document.getElementById('zkQ'),res=document.getElementById('zkRes'),rest=document.getElementById('zkRest'),D=null,ld=null;
function e(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function nz(s){return String(s||'').toLowerCase().replace(/[\\u3041-\\u3096]/g,function(c){return String.fromCharCode(c.charCodeAt(0)+96)}).replace(/[\\s\\u3000・\\-\\/]/g,'')}
function q(n,k){return '<span><i class="'+k+(n?'':' off')+'">'+(k==='h'?'本店':'2号店')+'</i><em'+(n?'':' class="z"')+'>'+(n?n+'枚':'－')+'</em></span>'}
function run(){var v=nz(inp.value);if(!v){res.hidden=true;rest.hidden=false;return}rest.hidden=true;res.hidden=false;
if(!D){res.innerHTML='<p class="zk-none">読み込んでいます…</p>';return}
var m=D.filter(function(x){return nz(x[1]+x[3]+x[8]).indexOf(v)>=0}).slice(0,60);
res.innerHTML=m.length?'<div class="zk-g">'+m.map(function(x){return '<a class="zk-c" href="'+e(x[0])+'"><span class="im">'+(x[4]?'<img src="'+e(x[4])+'" alt="" loading="lazy">':'')+(x[7]?'<u>NEW</u>':'')+'</span><b>'+e(x[1])+(x[2]?'（'+e(x[2])+'）':'')+'</b><small>'+e(x[3])+'</small><span class="st">'+q(x[5],'h')+q(x[6],'n')+'</span></a>'}).join('')+'</div>':'<p class="zk-none">在庫が見つかりませんでした。</p>'}
function load(){if(ld)return;ld=fetch('/zaiko/data.json').then(function(r){return r.json()}).then(function(j){D=j;run()}).catch(function(){ld=null})}
inp.addEventListener('focus',load);inp.addEventListener('input',function(){load();run()});})();`;
  const body = ZK_CSS + `<div class="zk"><h1>ユニアリの店頭在庫</h1><p class="zk-lead">ローリエ本舗（秋葉原）の本店・2号店にあるユニオンアリーナのシングルカードを、まとめて探せます（全${total.toLocaleString('ja-JP')}種）。</p>
<picture><source srcset="/img/hero.webp" type="image/webp"><img class="zk-bn" src="/img/hero.jpg" width="1600" height="798" alt="秋葉原のトレカ販売・買取専門店 ローリエ本舗"></picture>
${zkNotice()}
<label class="zk-s"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg><input type="search" id="zkQ" placeholder="カード名・型番で在庫を探す" aria-label="カード名・型番で在庫を探す" autocomplete="off"></label>
<div id="zkRes" hidden></div><div id="zkRest">
${news.length ? `<div class="zk-h"><h2>新しく入ったカード</h2><span>直近${ZK_NEW_DAYS}日・${STOCK.news.length}種</span></div><div class="zk-row">${news.map((e, i) => zkCard(e, i, 280)).join('')}</div>` : ''}
<div class="zk-h"><h2>作品から探す</h2><span>${STOCK.titles.length}作品</span></div><div class="zk-ts">${STOCK.titles.map(tile).join('')}</div>
<a class="zk-lk" href="${s.base}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg><span>ユニアリの買取表を見る</span></a>
${zkGo()}
<p class="zk-lead" style="margin-top:16px">ローリエ本舗（秋葉原・末広町駅 徒歩1分）の本店・2号店にある、ユニオンアリーナ（ユニアリ）のシングルカードの在庫を、${STOCK.titles.length}作品ぶん掲載しています。作品を選ぶと、カードごとに本店・2号店の在庫枚数が分かります。販売価格は店頭でご確認ください。</p></div></div>`;
  const crumbs = [['TOP', '/'], ['ユニアリの店頭在庫', top]];
  write(path.join(OUT, 'zaiko/index.html'), rankShell(s, css, { title: `ユニオンアリーナ 店頭在庫（シングルカード）｜秋葉原 ローリエ本舗`,
    desc: `秋葉原のローリエ本舗（本店・2号店）にあるユニオンアリーナのシングルカード在庫を、作品ごとに確認できます。全${total}種・毎日更新。`, url: top, image: OG, crumbs, body, script: JS,
    ld: [crumbsLd(crumbs), { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'ユニオンアリーナ 店頭在庫', url: ORIGIN + top, publisher: { '@type': 'Organization', name: 'ローリエ本舗' } }] }));
  sitemap.push([top, STOCK.day, 'daily', '0.7']);
  const FJS = `(function(){var f=document.getElementById('zkF');if(!f)return;f.addEventListener('click',function(ev){var b=ev.target.closest('button');if(!b)return;var k=b.getAttribute('data-k'),n=0;
[].forEach.call(f.children,function(x){x.setAttribute('aria-pressed',x===b)});
[].forEach.call(document.querySelectorAll('#zkG .zk-c'),function(a){var on=!k||(' '+a.getAttribute('data-f')+' ').indexOf(' '+k+' ')>=0;a.style.display=on?'':'none';if(on)n++});
document.getElementById('zkNone').hidden=n>0});})();`;
  for (const t of STOCK.titles) {
    const cnt = k => t.cards.filter(e => (' ' + zkFlags(e) + ' ').includes(' ' + k + ' ')).length;
    const chips = [['', 'すべて', t.cards.length], ['new', '新入荷', cnt('new')], ['star', 'パラレル（★）', cnt('star')], ['sr', 'SR以上', cnt('sr')], ['ap', 'AP', cnt('ap')]].filter(([k, , n]) => !k || (n && n < t.cards.length));
    const cr = [['TOP', '/'], ['ユニアリの店頭在庫', top], [t.name, t.url]];
    const tb = ZK_CSS + `<div class="zk">${t.img ? `<img class="zk-bn t" src="${esc(small(t.img, 960))}" alt="${esc(t.name)}" decoding="async" onerror="this.remove()">` : ''}<h1>${esc(t.name)} 店頭在庫<small>${t.cards.length}種</small></h1>
<p class="zk-lead">ユニオンアリーナ「${esc(withAlias(t.name))}」のシングルカードの店頭在庫です。秋葉原・末広町のローリエ本舗に在庫があるカードは${t.cards.length}種（本店 ${t.h}種・2号店 ${t.n}種）${zkMix(t)}。レア度の高い順に並んでいます。</p>
${zkNotice()}
${chips.length > 1 ? `<div class="zk-f" id="zkF" role="group" aria-label="絞り込み">${chips.map(([k, l, n], i) => `<button type="button" data-k="${k}" aria-pressed="${i === 0}">${l} ${n}</button>`).join('')}</div>` : ''}
<div class="zk-g" id="zkG">${t.cards.map((e, i) => zkCard(e, i)).join('')}</div><p class="zk-none" id="zkNone" hidden>当てはまる在庫がありません。</p>
${t.kaitori ? `<a class="zk-lk" href="${t.kaitori}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg><span>${esc(t.name)}の買取表を見る</span></a>` : ''}
<a class="zk-lk" href="${top}">${ZK_BOX}<span>ほかの作品の在庫を見る</span></a>
${zkGo()}</div>`;
    write(path.join(OUT, 'zaiko', t.slug, 'index.html'), rankShell(s, css, { title: `${withAlias(t.name)} 店頭在庫（ユニオンアリーナ）｜秋葉原 ローリエ本舗`,
      desc: `ユニオンアリーナ「${t.name}」のシングルカード店頭在庫（${t.cards.length}種）。秋葉原のローリエ本舗 本店・2号店の在庫を毎日更新しています。`, url: t.url, image: t.img || OG, crumbs: cr, body: tb, script: FJS, ld: [crumbsLd(cr)] }));
    if (/^[0-9A-Za-z_-]+$/.test(t.slug)) sitemap.push([t.url, STOCK.day, 'daily', '0.5']);
  }
  console.log(`  店頭在庫ページ：${STOCK.titles.length + 1}件`);
}

// ---------- お知らせ（トップに1行）。スプレッドシートの1行目は見出し［表示｜お知らせ｜リンク］ ----------
// 「表示」の列に ○ を入れた行のうち、いちばん上の1件を出す。スプシのIDは Netlify の環境変数 NOTICE_SHEET_ID（未設定なら何も出さない）
const NOTICE_SHEET_ID = String(process.env.NOTICE_SHEET_ID || '').replace(/[^0-9A-Za-z_-]/g, '');
async function getNotice() {
  let rows = null;
  try {
    if (FIXTURE_DIR) { const f = path.join(FIXTURE_DIR, 'notice.csv'); rows = fs.existsSync(f) ? parseCsv(fs.readFileSync(f, 'utf8')) : null; }
    else if (NOTICE_SHEET_ID) {
      const r = await fetch(`https://docs.google.com/spreadsheets/d/${NOTICE_SHEET_ID}/export?format=csv`, { redirect: 'follow' });
      const t = await r.text();
      if (!r.ok || /^\s*</.test(t)) throw new Error('HTTP ' + r.status + '（共有が「リンクを知っている全員」になっているか確認）');
      rows = parseCsv(t);
    }
  } catch (e) { console.warn('  お知らせスプシを読めません：', e.message); }
  if (!rows) return null;
  const on = v => /^(○|〇|◯|o|true|1|表示|する|yes)$/i.test(String(v || '').trim());
  const row = rows.slice(1).find(r => on(r[0]) && String(r[1] || '').trim());
  if (!row) return null;
  const url = String(row[2] || '').trim();
  console.log('  お知らせ：' + String(row[1]).trim());
  return { text: String(row[1]).trim().slice(0, 80), url: /^(https?:\/\/|\/)/.test(url) ? url : '' };
}

// ---------- メディア（/media/）。記事ができるまでは「準備中」。検索にもサイトマップにも出さない ----------
// ---------- 自分で書いた記事（管理画面の「記事」で書く。/media/<番号>/ ） ----------
const artPath = a => '/media/' + Number(a.id) + '/';
// 公開中の記事を読む。本番サイトの /api/media から（下書き・予約は入っていない）。読めないときは記事なしで作る
async function getArticles() {
  try {
    let j;
    if (FIXTURE_DIR) { const f = path.join(FIXTURE_DIR, 'media.json'); if (!fs.existsSync(f)) return []; j = JSON.parse(read(f)); }
    else {
      const r = await fetch(ORIGIN + '/api/media', { signal: AbortSignal.timeout(20000), headers: { accept: 'application/json' } });
      if (!r.ok) { console.log('  記事：読めませんでした（HTTP ' + r.status + '）。記事なしで作ります'); return []; }
      j = await r.json();
    }
    const list = (j.articles || []).filter(a => a && a.id && a.title && a.publish_at && Array.isArray(a.body));
    console.log('  記事：' + list.length + '件');
    return list;
  } catch (e) { console.log('  記事：読めませんでした（' + e.message + '）。記事なしで作ります'); return []; }
}
function buildArticles(s, shops, articles, sitemap) {
  if (!s || !articles.length) return;
  const css = writeSharedCss(s);
  // 「カードの価格」ブロック：カードのページのURLから、今の買取価格を入れる
  const card = u => {
    const m = String(u || '').replace(/^https?:\/\/[^/]+/, '').match(/^\/((?:honten|akiba2)\/(?:ua\/|pokeca\/)?)c\/([^/?#]+)/);
    const sh = m && shops.find(x => x.dir === m[1]), c = sh && sh.byKey && sh.byKey.get(m[2]);
    if (!c) return null;
    return { name: c.name + (c.rarity ? '（' + c.rarity + '）' : ''), title: c.title && c.title.name, price: fmtPrice(c.price) || '店頭で査定します', img: c.imageUrl ? small(c.imageUrl, 240) : '', url: cardUrl(sh, c) };
  };
  const REL = { 'honten/': ['本店 ポケカ・PSA買取表を見る', 'h'], 'honten/ua/': ['本店 ユニアリ買取表を見る', 'h'], 'akiba2/ua/': ['2号店 ユニアリ買取表を見る', 'n'], 'akiba2/pokeca/': ['2号店 ポケカ買取表を見る', 'n'] };
  const CSS = `<style>${MEDIA_CSS}
.ar{max-width:720px;margin:0 auto}.ar-hd{margin:6px 0 14px}.ar-hd p{display:flex;align-items:center;gap:8px;margin:0 0 8px;font-size:12px;color:#6b6780}.ar-cat{padding:2px 9px;border-radius:6px;background:#ede9fe;color:#5b3db3;font-size:11px;font-weight:bold}
.ar-hd h1{font-size:21px;font-weight:900;line-height:1.5;margin:0;color:#1e1b2e}.ar-hero{display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;border-radius:14px;background:#e4e0ee;margin-bottom:14px}
.ar-toc{background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:12px 14px;margin-bottom:16px}.ar-toc b{display:block;font-size:13px;margin-bottom:6px}.ar-toc ol{margin:0;padding-left:1.4em;font-size:13px;line-height:1.9}.ar-toc a{color:#5b3db3;font-weight:bold;text-decoration:none}
.ar-rel{background:#fff;border-radius:18px;padding:16px;margin-top:22px;box-shadow:0 6px 20px rgba(91,61,179,.10)}.ar-rel h2{font-size:16px;margin:0 0 10px}.ar-rel a{display:flex;align-items:center;justify-content:center;min-height:52px;border-radius:12px;color:#fff;font-size:15px;font-weight:900;text-decoration:none}.ar-rel a.h{background:linear-gradient(135deg,#5b3db3,#8b6fe0)}.ar-rel a.n{background:linear-gradient(135deg,#2f63b8,#4a82d0)}
.ar-more{margin-top:24px}.ar-more h2{display:flex;justify-content:space-between;align-items:baseline;font-size:17px;margin:0 0 10px}.ar-more h2 a{font-size:13px;color:#5b3db3;text-decoration:none}
.ar-o{display:flex;gap:12px;padding:10px;border-radius:14px;background:#fff;border:1px solid #e7e3f1;color:#1e1b2e;text-decoration:none;margin-bottom:8px}.ar-o img,.ar-o i{flex:none;width:96px;height:56px;border-radius:8px;object-fit:cover;background:#e4e0ee}.ar-o b{display:block;font-size:13px;line-height:1.45}.ar-o small{font-size:11px;color:#6b6780}
</style>`;
  const jd = t => { const j = new Date(new Date(t).getTime() + 9 * 3600e3); return `${j.getUTCFullYear()}/${j.getUTCMonth() + 1}/${j.getUTCDate()}`; };
  for (const a of articles) {
    const url = artPath(a), toc = mediaToc(a.body), hero = mediaImg(a.thumb, 1200);
    const crumbs = [['TOP', '/'], ['速報', '/media/'], [a.title, url]];
    const others = articles.filter(o => o !== a).slice(0, 3);
    const rel = REL[a.related];
    const desc = a.summary || (a.body.find(b => b.t === 'p' && b.x) || {}).x || a.title;
    const body = CSS + `<article class="ar"><header class="ar-hd"><p>${a.category ? `<span class="ar-cat">${esc(a.category)}</span>` : ''}<time datetime="${esc(a.publish_at)}">${jd(a.publish_at)} 公開</time>${a.updated_at && jd(a.updated_at) !== jd(a.publish_at) && new Date(a.updated_at) > new Date(a.publish_at) ? `<span>（${jd(a.updated_at)} 更新）</span>` : ''}</p><h1>${esc(a.title)}</h1></header>
${hero ? `<img class="ar-hero" src="${esc(hero)}" alt="" width="1200" height="675" decoding="async" onerror="this.remove()">` : ''}
${toc.length > 1 ? `<nav class="ar-toc" aria-label="目次"><b>目次</b><ol>${toc.map((t, i) => `<li><a href="#s${i + 1}">${esc(t)}</a></li>`).join('')}</ol></nav>` : ''}
<div class="ar-body">${mediaRender(a.body, { card })}</div>
${rel ? `<section class="ar-rel"><h2>買取価格をチェック</h2><a class="${rel[1]}" href="/${a.related}">${rel[0]}</a></section>` : ''}
${others.length ? `<section class="ar-more"><h2>ほかの記事<a href="/media/">速報の一覧 ›</a></h2>${others.map(o => `<a class="ar-o" href="${artPath(o)}">${mediaImg(o.thumb, 240) ? `<img src="${esc(mediaImg(o.thumb, 240))}" alt="" loading="lazy" decoding="async">` : '<i></i>'}<span><b>${esc(o.title)}</b><small>${jd(o.publish_at)}</small></span></a>`).join('')}</section>` : ''}
</article>`;
    const ld = [crumbsLd(crumbs), { '@context': 'https://schema.org', '@type': 'Article', headline: a.title, datePublished: a.publish_at, dateModified: a.updated_at || a.publish_at,
      ...(hero ? { image: [hero] } : {}), author: { '@type': 'Organization', name: 'ローリエ本舗' }, publisher: { '@type': 'Organization', name: 'ローリエ本舗' }, mainEntityOfPage: ORIGIN + url }];
    write(path.join(OUT, url, 'index.html'), rankShell(s, css, { title: `${a.title}｜ローリエ本舗`, desc: String(desc).replace(/\s+/g, ' ').slice(0, 120), url, image: hero || undefined, ld, crumbs, body }));
    if (sitemap) sitemap.push([url, String(a.updated_at || a.publish_at).slice(0, 10), 'weekly', '0.6']);
  }
  console.log('  記事ページ：' + articles.length + '件');
}

function buildMedia(s, souba, sitemap, articles = []) {
  if (!s) return;
  const url = '/media/', wd = '日月火水木金土';
  const crumbs = [['TOP', '/'], ['速報', url]];
  const artUrl = id => '/souba/' + id.replace(/^(\w+)-/, '$1/') + '/';
  const arts = ((souba && souba.articles) || []).filter(a => a.id && a.published).sort((a, b) => a.published < b.published ? 1 : -1);
  const tops = []; for (const a of arts) { const k = a.id.replace(/-.*/, ''); if (!tops.some(t => t.id.replace(/-.*/, '') === k)) tops.push(a); }   // ユニアリ・ポケカそれぞれの最新
  tops.splice(2);
  const items = LOT_FEED.concat(arts.filter(a => !tops.includes(a)).slice(0, 12).map(a => ({ t: new Date(a.published + 'T00:00:00+09:00').getTime(), html:
    `<a class="md-it" data-k="souba" href="${artUrl(a.id)}"><span class="md-th ph" aria-hidden="true">相場</span><span class="md-b"><span class="md-tg"><i class="md-c souba">相場</i></span><b>${esc(a.title)}</b><small>1週間の値上がり・値下がりのまとめ</small></span></a>` })))
    .concat(articles.map(a => ({ t: new Date(a.publish_at).getTime(), html:
    `<a class="md-it" data-k="art" href="${artPath(a)}">${mediaImg(a.thumb, 240) ? `<span class="md-th wide"><img src="${esc(mediaImg(a.thumb, 240))}" alt="" loading="lazy" decoding="async"></span>` : '<span class="md-th ph" aria-hidden="true">記事</span>'}<span class="md-b"><span class="md-tg"><i class="md-c art">${esc(a.category || '記事')}</i></span><b>${esc(a.title)}</b>${a.summary ? `<small>${esc(a.summary)}</small>` : ''}</span></a>` })))
    .concat(STOCK && STOCK.news.length ? [{ t: STOCK.upd.getTime(), html:
    `<a class="md-it" data-k="stock" href="/zaiko/"><span class="md-th ph" aria-hidden="true" style="color:#17694a;background:#e3f4ec">入荷</span><span class="md-b"><span class="md-tg"><i class="md-c" style="background:#17694a">入荷</i></span><b>ユニアリ 新しく入ったカード ${STOCK.news.length}種</b><small>${esc([...new Set(STOCK.news.map(e => e.t.name))].slice(0, 2).join('・'))}${new Set(STOCK.news.map(e => e.t.name)).size > 2 ? ' ほか' : ''}｜本店・2号店の店頭在庫</small></span></a>` }] : [])
    .sort((a, b) => b.t - a.t);
  const dayOf = t => { const j = new Date(t + 9 * 3600e3); return `${j.getUTCMonth() + 1}/${j.getUTCDate()}（${wd[j.getUTCDay()]}）`; };
  let feed = '', last = '';
  for (const it of items) { const d = dayOf(it.t); if (d !== last) { feed += `<h2 class="md-day">${d}</h2>`; last = d; } feed += it.html; }
  const CSS = `<style>
.md{max-width:720px;margin:0 auto}.md h1{font-size:22px;margin:4px 0 4px;color:#1e1b2e}.md-lead{font-size:12.5px;color:#6b6780;margin:0 0 14px;line-height:1.7}
.md-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:4px;border-radius:12px;background:#e9e5f4;margin-bottom:14px}.md-tabs button{height:40px;border:0;border-radius:9px;background:transparent;color:#6b6780;font-size:13px;font-weight:800;font-family:inherit;cursor:pointer}.md-tabs button.on{background:#fff;color:#1e1b2e;box-shadow:0 1px 3px rgba(30,27,46,.12)}
.md-tops{display:grid;gap:10px;margin-bottom:6px}.md-tops.two{grid-template-columns:1fr 1fr}.md-tops.two .md-top div{padding:10px 10px 12px}.md-tops.two .md-top b{font-size:13.5px}.md-tops.two .md-top span{display:block;margin:4px 0 0}.md-tops.two .md-top small{display:none}
@media(min-width:700px){.md-tops.two .md-top b{font-size:16px}.md-tops.two .md-top small{display:block}.md-tops.two .md-top span{display:inline;margin-left:6px}}
.md-top{display:block;border-radius:16px;background:#fff;overflow:hidden;text-decoration:none;color:#1e1b2e;box-shadow:0 6px 20px rgba(91,61,179,.10)}.md-top img{width:100%;height:auto;aspect-ratio:1200/630;object-fit:cover;display:block}.md-top div{padding:12px 14px 14px}.md-top b{display:block;font-size:16px;line-height:1.45;margin:6px 0 4px}.md-top small{font-size:12px;color:#3d3a52}.md-top span{font-size:11px;color:#6b6780;margin-left:6px}
.md-day{font-size:12px;font-weight:800;color:#6b6780;margin:16px 2px 8px}
.md-it{display:flex;gap:12px;padding:12px;border-radius:14px;background:#fff;border:1px solid #e7e3f1;color:#1e1b2e;text-decoration:none;margin-bottom:8px}.md-it.is-end{opacity:.6}
.md-th{flex:none;width:64px;height:64px;border-radius:10px;background:#f6f3fc;border:1px solid #e7e3f1;overflow:hidden;display:flex;align-items:center;justify-content:center}.md-th img{width:100%;height:100%;object-fit:contain;display:block}.md-th.ph{font-size:10px;line-height:1.3;text-align:center;padding:2px;box-sizing:border-box;font-weight:800;color:#6d4aa6;background:linear-gradient(135deg,#ede9fe,#e8eefb)}
.md-b{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}.md-b b{font-size:14px;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.md-b small{font-size:12px;color:#3d3a52;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.md-tg{display:flex;gap:6px;align-items:center}.md i{font-style:normal}.md-c,.md-new,.md-st{display:inline-block;padding:2px 8px;border-radius:6px;font-size:11px;font-weight:800;color:#fff;white-space:nowrap}.md-tabs.four{grid-template-columns:repeat(4,1fr)}.md-tabs.four button{font-size:12px}.md-c.art{background:#dc2626}.md-th.wide img{object-fit:cover}.md-c.lot{background:#6d4aa6}.md-c.souba{background:#1f5aa8}.md-new{background:#dc2626}
.md-st{background:#fdecec;color:#b91c1c}.md-st.up{background:#e8eefb;color:#1f5aa8}.md-st.end{background:#f1eff7;color:#6b6780}.md-st:empty{display:none}
.md-none{font-size:13px;color:#6b6780;background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:18px;text-align:center}
.md-more{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:14px}.md-more a{height:48px;display:flex;align-items:center;justify-content:center;border-radius:12px;background:#fff;border:1px solid #d9d4e8;color:#1e1b2e;font-size:13.5px;font-weight:800;text-decoration:none}
</style>`;
  const JS = `(function(){var now=Date.now(),q=function(s){return [].slice.call(document.querySelectorAll(s))};
q('.md-it[data-k=lot]').forEach(function(a){var s=Date.parse(a.getAttribute('data-s')),e=Date.parse(a.getAttribute('data-e')),t=a.querySelector('.md-st'),d,ed=a.getAttribute('data-ed');
if(now-Number(a.getAttribute('data-c'))<1728e5)a.querySelector('.md-new').hidden=false;
if(s>now){d=Math.ceil((s-now)/864e5);t.textContent=d<=1?'まもなく受付開始':'受付開始まで'+d+'日';t.className='md-st up'}
else if(e<now){t.textContent='受付終了';t.className='md-st end';a.classList.add('is-end');a.querySelector('.md-new').hidden=true}
else if(isNaN(e)){t.textContent='受付中'}
else{d=Math.floor((e-now)/864e5);t.textContent='締切 '+ed+'・'+(d<1?'本日まで':'あと'+d+'日')}});
q('.md-day').forEach(function(h){var n=h.nextElementSibling,it=[];while(n&&n.classList.contains('md-it')){it.push(n);n=n.nextElementSibling}
var ends=it.filter(function(a){return a.classList.contains('is-end')});if(!ends.length||ends.length===it.length)return;
ends.forEach(function(a){h.parentNode.insertBefore(a,n)})});
var tabs=document.getElementById('mdTabs');tabs.addEventListener('click',function(ev){var b=ev.target.closest('button');if(!b)return;var k=b.getAttribute('data-k');
[].forEach.call(tabs.children,function(x){x.classList.toggle('on',x===b);x.setAttribute('aria-selected',x===b)});
q('[data-k]').forEach(function(a){if(a.parentNode!==tabs)a.style.display=!k||a.getAttribute('data-k')===k?'':'none'});
q('.md-day').forEach(function(h){var n=h.nextElementSibling,v=false;while(n&&!n.classList.contains('md-day')&&n.classList.contains('md-it')){if(n.style.display!=='none')v=true;n=n.nextElementSibling}h.style.display=v?'':'none'});
var c=q('.md-it,.md-tops').some(function(a){return a.style.display!=='none'});document.getElementById('mdNone').hidden=c});})();`;
  const body = CSS + `<div class="md"><h1>速報</h1><p class="md-lead">トレカの相場まとめと、抽選・予約の新着情報をまとめてチェックできます（${mdj(TODAY)}更新）。</p>
<div class="md-tabs${articles.length ? ' four' : ''}" id="mdTabs" role="tablist"><button role="tab" aria-selected="true" class="on" data-k="">すべて</button>${articles.length ? '<button role="tab" aria-selected="false" data-k="art">記事</button>' : ''}<button role="tab" aria-selected="false" data-k="souba">相場まとめ</button><button role="tab" aria-selected="false" data-k="lot">抽選</button></div>
${tops.length ? `<div class="md-tops${tops.length > 1 ? ' two' : ''}" data-k="souba">${tops.map(a => `<a class="md-top" href="${artUrl(a.id)}"><img src="/img/ogp-souba.jpg" alt="" width="1200" height="630" loading="lazy"><div><i class="md-c souba">相場</i><span>${jdate(a.published)} 公開</span><b>${esc(a.title)}</b><small>1週間の値上がり・値下がりランキングと、タイトル別の動きをまとめました。</small></div></a>`).join('')}</div>` : ''}
${feed}
<p class="md-none" id="mdNone"${tops.length || feed ? ' hidden' : ''}>まだ記事がありません。</p>
<div class="md-more"><a href="/souba/">相場まとめの一覧 ›</a><a href="/chusen/">抽選・予約の一覧 ›</a></div></div>`;
  const ld = [crumbsLd(crumbs), { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'ローリエ本舗 速報', url: ORIGIN + url, publisher: { '@type': 'Organization', name: 'ローリエ本舗' } }];
  write(path.join(OUT, url, 'index.html'), rankShell(s, writeSharedCss(s), {
    title: `トレカの相場まとめ・抽選情報【${mdj(TODAY)}更新】｜速報｜ローリエ本舗`, desc: 'ポケカ・ユニオンアリーナの買取相場まとめと、トレカの抽選・予約の新着情報をまとめてお届けします。', url, ld, crumbs, body, script: JS }));
  if (sitemap) sitemap.push([url, TODAY, 'daily', '0.7']);
}

// ---------- 作品別 当たり・高額カードランキング（2号店ユニアリ） ----------
// /akiba2/ua/rank/ … 作品の一覧　/akiba2/ua/rank/{作品ID}/ … 作品ごとのランキング
const OG_RANK = ORIGIN + '/assets/og-rank-ua.jpg';
const OG_RANK_PK = ORIGIN + '/img/ogp.jpg';   // 共有したときの画像（1200×630）
const RANK_MIN = 3;   // 価格の付いたカードがこれ未満の作品はページを作らない（中身が薄いため）
const isAP = r => /^AP/.test(String(r || ''));
const byPrice = (a, b) => (b.price - a.price) || String(a.model).localeCompare(String(b.model));
function rankSetup(s) {
  if (s.dir !== 'akiba2/ua/') return;
  s.rank = new Map();
  for (const t of s.data.titles) {
    if (!t.urlSafe) continue;
    const priced = (s.data.cards[t.name] || []).filter(c => typeof c.price === 'number' && c.price > 0);
    if (priced.length >= RANK_MIN) s.rank.set(t.name, s.base + 'rank/' + encodeURIComponent(t.slug) + '/');
  }
}
const rankUrl = (s, t) => s.rank && s.rank.get(t.name);
const RANK_CSS = `
/* ===== 作品別ランキング ===== */
.rk { padding: 4px 16px 28px; max-width: 760px; margin: 0 auto; }
.rk-badge { display: inline-block; background: #2f63b8; color: #fff; font-size: 11px; font-weight: bold; padding: 3px 10px; border-radius: 999px; }
.rk h1 { font-size: 20px; line-height: 1.45; margin: 8px 0 4px; overflow-wrap: anywhere; }
.rk-meta { font-size: 12px; color: #64748b; }
.rk-box { margin-top: 14px; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 12px 14px; }
.rk-box h2 { font-size: 15px; margin: 0 0 6px; }
.rk-box ul, .rk-box ol { padding-left: 1.3em; font-size: 13px; line-height: 1.9; }
.rk-toc a { color: #2563eb; text-decoration: none; font-weight: bold; }
.rk-sec { margin-top: 24px; }
.rk-sec > h2 { font-size: 17px; margin: 0 0 10px; }
.rk-tabs { display: flex; gap: 6px; margin-bottom: 10px; }
.rk-tabs button { flex: 1; min-height: 42px; border-radius: 10px; border: 1px solid #cbd5e1; background: #fff; color: #1e293b; font-size: 13px; font-weight: bold; cursor: pointer; font-family: inherit; }
.rk-tabs button[aria-pressed="true"] { background: #1e293b; color: #fff; border-color: #1e293b; }
.rk [hidden] { display: none !important; }
.rk-pod { display: flex; gap: 8px; align-items: flex-end; max-width: 520px; margin: 0 auto; }
.rk-pod a { flex: 1; min-width: 0; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 8px; color: #1e293b; text-decoration: none; display: flex; flex-direction: column; gap: 4px; }
.rk-pod a.no1 { flex: 1.25; border: 2px solid #c99a1a; }
.rk-pod .im { position: relative; aspect-ratio: 5 / 7; background: #f1f5f9; border-radius: 6px; }
.rk-pod .im img { width: 100%; height: 100%; object-fit: cover; border-radius: 6px; display: block; }
.rk-pod .md { position: absolute; top: -6px; left: -6px; width: 28px; height: 28px; border-radius: 50%; color: #fff; font-weight: 900; font-size: 14px; display: flex; align-items: center; justify-content: center; border: 2px solid #fff; }
.rk-pod .n { font-size: 12px; font-weight: bold; line-height: 1.35; overflow-wrap: anywhere; }
.rk-pod .r { font-size: 10.5px; color: #64748b; overflow-wrap: anywhere; }
.rk-pod b { font-size: 15px; color: #dc2626; } .rk-pod a.no1 b { font-size: 18px; }
.rk-list { list-style: none; margin-top: 10px; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; padding: 0; }
.rk-list li a { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-top: 1px solid #f1f5f9; color: #1e293b; text-decoration: none; }
.rk-list li:first-child a { border-top: 0; }
.rk-list .no { flex: 0 0 22px; text-align: center; font-weight: 900; color: #64748b; }
.rk-list img, .rk-list .ph { flex: 0 0 40px; width: 40px; aspect-ratio: 5 / 7; object-fit: cover; border-radius: 4px; background: #f1f5f9; }
.rk-list .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.rk-list .tx span:first-child { font-size: 13px; font-weight: bold; overflow-wrap: anywhere; }
.rk-list .tx small { font-size: 10.5px; color: #64748b; overflow-wrap: anywhere; }
.rk-list b { color: #dc2626; white-space: nowrap; font-size: 14px; }
.rk-hint { font-size: 11px; color: #64748b; margin-top: 6px; }
.rk-tbl { width: 100%; border-collapse: collapse; font-size: 13px; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; overflow: hidden; }
.rk-tbl th, .rk-tbl td { padding: 9px 10px; border-top: 1px solid #f1f5f9; text-align: left; }
.rk-tbl thead th { background: #f1f5f9; font-size: 11px; color: #64748b; border-top: 0; }
.rk-tbl td:nth-child(2) { text-align: center; color: #64748b; } .rk-tbl td:last-child { text-align: right; font-weight: bold; white-space: nowrap; }
.rk-tbl td:last-child span { color: #dc2626; }
.rk h3 { font-size: 14px; margin: 18px 0 6px; border-left: 4px solid #2f63b8; padding-left: 8px; }
.rk-more summary { cursor: pointer; font-size: 12.5px; font-weight: bold; color: #2563eb; padding: 8px 2px; list-style: none; }
.rk-more summary::-webkit-details-marker { display: none; }
.rk-more[open] summary { display: none; }
.rk-faq dt { font-weight: bold; font-size: 13px; margin-top: 10px; } .rk-faq dt:first-child { margin-top: 0; }
.rk-faq dd { margin: 2px 0 0; font-size: 13px; line-height: 1.7; color: #334155; }
.rk-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.rk-chips a { background: #fff; border: 1px solid #cbd5e1; border-radius: 999px; padding: 8px 12px; font-size: 12.5px; font-weight: bold; color: #1e293b; text-decoration: none; }
.rk-chips a.all { background: #1e293b; color: #fff; border-color: #1e293b; }
.rk-hub { list-style: none; padding: 0; display: grid; gap: 8px; }
.rk-hub a { display: flex; align-items: center; gap: 10px; padding: 10px 12px; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; color: #1e293b; text-decoration: none; }
.rk-hub img, .rk-hub .ph { flex: 0 0 72px; width: 72px; height: 44px; object-fit: cover; border-radius: 6px; background: #e2e8f0; }
.rk-hub .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.rk-hub .tx span:first-child { font-size: 13px; font-weight: bold; line-height: 1.35; overflow-wrap: anywhere; }
.rk-hub small { font-size: 11px; color: #64748b; }
.rk-hub b { color: #dc2626; white-space: nowrap; font-size: 14px; }
.rk-find { margin-top: 14px; background: #fff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 12px; display: grid; gap: 8px; }
.rk-find input { height: 42px; border: 1px solid #cbd5e1; border-radius: 10px; padding: 0 12px; font-size: 15px; font-family: inherit; }
.rk-find .rk-tabs { margin: 0; }
.cp-rkl { display: block; margin-top: 4px; font-size: 12.5px; font-weight: bold; color: #2563eb; text-decoration: none; overflow-wrap: anywhere; }
.rk-entry { display: inline-flex; align-items: center; gap: 4px; margin: 0 16px 12px; font-size: 13px; font-weight: bold; color: #2563eb; text-decoration: none; }
`;
function rankShell(s, cssPath, { title, desc, url, image, ld, crumbs, body, script }) {
  const head = cardHead(s.tpl, { title, desc, url, image, cssPath, ld });
  const header = s.tpl.match(/<header class="g-head">[\s\S]*?<\/header>/)[0];
  const footer = s.tpl.match(/<footer class="g-foot"[\s\S]*?<\/footer>/)[0].replace(/<button type="button" id="installBtn">[\s\S]*?<\/button>/, '');
  return `${head}
<body>
${header}
<nav class="crumbs" aria-label="現在地"><ol id="crumbs">${crumbsHtml(crumbs)}</ol></nav>
<main class="rk">
${body}
</main>
${footer}
${script ? `<script>${script}</script>` : ''}
<script>try { gtag('event', 'page_view', { page_title: document.title, page_location: location.href, store: ${JSON.stringify(s.store)}, page_kind: 'ランキング' }); } catch (e) {}</script>
</body>
</html>
`;
}
const MEDAL = ['#c99a1a', '#8f98a8', '#b5713a'];
const rName = c => c.name + (c.rarity ? '（' + c.rarity + '）' : '');
function rankBlock(s, list, id, hidden) {
  const top = list.slice(0, 10);
  const pod = top.slice(0, 3).map((c, i) => `<a class="${i === 0 ? 'no1' : ''}" href="${cardUrl(s, c)}"><span class="im">${c.imageUrl ? `<img src="${esc(small(c.imageUrl, i === 0 ? 300 : 240))}" alt="${esc(rName(c))}" ${i ? 'loading="lazy" ' : ''}decoding="async">` : ''}<span class="md" style="background:${MEDAL[i]}">${i + 1}</span></span>` +
    `<span class="n">${esc(c.name)}</span><span class="r">${esc(c.rarity || '')}</span><b>${esc(yen(c.price))}</b></a>`).join('');
  const rest = top.slice(3).map((c, i) => `<li><a href="${cardUrl(s, c)}"><span class="no">${i + 4}</span>${c.imageUrl ? `<img src="${esc(small(c.imageUrl, 120))}" alt="" loading="lazy" decoding="async">` : '<span class="ph"></span>'}` +
    `<span class="tx"><span>${esc(rName(c))}</span><small>${esc(c.model)}</small></span><b>${esc(yen(c.price))}</b></a></li>`).join('');
  return `<div id="${id}"${hidden ? ' hidden' : ''}><div class="rk-pod">${pod}</div>${rest ? `<ol class="rk-list" start="4">${rest}</ol>` : ''}</div>`;
}
// 作品ランキングの「レアリティ・パラレルの見方」（数はその作品の買取表から数える）
function rarityGuide(t, all) {
  const cnt = re => all.filter(c => re.test(c.rarity || '')).length;
  const s3 = cnt(/★★★/), s2 = cnt(/^[^★]*★★$/), s1 = cnt(/^[^★]*★$/), ap = cnt(/^AP$/), aps = cnt(/^AP★/), pc = cnt(/^Pc/);
  const rows = [
    ['C・U・R・SR', '通常のレアリティです。C（コモン）→U（アンコモン）→R（レア）→SR（スーパーレア）の順に入手しにくくなります。', all.filter(c => /^(C|U|R|SR)$/.test(c.rarity || '')).length],
    ['★（パラレル）', 'レアリティの後ろに★が付いた、通常とは仕様が異なる特別なカードです（例：SR★・R★）。', s1],
    ['★★', '★がひとつのものより入手しにくい、上位のパラレルです（例：SR★★）。', s2],
    ['★★★', '★の数がいちばん多い最上位のパラレルで、作品の「大当たり」になることが多いカードです（例：SR★★★）。', s3],
    ['AP', 'アクションポイントカード。キャラクターカードとは別に収録されるカードです。', ap],
    ['AP★', 'アクションポイントカードのパラレル。作品によってはシリアルナンバーやサイン入りの特別仕様で、最も高額になることがあります。', aps],
  ];
  if (pc) rows.push(['Pc〜（プレシャス）', 'プレシャスブースターパックなどに収録される特別なレアリティです（例：PcSR★★★）。', pc]);
  return `<section class="rk-sec" id="rk5"><h2>ユニアリのレアリティ・パラレルの見方</h2>
<p class="rk-box" style="font-size:13px;line-height:1.8">ユニオンアリーナ（ユニアリ）では、レアリティの後ろに付く「★」の数で、パラレル（特別仕様）のカードを見分けます。★が多いほど入手しにくく、買取価格も高くなる傾向があります。「${esc(t.name)}」の買取表に載っているカードの数もあわせてまとめました。</p>
<table class="rk-tbl" style="margin-top:10px"><thead><tr><th>レアリティ</th><th>説明</th><th>この作品</th></tr></thead><tbody>${rows.map(([r, d, n]) =>
    `<tr><td style="white-space:nowrap">${esc(r)}</td><td style="font-weight:normal;text-align:left;white-space:normal;font-size:12px;line-height:1.6">${esc(d)}</td><td>${n ? n + '種' : '—'}</td></tr>`).join('')}</tbody></table>
<p class="rk-hint">※レアリティの仕様や封入の仕方は、商品（ブースターパック・スタートデッキなど）によって異なる場合があります。</p></section>`;
}
const TAB_JS = `document.querySelectorAll('.rk-tabs[data-group]').forEach(function (g) { g.addEventListener('click', function (e) { var b = e.target.closest('button[data-tab]'); if (!b) return;
  g.querySelectorAll('button[data-tab]').forEach(function (x) { var on = x === b; x.setAttribute('aria-pressed', on); var el = document.getElementById(x.dataset.tab); if (el) el.hidden = !on; }); }); });`;

function buildRank(s, cssPath, sitemap) {
  if (!s.rank || !s.rank.size) return 0;
  const { base, shop, page, data } = s;
  const upd = mdj(TODAY);
  const info = [];   // 一覧ページ用
  data.titles.forEach((t, order) => {
    const url = rankUrl(s, t);
    if (!url) return;
    const all = data.cards[t.name] || [];
    const priced = all.filter(c => typeof c.price === 'number' && c.price > 0).sort(byPrice);
    const chara = priced.filter(c => !isAP(c.rarity)), ap = priced.filter(c => isAP(c.rarity));
    const tUrl = titleUrl(s, t);
    const best = priced[0], bestC = chara[0];
    info.push({ t, url, n: all.length, best, order });
    const label = c => isAP(c.rarity) ? `APカード（${c.rarity}）` : rName(c);
    // レアリティ別
    const groups = new Map();
    for (const c of all) { const r = c.rarity || '（その他）'; if (!groups.has(r)) groups.set(r, []); groups.get(r).push(c); }
    const gl = [...groups.entries()].map(([r, cs]) => {
      const ps = cs.filter(c => typeof c.price === 'number' && c.price > 0).map(c => c.price);
      return { r, cs: cs.slice().sort((a, b) => (typeof b.price === 'number' ? b.price : -1) - (typeof a.price === 'number' ? a.price : -1) || String(a.model).localeCompare(String(b.model))),
        lo: ps.length ? Math.min(...ps) : null, hi: ps.length ? Math.max(...ps) : null };
    }).sort((a, b) => (b.hi ?? -1) - (a.hi ?? -1));
    const star = all.filter(c => /[★☆]/.test(c.rarity || '')).length;
    const s3 = groups.get('SR★★★');
    // 要点
    const pts = [];
    if (best) pts.push(`いちばん高いのは<b>${esc(label(best))}</b>で <b class="pr">${esc(yen(best.price))}</b>`);
    if (bestC && bestC !== best) pts.push(`キャラカードの1位は<b>${esc(rName(bestC))}</b> <b class="pr">${esc(yen(bestC.price))}</b>`);
    if (s3) pts.push(`SR★★★は${s3.length}種、★付き（パラレル）は全部で${star}種`);
    else if (star) pts.push(`★付き（パラレル）のカードは${star}種`);
    pts.push(`掲載は全${all.length}種。買取価格は毎日更新しています`);
    // タブ
    const tabs = [];
    if (chara.length) tabs.push(['rkC', 'キャラカード', chara]);
    if (ap.length) tabs.push(['rkA', 'APカード', ap]);
    if (chara.length && ap.length) tabs.push(['rkAll', 'すべて', priced]);
    if (!tabs.length) tabs.push(['rkAll', 'すべて', priced]);
    const rankHtml = (tabs.length > 1 ? `<div class="rk-tabs" data-group role="group" aria-label="カードの種類">${tabs.map(([id, l], i) => `<button type="button" data-tab="${id}" aria-pressed="${i === 0}">${l}</button>`).join('')}</div>` : '') +
      tabs.map(([id, , list], i) => rankBlock(s, list, id, i > 0)).join('');
    // レアリティ表・リスト
    const tbl = `<table class="rk-tbl"><thead><tr><th>レアリティ</th><th>種類</th><th>買取価格</th></tr></thead><tbody>${gl.map(g =>
      `<tr><td>${esc(g.r)}</td><td>${g.cs.length}種</td><td>${g.hi == null ? '—' : g.lo === g.hi ? `<span>${esc(yen(g.hi))}</span>` : `${esc(yen(g.lo))}〜<span>${esc(yen(g.hi))}</span>`}</td></tr>`).join('')}</tbody></table>`;
    const li = c => `<li><a href="${cardUrl(s, c)}">${c.imageUrl ? `<img src="${esc(small(c.imageUrl, 120))}" alt="" loading="lazy" decoding="async">` : '<span class="ph"></span>'}` +
      `<span class="tx"><span>${esc(c.name)}</span><small>${esc(c.model)}</small></span><b>${esc(fmtPrice(c.price) || '要問い合わせ')}</b></a></li>`;
    const lists = gl.map(g => `<h3>${esc(g.r)}（${g.cs.length}種）</h3><ul class="rk-list">${g.cs.slice(0, 5).map(li).join('')}</ul>` +
      (g.cs.length > 5 ? `<details class="rk-more"><summary>残り${g.cs.length - 5}種を見る ›</summary><ul class="rk-list">${g.cs.slice(5).map(li).join('')}</ul></details>` : '')).join('');
    // よくある質問
    const faq = [];
    if (best) faq.push([`${t.name}でいちばん高いカードは？`, `${label(best)}で、${shop}の買取価格は${yen(best.price)}です（${upd}時点）。`]);
    if (bestC && bestC !== best) faq.push([`${t.name}のキャラカードの当たりは？`, `${rName(bestC)}が${yen(bestC.price)}で1位です。${chara[1] ? `2位は${rName(chara[1])}の${yen(chara[1].price)}です。` : ''}`]);
    faq.push(['パラレル（★付き）のカードとは？', 'レアリティの後ろに★が付いたカードで、通常のカードとは仕様が異なる特別なカードです。★の数が多いほど入手しにくく、買取価格も高くなる傾向があります。']);
    faq.push(['買取表に載っていないカードも買取できますか？', '店頭で査定します。買取価格はカードの状態・在庫状況・相場により変わる場合があります。']);
    // ほかの作品
    const others = [...s.rank.entries()].filter(([n]) => n !== t.name).map(([n, u]) => {
      const ps = (data.cards[n] || []).map(c => typeof c.price === 'number' ? c.price : 0);
      return { n, u, hi: Math.max(0, ...ps) };
    }).sort((a, b) => b.hi - a.hi).slice(0, 8);
    const zkT = STOCK ? STOCK.titles.find(x => x.name === t.name) : null;   // この作品の店頭在庫ページ
    const al = titleAliases(t.name);
    const top3 = (chara.length ? chara : priced).slice(0, 3);
    const updS = upd.replace(/(\d+)月(\d+)日/, '$1/$2');
    const title = `【ユニアリ】${t.name} 当たり・高額ランキング｜ローリエ本舗`;
    const desc = `買取価格 ${updS}更新『ユニオンアリーナ』(ユニアリ)「${t.name}」${al.length ? `（${al.join('・')}）` : ''}の当たり・高額カードの買取価格・相場をまとめて紹介。` +
      (top3.length ? `${chara.length ? 'キャラカードは' : ''}${top3.map((c, i) => `${i + 1}位 ${rName(c)} ${yen(c.price)}`).join('、')}。` : '') +
      (best && isAP(best.rarity) ? `最高額は${label(best)}の${yen(best.price)}。` : '') + `全${all.length}種を掲載。`;
    const crumbs = [['TOP', '/'], [page, base], [t.name, tUrl], ['当たりランキング', url]];
    const ld = [crumbsLd(crumbs),
      { '@context': 'https://schema.org', '@type': 'ItemList', name: `${t.name} 当たり・高額カードランキング`,
        itemListElement: (chara.length ? chara : priced).slice(0, 10).map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: rName(c), url: ORIGIN + cardUrl(s, c) })) },
      { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
    const body = `<span class="rk-badge">ユニアリ・${esc(s.store)}の買取価格</span>
<h1>【ユニアリ】${esc(t.name)} 当たり・高額ランキング</h1>
<p class="rk-meta">買取価格・相場／カードリスト${al.length ? `（${esc(al.join('・'))}）` : ''}</p>
<p class="rk-meta">${upd}更新・掲載${all.length}種・毎日自動で更新</p>
<section class="rk-box"><h2>この作品の当たりは？</h2><ul>${pts.map(x => `<li>${x}</li>`).join('')}</ul></section>
<nav class="rk-box rk-toc" aria-label="目次"><h2>目次</h2><ol><li><a href="#rk1">当たり・高額カードランキング TOP10</a></li><li><a href="#rk2">レアリティ別の買取価格・カードリスト</a></li><li><a href="#rk5">レアリティ・パラレルの見方</a></li><li><a href="#rk3">よくある質問</a></li><li><a href="#rk4">ほかの作品のランキング</a></li></ol></nav>
<section class="rk-sec" id="rk1"><h2>当たり・高額カードランキング TOP10</h2>${rankHtml}<p class="rk-hint">同じ価格のときは型番の順。カードを押すと価格の推移が見られます。</p>
<a class="cp-cta" href="${tUrl}"><span>${esc(t.name)}の買取表をすべて見る<small>全${all.length}種の買取価格</small></span><span aria-hidden="true">›</span></a>${zkT ? `<a class="cp-cta" href="${zkT.url}" style="margin-top:8px;background:#fff;color:#1e1b2e;border:1px solid #d9d4e8"><span>${esc(t.name)}の店頭在庫を見る<small style="color:#6b6780">本店・2号店に${zkT.cards.length}種</small></span><span aria-hidden="true">›</span></a>` : ''}</section>
<section class="rk-sec" id="rk2"><h2>レアリティ別の買取価格・カードリスト</h2>${tbl}${lists}</section>
${rarityGuide(t, all)}
<section class="rk-sec" id="rk3"><h2>よくある質問</h2><dl class="rk-box rk-faq">${faq.map(([q, a]) => `<dt>Q. ${esc(q)}</dt><dd>A. ${esc(a)}</dd>`).join('')}</dl></section>
<section class="rk-sec" id="rk4"><h2>ほかの作品のランキング</h2><div class="rk-chips">${others.map(o => `<a href="${o.u}">${esc(o.n)}</a>`).join('')}<a class="all" href="${base}rank/">すべての作品 ›</a></div></section>`;
    write(path.join(OUT, url, 'index.html'), rankShell(s, cssPath, { title, desc, url, image: OG_RANK, ld, crumbs, body, script: TAB_JS }));
    sitemap.push([url, TODAY, 'daily', '0.7']);
  });
  // ---- 一覧 ----
  const url = base + 'rank/';
  const items = info.slice().sort((a, b) => (b.best ? b.best.price : 0) - (a.best ? a.best.price : 0));
  const crumbs = [['TOP', '/'], [page, base], ['当たりランキング', url]];
  const body = `<span class="rk-badge">ユニアリ・${esc(s.store)}の買取価格</span>
<h1>【ユニアリ】当たり・高額カードランキング 作品別まとめ</h1>
<p class="rk-meta">${upd}更新・${info.length}作品</p>
<p class="rk-box" style="font-size:13px;line-height:1.8">ユニアリ（ユニオンアリーナ）の作品ごとに、当たり・高額カードのランキングとレアリティ別の買取価格をまとめています。価格は${esc(shop)}の買取価格で、毎日更新しています。</p>
<div class="rk-find"><input type="search" id="rkQ" placeholder="作品名で探す（例：ウマ娘、鬼滅、呪術）" aria-label="作品名で探す" autocomplete="off">
<div class="rk-tabs" id="rkSort" role="group" aria-label="並び順"><button type="button" data-k="p" aria-pressed="true">最高額順</button><button type="button" data-k="o" aria-pressed="false">新しい順</button><button type="button" data-k="a" aria-pressed="false">50音順</button></div></div>
<ul class="rk-hub" id="rkHub" style="margin-top:12px">${items.map(x => `<li data-p="${x.best ? x.best.price : 0}" data-o="${x.order}" data-a="${esc(x.t.name)}" data-k="${esc([x.t.name, ...titleAliases(x.t.name)].join(' '))}"><a href="${x.url}">${x.t.img ? `<img src="${esc(small(x.t.img, 200))}" alt="" loading="lazy" decoding="async">` : '<span class="ph"></span>'}` +
    `<span class="tx"><span>${esc(x.t.name)}</span><small>${x.n}種${x.best ? '・最高 ' + esc(x.best.rarity || '') : ''}</small></span><b>${x.best ? esc(yen(x.best.price)) : ''}</b></a></li>`).join('')}</ul>
<p class="rk-hint" id="rkNone" hidden>見つかりませんでした。</p>
<a class="cp-cta" href="${base}"><span>${esc(page)}を見る<small>全作品の買取価格</small></span><span aria-hidden="true">›</span></a>`;
  const js = `(function () { var ul = document.getElementById('rkHub'), q = document.getElementById('rkQ'), none = document.getElementById('rkNone');
  var norm = function (v) { return String(v).toLowerCase().replace(/[\\u30a1-\\u30f6]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); }).replace(/\\s/g, ''); };
  q.addEventListener('input', function () { var k = norm(q.value), n = 0; [].forEach.call(ul.children, function (li) { var on = !k || norm(li.dataset.k).indexOf(k) >= 0; li.hidden = !on; if (on) n++; }); none.hidden = n > 0; });
  document.getElementById('rkSort').addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; var k = b.dataset.k;
    [].forEach.call(this.children, function (x) { x.setAttribute('aria-pressed', x === b); });
    [].slice.call(ul.children).sort(function (a, c) { return k === 'p' ? c.dataset.p - a.dataset.p : k === 'o' ? a.dataset.o - c.dataset.o : a.dataset.a.localeCompare(c.dataset.a, 'ja'); }).forEach(function (li) { ul.appendChild(li); }); }); })();`;
  write(path.join(OUT, url, 'index.html'), rankShell(s, cssPath, {
    title: `【ユニアリ】当たり・高額カードランキング 作品別まとめ【${upd}更新】｜${shop}`,
    desc: `ユニアリ（ユニオンアリーナ）の当たり・高額カードランキングを${info.length}作品ぶん掲載。作品ごとの1位のカード、レアリティ別の買取価格、カードリストが分かります。${shop}の買取価格を毎日更新。`,
    url, image: OG_RANK, ld: [crumbsLd(crumbs), { '@context': 'https://schema.org', '@type': 'ItemList', name: 'ユニアリ 作品別 当たりランキング',
      itemListElement: items.slice(0, 50).map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: x.t.name, url: ORIGIN + x.url })) }],
    crumbs, body, script: js }));
  sitemap.push([url, TODAY, 'daily', '0.8']);
  return info.length;
}

// ---------- カード名の言い換え（パラレル・星3・APカード など）----------
const normName = n => String(n || '').replace(/[\s　]+/g, '').replace(/[(（]パラレル[)）]$/, '');
function aliasesOf(c) {
  const r = String(c.rarity || ''), n = String(c.name || '');
  const stars = (r.match(/[★☆]/g) || []).length, base = r.replace(/[★☆]/g, '');
  const nn = normName(n), out = [];
  if (isAP(r)) {
    const m = n.match(/アクションポイントカード[(（](.+?)[)）]/);
    out.push(`${m ? m[1] + ' ' : ''}APカード${stars ? '（パラレル）' : ''}`);
    if (m) out.push(`${m[1]} アクションポイント`);
  } else {
    if (nn !== n) out.push(nn);
    if (stars) { out.push(`${nn} パラレル`); if (base) out.push(`${nn} ${base}星${stars}`); }
  }
  return [...new Set(out)].filter(x => x !== n);
}
function titleName(c) {   // 検索で使われる呼び方をタイトルに入れる
  const n = String(c.name || ''), r = String(c.rarity || '');
  if (isAP(r)) { const m = n.match(/アクションポイントカード[(（](.+?)[)）]/); return m ? `${m[1]} APカード（${r}）` : `${n}（${r}）`; }
  return n + (r ? '（' + r + (/[★☆]/.test(r) ? ' パラレル' : '') + '）' : '');
}

// ---------- キャラクター別ページ（2号店ユニアリ）/akiba2/ua/ch/{ID}/ ----------
function charaSetup(s) {
  if (s.dir !== 'akiba2/ua/') return;
  const g = new Map();
  for (const c of s.list) {
    if (isAP(c.rarity)) continue;
    const k = normName(c.name);
    if (!k) continue;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(c);
  }
  s.chara = new Map();
  for (const [k, cs] of g) {
    if (cs.length < 2 || !cs.some(c => /^(Pc)?SR/.test(c.rarity || ''))) continue;   // キャラ（SRがある名前）で2種以上
    let h = 0x811c9dc5; for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    const names = {}; cs.forEach(c => { names[c.name] = (names[c.name] || 0) + 1; });
    const name = Object.entries(names).sort((a, b) => b[1] - a[1])[0][0];
    s.chara.set(k, { key: k, name, cards: cs, url: s.base + 'ch/' + h.toString(36) + '/' });
  }
}
const charaOf = (s, c) => s.chara && !isAP(c.rarity) ? s.chara.get(normName(c.name)) : null;
function buildChara(s, cssPath, sitemap) {
  if (!s.chara || !s.chara.size) return 0;
  const { base, shop, page } = s;
  const upd = mdj(TODAY);
  for (const ch of s.chara.values()) {
    const cs = ch.cards.slice().sort((a, b) => (typeof b.price === 'number' ? b.price : -1) - (typeof a.price === 'number' ? a.price : -1) || String(a.model).localeCompare(String(b.model)));
    const priced = cs.filter(c => typeof c.price === 'number' && c.price > 0);
    const best = priced[0];
    const star = cs.filter(c => /[★☆]/.test(c.rarity || '')).length;
    const titles = [...new Map(cs.map(c => [c.title.name, c.title])).values()];
    const t0 = titles[0];
    const tUrl0 = t0.urlSafe ? titleUrl(s, t0) : base;
    const rar = [...new Set(cs.map(c => c.rarity).filter(Boolean))];
    const topR = best ? best.rarity : rar[0];
    const url = ch.url;
    const title = `${ch.name}の買取価格一覧【ユニアリ】${topR ? topR + '・' : ''}パラレル全${cs.length}種｜${shop}`;
    const desc = `ユニアリ（ユニオンアリーナ）「${ch.name}」のカードの買取価格一覧（全${cs.length}種）。` + (best ? `最高は${rName(best)}の${yen(best.price)}。` : '') +
      (star ? `パラレル（★付き）は${star}種。` : '') + `収録：${titles.map(t => withAlias(t.name)).join('・')}。${shop}の買取価格を毎日更新。`;
    const crumbs = [['TOP', '/'], [page, base], [t0.name, tUrl0], [ch.name + 'のカード一覧', url]];
    const li = c => `<li><a href="${cardUrl(s, c)}">${c.imageUrl ? `<img src="${esc(small(c.imageUrl, 120))}" alt="" loading="lazy" decoding="async">` : '<span class="ph"></span>'}` +
      `<span class="tx"><span>${esc(rName(c))}${/[★☆]/.test(c.rarity || '') ? ' <small style="display:inline;color:#b45309">パラレル</small>' : ''}</span><small>${esc(c.title.name)}｜${esc(c.model)}</small></span><b>${esc(fmtPrice(c.price) || '要問い合わせ')}</b></a></li>`;
    const pts = [];
    if (best) pts.push(`いちばん高いのは<b>${esc(rName(best))}</b>で <b>${esc(yen(best.price))}</b>`);
    pts.push(`カードは全${cs.length}種${star ? `（うちパラレル・★付きが${star}種）` : ''}`);
    pts.push(`収録作品：${titles.map(t => t.urlSafe ? `<a href="${titleUrl(s, t)}">${esc(t.name)}</a>` : esc(t.name)).join('、')}`);
    const rk = titles.map(t => rankUrl(s, t) ? `<a href="${rankUrl(s, t)}">${esc(t.name)}の当たりランキング</a>` : '').filter(Boolean);
    const faq = [];
    if (best) faq.push([`${ch.name}のカードでいちばん高いのは？`, `${rName(best)}（${best.model}）で、${shop}の買取価格は${yen(best.price)}です（${upd}時点）。`]);
    if (star) faq.push([`${ch.name}のパラレル（★付き）は何種類？`, `買取表に載っているのは${star}種です（${cs.filter(c => /[★☆]/.test(c.rarity || '')).map(c => c.rarity).filter((v, i, a) => a.indexOf(v) === i).join('・')}）。`]);
    faq.push(['買取表に載っていないカードは？', '店頭で査定します。買取価格はカードの状態・在庫状況・相場により変わる場合があります。']);
    const ld = [crumbsLd(crumbs),
      { '@context': 'https://schema.org', '@type': 'ItemList', name: `${ch.name}（ユニアリ）の買取価格一覧`, itemListElement: cs.slice(0, 30).map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: rName(c), url: ORIGIN + cardUrl(s, c) })) },
      { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
    const body = `<span class="rk-badge">ユニアリ・${esc(s.store)}の買取価格</span>
<h1>【ユニアリ】${esc(ch.name)}の買取価格一覧（パラレル・${esc(topR || '')} 全${cs.length}種）</h1>
<p class="rk-meta">${upd}更新・全${cs.length}種・毎日自動で更新</p>
<section class="rk-box"><h2>${esc(ch.name)}のカードの買取価格まとめ</h2><ul>${pts.map(x => `<li>${x}</li>`).join('')}</ul></section>
<section class="rk-sec"><h2>${esc(ch.name)}のカード 買取価格の高い順</h2><ul class="rk-list">${cs.map(li).join('')}</ul>
<p class="rk-hint">カードを押すと価格の推移が見られます。</p></section>
${rk.length ? `<section class="rk-sec"><h2>作品の当たりランキング</h2><div class="rk-chips">${rk.join('')}</div></section>` : ''}
<section class="rk-sec"><h2>よくある質問</h2><dl class="rk-box rk-faq">${faq.map(([q, a]) => `<dt>Q. ${esc(q)}</dt><dd>A. ${esc(a)}</dd>`).join('')}</dl></section>
<a class="cp-cta" href="${tUrl0}"><span>${esc(t0.name)}の買取表を見る<small>全${(s.data.cards[t0.name] || []).length}種の買取価格</small></span><span aria-hidden="true">›</span></a>`;
    write(path.join(OUT, url, 'index.html'), rankShell(s, cssPath, { title, desc, url, image: best && best.imageUrl ? small(best.imageUrl, 600) : undefined, ld, crumbs, body }));
    sitemap.push([url, TODAY, 'daily', '0.5']);
  }
  return s.chara.size;
}

// ---------- 運営者情報 /about/ ----------
const COMPANY = { name: '株式会社woorth', rep: '代表取締役 中野 泰輔', license: '東京都公安委員会 第301002416292号', tel: '080-8121-4646' };
const STORES = [
  { name: 'ローリエ本舗 AKIHABARA 本店', addr: '東京都千代田区外神田3-16-13 AKIHABARA KADAN 7F', street: '外神田3-16-13 AKIHABARA KADAN 7F', hours: '13:00〜20:00（毎週水曜日は定休日）', x: 'laurier_akiba',
    deal: 'ポケモンカード・PSA鑑定品・ユニオンアリーナ', links: [['ポケカ・PSA買取表', '/honten/'], ['ユニアリ買取表', '/honten/ua/']] },
  { name: 'ローリエ本舗 AKIHABARA 2号店', addr: '東京都千代田区外神田4-9-2 千住ビル 6F', street: '外神田4-9-2 千住ビル 6F', hours: '13:00〜20:00（毎週水曜日は定休日）', x: 'laurier_akiba2',
    deal: 'ユニオンアリーナ・ポケモンカード', links: [['ユニアリ買取表', '/akiba2/ua/'], ['ユニアリ当たりランキング', '/akiba2/ua/rank/']] },
];
function buildAbout(s, sitemap) {
  const url = '/about/';
  const crumbs = [['TOP', '/'], ['運営者情報', url]];
  const row = (k, v) => `<tr><th>${k}</th><td>${v}</td></tr>`;
  const ld = [crumbsLd(crumbs), {
    '@context': 'https://schema.org', '@type': 'Organization', name: COMPANY.name, alternateName: 'ローリエ本舗', url: ORIGIN + '/', telephone: '+81-80-8121-4646',
    founder: undefined, employee: { '@type': 'Person', name: '中野 泰輔', jobTitle: '代表取締役' },
    sameAs: STORES.map(t => 'https://x.com/' + t.x),
    subOrganization: STORES.map(t => ({ '@type': 'Store', name: t.name, telephone: '+81-80-8121-4646',
      address: { '@type': 'PostalAddress', addressCountry: 'JP', addressRegion: '東京都', addressLocality: '千代田区', streetAddress: t.street } })) }];
  const body = `<h1>運営者情報</h1>
<p class="rk-meta">ローリエ本舗（秋葉原のトレーディングカード販売・買取専門店）の運営者情報です。</p>
<section class="rk-box"><table class="cp-tbl">
${row('屋号', 'ローリエ本舗')}
${row('運営会社', esc(COMPANY.name))}
${row('代表者', esc(COMPANY.rep))}
${row('古物商許可', esc(COMPANY.license))}
${row('電話番号', `<a href="tel:${COMPANY.tel.replace(/-/g, '')}">${esc(COMPANY.tel)}</a>`)}
${row('事業内容', 'トレーディングカード（ユニオンアリーナ・ポケモンカード・PSA鑑定品など）の販売・買取')}
</table></section>
${STORES.map(t => `<section class="rk-sec"><h2>${esc(t.name)}</h2><div class="rk-box"><table class="cp-tbl">
${row('所在地', `${esc(t.addr)}<br><a href="https://www.google.com/maps/search/?api=1&amp;query=${encodeURIComponent(t.name)}" target="_blank" rel="noopener">Googleマップで見る</a>`)}
${row('営業時間', esc(t.hours))}
${row('取扱', esc(t.deal))}
${row('X', `<a href="https://x.com/${t.x}" target="_blank" rel="noopener">@${t.x}</a>`)}
</table><div class="rk-chips" style="margin-top:10px">${t.links.map(([l, u]) => `<a href="${u}">${esc(l)} ›</a>`).join('')}</div></div></section>`).join('\n')}`;
  write(path.join(OUT, url, 'index.html'), rankShell(s, writeSharedCss(s), {
    title: '運営者情報｜ローリエ本舗（秋葉原のトレカ販売・買取専門店）',
    desc: `ローリエ本舗の運営者情報。運営会社：${COMPANY.name}、古物商許可：${COMPANY.license}。本店・2号店（東京都千代田区外神田）の所在地・営業時間・連絡先。`,
    url, ld, crumbs, body }));
  sitemap.push([url, TODAY, 'monthly', '0.4']);
}

// 全ページのヘッダーに「ログイン・会員登録」（ログイン中は「マイページ」）、フッターに文字のリンクを足す
// ログイン中かどうかは、ログインしたときに付く目印の Cookie（ls_in=1）で見分ける（サーバーには問い合わせない）
const ME_ICON = '<a class="g-me" href="/login/" style="flex:none;display:flex;align-items:center;height:36px;padding:0 16px;border-radius:999px;background:linear-gradient(90deg,#2f63b8,#4a82d0);color:#fff;font-size:13px;font-weight:800;text-decoration:none;white-space:nowrap">ログイン / 新規登録</a>' +
  '<script>try{if(/(^|; )ls_in=1/.test(document.cookie)){document.querySelectorAll(".g-me").forEach(function(m){m.href="/mypage/";m.className="g-me g-ham";m.setAttribute("aria-label","メニューを開く");m.setAttribute("role","button");m.style.cssText="flex:none;display:flex;flex-direction:column;justify-content:center;gap:5px;width:44px;height:44px;padding:0 10px;box-sizing:border-box;border-radius:12px;background:#f1eff7;text-decoration:none";m.innerHTML="<i></i><i></i><i></i>";[].forEach.call(m.children,function(i){i.style.cssText="display:block;height:2.5px;border-radius:2px;background:#5b3db3"})});if(!window.__lsM){window.__lsM=1;var s=document.createElement("script");s.src="/menu.js";s.async=true;document.head.appendChild(s)}}}catch(e){}</script>';
function addAccountLinks() {
  let n = 0;
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f);
    else if (e.name.endsWith('.html')) {
      let h = fs.readFileSync(f, 'utf8');
      if (h.includes('g-me') || !h.includes('class="g-nav"')) continue;
      h = h.replace(/<div class="g-nav">[\s\S]*?<\/a><\/div>/, '<div class="g-nav">' + ME_ICON + '</div>')   // 相場まとめ・X はヘッダーから外して、ログインだけにする
        .replace(/(<small class="g-copy">)/, '$1<a href="/login/" style="color:inherit;text-decoration:underline">ログイン・新規登録</a>　');
      fs.writeFileSync(f, h); n++;
    } } };
  walk(OUT);
  console.log(`  ヘッダーにログインを追加：${n}ページ`);
}

// 全ページに、スマホ用の下のタブ（ホーム／お気に入り／抽選／メディア／マイページ）と、パソコン用の上のメニューを足す
// ・スマホ（幅900px未満）：画面の下に固定のタブ。パソコン：タブは出さず、ヘッダーにメニューを出す
// ・フッターの営業時間に「水曜定休」を足し、抽選・メディアへのリンクも足す
const TAB_SVG = {
  home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  fav: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  lot: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M9 6v12" stroke-dasharray="2 2"/>',
  media: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h5v4H7zM15 9h2M15 13h2M7 16h10"/>',
  my: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
};
const TABS = [['home', 'ホーム', '/'], ['fav', 'お気に入り', '/favorites/'], ['lot', '抽選', '/chusen/'], ['media', 'メディア', '/media/'], ['my', 'マイページ', '/mypage/']];
const PC_NAV = [['home', 'ホーム', '/'], ['lot', '抽選・予約', '/chusen/'], ['media', 'メディア', '/media/'], ['kaitori', 'はじめての方へ', '/kaitori/']];
const CHROME_CSS = `<style id="g-chrome">
.g-tab{position:fixed;left:0;right:0;bottom:0;z-index:60;display:grid;grid-template-columns:repeat(5,1fr);padding:6px 4px calc(6px + env(safe-area-inset-bottom));background:rgba(255,255,255,.97);border-top:1px solid #e7e3f1;-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
.g-tab a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:46px;color:#6b6780;font-size:10px;font-weight:700;text-decoration:none;line-height:1.2}
.g-tab a[aria-current]{color:#5b3db3;font-weight:800}
.g-tab svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
body{padding-bottom:calc(59px + env(safe-area-inset-bottom))}
.kt-bar{bottom:calc(59px + env(safe-area-inset-bottom)) !important;padding-bottom:10px !important}
.g-pc{display:none}
.g-head{position:static}
@media (min-width:900px){
.g-tab{display:none}body{padding-bottom:0}
.kt-bar{bottom:0 !important;padding-bottom:calc(10px + env(safe-area-inset-bottom)) !important}
.g-pc{display:flex;align-items:center;gap:24px;margin:0 auto 0 12px;font-size:14px;font-weight:800;white-space:nowrap}
.g-pc a{display:flex;align-items:center;min-height:44px;color:#1e1b2e;text-decoration:none}
.g-pc a[aria-current]{color:#5b3db3}
}
@media print{.g-tab{display:none}}
</style>`;
const LOGO_NIGO = 'https://lh3.googleusercontent.com/d/1JBOHLtRleuL3gpA8oEtqXmVEiFSDmZIJ=w480-rw';   // 2号店のロゴ（2号店の買取表トップで出しているものと同じ画像）
function addChrome() {
  let n = 0;
  const kindOf = u => u === '/' ? 'home' : /^\/favorites\//.test(u) ? 'fav' : /^\/chusen\//.test(u) ? 'lot' : /^\/media\//.test(u) ? 'media' : /^\/(mypage|login)\//.test(u) ? 'my' : /^\/kaitori\//.test(u) ? 'kaitori' : /^\/zaiko\//.test(u) ? 'zaiko' : '';
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f);
    else if (e.name.endsWith('.html')) {
      let h = fs.readFileSync(f, 'utf8');
      if (h.includes('id="g-chrome"') || !h.includes('<header class="g-head">') || !h.includes('</body>')) continue;
      const u = '/' + path.relative(OUT, f).split(path.sep).join('/').replace(/index\.html$/, '');
      const k = kindOf(u);
      const cur = x => x === k ? ' aria-current="page"' : '';
      const tab = `<nav class="g-tab" aria-label="メインメニュー">${TABS.map(([x, l, href]) => `<a href="${href}"${cur(x)}><svg viewBox="0 0 24 24" aria-hidden="true">${TAB_SVG[x]}</svg>${l}</a>`).join('')}</nav>`;
      const pc = `<nav class="g-pc" aria-label="メニュー">${(STOCK ? [PC_NAV[0], ['zaiko', '店頭在庫', '/zaiko/'], ...PC_NAV.slice(1)] : PC_NAV).map(([x, l, href]) => `<a href="${href}"${cur(x)}>${l}</a>`).join('')}</nav>`;
      // 左上のロゴ：文字ではなくロゴの画像にする。2号店（/akiba2/）のページは青い2号店のロゴ、それ以外は紫のロゴ
      { const n2 = /^\/akiba2\//.test(u);
        const img = n2 ? `<img src="${LOGO_NIGO}" alt="ローリエ本舗 AKIHABARA 2号店"` : `<img src="/img/logo-honten.png" alt="ローリエ本舗 AKIHABARA" width="296" height="100"`;
        h = h.replace(/(<a class="g-brand"[^>]*>)<span class="g-word">ローリエ本舗<\/span>(<\/a>)/, `$1${img} style="height:100%;width:auto;max-width:min(220px,40vw);object-fit:contain;object-position:left center" onerror="this.outerHTML='<span class=\\'g-word\\'>ローリエ本舗</span>'">$2`); }
      h = h.replace(/(<header class="g-head">[\s\S]*?)(<div class="g-nav">)/, (m, a, b) => a + pc + b)
        .replace(/(<div class="ad">[^<]*<br>13:00〜20:00)(<\/div>)/g, '$1（水曜定休）$2')
        .replace(/(<small class="g-copy">)/, '$1<a href="/chusen/" style="color:inherit;text-decoration:underline">抽選・予約情報</a>　<a href="/media/" style="color:inherit;text-decoration:underline">メディア</a>　' + (STOCK ? '<a href="/zaiko/" style="color:inherit;text-decoration:underline">ユニアリ店頭在庫</a>　' : ''))
        .replace('</head>', CHROME_CSS + '\n</head>')   // 見た目の指定は先頭に置く（下に置くと、読み込みの途中で上のメニューが素の文字で一瞬見えてしまう）
        .replace('</body>', tab + '\n</body>');
      fs.writeFileSync(f, h); n++;
    } } };
  walk(OUT);
  console.log(`  下のタブ・上のメニューを追加：${n}ページ`);
}

// ---------- 管理画面（会員数など）。検索にもサイトマップにも出さない ----------
// URLは Netlify の環境変数 ADMIN_PATH で決める（このリポジトリは公開なので、ここには書かない）。未設定なら作らない
// ページは静的ファイルにせず、ビルドのときに Netlify の関数（netlify/functions/admin-page.mjs）を書き出して、そこから返す
// ・Basic認証（ADMIN_BASIC_USER / ADMIN_BASIC_PASS）→ ページが開く
// ・さらに ADMIN_EMAILS のメールでログインしている人だけ、数字（<管理画面>/api/stats）が出る
// 管理画面の「記事」タブの見た目
const ADMIN_MEDIA_CSS = `
.adm-nav{display:flex;gap:6px;margin-bottom:16px}.adm-nav button{height:40px;padding:0 18px;border:0;border-radius:10px;background:#e9e5f4;color:#6b6780;font-size:14px;font-weight:800;font-family:inherit;cursor:pointer}.adm-nav button.on{background:#6d4aa6;color:#fff}
#med button,#med input,#med textarea,#med select{font-family:inherit}
.md-hd{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px}.md-hd h1{margin:0}
.md-pri{height:44px;padding:0 18px;border:0;border-radius:10px;background:linear-gradient(135deg,#5b3db3,#8b6fe0);color:#fff;font-size:14px;font-weight:800;cursor:pointer;white-space:nowrap}.md-pri[disabled]{opacity:.6}
.md-msg{margin:0 0 12px;padding:10px 12px;border-radius:10px;font-size:13px;font-weight:700;line-height:1.6;background:#e3f4ec;color:#17694a}.md-msg.warn{background:#fff3d6;color:#8a5a00}
.md-fl{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.md-fl button{height:36px;padding:0 14px;border-radius:999px;border:1px solid #d9d4e8;background:#fff;color:#1e1b2e;font-size:12px;font-weight:800;cursor:pointer}.md-fl button.on{background:#1e1b2e;border-color:#1e1b2e;color:#fff}
.md-list{background:#fff;border:1px solid #e7e3f1;border-radius:14px;overflow:hidden}.md-row{display:flex;align-items:center;gap:12px;width:100%;padding:12px 14px;border:0;border-top:1px solid #f1eff7;background:#fff;text-align:left;cursor:pointer;color:#1e1b2e}.md-row:first-child{border-top:0}.md-row:hover{background:#faf8fe}
.md-row .th{flex:none;width:76px;height:44px;border-radius:6px;background:#e4e0ee;overflow:hidden}.md-row .th img{width:100%;height:100%;object-fit:cover;display:block}.md-row .tt{flex:1;min-width:0}.md-row b{display:block;font-size:14px;line-height:1.45}.md-row small{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:4px;font-size:12px;color:#6b6780}.md-row .go{flex:none;font-size:12px;font-weight:800;color:#5b3db3}
#med i.cat{font-style:normal;padding:2px 8px;border-radius:6px;background:#ede9fe;color:#5b3db3;font-size:11px;font-weight:800}#med i.st{font-style:normal;padding:2px 10px;border-radius:999px;font-size:11px;font-weight:800}i.st.live{background:#e3f4ec;color:#17694a}i.st.sched{background:#fff3d6;color:#8a5a00}i.st.draft{background:#f1eff7;color:#6b6780}
.md-empty{background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:28px 16px;text-align:center;font-size:13px;color:#6b6780}
.md-bar{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:8px;margin:0 -16px 14px;padding:10px 16px;background:#fff;border-bottom:1px solid #e7e3f1}.md-bar button{height:40px;padding:0 14px;border-radius:10px;border:1px solid #d9d4e8;background:#fff;color:#1e1b2e;font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap}.md-bar .md-back{border:0;padding:0 4px}.md-bar .md-pri{border:0;color:#fff;background:linear-gradient(135deg,#5b3db3,#8b6fe0)}
.md-bar span{flex:1;min-width:0;font-size:12px;color:#6b6780;line-height:1.4}.md-bar span.ok{color:#17694a;font-weight:700}.md-bar span.warn{color:#8a5a00;font-weight:700}
.md-ed{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:20px;align-items:start}.md-side{background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:16px}
.md-f{display:flex;flex-direction:column;gap:6px;margin-bottom:14px}.md-f>span{font-size:12px;font-weight:800;color:#3d3a52}.md-f small,.md-b small{font-size:11px;color:#6b6780;line-height:1.5}
#med input,#med select,#med textarea{width:100%;box-sizing:border-box;border:1px solid #d9d4e8;border-radius:10px;background:#fff;color:#1e1b2e;font-size:16px;padding:10px 12px}#med input,#med select{height:46px;padding-top:0;padding-bottom:0}#med textarea{line-height:1.7;resize:vertical}#med input:focus,#med select:focus,#med textarea:focus{outline:none;border-color:#6d4aa6}
#med input.ttl{height:54px;font-size:17px;font-weight:800}#med input.h2{font-weight:900;font-size:17px;border-left:4px solid #6d4aa6}#med input.h3{font-weight:800}
.md-tools{display:flex;align-items:center;gap:6px;padding:8px;border:1px solid #d9d4e8;border-bottom:0;border-radius:12px 12px 0 0;background:#f6f3fc}.md-tools button{height:36px;padding:0 12px;border-radius:8px;border:1px solid #d9d4e8;background:#fff;font-size:12px;font-weight:800;cursor:pointer;color:#1e1b2e}.md-tools i{font-style:normal;font-size:11px;color:#6b6780}
#mdBlocks{border:1px solid #d9d4e8;border-top:0;background:#fff;padding:10px}.md-b{display:flex;flex-direction:column;gap:6px;padding:10px;border:1px solid #e7e3f1;border-radius:12px;margin-bottom:8px;background:#fcfbfe}.md-b:focus-within{border-color:#b9a9e8;background:#fff}
.md-bh{display:flex;align-items:center;justify-content:space-between}.md-bh b{font-size:11px;color:#5b3db3}.md-bh span{display:flex;gap:4px}.md-bh button{width:34px;height:30px;border-radius:7px;border:1px solid #e7e3f1;background:#fff;font-size:13px;cursor:pointer;color:#3d3a52}.md-bh button[disabled]{opacity:.35}
#med img.pv{display:block;max-width:100%;max-height:180px;border-radius:8px;background:#e4e0ee}
.md-add{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:10px;border:1px solid #d9d4e8;border-top:0;border-radius:0 0 12px 12px;background:#f6f3fc}.md-add i{font-style:normal;font-size:12px;font-weight:800;color:#3d3a52}.md-add button{height:38px;padding:0 12px;border-radius:8px;border:1px solid #d9d4e8;background:#fff;color:#5b3db3;font-size:12px;font-weight:800;cursor:pointer}
.md-seg{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:4px;border-radius:10px;background:#e9e5f4}.md-seg button{height:38px;border:0;border-radius:7px;background:transparent;color:#6b6780;font-size:13px;font-weight:800;cursor:pointer}.md-seg button.on{background:#fff;color:#1e1b2e;box-shadow:0 1px 3px rgba(30,27,46,.12)}
.md-del{width:100%;height:42px;border-radius:10px;border:1px solid #f0b4c0;background:#fff;color:#c2413b;font-size:13px;font-weight:800;cursor:pointer}
.md-pvw{max-width:420px;margin:0 auto}.md-pvp{background:#f4f2fb;border:1px solid #e7e3f1;border-radius:18px;padding:16px}.md-pvp h1{font-size:21px;line-height:1.5;margin:6px 0 12px}.md-pvp img.hero{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:14px;margin-bottom:14px;background:#e4e0ee}
.md-pvp .toc{background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:12px 14px;margin-bottom:16px;font-size:13px}.md-pvp .toc b{display:block;margin-bottom:4px}.md-pvp .toc span{display:block;color:#5b3db3;font-weight:800;line-height:1.9}
@media(max-width:820px){.md-ed{grid-template-columns:minmax(0,1fr)}.md-bar span{display:none}.md-bar .md-back{margin-right:auto}}
${MEDIA_CSS}`;
function buildAdmin() {
  const key = String(process.env.ADMIN_PATH || '').replace(/[^0-9A-Za-z_-]/g, '');
  if (key.length < 8) { console.log('  管理画面：ADMIN_PATH が未設定なので作りません'); return; }
  const ADMIN_PATH = '/' + key + '/';
  const html = `<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><title>管理</title>
<style>
body{margin:0;background:#f4f6fb;color:#1f1d2e;font-family:"Hiragino Sans","Noto Sans JP",system-ui,sans-serif}
.w{max-width:1100px;margin:0 auto;padding:20px 16px 60px}
h1{font-size:20px;margin:0 0 4px}.sub{font-size:12px;color:#7a7494;margin:0 0 18px}
.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px}
.c{background:#fff;border-radius:14px;padding:14px;box-shadow:0 1px 6px rgba(31,29,46,.06)}
.c small{display:block;font-size:12px;color:#5b5675;font-weight:700}.c b{display:block;font-size:28px;margin-top:4px}.c i{font-style:normal;font-size:12px;color:#7a7494}
.c.big b{font-size:40px;color:#2f63b8}
h2{font-size:15px;margin:22px 0 8px}
.bars{display:flex;align-items:flex-end;gap:3px;height:120px;background:#fff;border-radius:14px;padding:12px 12px 26px;position:relative}
.bar{flex:1;background:#4a82d0;border-radius:3px 3px 0 0;min-height:2px;position:relative}.bar span{position:absolute;bottom:-18px;left:50%;transform:translateX(-50%);font-size:9px;color:#7a7494;white-space:nowrap}
table{width:100%;border-collapse:collapse;background:#fff;border-radius:14px;overflow:hidden;font-size:13px}
th,td{padding:9px 10px;border-bottom:1px solid #eef2f9;text-align:left;white-space:nowrap}th{background:#eef2f9;font-size:12px}
td.e{white-space:normal;word-break:break-all}
.btn{border:1.5px solid #d6dff0;background:#fff;border-radius:10px;padding:6px 12px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit}
.nf{text-align:center;padding:80px 16px;color:#5b5675}
.tw{overflow-x:auto;border-radius:14px}.mut{color:#7a7494;font-size:12px}td a{color:#2f63b8;text-decoration:none}
tr.mr{cursor:pointer}tr.mr:hover td{background:#f6f8fd}tr.sub2>td{background:#f4f6fb;padding:8px 10px 14px}tr.sub2 table{border-radius:10px;font-size:12.5px}
${ADMIN_MEDIA_CSS}</style></head><body><div class="w"><nav id="admNav" class="adm-nav"></nav><div id="app"><p class="sub">読み込み中…</p></div><div id="med" hidden></div></div>
<script>
(function(){
var app=document.getElementById('app'),show=false,data=null,cards={},openM='';
function hash(k){var h=5381;for(var i=0;i<k.length;i++)h=((h*33)^k.charCodeAt(i))>>>0;return h%64}
function yen(n){return typeof n==='number'?Math.round(n).toLocaleString('ja-JP')+'円':'—'}
function cname(k){var c=cards[k];return c?esc(c[0])+(c[1]?' '+esc(c[1]):'')+' <span class="mut">['+esc(c[2])+'] '+esc(c[6]||'')+'</span>':'<span class="mut">'+esc(k)+'</span>'}
function clink(k){return'<a href="/'+esc(k)+'/" target="_blank" rel="noopener">'+cname(k)+'</a>'}
function price(k){var c=cards[k];return c&&typeof c[4]==='number'?c[4]:null}
function favHtml(j){var F=j.favs||[],f=j.fav||{n:0,members:0,qty:0};
 var byC={},byM={},total=0;F.forEach(function(r){var p=price(r.k);
  var c=byC[r.k]=byC[r.k]||{k:r.k,n:0,q:0};c.n++;c.q+=r.q;
  var m=byM[r.email]=byM[r.email]||{email:r.email,n:0,q:0,v:0,t:r.t,rows:[]};m.n++;m.q+=r.q;m.rows.push(r);if(p!=null){m.v+=p*r.q;total+=p*r.q}if(r.t>m.t)m.t=r.t});
 var top=Object.keys(byC).map(function(k){return byC[k]}).sort(function(a,b){return b.n-a.n||b.q-a.q}).slice(0,30);
 var ms=Object.keys(byM).map(function(k){return byM[k]}).sort(function(a,b){return String(b.t).localeCompare(String(a.t))});
 var h='<h2>お気に入り</h2><div class="g">'+card('登録数（合計）',f.n.toLocaleString())+card('使っている会員',f.members)+card('所持数の合計',f.qty.toLocaleString(),'枚')+card('買取額の合計',yen(total),'今の買取表の価格')+'</div>';
 if(!F.length)return h+'<p class="sub">まだお気に入りの登録はありません。</p>';
 h+='<h2>人気のカード（登録した会員が多い順・30件）</h2><div class="tw"><table><tr><th>カード</th><th>会員</th><th>所持数</th><th>買取価格</th></tr>'+top.map(function(c){return'<tr><td class="e">'+clink(c.k)+'</td><td>'+c.n+'人</td><td>'+c.q+'枚</td><td>'+yen(price(c.k))+'</td></tr>'}).join('')+'</table></div>';
 h+='<h2>会員ごとのお気に入り（'+ms.length+'人）</h2><p class="sub">行を押すと、その会員が登録しているカードが開きます。</p><div class="tw"><table><tr><th>メールアドレス</th><th>種類</th><th>所持数</th><th>買取額の合計</th><th>最後に追加</th></tr>'+ms.map(function(m){
  var r='<tr class="mr" data-m="'+esc(m.email)+'"><td class="e">'+(openM===m.email?'▼ ':'▶ ')+esc(show?m.email:mask(m.email))+'</td><td>'+m.n+'種類</td><td>'+m.q+'枚</td><td>'+yen(m.v)+'</td><td>'+d(m.t)+'</td></tr>';
  if(openM===m.email)r+='<tr class="sub2"><td colspan="5"><table><tr><th>カード</th><th>所持数</th><th>買取価格</th><th>追加した日</th></tr>'+m.rows.map(function(x){return'<tr><td class="e">'+clink(x.k)+'</td><td>'+x.q+'枚</td><td>'+yen(price(x.k))+'</td><td>'+d(x.t)+'</td></tr>'}).join('')+'</table></td></tr>';
  return r}).join('')+'</table></div>'+(F.length>=5000?'<p class="sub">※ 新しい順に5,000件までを表示しています。</p>':'');
 return h}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
function d(t){if(!t)return'—';var x=new Date(t);return x.getFullYear()+'/'+(x.getMonth()+1)+'/'+x.getDate()+' '+('0'+x.getHours()).slice(-2)+':'+('0'+x.getMinutes()).slice(-2)}
function mask(e){var p=String(e).split('@');return p[0].slice(0,2)+'***@'+(p[1]||'')}
function card(l,v,n,cls){return'<div class="c '+(cls||'')+'"><small>'+l+'</small><b>'+v+'</b>'+(n?'<i>'+n+'</i>':'')+'</div>'}
function render(){var j=data,m=j.members,a=j.active,l=j.logins;
 var days=[],map={};j.daily.forEach(function(r){map[r.day]=r.n});
 for(var i=29;i>=0;i--){var x=new Date(Date.now()+9*3600e3-i*864e5);var k=x.toISOString().slice(0,10);days.push([k,map[k]||0])}
 var mx=Math.max.apply(null,days.map(function(r){return r[1]}).concat([1]));
 app.innerHTML='<h1>ローリエ本舗 管理</h1><p class="sub">'+esc(j.me)+' でログイン中・'+d(j.now)+' 時点　<button class="btn" id="re">更新</button></p>'
 +'<div class="g">'+card('会員数（合計）',m.total.toLocaleString(),'','big')+card('今日の新規',m.today)+card('7日間の新規',m.d7)+card('30日間の新規',m.d30)+'</div>'
 +'<div class="g">'+card('1日以内に来た会員',a.a1)+card('7日以内に来た会員',a.a7)+card('30日以内に来た会員',a.a30)+'</div>'
 +'<div class="g">'+card('今日のログインメール',l.mails_today,'7日間 '+l.mails7+'通')+card('今日のログイン',l.logins_today,'7日間 '+l.logins7+'回')+'</div>'
 +'<h2>新規登録（30日間）</h2><div class="bars">'+days.map(function(r,i){return'<div class="bar" title="'+r[0]+'：'+r[1]+'人" style="height:'+(r[1]/mx*100)+'%">'+(i%5===4?'<span>'+r[0].slice(5).replace('-','/')+'</span>':'')+'</div>'}).join('')+'</div>'
 +'<h2>最近登録した会員（50件）　<button class="btn" id="sh">'+(show?'メールを隠す':'メールを表示')+'</button></h2>'
 +'<table><tr><th>メールアドレス</th><th>登録日</th><th>最終ログイン</th></tr>'+j.recent.map(function(r){return'<tr><td class="e">'+esc(show?r.email:mask(r.email))+'</td><td>'+d(r.created_at)+'</td><td>'+d(r.last_login_at)+'</td></tr>'}).join('')+'</table>'
 +favHtml(j);
 document.getElementById('re').onclick=load;document.getElementById('sh').onclick=function(){show=!show;render()};
 Array.prototype.forEach.call(document.querySelectorAll('tr.mr'),function(tr){tr.onclick=function(){var e=tr.getAttribute('data-m');openM=openM===e?'':e;var y=window.scrollY;render();window.scrollTo(0,y)}});}
// カードの名前と価格は、サイトのお気に入り用データ（/data/fav/）から読む
function loadCards(j){var need={};(j.favs||[]).forEach(function(r){if(!cards[r.k])need[hash(r.k)]=1});
 return Promise.all(Object.keys(need).map(function(n){return fetch('/data/fav/'+n+'.json').then(function(r){return r.json()}).then(function(o){for(var k in o.cards)cards[k]=o.cards[k]}).catch(function(){})}))}
function load(){fetch('api/stats',{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw r.status;return r.json()}).then(function(j){data=j;return loadCards(j)}).then(render)
 .catch(function(st){if(st===401){location.reload();return}app.innerHTML='<div class="nf"><h1>管理者のメールアドレスでログインしてください</h1><p>管理画面の数字は、登録された管理者のメールアドレスでログインしているときだけ表示されます。</p><p><a href="/login/" style="display:inline-block;margin-top:10px;background:#2f63b8;color:#fff;padding:12px 22px;border-radius:10px;font-weight:800;text-decoration:none">ログイン画面へ</a></p></div>'})}
load();
})();
</script>
<script>${read(path.join('netlify', 'lib', 'media-render.mjs')).replace(/^export /gm, '')}</script>
<script>${read(path.join('netlify', 'lib', 'admin-media.client.js'))}</script></body></html>`;
  const fn = `// ビルドのときに build.mjs が書き出すファイル（GitHub には入れない）
import { getDatabase } from '@netlify/database';
import { handleAdminPage } from '../lib/admin-page-core.mjs';
const HTML = ${JSON.stringify(html)};
export default async (req) => {
  try {
    return await handleAdminPage(req, { db: getDatabase().sql, admins: process.env.ADMIN_EMAILS,
      user: process.env.ADMIN_BASIC_USER, pass: process.env.ADMIN_BASIC_PASS, html: HTML, base: ${JSON.stringify(ADMIN_PATH)}, hook: process.env.MEDIA_BUILD_HOOK });
  } catch (e) { console.error('admin', e); return new Response('Error', { status: 500 }); }
};
export const config = { path: [${JSON.stringify(ADMIN_PATH.slice(0, -1))}, ${JSON.stringify(ADMIN_PATH + '*')}] };
`;
  fs.mkdirSync(path.join('netlify', 'functions'), { recursive: true });
  fs.writeFileSync(path.join('netlify', 'functions', 'admin-page.mjs'), fn);
  console.log('  管理画面：関数を書き出しました');
}

// ---------- お気に入り一覧（/favorites/）。ログインした会員だけ。検索には出さない ----------
function buildFavorites(s) {
  if (!s) return;
  const css = writeSharedCss(s);
  const body = `<style>
.fv{max-width:640px;margin:0 auto}
.fv-sum{background:linear-gradient(135deg,#6d4aa6 0%,#4a5fc0 60%,#2f63b8 100%);color:#fff;border-radius:18px;padding:18px 20px;margin-bottom:12px;box-shadow:0 6px 18px rgba(109,74,166,.25)}
.fv-sum small{display:block;font-size:12.5px;font-weight:700;opacity:.92;letter-spacing:.02em}
.fv-sum b{display:block;font-weight:900;line-height:1.2;font-variant-numeric:tabular-nums}
.fv-sum b.t{font-size:clamp(28px,8.5vw,34px);margin:2px 0 14px}.fv-sum b.d{font-size:clamp(19px,5.6vw,22px);margin-top:2px}
.fv-sum b span{font-size:.6em;margin-left:3px;font-weight:800}.fv-sum b i{font-style:normal;font-size:.62em;font-weight:800;margin-left:8px;background:rgba(255,255,255,.22);padding:2px 8px;border-radius:999px;vertical-align:middle}
.fv-sum .cnt{float:right;font-size:11.5px;font-weight:700;opacity:.9}
.fv-bar{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:6px 0 8px;font-size:11.5px;line-height:1.5;color:#7a7494}
.fv-bar select{height:36px;border:1.5px solid #d9d4e8;color:#1e1b2e;border-radius:10px;padding:0 8px;font-size:13px;font-family:inherit;background:#fff}
.fv-list{background:#fff;border:1px solid #e7e3f1;border-radius:18px;padding:6px 14px;box-shadow:0 2px 10px rgba(109,74,166,.06)}
.fv-r{display:grid;grid-template-columns:60px minmax(0,1fr) 96px 10px;gap:8px;align-items:center;padding:14px 0}
.fv-r+.fv-r,.fv-ed+.fv-r{border-top:1px solid #f1eff7}
.fv-r img{width:60px;height:84px;object-fit:contain;border-radius:4px;display:block}
.fv-m{min-width:0}.fv-p{font-size:clamp(17px,5.2vw,22px);font-weight:900;color:#dc2626;line-height:1.15;white-space:nowrap;font-variant-numeric:tabular-nums;letter-spacing:-.01em}.fv-p small{font-size:.6em;margin-left:3px;font-weight:800}
.fv-p.off{font-size:12.5px;color:#7a7494;white-space:normal}
.fv-qb{display:inline-block;margin:6px 0 4px;padding:0;border:0;background:none;font-size:13px;font-weight:800;color:#1e1b2e;cursor:pointer;font-family:inherit}
.fv-qb i{font-style:normal;font-size:10.5px;color:#6d4aa6;background:#ede9fe;font-weight:800;margin-left:6px;padding:2px 7px;border-radius:999px}
.fv-n{display:block;font-size:12px;color:#6b6780;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-decoration:none}
.fv-s{text-align:center;min-width:0}.fv-s svg{width:100%;height:42px;display:block}
.fv-c{font-size:11px;font-weight:800;white-space:nowrap;margin-top:4px;font-variant-numeric:tabular-nums;letter-spacing:-.02em}.up{color:#2e9e75}.dn{color:#d9534f}.eq{color:#9aa3b8}
.fv-go{color:#b9b2d0;font-size:24px;text-decoration:none;font-weight:700;text-align:center}
.fv-ed{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#f6f3fc;border-radius:12px;padding:10px 12px;margin:0 0 12px;font-size:13px;font-weight:800}
.fv-ed button{flex:none;width:36px;height:36px;border:1.5px solid #d9d4e8;border-radius:10px;background:#fff;font-size:18px;cursor:pointer;font-family:inherit}
.fv-ed input{flex:none;width:64px;height:36px;border:1.5px solid #d9d4e8;border-radius:10px;text-align:center;font-size:16px;font-weight:800;font-family:inherit}
.fv-ed .fv-del{width:auto;height:auto;border:0;background:none;color:#d9534f;font-size:12.5px;text-decoration:underline;margin-left:auto}
.fv-ed .fv-ok{width:auto;padding:0 14px;background:#6d4aa6;color:#fff;border-color:#6d4aa6;font-size:13px}
.fv-empty{text-align:center;padding:40px 16px;color:#5b5675;font-size:14px;line-height:1.8}
.fv-tabs{display:flex;background:#ebe7f5;border-radius:12px;padding:4px;margin-bottom:12px}
.fv-tabs button{flex:1;height:38px;border:0;border-radius:9px;background:none;font-family:inherit;font-size:13.5px;font-weight:800;color:#6b6780;cursor:pointer}
.fv-tabs button.on{background:#fff;color:#6d4aa6;box-shadow:0 1px 4px rgba(109,74,166,.18)}
.fv-more{display:block;margin-top:12px;padding:0;border:0;background:none;color:#fff;font-family:inherit;font-size:12.5px;font-weight:800;opacity:.95;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.fc{background:#fff;border:1px solid #e7e3f1;border-radius:18px;padding:16px 14px;margin-bottom:12px;box-shadow:0 2px 10px rgba(109,74,166,.06)}
.fc-h{text-align:center}.fc-h small{display:block;font-size:13px;font-weight:800;color:#1e1b2e}
.fc-h b{display:block;font-size:clamp(26px,8vw,32px);font-weight:900;line-height:1.25;font-variant-numeric:tabular-nums;margin-top:2px}.fc-h b.eq{color:#1e1b2e}
.fc-h b span{font-size:.55em;margin-left:3px}.fc-h b i{font-style:normal;font-size:.42em;font-weight:800;margin-left:8px;padding:3px 8px;border-radius:999px;background:#f1eff7;vertical-align:middle}
.fc-h p{margin:2px 0 8px;font-size:12px;color:#6b6780;min-height:18px;font-variant-numeric:tabular-nums}.fc-h p strong{color:#1e1b2e}
.fc-w{touch-action:pan-y;cursor:crosshair}.fc-w svg{display:block;width:100%;height:auto}
.fc-p{display:flex;gap:6px;margin-top:10px}.fc-p button{flex:1;height:34px;border:0;border-radius:8px;background:none;font-family:inherit;font-size:12.5px;font-weight:800;color:#6d4aa6;cursor:pointer}
.fc-p button.on{background:#6d4aa6;color:#fff}
.fc-b{display:flex;align-items:center;gap:6px;margin-top:12px;padding-top:12px;border-top:1px solid #f1eff7;font-size:11.5px;font-weight:800;color:#7a7494}
.fc-b{flex-wrap:wrap}.fc-b span{flex:0 0 100%;margin-bottom:2px}.fc-b button{flex:1;white-space:nowrap;height:32px;padding:0 8px;border:1.5px solid #d9d4e8;border-radius:999px;background:#fff;font-family:inherit;font-size:11.5px;font-weight:800;color:#6b6780;cursor:pointer}
.fc-b button.on{border-color:#6d4aa6;background:#ede9fe;color:#6d4aa6}
.fc-note{margin:10px 0 0;font-size:11.5px;line-height:1.6;color:#7a7494}
.fc-g{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:11px 2px;font-size:13.5px;font-weight:700;color:#1e1b2e}.fc-g+.fc-g{border-top:1px solid #f1eff7}
.fc-g small{margin-left:8px;font-size:11.5px;color:#7a7494;font-weight:700}.fc-g b{font-size:15px;font-weight:900;font-variant-numeric:tabular-nums}
.fc-g i{display:block;text-align:right;font-style:normal;font-size:11.5px;font-weight:800;font-variant-numeric:tabular-nums}.fc-g span:last-child{text-align:right}
.fc-t{font-weight:900}.fc-t b{font-size:18px}
.fv-btn{display:inline-block;margin-top:12px;background:linear-gradient(90deg,#6d4aa6,#2f63b8);color:#fff;padding:12px 22px;border-radius:12px;font-weight:800;text-decoration:none}
</style>
<div class="fv"><h1 style="font-size:19px;margin:4px 0 12px;color:#1e1b2e"><span style="color:#6d4aa6">♥</span> お気に入りのカード</h1><div id="fv"><p class="fv-empty">読み込み中…</p></div></div>`;
  const script = read(path.join('parts', 'favorites.js'));
  const html = rankShell(s, css, { title: 'お気に入りのカード｜ローリエ本舗', desc: 'お気に入りのカードの買取価格と値動き', url: '/favorites/',
    ld: crumbsLd([['TOP', '/'], ['マイページ', '/mypage/'], ['お気に入り', '/favorites/']]), crumbs: [['TOP', '/'], ['マイページ', '/mypage/'], ['お気に入り', '/favorites/']], body, script })
    .replace('</head>', '<meta name="robots" content="noindex,nofollow">\n</head>');
  write(path.join(OUT, 'favorites', 'index.html'), html);
}

// ---------- 抽選・予約情報（/chusen/）。データは Supabase（トレカ抽選ナビと同じDB）から読む ----------
// Netlify の環境変数 SUPABASE_URL・SUPABASE_KEY があるときだけ作る。LOTTERY_PUBLIC=1 にするまでは検索に出さず、サイトからもリンクしない
// 表の名前は LOTTERY_TABLES（既定：lotteries,products,shops）で変えられる。列の名前は下の pick() の候補から自動で探す
const LOTTERY_PUBLIC = process.env.LOTTERY_PUBLIC !== '0';   // 公開中（止めるときは Netlify の環境変数 LOTTERY_PUBLIC=0）
async function lotteryData() {
  if (FIXTURE_DIR) { const f = path.join(FIXTURE_DIR, 'lottery.json'); return fs.existsSync(f) ? JSON.parse(read(f)) : null; }
  const base = (process.env.SUPABASE_URL || '').replace(/\/$/, ''), key = process.env.SUPABASE_KEY || '';
  if (!base || !key) return null;
  const [tl, tp, ts] = (process.env.LOTTERY_TABLES || 'lotteries,products,shops').split(',').map(x => x.trim());
  const all = async t => {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const r = await fetch(`${base}/rest/v1/${t}?select=*`, { headers: { apikey: key, authorization: 'Bearer ' + key, range: `${from}-${from + 999}` } });
      if (!r.ok) throw new Error(`${t}: HTTP ${r.status} ${(await r.text()).slice(0, 120)}`);
      const rows = await r.json(); out.push(...rows);
      if (rows.length < 1000) return out;
    }
  };
  // どんな表・列があるかをビルドの記録に出す（列の名前と型だけ。中身やキーは出さない）
  try {
    const spec = await fetch(base + '/rest/v1/', { headers: { apikey: key, authorization: 'Bearer ' + key } }).then(r => r.json());
    for (const [n, def] of Object.entries(spec.definitions || {})) console.log(`  [supabase] ${n}: ` + Object.entries(def.properties || {}).map(([c, p]) => c + ':' + (p.format || p.type)).join(', '));
    if (!spec.definitions) console.log('  [supabase] 表の一覧を取れません：' + JSON.stringify(spec).slice(0, 200));
  } catch (e) { console.log('  [supabase] 表の一覧を取れません：' + e.message); }
  const d = { lotteries: await all(tl), products: await all(tp).catch(e => { console.log('  [supabase] ' + e.message); return []; }), shops: await all(ts).catch(e => { console.log('  [supabase] ' + e.message); return []; }) };
  for (const [n, rows] of Object.entries(d)) if (rows[0]) console.log(`  [supabase] ${n} の列：` + Object.keys(rows[0]).map(k => k + (rows.some(r => r[k] != null && r[k] !== '') ? '' : '(空)')).join(', '));
  for (const k of ['area', 'region', 'method', 'apply_method', 'label', 'kind', 'status']) { const v = [...new Set(d.lotteries.map(r => r[k]).filter(x => x != null))]; if (v.length) console.log(`  [supabase] lotteries.${k} の値：` + v.slice(0, 20).join(' / ')); }
  for (const k of ['genre', 'category']) { const v = [...new Set(d.products.map(r => r[k]).filter(x => x != null))]; if (v.length) console.log(`  [supabase] products.${k} の値：` + v.join(' / ')); }
  console.log('  [supabase] products.image_url の例：' + (d.products.map(r => r.image_url).filter(Boolean).slice(0, 3).join(' | ') || 'なし') + `（${d.products.filter(r => r.image_url).length}/${d.products.length}件）`);
  console.log(`  [supabase] 件数：${tl} ${d.lotteries.length}／${tp} ${d.products.length}／${ts} ${d.shops.length}`);
  return d;
}
const cardHash = k => { let h = 0x811c9dc5; for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
const pick = (o, ...names) => { for (const n of names) if (o && o[n] != null && o[n] !== '') return o[n]; return null; };
const GENRES = { pokemon: 'ポケカ', onepiece: 'ワンピース', yugioh: '遊戯王', duelmasters: 'デュエマ', dragonball: 'ドラゴンボール', unionarena: 'ユニアリ', weiss: 'ヴァイス', other: 'その他' };
const AREAS = { national: '全国・通販', nationwide: '全国・通販', online: '全国・通販', all: '全国', hokkaido: '北海道', tohoku: '東北', kanto: '関東', chubu: '中部', kansai: '関西', kinki: '関西', chugoku: '中国', shikoku: '四国', kyushu: '九州', okinawa: '沖縄', local: '店舗限定', store: '店舗限定' };
const METHODS = { web: 'Web応募', app: 'アプリ応募', store: '店頭応募', line: 'LINE応募', x: 'X応募', twitter: 'X応募', mail: 'メール応募' };
function lotteryRows(d) {
  const byId = rows => new Map(rows.map(r => [String(pick(r, 'id', 'uuid')), r]));
  const P = byId(d.products || []), S = byId(d.shops || []);
  return (d.lotteries || []).map(l => {
    const p = P.get(String(pick(l, 'product_id', 'product'))) || l.products || l.product || {};
    const sh = S.get(String(pick(l, 'shop_id', 'shop', 'store_id'))) || l.shops || l.shop || {};
    const g = String(pick(p, 'genre', 'genre_slug', 'category') || pick(l, 'genre') || 'other');
    const m = pick(l, 'method', 'apply_method', 'entry_method');
    const slug = v => { const t = String(v || '').toLowerCase().replace(/[^0-9a-z_-]+/g, '-').replace(/^-+|-+$/g, ''); return t; };
    return {
      id: String(pick(l, 'id', 'uuid')),
      pKey: slug(pick(p, 'slug')) || slug(pick(p, 'id', 'uuid') || pick(l, 'product_id')) || 'x' + cardHash(String(pick(p, 'name') || pick(l, 'product_name', 'title', 'name') || '')),
      sKey: slug(pick(sh, 'slug')) || slug(pick(sh, 'id', 'uuid') || pick(l, 'shop_id', 'store_id')) || 'x' + cardHash(String(pick(sh, 'name') || pick(l, 'shop_name') || '')),
      shopUrl: pick(sh, 'url', 'site_url', 'homepage'),
      desc: pick(p, 'description', 'summary'), release: pick(p, 'release_date', 'released_at', 'release_at'), price: pick(p, 'price', 'list_price'),
      product: String(pick(p, 'name', 'title') || pick(l, 'product_name', 'title', 'name') || ''),
      image: (u => !u ? null : /^https:\/\//.test(u) ? u : /^\/\//.test(u) ? 'https:' + u : u.charAt(0) === '/' ? (process.env.LOTTERY_IMAGE_BASE || 'https://tcg-lottery.netlify.app') + u : u)(String(pick(p, 'image_url', 'image', 'thumbnail_url') || '')),
      shop: String(pick(sh, 'name', 'title') || pick(l, 'shop_name') || ''),
      genre: g, genreName: GENRES[g] || g,
      label: pick(l, 'label', 'kind', 'type_label', 'note_short'),
      start: pick(l, 'start_at', 'starts_at', 'apply_start', 'start_date', 'open_at'),
      end: pick(l, 'end_at', 'ends_at', 'apply_end', 'end_date', 'deadline', 'close_at'),
      result: pick(l, 'result_at', 'announce_at', 'result_date'),
      method: m ? (METHODS[String(m).toLowerCase()] || String(m)) : null,
      area: (a => a ? (AREAS[String(a).toLowerCase()] || String(a)) : null)(pick(l, 'area', 'region', 'area_label')),
      created: pick(l, 'created_at', 'inserted_at', 'published_at'),
      url: pick(l, 'apply_url', 'url', 'source_url', 'link'),
      note: pick(l, 'purchase_note'), cond: pick(l, 'conditions'), cat: pick(p, 'category'), maker: pick(p, 'maker'),
      hidden: pick(l, 'is_hidden', 'hidden', 'deleted_at') ? true : (l.published === false || l.is_published === false || (l.status != null && l.status !== 'published')),
    };
  }).filter(x => x.id && x.product && !x.hidden && /^https?:\/\//.test(String(x.url || 'https://')));
}
let LOT_FEED = [];
async function buildLottery(s, sitemap) {
  if (!s) return;
  let d;
  try { d = await lotteryData(); } catch (e) { console.warn('  抽選情報を読めません：', e.message); return; }
  if (!d) { console.log('  抽選情報：Supabase の設定（SUPABASE_URL・SUPABASE_KEY）がないので作りません'); return; }
  const rows = lotteryRows(d);
  const now = Date.now(), ms = t => t ? new Date(t).getTime() : NaN;
  const phase = x => ms(x.start) > now ? 'upcoming' : (ms(x.end) < now ? 'closed' : 'open');
  const byEnd = (a, b) => (ms(a.end) || 9e15) - (ms(b.end) || 9e15);
  const order = list => list.filter(x => phase(x) === 'open').sort(byEnd)
    .concat(list.filter(x => phase(x) === 'upcoming').sort((a, b) => ms(a.start) - ms(b.start)), list.filter(x => phase(x) === 'closed').sort((a, b) => ms(b.end) - ms(a.end)));
  const open = rows.filter(x => phase(x) === 'open').sort(byEnd);
  const upcoming = rows.filter(x => phase(x) === 'upcoming').sort((a, b) => ms(a.start) - ms(b.start));
  const closed = rows.filter(x => phase(x) === 'closed').sort((a, b) => ms(b.end) - ms(a.end)).slice(0, 30);
  const wd = '日月火水木金土';
  const jst = t => new Date(new Date(t).getTime() + 9 * 3600e3);
  const fmt = (t, time) => { if (!t) return ''; const j = jst(t); return `${j.getUTCMonth() + 1}/${j.getUTCDate()}(${wd[j.getUTCDay()]})` + (time ? ` ${String(j.getUTCHours()).padStart(2, '0')}:${String(j.getUTCMinutes()).padStart(2, '0')}` : ''); };
  const pUrl = x => `/chusen/p/${x.pKey}/`, sUrl = x => `/chusen/s/${x.sKey}/`;
  const okImg = u => /^https:\/\//.test(String(u || ''));
  const thumb = (x, cls) => okImg(x.image) ? `<span class="${cls}"><img src="${esc(x.image)}" alt="${esc(x.product)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('ph');this.parentNode.textContent='${esc(x.genreName)}'"></span>` : `<span class="${cls} ph" aria-hidden="true">${esc(x.genreName)}</span>`;
  const anchor = x => 'l-' + x.id.replace(/[^0-9A-Za-z_-]/g, '');
  const card = (x, hide) => `<article class="lt"${hide === 'p' ? ` id="${anchor(x)}"` : ''} data-g="${esc(x.genre)}" data-s="${esc(x.start || '')}" data-e="${esc(x.end || '')}">
  <div class="lt-top"><span class="lt-g">${esc(x.genreName)}</span><span class="lt-st"></span></div>
  ${hide === 'p' ? '' : `<a class="lt-hd" href="${pUrl(x)}">${thumb(x, 'lt-th')}<h3>${esc(x.product)}</h3></a>`}
  <p class="lt-shop">${hide === 's' ? '' : `<a href="${sUrl(x)}">${esc(x.shop)}</a>`}${x.label ? ` <span>${esc(x.label)}</span>` : ''}</p>
  <dl><div><dt>受付</dt><dd>${x.start ? fmt(x.start) + ' 〜 ' : ''}<b>${x.end ? fmt(x.end, true) : '終了日未定'}</b></dd></div>${x.result ? `<div><dt>発表</dt><dd>${fmt(x.result)}</dd></div>` : ''}</dl>
  ${x.cond || x.note ? `<p class="lt-cond">${esc([x.cond, x.note].filter(Boolean).map(v => typeof v === 'string' ? v : JSON.stringify(v)).join('／')).slice(0, 140)}</p>` : ''}
  <div class="lt-foot">${x.method ? `<span>${esc(x.method)}</span>` : ''}${x.area ? `<span>${esc(x.area)}</span>` : ''}${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener nofollow">応募ページ ↗</a>` : ''}</div>
</article>`;
  const grid = (list, hide) => `<div class="lt-grid">${list.map(x => card(x, hide)).join('\n')}</div>`;
  const sec = (id, h, list, empty) => `<section id="${id}"><h2>${h}<small>${list.length}件</small></h2>${grid(list)}${empty ? `<p class="lt-empty" data-m="${empty}"${list.length ? ' hidden' : ''}>${empty}</p>` : ''}</section>`;
  const CSS = `<style>
.lt-wrap{max-width:960px;margin:0 auto}.lt-wrap h1{font-size:21px;line-height:1.45;margin:4px 0 6px;color:#1e1b2e}.lt-lead{font-size:13px;line-height:1.8;color:#6b6780;margin:0 0 12px}
.lt-nav{display:flex;gap:6px;margin:0 0 12px;border-bottom:2px solid #e7e3f1}.lt-nav a{padding:8px 14px;font-size:13.5px;font-weight:800;color:#6b6780;text-decoration:none;border-bottom:3px solid transparent;margin-bottom:-2px}.lt-nav a.on{color:#6d4aa6;border-color:#6d4aa6}
.lt-f{display:flex;gap:6px;overflow-x:auto;padding:2px 0 10px;-webkit-overflow-scrolling:touch}.lt-f button{flex:none;height:34px;padding:0 14px;border:1.5px solid #d9d4e8;border-radius:999px;background:#fff;color:#1e1b2e;font-size:13px;font-weight:800;font-family:inherit;cursor:pointer}.lt-f button.on{background:#6d4aa6;border-color:#6d4aa6;color:#fff}
.lt-wrap h2{font-size:17px;margin:18px 0 10px;color:#1e1b2e}.lt-wrap h2 small{font-size:12px;color:#9a96ab;margin-left:8px;font-weight:700}
.lt-wrap [hidden]{display:none!important}.lt-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:10px}
.lt{background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:6px;box-shadow:0 2px 8px rgba(109,74,166,.05)}
.lt-top{display:flex;justify-content:space-between;align-items:center}.lt-g{font-size:11px;font-weight:800;color:#6d4aa6;background:#ede9fe;padding:2px 9px;border-radius:999px}
.lt-st{font-size:12px;font-weight:900;color:#2e9e75}.lt-st.soon{color:#dc2626}.lt-st.up{color:#2f63b8}.lt-st.end{color:#9a96ab}
.lt h3{font-size:15px;line-height:1.5;margin:0;padding:0;border:0;color:#1e1b2e;min-width:0}.lt-hd{display:flex;gap:10px;align-items:center;text-decoration:none;margin-top:2px}
.lt-th{flex:none;width:64px;height:64px;border-radius:10px;background:#f6f3fc;border:1px solid #e7e3f1;overflow:hidden;display:flex;align-items:center;justify-content:center}.lt-th img,.lt-hero img{width:100%;height:100%;object-fit:contain;display:block}
.lt-th.ph,.lt-hero.ph{font-size:10px;line-height:1.3;text-align:center;padding:2px;box-sizing:border-box;font-weight:800;color:#6d4aa6;background:linear-gradient(135deg,#ede9fe,#e8eefb)}
.lt-pd{display:flex;gap:14px;align-items:flex-start;background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:14px;margin-bottom:6px}.lt-pd .lt-info{border:0;padding:0;margin:0;flex:1;min-width:0}
.lt-hero{flex:none;width:120px;height:120px;border-radius:12px;background:#f6f3fc;border:1px solid #e7e3f1;overflow:hidden;display:flex;align-items:center;justify-content:center}.lt-hero.ph{font-size:14px}
@media(min-width:700px){.lt-hero{width:180px;height:180px}}.lt-shop{font-size:13px;font-weight:700;margin:0;min-height:1px}.lt-shop a{color:#3d3a52;text-decoration:underline;text-decoration-color:#d9d4e8}.lt-shop span{font-size:11px;font-weight:700;color:#6b6780;background:#f1eff7;padding:1px 7px;border-radius:6px;margin-left:4px}
.lt dl{margin:2px 0;font-size:12.5px;color:#3d3a52}.lt dl div{display:flex;gap:8px}.lt dt{color:#9a96ab;flex:none}.lt dd{margin:0}.lt dd b{color:#1e1b2e}
.lt-cond{font-size:11.5px;line-height:1.6;color:#6b6780;margin:0;background:#f6f3fc;border-radius:8px;padding:6px 8px}
.lt-foot{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:auto;padding-top:6px}.lt-foot span{font-size:11px;font-weight:700;color:#6b6780;border:1px solid #e7e3f1;border-radius:6px;padding:2px 7px}
.lt-foot a{margin-left:auto;font-size:13px;font-weight:900;color:#fff;background:linear-gradient(90deg,#6d4aa6,#2f63b8);padding:8px 14px;border-radius:10px;text-decoration:none}
.lt-empty{font-size:13px;color:#6b6780;background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:18px;text-align:center}.lt-note{font-size:11.5px;line-height:1.8;color:#9a96ab;margin-top:20px}
#closed .lt,.lt.is-end{opacity:.7}
.lt:target{border:2px solid #6d4aa6;scroll-margin-top:12px;opacity:1}
.lt-buy{background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:14px;margin-top:18px}.lt-buy h2{margin:0 0 4px}.lt-buy p{font-size:12.5px;line-height:1.7;color:#3d3a52;margin:0 0 10px}.lt-buy div{display:grid;grid-template-columns:1fr 1fr;gap:8px}.lt-buy a{min-height:54px;display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:12px;color:#fff;text-decoration:none;font-size:14px;font-weight:900}.lt-buy a small{font-size:11px;font-weight:700}.lt-buy a.h{background:linear-gradient(135deg,#5b3db3,#8b6fe0)}.lt-buy a.n{background:linear-gradient(135deg,#2f63b8,#4a82d0)}
.lt-info{background:#fff;border:1px solid #e7e3f1;border-radius:14px;padding:14px;font-size:13px;line-height:1.9;color:#3d3a52;margin-bottom:6px}.lt-info b{color:#1e1b2e}
.lt-day{display:grid;grid-template-columns:74px 1fr;gap:10px;padding:12px 0;border-top:1px solid #e7e3f1}.lt-day:first-of-type{border-top:0}.lt-day .dt{font-size:15px;font-weight:900;color:#1e1b2e}.lt-day .dt small{display:block;font-size:11px;color:#9a96ab;font-weight:700}.lt-day .dt.sun{color:#dc2626}.lt-day .dt.sat{color:#2f63b8}
.lt-day ul{list-style:none;margin:0;padding:0;display:grid;gap:8px}.lt-day li{display:flex;gap:10px;align-items:center;background:#fff;border:1px solid #e7e3f1;border-radius:12px;padding:10px 12px;font-size:13px;line-height:1.6}.lt-day li .lt-th{width:48px;height:48px}.lt-day li>div{min-width:0}.lt-day li a{color:#1e1b2e;font-weight:800;text-decoration:none}.lt-day li small{display:block;color:#6b6780;font-size:12px}.lt-day li i{font-style:normal;font-size:10.5px;font-weight:800;padding:1px 7px;border-radius:999px;margin-right:6px}.lt-day li i.e{background:#fdeaea;color:#dc2626}.lt-day li i.s{background:#e8eefb;color:#2f63b8}
.lt-links{display:flex;flex-wrap:wrap;gap:6px}.lt-links a{font-size:12.5px;font-weight:700;color:#3d3a52;background:#fff;border:1px solid #e7e3f1;border-radius:999px;padding:6px 12px;text-decoration:none}
</style>`;
  // 受付中／開始前／終了は、見ている人の時計で判定し直す（サイトの作り直しが遅れても、締切を過ぎた抽選が「受付中」に残らない）
  const STATUS_JS = `(function(){var now=Date.now(),q=function(r,c){return [].slice.call(r.querySelectorAll(c))},$=function(i){return document.getElementById(i)},cards=q(document,'.lt'),cur='',curN='';
var day=function(t){return Math.floor((t+324e5)/864e5)};
cards.forEach(function(a){var s=Date.parse(a.getAttribute('data-s')),e=Date.parse(a.getAttribute('data-e')),t=a.querySelector('.lt-st'),d;a._s=s;a._e=e;
if(s>now){a._p='upcoming';d=day(s)-day(now);t.textContent=d<1?'本日開始':'開始まで'+d+'日';t.className='lt-st up'}
else if(e<now){a._p='closed';t.textContent='受付終了';t.className='lt-st end';a.classList.add('is-end')}
else if(isNaN(e)){a._p='open';t.textContent='受付中'}
else{a._p='open';d=day(e-1)-day(now);t.textContent=d<1?'本日締切':'あと'+d+'日';if(d<3)t.className='lt-st soon'}});
var R={open:0,upcoming:1,closed:2},cmp=function(x,y){if(x._p!==y._p)return R[x._p]-R[y._p];if(x._p==='open')return (x._e||9e15)-(y._e||9e15);return x._p==='upcoming'?x._s-y._s:y._e-x._e};
var sorted=cards.slice().sort(cmp),list=$('open')&&$('closed');
if(sorted.some(function(a,i){return a!==cards[i]})||list)sorted.forEach(function(a){var g=list?$(a._p).querySelector('.lt-grid'):a.parentNode;g.appendChild(a)});
function draw(){['open','upcoming','closed'].forEach(function(id){var sc=$(id);if(!sc)return;var n=0;
q(sc,'.lt').forEach(function(a){var v=!cur||a.getAttribute('data-g')===cur;a.style.display=v?'':'none';if(v)n++});
sc.querySelector('h2 small').textContent=n+'件';var m=sc.querySelector('.lt-empty');
if(m){m.hidden=n>0;m.textContent=cur?curN+(id==='open'?'の受付中の抽選はありません。':'のこれから始まる抽選はまだありません。'):m.getAttribute('data-m')}
else sc.hidden=!n})}
if(list)draw();
var f=$('ltF');if(f)f.addEventListener('click',function(ev){var b=ev.target.closest('button');if(!b)return;cur=b.getAttribute('data-g');curN=b.textContent;q(f,'button').forEach(function(x){x.classList.toggle('on',x===b)});draw()});
var sum=$('ltSum');if(sum){var op=sorted.filter(function(a){return a._p==='open'}),up=sorted.filter(function(a){return a._p==='upcoming'});
var bt=+sum.getAttribute('data-b'),pass=function(t){return t>bt&&t<=now};if(cards.some(function(a){return pass(a._s)||pass(a._e)})){var B=function(t){var b=document.createElement('b');b.textContent=t;return b},add=function(){[].forEach.call(arguments,function(x){sum.appendChild(typeof x==='string'?document.createTextNode(x):x)})},sh=function(a){var l=a.querySelector('.lt-shop a');return l?l.textContent:''};
sum.textContent='';if(op.length)add('現在 ',B(op.length+'件'),' が受付中です。');else add('現在受付中のものはありません。');
if(sum.getAttribute('data-k')==='p'){if(op.length&&op[0]._e)add('いちばん早い締切は ',B(op[0].querySelector('dd b').textContent),'（'+sh(op[0])+'）です。');if(up.length)add('これから始まる抽選が '+up.length+'件 あります。')}}}
})();`;
  const NOTE = '<p class="lt-note">※ 各店舗が公開している情報をまとめたものです。応募の条件や期間は変わることがあります。必ず応募ページで最新の内容を確認してください。当店（ローリエ本舗）の抽選ではないものも含みます。</p>';
  const nav = on => `<nav class="lt-nav"><a href="/chusen/"${on === 'list' ? ' class="on"' : ''}>抽選一覧</a><a href="/chusen/calendar/"${on === 'cal' ? ' class="on"' : ''}>締切カレンダー</a></nav>`;
  const css = writeSharedCss(s);
  let pages = 0;
  const out = (url, title, desc, crumbs, body, pri) => {
    let html = rankShell(s, css, { title, desc, url, ld: crumbsLd(crumbs), crumbs, body: CSS + `<div class="lt-wrap">${body}${NOTE}</div>`, script: STATUS_JS });
    if (!LOTTERY_PUBLIC) html = html.replace('</head>', '<meta name="robots" content="noindex,nofollow">\n</head>');
    else if (sitemap) sitemap.push([url, TODAY, 'daily', pri]);
    write(path.join(OUT, url, 'index.html'), html); pages++;
  };
  const TOP = [['TOP', '/'], ['抽選・予約情報', '/chusen/']];

  // 一覧
  // 絞り込みボタン：ページに出ている抽選のジャンルをすべて出す（受付中・開始前があるジャンルを先に、受付終了だけのジャンルはそのあと）
  const genres = [...new Set(open.concat(upcoming, closed).map(x => x.genre).filter(Boolean))];
  { const first = ['pokemon', 'unionarena'], rank = g => { const i = first.indexOf(g); return i < 0 ? first.length : i; }; genres.sort((x, y) => rank(x) - rank(y)); }   // ポケカ → ユニアリ → そのほか（そのほかは今までの順）
  const dayOf = t => { const j = jst(t); return `${j.getUTCFullYear()}-${j.getUTCMonth()}-${j.getUTCDate()}`; };
  const endsToday = open.filter(x => x.end && dayOf(x.end) === dayOf(now)).length;
  const soon = open.filter(x => x.end).slice(0, 2).map(x => `${x.product}（${x.shop}・${fmt(x.end, true)}）`);
  out('/chusen/', `${open.length ? `【受付中${open.length}件】` : ''}ポケカ・ワンピース・ユニアリ抽選情報まとめ ${mdj(TODAY).replace(/(\d+)月(\d+)日/, '$1/$2')}更新｜ローリエ本舗`,
    (open.length ? `${endsToday ? `本日締切${endsToday}件。` : ''}${soon.length ? `直近の締切は ${soon.join('、')}。` : ''}` : '') +
      'ポケモンカード・ワンピースカード・ユニオンアリーナなどの抽選販売・予約情報を、締切が近い順に一覧で確認できます。', TOP,
    `<h1>トレカの抽選・予約情報まとめ</h1>
<p class="lt-lead">ポケカ・ワンピース・ユニアリなどの抽選販売・予約の情報を、締切が近い順にまとめています（${mdj(TODAY)}更新）。</p>${nav('list')}
<div class="lt-f" id="ltF"><button data-g="" class="on">すべて</button>${genres.map(g => `<button data-g="${esc(g)}">${esc(GENRES[g] || g)}</button>`).join('')}</div>
${sec('open', '受付中の抽選', open, '今、受付中の抽選はありません。')}
${sec('upcoming', 'これから始まる抽選', upcoming, 'これから始まる抽選はまだありません。')}
${sec('closed', '受付が終わった抽選', closed, '')}`, '0.7');

  // 商品ごと
  const BUY = { pokemon: ['/honten/', '/akiba2/pokeca/', 'ポケカ・PSA'], unionarena: ['/honten/ua/', '/akiba2/ua/', 'ユニアリ'] };
  const group = key => { const m = new Map(); for (const x of rows) { if (!m.has(x[key])) m.set(x[key], []); m.get(x[key]).push(x); } return m; };
  const P = group('pKey'), S = group('sKey');
  for (const [k, list] of P) {
    const x = list[0], o = list.filter(y => phase(y) === 'open').length, u = list.filter(y => phase(y) === 'upcoming').length;
    const shops = [...new Set(list.filter(y => phase(y) !== 'closed').map(y => y.shop))];
    const next = list.filter(y => phase(y) === 'open' && y.end).sort(byEnd)[0];
    const others = [...P.values()].map(l => l[0]).filter(y => y.pKey !== k && y.genre === x.genre).slice(0, 12);
    out(pUrl(x), `${x.product} 抽選・予約まとめ｜${o ? `受付中${o}件${next ? `・最短締切${fmt(next.end).replace(/\(.\)/, '')}` : ''}` : u ? `開始前${u}件` : '受付状況'}｜ローリエ本舗`,
      `${x.product}の抽選販売・予約情報（${mdj(TODAY).replace(/(\d+)月(\d+)日/, '$1/$2')}更新）。${o ? `受付中は${shops.length ? shops.slice(0, 4).join('・') + (shops.length > 4 ? ' ほか' : '') + 'の' : ''}${o}件。${next ? `いちばん早い締切は${fmt(next.end, true)}（${next.shop}）。` : ''}` : '現在受付中の抽選はありません。'}${u ? `これから始まる抽選${u}件も掲載。` : ''}締切・応募方法をまとめています。`,
      TOP.concat([[x.product, pUrl(x)]]),
      `<h1>${esc(x.product)}の抽選・予約情報</h1>${nav('')}
<div class="lt-pd">${thumb(x, 'lt-hero')}<div class="lt-info"><b>${esc(x.product)}</b>の抽選は、<span id="ltSum" data-k="p" data-b="${now}">${o ? `現在 <b>${o}件</b> が受付中です${shops.length ? `（${esc(shops.slice(0, 6).join('、'))}${shops.length > 6 ? ' ほか' : ''}）` : ''}。${next ? `いちばん早い締切は <b>${fmt(next.end, true)}</b>（${esc(next.shop)}）です。` : ''}` : '現在受付中のものはありません。'}${u ? `これから始まる抽選が ${u}件 あります。` : ''}</span>${x.cat || x.maker ? `<br>${[x.cat, x.maker].filter(Boolean).map(esc).join('／')}` : ''}${x.release ? `<br>発売日：${esc(String(x.release).slice(0, 10))}` : ''}${x.price ? `　希望小売価格：${typeof x.price === 'number' || /^\d+$/.test(String(x.price)) ? Number(x.price).toLocaleString('ja-JP') + '円' : esc(String(x.price))}` : ''}${x.desc ? `<br>${esc(x.desc)}` : ''}</div></div>
<h2>抽選・予約の一覧<small>${list.length}件</small></h2>${grid(order(list), 'p')}
${BUY[x.genre] ? `<section class="lt-buy"><h2>当たったら、買取価格をチェック</h2><p>${esc(x.genreName)}のカードの買取価格を、店舗ごとの買取表で見られます。</p><div><a class="h" href="${BUY[x.genre][0]}"><small>本店</small>${BUY[x.genre][2]}買取表</a><a class="n" href="${BUY[x.genre][1]}"><small>2号店</small>${BUY[x.genre][2]}買取表</a></div></section>` : ''}
${others.length ? `<h2>${esc(x.genreName)}のほかの商品</h2><div class="lt-links">${others.map(y => `<a href="${pUrl(y)}">${esc(y.product)}</a>`).join('')}</div>` : ''}`, '0.6');
  }
  // 店舗ごと
  for (const [k, list] of S) {
    const x = list[0]; if (!x.shop) continue;
    const o = list.filter(y => phase(y) === 'open').length;
    out(sUrl(x), `${x.shop}のトレカ抽選・予約まとめ｜${o ? `受付中${o}件` : '受付状況'}（${mdj(TODAY).replace(/(\d+)月(\d+)日/, '$1/$2')}更新）｜ローリエ本舗`,
      `${x.shop}のポケカ・ワンピースなどトレカの抽選販売・予約情報。${o ? `現在${o}件が受付中。` : ''}締切・応募方法をまとめています。`,
      TOP.concat([[x.shop, sUrl(x)]]),
      `<h1>${esc(x.shop)}の抽選・予約情報</h1>${nav('')}
<div class="lt-info"><b>${esc(x.shop)}</b>のトレカの抽選は、<span id="ltSum" data-k="s" data-b="${now}">${o ? `現在 <b>${o}件</b> が受付中です。` : '現在受付中のものはありません。'}</span>これまでに掲載した抽選は ${list.length}件 です。</div>
<h2>抽選・予約の一覧<small>${list.length}件</small></h2>${grid(order(list).slice(0, 60), 's')}`, '0.5');
  }
  // 締切カレンダー（今日から45日ぶん。締切と受付開始を日ごとに並べる）
  const dayKey = t => jst(t).toISOString().slice(0, 10), today = dayKey(now), limit = dayKey(now + 45 * 864e5);
  const days = new Map();
  const put = (t, kind, x) => { if (!t) return; const k = dayKey(t); if (k < today || k > limit) return; if (!days.has(k)) days.set(k, []); days.get(k).push([kind, x, ms(t)]); };
  for (const x of rows) { put(x.end, 'e', x); if (phase(x) === 'upcoming') put(x.start, 's', x); }
  // 同じ日時・同じ種類（締切／開始）・同じ商品は1行にまとめる（店は「ほか◯店」）
  const clGenres = new Set();
  const dayHtml = [...days.keys()].sort().map(k => {
    const j = new Date(k + 'T00:00:00Z'), w = j.getUTCDay(), groups = new Map();
    for (const [kind, x, t] of days.get(k).sort((a, b) => a[2] - b[2])) { const gk = kind + '|' + x.pKey + '|' + t; if (!groups.has(gk)) groups.set(gk, { kind, x, t, shops: [] }); const g = groups.get(gk); if (x.shop && !g.shops.includes(x.shop)) g.shops.push(x.shop); }
    const rowsHtml = [...groups.values()].map(({ kind, x, t, shops }) => { clGenres.add(x.genre);
      return `<a class="cl-r" data-g="${esc(x.genre)}" data-t="${t}" href="${pUrl(x)}">${thumb(x, 'cl-th')}<span class="b"><span class="tg"><i class="${kind}">${kind === 'e' ? '締切' : '開始'} ${fmt(t, true).split(' ')[1]}</i><i class="g g-${esc(x.genre)}">${esc(x.genreName)}</i></span><b>${esc(x.product)}</b>` +
        `<small>${esc(shops[0] || '')}${shops.length > 1 ? ` <u>ほか${shops.length - 1}店</u>` : (x.method ? '・' + esc(x.method) : '')}</small></span><em aria-hidden="true">›</em></a>`; }).join('');
    return `<section class="cl-day" id="d-${k}" data-d="${k}"><div class="cl-dh"><b class="${w === 0 ? 'sun' : w === 6 ? 'sat' : ''}">${j.getUTCMonth() + 1}/${j.getUTCDate()}（${wd[w]}）</b><span class="rel"></span><small></small></div><div class="cl-box">${rowsHtml}</div></section>`;
  }).join('\n');
  const CL_CSS = `<style>
.cl-strip{display:flex;gap:6px;overflow-x:auto;margin:0 -16px 12px;padding:2px 16px;scrollbar-width:none}.cl-strip::-webkit-scrollbar{display:none}
.cl-strip button{flex:none;width:52px;display:flex;flex-direction:column;align-items:center;gap:2px;padding:8px 0 7px;border-radius:14px;border:1px solid #e7e3f1;background:#fff;color:#1e1b2e;font-family:inherit;cursor:pointer}
.cl-strip button span{font-size:11px;font-weight:800}.cl-strip button b{font-size:18px;line-height:1.1}.cl-strip button i{font-style:normal;font-size:10px;font-weight:800;color:#dc2626}
.cl-strip button.on{background:#1e1b2e;border-color:#1e1b2e;color:#fff}.cl-strip button.on i{color:#ffb4b4}.cl-strip button:disabled{color:#b4b0c4;cursor:default}.cl-strip button:disabled i{color:#b4b0c4}
.cl-day{margin:0 0 16px;scroll-margin-top:12px}.cl-dh{display:flex;align-items:baseline;gap:8px;margin:0 2px 8px}.cl-dh b{font-size:17px;color:#1e1b2e}.cl-dh b.sun{color:#dc2626}.cl-dh b.sat{color:#1f5aa8}
.cl-dh .rel{font-size:12px;font-weight:800;color:#6b6780}.cl-dh small{margin-left:auto;font-size:12px;color:#6b6780}.cl-day.today .cl-dh b,.cl-day.today .cl-dh .rel{color:#dc2626}
.cl-box{border-radius:14px;background:#fff;border:1px solid #e7e3f1;overflow:hidden}
.cl-r{display:flex;align-items:center;gap:10px;padding:10px 12px;color:#1e1b2e;text-decoration:none;border-top:1px solid #f1eff7}.cl-r:first-child{border-top:0}.cl-r.past{opacity:.45}
.cl-th{flex:none;width:40px;height:56px;border-radius:6px;background:#f1eff7;overflow:hidden;display:flex;align-items:center;justify-content:center;font-size:9px;color:#8a849e;text-align:center}.cl-th img{width:100%;height:100%;object-fit:contain;display:block}
.cl-r .b{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}.cl-r .tg{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.cl-r i{font-style:normal;padding:1px 7px;border-radius:6px;font-size:11px;font-weight:900;white-space:nowrap}
.cl-r i.e{background:#fdecec;color:#dc2626}.cl-r i.s{background:#e3f4ec;color:#17694a}.cl-r i.g{background:#f1eff7;color:#6b6780;font-size:10px;font-weight:800}.cl-r i.g-pokemon{background:#fff3d6;color:#8a5a00}.cl-r i.g-onepiece{background:#fdecec;color:#b42318}.cl-r i.g-unionarena{background:#ede9fe;color:#5b3db3}
.cl-r b{font-size:13.5px;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.cl-r small{font-size:11.5px;color:#6b6780;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cl-r u{text-decoration:none;font-weight:800;color:#5b3db3}
.cl-r em{flex:none;font-style:normal;color:#b9b2d0;font-size:18px}
</style>`;
  // 「今日」は開いた時点の日付で決める（作り直した日のままにしない）。過ぎた日は隠す
  const CL_JS = `<script>(function(){var W='日月火水木金土',g='',sel='';
function key(t){return new Date(t+9*36e5).toISOString().slice(0,10)}
function run(){var now=Date.now(),today=key(now),any=0,cnt={};
[].forEach.call(document.querySelectorAll('.cl-day'),function(d){var k=d.getAttribute('data-d'),n=0;
[].forEach.call(d.querySelectorAll('.cl-r'),function(r){var on=!g||r.getAttribute('data-g')===g;r.style.display=on?'':'none';if(on)n++;r.classList.toggle('past',k===today&&Number(r.getAttribute('data-t'))<now)});
var diff=Math.round((Date.parse(k+'T00:00:00Z')-Date.parse(today+'T00:00:00Z'))/864e5);
d.hidden=diff<0||n===0;d.classList.toggle('today',diff===0);
d.querySelector('.rel').textContent=diff===0?'今日':diff===1?'明日':diff>1?'あと'+diff+'日':'';d.querySelector('small').textContent=n+'件';
if(!d.hidden){any++;cnt[k]=n}});
var e=document.getElementById('clNone');if(e)e.hidden=any>0;
var st=document.getElementById('clStrip');if(!st)return;var h='';
for(var i=0;i<14;i++){var t=now+i*864e5,k=key(t),j=new Date(t+9*36e5),n=cnt[k]||0;
h+='<button type="button" data-k="'+k+'"'+(n?'':' disabled')+((sel||today)===k&&n?' class="on"':'')+'><span>'+(i===0?'今日':W[j.getUTCDay()])+'</span><b>'+j.getUTCDate()+'</b><i>'+(n?n+'件':'－')+'</i></button>'}
st.innerHTML=h}
document.addEventListener('click',function(ev){var b=ev.target.closest&&ev.target.closest('#clStrip button');
if(b){sel=b.getAttribute('data-k');var d=document.getElementById('d-'+sel);if(d)d.scrollIntoView({behavior:'smooth',block:'start'});run();return}
b=ev.target.closest&&ev.target.closest('#clF button');if(b){g=b.getAttribute('data-g');sel='';[].forEach.call(b.parentNode.children,function(x){x.classList.toggle('on',x===b)});run()}});
run();})();</script>`;
  const clG = ['pokemon', 'unionarena'].concat([...clGenres].filter(x => x !== 'pokemon' && x !== 'unionarena')).filter(x => clGenres.has(x));
  out('/chusen/calendar/', `トレカ抽選の締切カレンダー【${mdj(TODAY)}更新】｜ポケカ・ワンピース・ユニアリ｜ローリエ本舗`,
    'ポケモンカード・ワンピースカードなどの抽選販売の締切日と受付開始日を、日付ごとにまとめたカレンダーです。', TOP.concat([['締切カレンダー', '/chusen/calendar/']]),
    `${CL_CSS}<h1>トレカ抽選の締切カレンダー</h1><p class="lt-lead">抽選の締切と受付開始を、日付ごとにまとめています（45日ぶん・${mdj(TODAY)}更新）。</p>${nav('cal')}
<div class="cl-strip" id="clStrip" aria-label="日付を選ぶ"></div>
${clG.length > 1 ? `<div class="lt-f" id="clF"><button data-g="" class="on">すべて</button>${clG.map(x => `<button data-g="${esc(x)}">${esc(GENRES[x] || x)}</button>`).join('')}</div>` : ''}
${dayHtml}<p class="lt-empty" id="clNone"${dayHtml ? ' hidden' : ''}>この期間に締切・受付開始の抽選はありません。</p>${CL_JS}`, '0.6');
  // メディア（/media/）に並べる：新しく載った抽選を1件ずつ。押すと商品ページのその抽選へ
  if (LOTTERY_PUBLIC) {
    const ft = x => Math.min(ms(x.created) || ms(x.start) || 0, now);
    LOT_FEED = rows.filter(x => ft(x) > now - 45 * 864e5).sort((a, b) => ft(b) - ft(a)).slice(0, 60).map(x => ({ t: ft(x), html:
      `<a class="md-it" data-k="lot" data-c="${ft(x)}" data-s="${esc(x.start || '')}" data-e="${esc(x.end || '')}" data-ed="${x.end ? fmt(x.end).replace(/\(.*/, '') : ''}" href="${pUrl(x)}#${anchor(x)}">${thumb(x, 'md-th')}<span class="md-b"><span class="md-tg"><i class="md-c lot">抽選</i><i class="md-new" hidden>NEW</i></span><b>${esc(x.product)}</b><small>${esc([x.shop, x.method].filter(Boolean).join('｜'))}</small><span><i class="md-st"></i></span></span></a>` }));
  }
  // トップページのバナーはやめた（抽選は下のタブ・上のメニュー・フッターから開く）
  console.log(`  抽選情報：受付中 ${open.length}／開始前 ${upcoming.length}／商品 ${P.size}／店舗 ${S.size}／全 ${pages}ページ（${LOTTERY_PUBLIC ? '公開' : '非公開・noindex'}）`);
}

// ---------- ログイン（/login/・/login/verify/・/mypage/）。検索には出さない。まだサイトからリンクしない ----------
const ACCOUNT_CSS = `<style>
.ac { max-width: 440px; margin: 0 auto; }
.ac-card { background: #fff; border-radius: 18px; padding: 22px 18px; box-shadow: 0 2px 10px rgba(31,29,46,.06); display: flex; flex-direction: column; gap: 12px; }
.ac h1, .ac h2 { font-size: 22px; margin: 4px 0 2px; }
.ac p { margin: 0; font-size: 13.5px; line-height: 1.8; color: #3d3a52; }
.ac label { font-size: 13px; font-weight: 800; }
.ac input { width: 100%; box-sizing: border-box; height: 50px; border: 2px solid #d6dff0; border-radius: 12px; padding: 0 14px; font-size: 16px; font-family: inherit; }
.ac input:focus { outline: none; border-color: #2f63b8; }
.ac input.code { font-size: 26px; letter-spacing: .4em; text-align: center; font-weight: 900; }
.ac-btn { display: block; width: 100%; height: 52px; border: 0; border-radius: 12px; background: linear-gradient(90deg,#2f63b8,#4a82d0); color: #fff; font-size: 16px; font-weight: 900; font-family: inherit; cursor: pointer; text-align: center; line-height: 52px; text-decoration: none; }
.ac-btn[disabled] { opacity: .5; cursor: default; }
.ac-btn.sub { background: #fff; color: #2f63b8; border: 1.5px solid #d6dff0; }
.ac-btn.warn { background: #fff; color: #c23b3b; border: 1.5px solid #f0c9c9; }
.ac-msg { font-size: 13px; font-weight: 700; border-radius: 10px; padding: 10px 12px; }
.ac-msg.err { background: #fdeeee; color: #b42318; }
.ac-msg.ok { background: #eaf6ee; color: #1f7a3d; }
.ac-note { font-size: 12px !important; color: #7a7494 !important; }
.ac-note li { margin: 2px 0; }
.ac-row { display: flex; justify-content: space-between; gap: 10px; font-size: 13.5px; padding: 10px 0; border-top: 1px solid #eef2f9; }
.ac-row b { word-break: break-all; text-align: right; }
.ac [hidden] { display: none !important; }
</style>`;
function buildAccount(s) {
  if (!s) return;
  const css = writeSharedCss(s);
  const page = (url, title, crumbs, body, script) => {
    const html = rankShell(s, css, { title, desc: 'ローリエ本舗の会員ログイン', url, ld: crumbsLd(crumbs), crumbs, body: ACCOUNT_CSS + body, script })
      .replace('</head>', '<meta name="robots" content="noindex,nofollow">\n</head>');
    write(path.join(OUT, url, 'index.html'), html);
  };
  const api = `function api(p, b) { return fetch('/api/auth/' + p, b === undefined ? { credentials: 'same-origin' } : { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { j._s = r.status; return j; }); }).catch(function () { return { _s: 0, error: '通信できませんでした。電波の良いところでもう一度お試しください' }; }); }
function $(id) { return document.getElementById(id); }
function msg(el, t, ok) { el.textContent = t || ''; el.className = 'ac-msg ' + (ok ? 'ok' : 'err'); el.hidden = !t; }`;

  page('/login/', 'ログイン｜ローリエ本舗', [['TOP', '/'], ['ログイン', '/login/']], `<div class="ac">
<div class="ac-card" id="acIn" hidden><h2>ログイン中です</h2><p id="acInMail"></p><a class="ac-btn" href="/mypage/">マイページへ</a></div>
<div class="ac-card" id="ac1">
  <h1>ログイン・新規登録</h1>
  <p>メールアドレスを入れると、ログイン用のURLとコードが届きます。パスワードは要りません。初めての方も同じ手順で登録できます。</p>
  <form id="f1" novalidate><label for="em">メールアドレス</label>
  <input id="em" type="email" inputmode="email" autocomplete="email" placeholder="例：laurier@example.com" required style="margin:6px 0 12px">
  <button class="ac-btn" id="b1" type="submit">ログイン用メールを送る</button></form>
  <div id="m1" class="ac-msg" hidden></div>
  <ul class="ac-note" style="margin:0;padding-left:1.2em"><li>保存するのはメールアドレスだけです（住所・電話番号などは預かりません）。</li><li>マイページからいつでも退会（データの削除）ができます。</li></ul>
</div>
<div class="ac-card" id="ac2" hidden>
  <h2>メールを送りました</h2>
  <p><b id="sentTo"></b> に届いたメールの「ログインする」ボタンを押してください。この画面でコードを入れてもログインできます。</p>
  <form id="f2" novalidate><label for="cd">メールに書かれた6桁のコード</label>
  <input id="cd" class="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" style="margin:6px 0 12px">
  <button class="ac-btn" id="b2" type="submit">ログインする</button></form>
  <div id="m2" class="ac-msg" hidden></div>
  <details class="ac-note"><summary style="cursor:pointer;font-weight:700">メールが届かないときは</summary><ul style="padding-left:1.2em;margin:6px 0 0">
    <li>迷惑メールフォルダを確認してください（送信元：no-reply@laurier-shop.com）。</li>
    <li>メールアドレスの打ち間違いがないか確認してください。</li>
    <li>URL・コードの有効期限は15分です。</li></ul></details>
  <button class="ac-btn sub" id="again" type="button" disabled>もう一度メールを送る</button>
  <button class="ac-btn sub" id="back" type="button">メールアドレスを変える</button>
</div></div>`, `${api}
var email = '', timer;
function nextUrl() { var n = (location.search.match(/[?&]next=([^&]+)/) || [])[1]; try { n = n ? decodeURIComponent(n) : localStorage.getItem('ls_next'); } catch (e) {} return n && (n.charAt(0) === '/' && n.charAt(1) !== '/' && n.indexOf(String.fromCharCode(92)) < 0) ? n : '/mypage/'; }
try { var nx = (location.search.match(/[?&]next=([^&]+)/) || [])[1]; if (nx) localStorage.setItem('ls_next', decodeURIComponent(nx)); } catch (e) {}
api('me').then(function (j) { if (j._s === 200) { $('acInMail').textContent = j.email + ' でログインしています。'; $('acIn').hidden = false; $('ac1').hidden = true; } });
function cool() { var n = 60, b = $('again'); b.disabled = true; clearInterval(timer); timer = setInterval(function () { n--; b.textContent = n > 0 ? 'もう一度メールを送る（' + n + '秒後）' : 'もう一度メールを送る'; if (n <= 0) { b.disabled = false; clearInterval(timer); } }, 1000); }
function send() {
  var b = $('b1'); b.disabled = true; msg($('m1'), '');
  return api('request', { email: email }).then(function (j) {
    b.disabled = false;
    if (j._s !== 200) { msg($('ac2').hidden ? $('m1') : $('m2'), j.error || 'エラーが起きました'); return; }
    $('sentTo').textContent = email; $('ac1').hidden = true; $('ac2').hidden = false; $('cd').value = ''; $('cd').focus(); cool();
  });
}
$('f1').addEventListener('submit', function (e) { e.preventDefault(); email = $('em').value.trim(); if (!/^\\S+@\\S+\\.\\S+$/.test(email)) { msg($('m1'), 'メールアドレスの形を確認してください'); return; } send(); });
$('again').addEventListener('click', function () { msg($('m2'), ''); send().then(function () { if ($('m2').hidden) msg($('m2'), 'メールをもう一度送りました', true); }); });
$('back').addEventListener('click', function () { $('ac2').hidden = true; $('ac1').hidden = false; $('em').focus(); });
$('cd').addEventListener('input', function () { this.value = this.value.replace(/\\D/g, '').slice(0, 6); if (this.value.length === 6) $('f2').requestSubmit ? $('f2').requestSubmit() : null; });
$('f2').addEventListener('submit', function (e) { e.preventDefault(); var c = $('cd').value; if (c.length !== 6) { msg($('m2'), '6桁のコードを入れてください'); return; }
  $('b2').disabled = true; api('verify', { email: email, code: c }).then(function (j) { $('b2').disabled = false; if (j._s === 200) { var u = nextUrl(); try { localStorage.removeItem('ls_next'); } catch (e) {} location.href = u; } else msg($('m2'), j.error || 'エラーが起きました'); }); });`);

  page('/login/verify/', 'ログイン中…｜ローリエ本舗', [['TOP', '/'], ['ログイン', '/login/']], `<div class="ac"><div class="ac-card">
  <h1 id="vt">ログインしています…</h1><div id="vm" class="ac-msg" hidden></div>
  <a class="ac-btn" id="vb" href="/login/" hidden>ログイン画面へ</a></div></div>`, `${api}
var t = (location.hash.match(/[#&]t=([\\w-]+)/) || [])[1];
try { history.replaceState(null, '', location.pathname); } catch (e) {}
if (!t) { $('vt').textContent = 'ログインできませんでした'; msg($('vm'), 'URLが正しくありません。メールのボタンからもう一度開くか、ログイン画面でコードを入れてください。'); $('vb').hidden = false; }
else api('verify', { token: t }).then(function (j) {
  if (j._s === 200) { var u = '/mypage/'; try { var n = localStorage.getItem('ls_next'); if (n && (n.charAt(0) === '/' && n.charAt(1) !== '/' && n.indexOf(String.fromCharCode(92)) < 0)) u = n; localStorage.removeItem('ls_next'); } catch (e) {} location.replace(u); return; }
  $('vt').textContent = 'ログインできませんでした'; msg($('vm'), j.error || 'エラーが起きました'); $('vb').hidden = false; });`);

  page('/mypage/', 'マイページ｜ローリエ本舗', [['TOP', '/'], ['マイページ', '/mypage/']], `<div class="ac"><div class="ac-card" id="mp" hidden>
  <h1>マイページ</h1>
  <div><div class="ac-row"><span>メールアドレス</span><b id="mpMail"></b></div><div class="ac-row"><span>登録日</span><b id="mpSince"></b></div></div>
  <a class="ac-btn" href="/favorites/">♥ お気に入りのカードを見る</a>
  <button class="ac-btn sub" id="out" type="button">ログアウト</button>
  <button class="ac-btn warn" id="del" type="button">退会する（データを削除）</button>
  <div id="delBox" class="ac-msg err" hidden style="display:flex;flex-direction:column;gap:10px">本当に退会しますか？ メールアドレスとログイン情報がすべて削除され、元に戻せません。
    <button class="ac-btn warn" id="delYes" type="button" style="background:#c23b3b;color:#fff;border:0">退会する</button><button class="ac-btn sub" id="delNo" type="button">やめる</button></div>
  <div id="mm" class="ac-msg" hidden></div>
</div></div>`, `${api}
api('me').then(function (j) {
  if (j._s === 401) { location.replace('/login/'); return; }
  if (j._s !== 200) { msg($('mm'), j.error || 'エラーが起きました'); $('mp').hidden = false; return; }
  $('mpMail').textContent = j.email; var d = new Date(j.since); $('mpSince').textContent = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'; $('mp').hidden = false; });
$('out').addEventListener('click', function () { api('logout', {}).then(function () { location.href = '/'; }); });
$('del').addEventListener('click', function () { $('delBox').hidden = false; $('del').hidden = true; });
$('delNo').addEventListener('click', function () { $('delBox').hidden = true; $('del').hidden = false; });
$('delYes').addEventListener('click', function () { api('delete', {}).then(function (j) { if (j._s === 200) location.href = '/'; else msg($('mm'), j.error || 'エラーが起きました'); }); });`);
}

// ---------- 本店：PSA10 高額買取ランキング /honten/psa10/ とキャラ・ポケモン別 /honten/psa10/{ID}/ ----------
const PSA_SUFFIX = /(ex|EX|GX|VMAX|Vmax|VSTAR|Vstar|vstar|V)$/;
function psaKeys(name) {
  let n = String(name || '').replace(/[\s　]+/g, '').replace(/[(（][^)）]*[)）]$/, '');
  const out = new Set();
  const m = n.match(/^(.+?)の(.+)$/);
  const parts = [];
  if (m) { out.add(m[1]); if (PSA_SUFFIX.test(m[2])) parts.push(m[2]); }   // 「ルチアのアピール」→ルチア、「リーリエのピッピex」→リーリエ・ピッピ
  else parts.push(n);
  for (const p of parts.join('&').split('&')) {
    const b = p.replace(/^お誕生日/, '').replace(/^メガ/, '').replace(/^M(?=[゠-ヿ])/, '').replace(PSA_SUFFIX, '').replace(/[XY]$/, '').replace(/マスターボール$/, '');
    if (b) out.add(b);
  }
  return [...out];
}
const isPsaShop = s => s.dir === 'honten/' && s.data.titles.some(t => /PSA/.test(t.name));
function psaSetup(s) {
  if (!isPsaShop(s)) return;
  const g = new Map();
  for (const c of s.list) {
    if (!/PSA/.test(c.title.name)) continue;
    for (const k of psaKeys(c.name)) { if (!g.has(k)) g.set(k, []); g.get(k).push(c); }
  }
  s.psa = new Map();
  for (const [k, cs] of g) {
    if (cs.length < 2) continue;
    let h = 0x811c9dc5; for (let i = 0; i < k.length; i++) { h ^= k.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    s.psa.set(k, { key: k, cards: cs, url: s.base + 'psa10/' + h.toString(36) + '/' });
  }
}
const psaOf = (s, c) => s.psa ? psaKeys(c.name).map(k => s.psa.get(k)).filter(Boolean) : [];
function buildPsa(s, cssPath, sitemap) {
  if (!s.psa) return 0;
  const { base, shop } = s;
  const upd = mdj(TODAY);
  const all = s.list.filter(c => /PSA/.test(c.title.name) && typeof c.price === 'number' && c.price > 0).sort(byPrice);
  if (!all.length) return 0;
  const hub = base + 'psa10/';
  const li = (c, no) => `<li><a href="${cardUrl(s, c)}">${no ? `<span class="no">${no}</span>` : ''}${c.imageUrl ? `<img src="${esc(small(c.imageUrl, 120))}" alt="" loading="lazy" decoding="async">` : '<span class="ph"></span>'}` +
    `<span class="tx"><span>${esc(c.name)} PSA10</span><small>${esc(c.model)}</small></span><b>${esc(yen(c.price))}</b></a></li>`;
  const groups = [...s.psa.values()].map(g => ({ ...g, hi: Math.max(...g.cards.map(c => c.price || 0)) })).sort((a, b) => b.hi - a.hi);
  const chips = groups.map(g => `<a href="${g.url}">${esc(g.key)}（${g.cards.length}）</a>`).join('');
  const faqCommon = ['PSA10以外の鑑定品や、鑑定に出していないカードも買取できますか？', '店頭で査定します。買取価格はカードの状態・在庫状況・相場により変わる場合があります。'];
  const ctaTop = `<a class="cp-cta" href="${base}"><span>本店のポケカ買取表を見る<small>秋葉原 ローリエ本舗 AKIHABARA 本店</small></span><span aria-hidden="true">›</span></a>`;
  // ---- ランキング（一覧） ----
  {
    const best = all[0];
    const faq = [[`PSA10でいちばん高く買取しているカードは？`, `${best.name}（${best.model}）で、${shop}の買取価格は${yen(best.price)}です（${upd}時点）。`], faqCommon];
    const crumbs = [['TOP', '/'], [s.page, base], ['PSA10 高額買取ランキング', hub]];
    const body = `<span class="rk-badge">ポケカ・${esc(s.store)}の買取価格</span>
<h1>ポケカ PSA10 高額買取ランキング</h1>
<p class="rk-meta">${upd}更新・${all.length}種・毎日自動で更新</p>
<section class="rk-box"><h2>秋葉原でポケカのPSA10を売るなら</h2><ul>
<li>${esc(shop)}が買取しているPSA10のポケモンカードを、買取価格の高い順にまとめています。</li>
<li>1位は<b>${esc(best.name)}</b>（${esc(best.model)}）の <b>${esc(yen(best.price))}</b>。</li>
<li>ルチア・マリィ・リーリエなどのキャラやポケモンごとの一覧は<a href="#psaG">こちら</a>。</li></ul></section>
<section class="rk-sec"><h2>PSA10 買取価格 TOP10</h2>${rankBlock(s, all, 'psaTop', false).replace(/<\/span><span class="r"><\/span>/g, '</span><span class="r">PSA10</span>')}</section>
${all.length > 10 ? `<section class="rk-sec"><h2>11位以下のPSA10 買取価格</h2><ol class="rk-list" start="11">${all.slice(10).map((c, i) => li(c, i + 11)).join('')}</ol></section>` : ''}
<section class="rk-sec" id="psaG"><h2>キャラ・ポケモン別のPSA10買取価格</h2><div class="rk-chips">${chips}</div></section>
<section class="rk-sec"><h2>よくある質問</h2><dl class="rk-box rk-faq">${faq.map(([q, a]) => `<dt>Q. ${esc(q)}</dt><dd>A. ${esc(a)}</dd>`).join('')}</dl></section>
${ctaTop}`;
    write(path.join(OUT, hub, 'index.html'), rankShell(s, cssPath, {
      title: `ポケカ PSA10 高額買取ランキング【${upd}更新】｜秋葉原 ${shop}`,
      desc: `秋葉原でポケカ（ポケモンカード）のPSA10を売るなら${shop}。PSA10の買取価格を高い順に${all.length}種掲載。1位は${best.name}の${yen(best.price)}。ルチア・マリィ・リーリエなどキャラ別の一覧も。毎日更新。`,
      url: hub, image: OG_RANK_PK, crumbs, body,
      ld: [crumbsLd(crumbs), { '@context': 'https://schema.org', '@type': 'ItemList', name: 'ポケカ PSA10 高額買取ランキング', itemListElement: all.slice(0, 20).map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name + ' PSA10', url: ORIGIN + cardUrl(s, c) })) },
        { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] }));
    sitemap.push([hub, TODAY, 'daily', '0.8']);
  }
  // ---- キャラ・ポケモン別 ----
  for (const g of groups) {
    const cs = g.cards.slice().sort(byPrice), best = cs[0];
    const faq = [[`${g.key}のPSA10でいちばん高いカードは？`, `${best.name}（${best.model}）で、${shop}の買取価格は${yen(best.price)}です（${upd}時点）。`], faqCommon];
    const crumbs = [['TOP', '/'], [s.page, base], ['PSA10 高額買取ランキング', hub], [g.key + ' PSA10', g.url]];
    const others = groups.filter(x => x !== g).slice(0, 12).map(x => `<a href="${x.url}">${esc(x.key)}</a>`).join('');
    const body = `<span class="rk-badge">ポケカ・${esc(s.store)}の買取価格</span>
<h1>${esc(g.key)} PSA10 買取価格一覧（ポケカ）</h1>
<p class="rk-meta">${upd}更新・全${cs.length}種・毎日自動で更新</p>
<section class="rk-box"><h2>${esc(g.key)}のPSA10 買取価格まとめ</h2><ul>
<li>いちばん高いのは<b>${esc(best.name)}</b>（${esc(best.model)}）で <b>${esc(yen(best.price))}</b></li>
<li>${esc(shop)}（秋葉原）で買取している${esc(g.key)}のPSA10は全${cs.length}種です</li></ul></section>
<section class="rk-sec"><h2>${esc(g.key)} PSA10 買取価格の高い順</h2><ul class="rk-list">${cs.map(c => li(c)).join('')}</ul><p class="rk-hint">カードを押すと価格の推移が見られます。</p></section>
<section class="rk-sec"><h2>よくある質問</h2><dl class="rk-box rk-faq">${faq.map(([q, a]) => `<dt>Q. ${esc(q)}</dt><dd>A. ${esc(a)}</dd>`).join('')}</dl></section>
<section class="rk-sec"><h2>ほかのキャラ・ポケモンのPSA10</h2><div class="rk-chips">${others}<a class="all" href="${hub}">PSA10 ランキング ›</a></div></section>
${ctaTop}`;
    write(path.join(OUT, g.url, 'index.html'), rankShell(s, cssPath, {
      title: `${g.key} PSA10 買取価格一覧【ポケカ】全${cs.length}種｜秋葉原 ${shop}`,
      desc: `${g.key}のPSA10（ポケモンカード）の買取価格一覧（全${cs.length}種）。最高は${best.name}（${best.model}）の${yen(best.price)}。秋葉原の${shop}の買取価格を毎日更新。`,
      url: g.url, image: best.imageUrl || undefined, crumbs, body,
      ld: [crumbsLd(crumbs), { '@context': 'https://schema.org', '@type': 'ItemList', name: `${g.key} PSA10 買取価格一覧`, itemListElement: cs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name + ' PSA10', url: ORIGIN + cardUrl(s, c) })) },
        { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }] }));
    sitemap.push([g.url, TODAY, 'daily', '0.6']);
  }
  return groups.length;
}

// ---------- 買取の流れ・よくある質問 /kaitori/（本文は tools/kaitori-body.html） ----------
const KAITORI_FAQ = [
  ['どんな本人確認書類が使えますか？', '運転免許証・健康保険資格確認書・マイナンバーカード・在留カード・特別永住者証明書がご利用になれます。マイナンバー通知カード・健康保険証・有効期限切れのものはご利用になれません。'],
  ['買取表に載っていないカードも売れますか？', 'はい、店頭で査定します。買取価格はカードの状態・在庫状況・相場により変わる場合があります。'],
  ['未成年・高校生でも買取できますか？', '18歳未満の方、および18歳以上でも高校に在学中の方は、保護者の同意書が必要です。買取の際に保護者の方へお電話で確認し、確認が取れない場合は買取をお断りします。小学生以下の方は、保護者の方の同伴が必要です。'],
  ['予約は必要ですか？', '予約は不要です。大量にお持ち込みの場合は、事前に各店舗のXのDMでご連絡いただくとスムーズです。'],
  ['ユニアリとポケカ、どちらの店舗でも売れますか？', 'はい、本店・2号店のどちらの店舗でも査定します。'],
  ['買取代金の受け取り方は？', '基本は現金でのお支払いです。買取金額が高額の場合は、お振込でのお支払いとなります（金額の基準は店舗や日によって異なります）。お振込の場合は、買取完了日を0日目として4営業日以内にお振込します。'],
  ['定休日・営業時間は？', '本店・2号店とも13:00〜20:00、毎週水曜日が定休日です。'],
];
function buildKaitori(s, sitemap) {
  const url = '/kaitori/';
  const crumbs = [['TOP', '/'], ['買取の流れ', url]];
  let body = read(path.join('tools', 'kaitori-body.html'));
  const faq = `<div style="background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 4px 16px rgba(80,50,160,.08)">${KAITORI_FAQ.map(([q, a], i) =>
    `<details class="kt-q"${i === 0 ? ' open' : ''}><summary><b><span style="color:#6d4fc2">Q.</span> ${esc(q)}</b><i aria-hidden="true"></i></summary><p><b style="color:#6d4fc2">A.</b> ${esc(a)}</p></details>`).join('')}</div>`;
  body = body.replace('<!--FAQ-->', faq);
  body = `<style>
.rk.kt { padding: 0 0 90px; max-width: 520px; }
.kt-q { border-top: 1px solid #efeaf9; } .kt-q:first-child { border-top: 0; }
.kt-q summary { list-style: none; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 14px 16px; font-size: 13.5px; line-height: 1.5; }
.kt-q summary::-webkit-details-marker { display: none; }
.kt-q summary i { flex: none; width: 24px; height: 24px; border-radius: 50%; background: #f3effc; position: relative; }
.kt-q summary i::before, .kt-q summary i::after { content: ""; position: absolute; left: 7px; top: 11px; width: 10px; height: 2px; background: #6d4fc2; }
.kt-q summary i::after { transform: rotate(90deg); } .kt-q[open] summary i::after { display: none; }
.kt-q p { margin: 0 16px 14px; font-size: 12.5px; line-height: 1.8; color: #5b5675; background: #faf8ff; border-radius: 10px; padding: 10px 12px; }
.kt-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 50; display: flex; gap: 8px; padding: 10px 12px calc(10px + env(safe-area-inset-bottom)); background: rgba(255,255,255,.96); border-top: 1px solid #ece7f7; box-shadow: 0 -4px 16px rgba(80,50,160,.08); }
.kt-bar a { flex: 1; text-align: center; color: #fff; border-radius: 12px; padding: 12px 0; font-size: 13px; font-weight: 900; text-decoration: none; }
@media (min-width: 720px) { .kt-bar { left: 50%; right: auto; transform: translateX(-50%); width: 520px; border-radius: 16px 16px 0 0; } }
</style>
<div style="background:#f4f1fb;color:#1f1d2e;display:flex;flex-direction:column;padding-top:4px">
${body}
</div>
<nav class="kt-bar" aria-label="買取表"><a href="/akiba2/ua/" style="background:linear-gradient(90deg,#2f63b8,#4a82d0)">ユニアリ買取表</a><a href="/honten/" style="background:linear-gradient(90deg,#6d4fc2,#8b6fe0)">ポケカ買取表</a></nav>`;
  const ld = [crumbsLd(crumbs), { '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: KAITORI_FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  let html = rankShell(s, writeSharedCss(s), {
    title: '買取の流れ・必要なもの｜秋葉原でカードを売るならローリエ本舗（ユニアリ・ポケカ買取）',
    desc: '秋葉原でカード（ユニアリ・ポケカ・PSA10）を売るならローリエ本舗。買取はかんたん4ステップ。必要な本人確認書類、18歳未満・高校生の方の保護者同意書（PDF）、支払い方法、店舗の場所・営業時間（水曜定休）をご案内します。',
    url, image: ORIGIN + '/img/ogp.jpg', ld, crumbs, body });
  html = html.replace('<main class="rk">', '<main class="rk kt">');
  write(path.join(OUT, url, 'index.html'), html);
  sitemap.push([url, TODAY, 'monthly', '0.8']);
}

// ---------- LP /akihabara/（検索から来た人向け。売る前に値段がわかる、秋葉原のカードショップ）。サイトの上のメニュー・下のタブは出さない ----------
const LP_CSS = `<style>
body { background: #fff; }
.lp { max-width: 520px; margin: 0 auto; color: #1e1b2e; background: #fff; font-size: 14px; line-height: 1.85; }
.lp a { text-decoration: none; }
.lp h1, .lp h2, .lp h3, .lp p { margin: 0; }
.lp-top { display: flex; align-items: center; justify-content: space-between; padding: 8px 14px; border-bottom: 1px solid #eee9f7; }
.lp-top img { height: 36px; width: auto; display: block; }
.lp-top span { font-size: 11px; font-weight: 700; color: #3d3a52; text-align: right; line-height: 1.5; }
.lp-fv { background: #f6f4fb; }
.lp-fv .ph { position: relative; }
.lp-fv .ph img { width: 100%; height: 240px; object-fit: cover; object-position: 60% 40%; display: block; }
.lp-fv .ph span { position: absolute; left: 14px; bottom: -14px; padding: 6px 14px; background: #5b3db3; color: #fff; font-size: 13px; font-weight: 900; border-radius: 4px; }
.lp-fv .in { padding: 34px 18px 30px; display: flex; flex-direction: column; gap: 16px; }
.lp-fv small { font-size: 12.5px; font-weight: 700; color: #6b6780; }
.lp-fv h1 { font-size: 28px; font-weight: 900; line-height: 1.45; margin-top: 4px; }
.lp-fv p { color: #3d3a52; }
.lp-row { display: flex; gap: 10px; overflow-x: auto; margin: 0 -18px; padding: 2px 18px; scrollbar-width: none; } .lp-row::-webkit-scrollbar { display: none; }
.lp-row a { flex: none; width: 118px; background: #fff; border-radius: 14px; border: 1px solid #e7e3f1; padding: 8px; display: flex; flex-direction: column; gap: 5px; color: #1e1b2e; }
.lp-row .im { aspect-ratio: 5 / 7; border-radius: 7px; background: #ede8f8; overflow: hidden; } .lp-row .im img { width: 100%; height: 100%; object-fit: contain; display: block; font-size: 0; }
.lp-row .n { font-size: 11.5px; font-weight: 700; line-height: 1.35; height: 31px; overflow: hidden; }
.lp-row i { font-style: normal; align-self: flex-start; padding: 1px 7px; border-radius: 6px; background: #f1ecfa; color: #5b3db3; font-size: 10px; font-weight: 900; }
.lp-row small { font-size: 9.5px; color: #6b6780; line-height: 1; } .lp-row b { font-size: 16px; color: #dc2626; line-height: 1; }
.lp-note { font-size: 11.5px; color: #6b6780; line-height: 1.6; }
.lp-btn { height: 56px; border-radius: 12px; background: #5b3db3; color: #fff; display: flex; align-items: center; justify-content: center; gap: 8px; font-size: 16.5px; font-weight: 900; }
.lp-btn.o { height: 52px; background: #fff; border: 1.5px solid #5b3db3; color: #5b3db3; font-size: 15px; }
.lp-btn svg, .lp-fact svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.lp-fact { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); background: #fff; border: 1px solid #dad5e8; border-radius: 12px; }
.lp-fact div { padding: 11px 4px; display: flex; flex-direction: column; align-items: center; gap: 3px; text-align: center; line-height: 1.35; border-left: 1px solid #dad5e8; } .lp-fact div:first-child { border-left: 0; }
.lp-fact svg { color: #5b3db3; } .lp-fact b { font-size: 13.5px; font-weight: 900; } .lp-fact span { font-size: 10.5px; color: #6b6780; }
.lp-ad { background: #fff; border: 1px solid #dad5e8; border-radius: 12px; padding: 2px 14px; }
.lp-ad div { display: flex; gap: 10px; align-items: baseline; padding: 9px 0; font-size: 12.5px; border-top: 1px solid #e7e3f1; } .lp-ad div:first-child { border-top: 0; }
.lp-ad b { width: 44px; flex: none; color: #6d4aa6; } .lp-ad div + div b { color: #1f5aa8; } .lp-ad span { color: #3d3a52; }
.lp-sec { padding: 34px 18px; display: flex; flex-direction: column; gap: 14px; }
.lp-sec.soft { background: #f6f4fb; }
.lp-sec > h2 { text-align: center; font-size: 24px; font-weight: 900; line-height: 1.45; }
.lp mark { background: linear-gradient(transparent 62%, #e6defa 62%); color: inherit; padding: 0 2px; }
.lp-w { background: #fff; border-radius: 14px; padding: 14px 16px; display: flex; align-items: center; gap: 12px; font-size: 15px; line-height: 1.6; box-shadow: 0 4px 12px rgba(20,40,90,.06); }
.lp-w::before { content: "✓"; flex: none; width: 28px; height: 28px; border-radius: 8px; background: #5b3db3; color: #fff; font-weight: 900; display: flex; align-items: center; justify-content: center; }
.lp-arrow { display: flex; justify-content: center; } .lp-arrow::before { content: ""; border-left: 36px solid transparent; border-right: 36px solid transparent; border-top: 26px solid #f6f4fb; }
.lp-pts { padding: 14px 18px 38px; display: flex; flex-direction: column; gap: 30px; }
.lp-pts > h2 { text-align: center; font-size: 24px; font-weight: 900; line-height: 1.5; }
.lp-pt { position: relative; border-radius: 20px; border: 3px solid #1e1b2e; background: #fff; padding: 30px 16px 18px; box-shadow: 6px 6px 0 #5b3db3; display: flex; flex-direction: column; gap: 12px; }
.lp-pt > i { position: absolute; left: 14px; top: -16px; padding: 4px 14px; border-radius: 999px; background: #5b3db3; color: #fff; font-style: normal; font-size: 14px; font-weight: 900; letter-spacing: .08em; } .lp-pt > i b { font-size: 20px; }
.lp-pt h3 { font-size: 24px; font-weight: 900; line-height: 1.45; }
.lp-pt p { color: #3d3a52; } .lp-pt > a { font-size: 14px; font-weight: 900; color: #5b3db3; }
.lp-g3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.lp-g3 a { display: flex; flex-direction: column; align-items: center; gap: 5px; color: #1e1b2e; text-align: center; }
.lp-g3 .im { width: 100%; aspect-ratio: 5 / 7; border-radius: 7px; background: #ede8f8; overflow: hidden; border: 3px solid #fff; box-shadow: 0 6px 14px rgba(20,12,60,.22); box-sizing: border-box; } .lp-g3 img { width: 100%; height: 100%; object-fit: contain; display: block; font-size: 0; }
.lp-g3 b { font-size: 13.5px; font-weight: 900; white-space: nowrap; } .lp-g3 span { font-size: 10.5px; color: #6b6780; line-height: 1.4; }
.lp-duo { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; padding: 4px 2px 6px; }
.lp-duo figure { margin: 0; background: #fff; padding: 5px 5px 4px; border-radius: 10px; box-shadow: 0 10px 24px rgba(30,20,80,.22); transform: rotate(-2deg); } .lp-duo figure + figure { transform: rotate(2deg); }
.lp-duo img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; display: block; border-radius: 6px; } .lp-duo figcaption { text-align: center; font-size: 10.5px; font-weight: 700; color: #3d3a52; padding-top: 3px; }
.lp-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.lp-two a { background: #fff; border-radius: 16px; overflow: hidden; color: #1e1b2e; box-shadow: 0 6px 16px rgba(20,40,90,.08); display: flex; flex-direction: column; }
.lp-two img, .lp-two .ic { width: 100%; height: 100px; object-fit: cover; object-position: 50% 60%; display: block; } .lp-two .ic { background: #5b3db3; color: #fff; display: flex; align-items: center; justify-content: center; } .lp-two .ic svg { width: 38px; height: 38px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.lp-two div { padding: 12px 12px 14px; display: flex; flex-direction: column; gap: 4px; } .lp-two b { font-size: 16px; font-weight: 900; } .lp-two span { font-size: 12px; line-height: 1.65; color: #3d3a52; } .lp-two em { font-style: normal; font-size: 12.5px; font-weight: 900; color: #5b3db3; margin-top: 2px; }
.lp-trust { background: #2f2452; color: #fff; }
.lp-trust > div { border-radius: 18px; background: #fff; color: #1e1b2e; padding: 6px 16px; }
.lp-trust p { position: relative; padding: 13px 0 13px 38px; border-top: 1px solid #f1eff7; font-size: 12px; color: #6b6780; line-height: 1.6; } .lp-trust p:first-child { border-top: 0; }
.lp-trust p::before { content: "✓"; position: absolute; left: 0; top: 14px; width: 26px; height: 26px; border-radius: 999px; background: #5b3db3; color: #fff; font-weight: 900; font-size: 14px; display: flex; align-items: center; justify-content: center; }
.lp-trust p b { display: block; font-size: 15.5px; font-weight: 900; color: #1e1b2e; }
.lp-st { border-radius: 14px; background: #fff; border: 1.5px solid #1e1b2e; padding: 12px 14px; display: flex; align-items: center; gap: 12px; }
.lp-st > b { flex: none; width: 44px; height: 44px; border-radius: 999px; background: #5b3db3; color: #fff; font-size: 20px; font-weight: 900; display: flex; align-items: center; justify-content: center; }
.lp-st span { font-size: 12px; color: #6b6780; display: block; line-height: 1.5; } .lp-st span b { display: block; font-size: 16px; font-weight: 900; color: #1e1b2e; }
.lp-shop { border-radius: 16px; background: #fff; border: 1px solid #e7e3f1; overflow: hidden; }
.lp-shop .a { display: flex; gap: 12px; padding: 12px; } .lp-shop .a img { width: 92px; height: 92px; object-fit: cover; border-radius: 10px; flex: none; }
.lp-shop .a div { display: flex; flex-direction: column; gap: 4px; min-width: 0; } .lp-shop i { font-style: normal; align-self: flex-start; padding: 2px 10px; border-radius: 999px; background: #6d4aa6; color: #fff; font-size: 11px; font-weight: 900; } .lp-shop.n i { background: #1f5aa8; }
.lp-shop .a b { font-size: 15px; } .lp-shop .a span { font-size: 12px; line-height: 1.55; color: #3d3a52; } .lp-shop .a small { font-size: 12px; color: #6b6780; }
.lp-shop .b { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border-top: 1px solid #f1eff7; } .lp-shop .b a { height: 46px; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 900; color: #6d4aa6; } .lp-shop.n .b a { color: #1f5aa8; } .lp-shop .b a + a { border-left: 1px solid #f1eff7; }
.lp-faq { border-radius: 16px; border: 1px solid #e7e3f1; overflow: hidden; background: #fff; }
.lp-faq details { border-top: 1px solid #f1eff7; } .lp-faq details:first-child { border-top: 0; }
.lp-faq summary { list-style: none; cursor: pointer; padding: 14px 16px; font-size: 14px; font-weight: 900; line-height: 1.5; display: flex; gap: 8px; } .lp-faq summary::-webkit-details-marker { display: none; } .lp-faq summary::before { content: "Q."; color: #5b3db3; }
.lp-faq p { margin: 0 16px 14px; font-size: 13px; line-height: 1.75; color: #3d3a52; background: #faf8ff; border-radius: 10px; padding: 10px 12px; }
.lp-end { background: #2f2452; color: #fff; padding: 36px 18px 38px; display: flex; flex-direction: column; gap: 12px; text-align: center; } .lp-end h2 { font-size: 27px; font-weight: 900; line-height: 1.45; margin-bottom: 6px; } .lp-end .lp-btn { background: #fff; color: #5b3db3; } .lp-end .lp-btn.o { background: transparent; border-color: #fff; color: #fff; }
.lp-foot { padding: 18px 16px 22px; background: #1e1b2e; color: #b9b5cc; font-size: 11.5px; line-height: 1.8; text-align: center; } .lp-foot a { color: #b9b5cc; text-decoration: underline; }
</style>`;
function buildLp(shops, sitemap) {
  const url = '/akihabara/';
  const by = dir => shops.find(s => s.dir === dir);
  const pk2 = by('akiba2/pokeca/'), ua2 = by('akiba2/ua/'), hon = by('honten/'), honUa = by('honten/ua/'), s = ua2 || shops[0];
  if (!s) return;
  // 同じ名前のカード（APカードなど）ばかり並ばないよう、名前の頭が同じものは1枚だけにする
  const top = (x, n) => { const seen = new Set(), out = [];
    for (const c of (x ? x.list : []).filter(c => typeof c.price === 'number' && c.price > 0 && c.imageUrl).sort((a, b) => b.price - a.price)) {
      const k = String(c.name).replace(/[（(].*$/, '').trim(); if (seen.has(k)) continue; seen.add(k); out.push(c); if (out.length >= n) break; }
    return out; };
  const nm = c => esc(c.name) + (c.rarity ? '（' + esc(c.rarity) + '）' : '');
  // 最初の画面の価格は1店舗だけ（本店と2号店の価格を同じ画面に並べない）。ポケカとユニアリの両方がそろう店を使う
  const pick = [[hon, honUa, '本店'], [pk2, ua2, '2号店']].map(([a, b, st]) => ({ a, b, st, P: top(a, 4), U: top(b, 4) }));
  const use = pick.find(x => x.P.length && x.U.length) || pick.find(x => x.U.length) || pick[0];
  const P = use.P, U = use.U, mix = [];
  for (let i = 0; i < 4; i++) { if (P[i]) mix.push([use.a, P[i], use.a === hon ? 'ポケカ PSA10' : 'ポケカ']); if (U[i]) mix.push([use.b, U[i], 'ユニアリ']); }
  const row = mix.length ? `<div class="lp-row">${mix.map(([x, c, g], i) => `<a href="${cardUrl(x, c)}"><span class="im"><img src="${esc(small(c.imageUrl, 240))}" alt="${nm(c)}" ${i > 2 ? 'loading="lazy" ' : ''}decoding="async"></span><i>${g}</i><span class="n">${nm(c)}</span><small>買取価格</small><b>${esc(yen(c.price))}</b></a>`).join('')}</div><span class="lp-note">今日の買取価格（${use.st}・${mdj(TODAY)}更新）。価格はカードの状態・在庫状況で変わる場合があります。</span>` : '';
  // 3枚の絵がかぶらないよう、すでに使ったカード（同じ名前）は飛ばす
  const usedG = new Set(), one = x => { const c = top(x, 6).find(c => !usedG.has(c.name)); if (c) usedG.add(c.name); return c; };
  const g3 = [[pk2, one(pk2), 'ポケカ', '2号店の買取表', '/akiba2/pokeca/'], [hon, one(hon), 'ポケカPSA10', '本店で強化買取', '/honten/'], [honUa, one(honUa), 'ユニアリ', '本店の買取表', '/honten/ua/'], [ua2, one(ua2), 'ユニアリ', '2号店の買取表', '/akiba2/ua/']]
    .filter(([x, c]) => x && c).slice(0, 3)
    .map(([x, c, t, d, href]) => `<a href="${href}"><span class="im"><img src="${esc(small(c.imageUrl, 240))}" alt="${nm(c)}" loading="lazy" decoding="async"></span><b>${t}</b><span>${d}</span></a>`).join('');
  const pic = (n, alt) => `<picture><source srcset="/img/lp-${n}.webp" type="image/webp"><img src="/img/lp-${n}.jpg" alt="${alt}" loading="lazy" decoding="async"></picture>`;
  const I = { go: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>', pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    list: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>', yen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l5 8 5-8M7 12h10M7 16h10M12 12v8"/></svg>',
    tro: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6M10 17h4"/></svg>' };
  const faqs = KAITORI_FAQ.filter(([q]) => /予約|本人確認|未成年|受け取り方|どちらの店舗/.test(q));
  const shop = (t, cls, img, tag, list) => `<div class="lp-shop${cls}"><div class="a"><img src="/img/${img}" alt="${tag}が入っているビルの外観" width="92" height="92" loading="lazy"><div><i>${tag}</i><b>${esc(t.name)}</b><span>${esc(t.addr)}</span><small>13:00〜20:00（水曜定休）</small></div></div><div class="b"><a href="${cls ? MAP_URL.n : MAP_URL.h}" target="_blank" rel="noopener">地図・行き方</a><a href="${list}">この店の買取表</a></div></div>`;
  const body = `${LP_CSS}
<div class="lp">
<header class="lp-top"><a href="/"><img src="/img/logo-honten.png" alt="ローリエ本舗 AKIHABARA" width="296" height="100"></a><span>13:00〜20:00<br>水曜定休・予約不要</span></header>
<section class="lp-fv"><div class="ph"><picture><source srcset="/img/lp-shop2.webp" type="image/webp"><img src="/img/lp-shop2.jpg" alt="ローリエ本舗の店内。ショーケースにカードが並んでいる" width="1000" height="750"></picture><span>秋葉原に2店舗のカードショップ</span></div>
<div class="in"><div><small>ローリエ本舗 AKIHABARA｜ポケカ・ユニアリ</small><h1>売る前に、値段がわかる。<br>秋葉原のカードショップ。</h1></div>
<p>買取価格は毎日サイトで公開しています。販売も、2号店では大会も。13:00〜20:00（水曜定休）、予約なしでどうぞ。</p>
${row}
<a class="lp-btn" href="#lp-list">今日の買取表を見る${I.go}</a><a class="lp-btn o" href="#lp-access">${I.pin}お店の場所・行き方</a>
<div class="lp-fact"><div>${I.list}<b>買取表</b><span>毎日更新</span></div><div>${I.pin}<b>秋葉原に2店舗</b><span>本店・2号店</span></div><div>${I.yen}<b>その場で現金</b><span>予約不要</span></div></div>
<div class="lp-ad"><div><b>本店</b><span>${esc(STORES[0].street)}</span></div><div><b>2号店</b><span>${esc(STORES[1].street)}</span></div></div>
</div></section>
<section class="lp-sec soft"><h2>カードを売るとき、<br><mark>こんな不安、ありませんか？</mark></h2>
<div class="lp-w"><span>行ってみないと、<b>いくらになるか分からない</b></span></div><div class="lp-w"><span><b>どんなお店か分からなくて</b>、持っていくのが不安</span></div><div class="lp-w"><span>大事なカードを<b>ちゃんと見てもらえるか</b>心配</span></div></section>
<div class="lp-arrow" aria-hidden="true"></div>
<section class="lp-pts"><h2>ローリエ本舗では、<br>こうしています。</h2>
<div class="lp-pt" id="lp-list"><i>POINT <b>01</b></i><h3>売る前に、<br><mark>値段がわかる</mark></h3><p>買取表は毎日サイトで更新。売りたいカードの価格を、来店前にスマホで1枚ずつ確かめられます。</p>
<div class="lp-g3">${g3}</div><span class="lp-note">カードを押すと、その買取表が開きます。</span></div>
<div class="lp-pt"><i>POINT <b>02</b></i><h3>ポケカもユニアリも<br><mark>まとめて売れる</mark></h3><p>ポケカのシングル、PSA10、ユニオンアリーナ。本店・2号店のどちらでも査定します（PSA10の強化買取は本店です）。</p></div>
<div class="lp-pt"><i>POINT <b>03</b></i><h3>秋葉原に<br><mark>実店舗が2つ</mark></h3><div class="lp-duo"><figure>${pic('shop1', 'ローリエ本舗の店内。買取カウンターとショーケース')}<figcaption>店内の様子</figcaption></figure><figure>${pic('shop2', 'ローリエ本舗の店内。ロゴの看板とショーケース')}<figcaption>店内の様子</figcaption></figure></div><p>ネットだけのお店ではありません。販売も大会もやっている、ふだんから人が集まるカードショップです。</p></div>
<div class="lp-pt"><i>POINT <b>04</b></i><h3>スタッフが<br><mark>1枚ずつ</mark>査定</h3><div class="lp-duo"><figure>${pic('staff1', 'カウンターでカードを1枚ずつ確認するスタッフ')}<figcaption>1枚ずつ確認</figcaption></figure><figure>${pic('staff2', 'PSA10のカードをルーペで確認するスタッフ')}<figcaption>ルーペでチェック</figcaption></figure></div><p>状態を1枚ずつ確かめて、価格をお伝えします。PSA10もルーペで細かくチェック。納得いただけたら、その場で現金でお支払い（高額の場合は振込）。</p></div>
</section>
<section class="lp-sec soft"><h2>買取だけじゃない、<br><mark>カードショップ</mark>です</h2><div class="lp-two">
<a href="${STOCK ? '/zaiko/' : '#lp-access'}">${pic('shop1', 'ショーケースが並ぶ店内')}<div><b>店頭でカードを販売</b><span>ショーケースで販売中。${STOCK ? 'ユニアリの在庫はサイトでも見られます。' : 'お店でご覧ください。'}</span><em>${STOCK ? '店頭在庫を見る' : 'お店の場所'} ›</em></div></a>
<a href="https://x.com/${STORES[1].x}" target="_blank" rel="noopener"><span class="ic">${I.tro}</span><div><b>2号店では大会も</b><span>対戦できる大会を2号店で開いています。</span><em>2号店のXを見る ›</em></div></a></div></section>
<section class="lp-sec lp-trust"><h2>はじめてでも<br>安心して売れる理由</h2><div>
<p><b>秋葉原に実店舗が2つ</b>本店・2号店。どちらも13:00〜20:00（水曜定休）</p><p><b>古物商許可を受けたお店</b>${esc(COMPANY.license)}</p><p><b>運営会社がはっきりしている</b>${esc(COMPANY.name)}</p><p><b>買取価格をぜんぶ公開</b>その日の価格をサイトで誰でも確認できます</p><p><b>未成年の方の買取もルールどおりに</b>保護者の同意書を確認しています</p></div></section>
<section class="lp-sec"><h2>買取は<mark>かんたん4ステップ</mark></h2>
<div class="lp-st"><b>1</b><span><b>買取表で価格をチェック</b>スマホでそのまま見られます</span></div><div class="lp-st"><b>2</b><span><b>お店に持ち込む</b>予約不要。本人確認書類をお持ちください</span></div><div class="lp-st"><b>3</b><span><b>その場で査定</b>状態を見て、価格をお伝えします</span></div><div class="lp-st"><b>4</b><span><b>現金でお受け取り</b>高額の場合は振込でお支払い</span></div>
<a href="/kaitori/" style="text-align:center;font-size:13px;font-weight:700;color:#5b3db3">必要なもの・未成年の方の同意書について ›</a></section>
<section class="lp-sec soft" id="lp-access"><h2>お店は秋葉原に2つ</h2>${shop(STORES[0], '', 'shop-honten.jpg', '本店', '/honten/')}${shop(STORES[1], ' n', 'shop-nigo.jpg', '2号店', '/akiba2/ua/')}</section>
<section class="lp-sec"><h2>よくある質問</h2><div class="lp-faq">${faqs.map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div></section>
<section class="lp-end"><h2>秋葉原に来たら、<br>ローリエ本舗へ。</h2><a class="lp-btn" href="#lp-list">今日の買取表を見る${I.go}</a><a class="lp-btn o" href="#lp-access">${I.pin}お店の場所・行き方</a></section>
<footer class="lp-foot">運営：${esc(COMPANY.name)}<br>古物商許可 ${esc(COMPANY.license)}<br><a href="/">ローリエ本舗 トップページ</a>　<a href="/about/">運営者情報</a></footer>
</div>`;
  const crumbs = [['TOP', '/'], ['秋葉原のカードショップ ローリエ本舗', url]];
  const ld = [crumbsLd(crumbs), { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  const head = cardHead(s.tpl, { title: `秋葉原のカードショップ ローリエ本舗｜ポケカ・PSA10・ユニアリの買取価格を毎日公開【2店舗】`,
    desc: '秋葉原に2店舗のカードショップ「ローリエ本舗」。ポケカ・PSA10・ユニオンアリーナの買取価格を毎日サイトで公開。予約不要、スタッフが1枚ずつ査定し、その場で現金でお支払い。販売・大会（2号店）もあります。13:00〜20:00、水曜定休。',
    url, image: ORIGIN + '/img/ogp.jpg', cssPath: writeSharedCss(s), ld });
  write(path.join(OUT, url, 'index.html'), `${head}\n<body>\n${body}\n<script>try { gtag('event', 'page_view', { page_title: document.title, page_location: location.href, page_kind: 'LP' }); } catch (e) {}</script>\n</body>\n</html>\n`);
  sitemap.push([url, TODAY, 'daily', '0.9']);
}

// ---------- ユニアリ郵送買取 /yuso/（本文は tools/yuso-body.html）。カードを選ぶと金額の目安→XのDMで申し込み ----------
const X_DM_ID = '2004055183526080512';
const YUSO_PUBLIC = false;   // 郵送買取ページを検索・サイトマップに出すか   // @laurier_akiba2 の数字ID
const YUSO_FAQ = [
  ['どの日の買取価格になりますか？', 'お申し込み日の買取価格で買い取ります（お申し込みの翌日までに到着したものに限ります）。翌日より後に到着した場合は、到着日の買取価格になります。'],
  ['送料はかかりますか？', '送料はお客様のご負担です。'],
  ['査定結果はいつ分かりますか？', '到着から3営業日以内に、XのDMでお知らせします。'],
  ['いつ振り込まれますか？', '査定結果をご承諾いただいてから4営業日以内に、ご本人名義の口座へお振込します。'],
  ['査定額に納得できなかったら？', 'キャンセルできます。返送料はお客様のご負担です。'],
  ['免許証のコピーではだめですか？', '郵送買取では、古物営業法にもとづき、住民票の写し・住民票記載事項証明書・戸籍謄本や抄本・印鑑登録証明書など、市区町村の窓口で発行された証明書の原本が必要です。コピーは使えません。代金は証明書と同じご本人名義の口座にお振込します。'],
  ['未成年でも申し込めますか？', '18歳未満の方・高校在学中の方は、保護者の同意書を同封してください。保護者の方へお電話で確認し、確認が取れない場合は買取をお断りします。'],
  ['ポケカやPSAも郵送で売れますか？', '郵送買取はユニオンアリーナ（ユニアリ）のみです。ポケカ・PSA10は店頭でお買取りします。'],
];
// 郵送買取に出すカードを決めるスプシ（リンクを知っている全員が閲覧可にしておく）
const YUSO_SHEET_ID = process.env.YUSO_SHEET_ID || '';   // 使わない（郵送は GAS の「郵送」の店のスプシ＝api=yuso から読む）
function parseCsv(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; continue; }
    if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else if (ch !== '\r') f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
async function getYusoSheet() {
  if (FIXTURE_DIR) { const f = path.join(FIXTURE_DIR, 'yuso.csv'); return fs.existsSync(f) ? parseCsv(fs.readFileSync(f, 'utf8')) : null; }
  if (!YUSO_SHEET_ID) return null;
  try {
    const r = await fetch(`https://docs.google.com/spreadsheets/d/${YUSO_SHEET_ID}/export?format=csv`, { redirect: 'follow' });
    const t = await r.text();
    if (!r.ok || /^\s*</.test(t)) throw new Error('HTTP ' + r.status + '（共有が「リンクを知っている全員」になっているか確認）');
    return parseCsv(t);
  } catch (e) { console.warn('  郵送買取スプシを読めません：', e.message); return null; }
}
const csvCell = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);

function buildYuso(s, sitemap, yd, sheet) {
  if (!s) return;
  const url = '/yuso/';
  let pick = s.list.filter(c => typeof c.price === 'number' && c.price > 0).map(c => [c, c.price]);
  // スプシの最初の形（ここを読み込んでスプシを作る）
  write(path.join(OUT, 'data', 'yuso-seed.csv'), '\ufeff' + [['掲載', 'カードID', '作品', 'カード名', 'レアリティ', '型番', '店頭価格（作成時）', '郵送価格（空欄＝店頭と同じ）', 'メモ']]
    .concat(pick.map(([c, p]) => ['TRUE', c.slug, c.title.name, c.name, c.rarity || '', c.model || '', p, '', ''])).map(r => r.map(csvCell).join(',')).join('\n'));
  const all = s.list.concat(s.retired || [], s.catalog || []);
  if (sheet && sheet.length > 1) {
    const head = sheet[0].map(h => String(h).trim());
    const col = k => head.findIndex(h => h.startsWith(k));
    const iOn = col('掲載'), iId = col('カードID'), iRare = col('レアリティ'), iModel = col('型番'), iPrice = col('郵送価格');
    const bySlug = new Map(), byMR = new Map();
    for (const c of all) {
      if (!bySlug.has(c.slug)) bySlug.set(c.slug, c);
      const k = String(c.model || '').toUpperCase().replace(/\s/g, '') + '|' + String(c.rarity || '').replace(/\s/g, '');
      byMR.set(k, byMR.has(k) && byMR.get(k) !== c ? null : c);
    }
    const num = v => { const n = Number(String(v ?? '').replace(/[¥,円\s]/g, '')); return n > 0 ? n : 0; };
    const got = [], seen = new Set(); let miss = 0;
    for (const r of sheet.slice(1)) {
      if (String(r[iOn] ?? '').trim().toUpperCase() !== 'TRUE') continue;
      const id = String(r[iId] ?? '').trim().replace(/^UA-0*/i, '');
      let c = id ? bySlug.get(id) : null;
      if (!c && iModel >= 0 && r[iModel]) c = byMR.get(String(r[iModel]).toUpperCase().replace(/\s/g, '') + '|' + String(r[iRare] ?? '').replace(/\s/g, '')) || null;
      if (!c) { miss++; continue; }
      if (seen.has(c.slug)) continue;
      const p = num(r[iPrice]) || (s.byKey.has(c.slug) ? num(s.byKey.get(c.slug).price) : 0);
      if (!p) continue;
      seen.add(c.slug); got.push([c, p]);
    }
    console.log(`  郵送買取：スプシのカード ${got.length}枚（見つからない行 ${miss}件）`);
    if (got.length) pick = got;
  } else if (yd && Array.isArray(yd.cards) && yd.cards.length) {
    const byId = new Map();
    for (const c of all) if (c.id != null && !byId.has(c.id)) byId.set(c.id, c);
    const got = yd.cards.map(([id, p]) => [byId.get(id), p]).filter(([c, p]) => c && typeof p === 'number' && p > 0);
    console.log(`  郵送買取：シートのカード ${got.length}枚（見つからないID ${yd.cards.length - got.length}件）`);
    if (got.length) pick = got;
  } else console.log('  郵送買取：シートがないので2号店の買取表と同じカードを出します');
  const order = new Map(s.data.titles.map((t, i) => [t.name, i]));
  pick.sort((a, b) => (order.get(a[0].title.name) ?? 1e9) - (order.get(b[0].title.name) ?? 1e9) || b[1] - a[1]);
  const rows = pick.map(([c, p]) => [c.slug, c.name, c.rarity || '', c.model || '', c.title.name, p, c.imageUrl ? small(c.imageUrl, 160) : '']);
  write(path.join(OUT, 'data', 'ua2-buy.json'), JSON.stringify({ updated: TODAY, titles: [...new Set(s.data.titles.map(t => t.name).filter(n => rows.some(r => r[4] === n)).concat(rows.map(r => r[4])))], aliases: Object.fromEntries(s.data.titles.map(t => [t.name, titleAliases(t.name).join(' ')]).filter(x => x[1])), rows }));
  const card = 'background:#fff;border-radius:18px;box-shadow:0 4px 16px rgba(80,50,160,.08)';
  const sim = `<section id="ys-sim" style="margin:28px 12px 0;display:flex;flex-direction:column;gap:12px;scroll-margin-top:12px">
    <div style="display:flex;flex-direction:column;gap:2px"><span style="font-size:11px;font-weight:900;color:#6d4fc2;letter-spacing:.15em">SIMULATOR</span><h2 style="margin:0;font-size:20px">送るカードを選んで、買取金額をチェック</h2></div>
    <div style="${card};padding:14px;display:flex;flex-direction:column;gap:8px">
      <b style="font-size:13px">① カードを探す</b>
      <div class="ys-sw"><input id="ysQ" type="search" enterkeyhint="search" placeholder="カード名・キャラ名・型番で検索" autocomplete="off"><button type="button" id="ysClr" aria-label="検索をクリア" hidden>×</button></div>
      <select id="ysT" aria-label="作品で絞り込む" style="height:44px;border:1.5px solid #d6dff0;border-radius:12px;padding:0 10px;font-size:15px;font-family:inherit;background:#fff"><option value="">すべての作品（${rows.length.toLocaleString()}種のカード）</option></select>
      <b style="font-size:13px;margin-top:4px">② カードをタップして選ぶ <span id="ysHit" class="ys-note" style="font-weight:700"></span></b>
      <div id="ysF" class="ys-f" role="group" aria-label="レアリティで絞り込み"></div>
      <div id="ysRes" class="ys-grid"><p class="ys-note" style="grid-column:1/-1;padding:6px 0">カード名を入力するか、作品を選ぶとカードが表示されます。</p></div>
      <button type="button" id="ysMore" class="ys-btn" style="background:#fff;color:#2f63b8;border:1.5px solid #d6dff0;display:none">もっと見る</button>
      <span class="ys-note">郵送買取の対象カード（${mdj(TODAY)}更新）から選べます</span>
    </div>
    <div style="${card};padding:14px;display:flex;flex-direction:column;gap:4px;border-top:5px solid #2f63b8">
      <b style="font-size:14px">買取リスト（<span id="ysCnt">0</span>枚）</b>
      <div id="ysCart"><p class="ys-note" style="padding:10px 0">まだカードが選ばれていません。上のカードをタップして追加してください。</p></div>
      <label class="ys-note" style="display:flex;align-items:center;gap:8px;margin-top:6px">リスト外のカード（ノーマルなど）<input id="ysExtra" type="number" min="0" inputmode="numeric" placeholder="0" style="width:80px;height:36px;border:1.5px solid #d6dff0;border-radius:8px;padding:0 8px;font-size:15px">枚</label>
      <div style="display:flex;justify-content:space-between;align-items:baseline;margin-top:8px;padding-top:10px;border-top:2px dashed #d6dff0"><b style="font-size:13px">買取金額の目安（合計）</b><b id="ysTotal" style="font-size:24px;color:#dc2626">¥0</b></div>
      <span class="ys-note">※カードの状態によって減額になる場合があります。実際の買取金額は、届いたカードを査定して決まります。<br>※お申し込み日の買取価格を適用します（お申し込みの翌日までに到着したものに限ります）。</span>
      <button type="button" id="ysDm" class="ys-btn" style="background:#000;color:#fff;margin-top:8px">𝕏 XのDMでこのリストを送る ›</button>
      <button type="button" id="ysCopy" class="ys-btn" style="background:#fff;color:#1f1d2e;border:1.5px solid #d6dff0">📋 リストをコピー</button>
      <span id="ysMsg" class="ys-note" role="status" style="text-align:center;min-height:1.2em"></span>
    </div>
  </section>`;
  const dm = `<section style="margin:28px 12px 0;display:flex;flex-direction:column;gap:12px">
    <div style="display:flex;flex-direction:column;gap:2px"><span style="font-size:11px;font-weight:900;color:#6d4fc2;letter-spacing:.15em">X（旧Twitter）DM</span><h2 style="margin:0;font-size:20px">申し込み・連絡はXのDMで</h2></div>
    <div style="${card};padding:16px;display:flex;flex-direction:column;gap:12px">
      <div style="display:flex;gap:12px;align-items:center"><img src="/img/mascot-honten.png" alt="" style="flex:none;width:60px;height:60px;border-radius:50%;object-fit:cover;border:2px solid #e5e7eb"><span style="font-size:12.5px;line-height:1.7;color:#5b5675"><b style="color:#1f1d2e;font-size:14px">① 2号店のXからDM</b><br>ローリエ本舗 AKIHABARA 2号店<br><b style="color:#000">𝕏 @laurier_akiba2</b></span></div>
      <a href="https://x.com/laurier_akiba2" target="_blank" rel="noopener" class="ys-btn" style="background:#000;color:#fff">𝕏 @laurier_akiba2 を開く</a>
      <span style="font-size:12.5px;line-height:1.75;color:#5b5675"><b style="color:#1f1d2e;font-size:14px">② 選んだカードをDMで送る</b><br>上の「XのDMでこのリストを送る」を押すと、選んだカードと金額が入った状態でDMが開きます。うまく入らないときは「リストをコピー」してDMに貼り付けてください。お店から<b>申込番号</b>をお返事します。</span>
      <span style="font-size:12.5px;line-height:1.75;color:#5b5675"><b style="color:#1f1d2e;font-size:14px">③ 申込書を印刷して同封</b><br>申込書にご住所・お名前・生年月日・ご職業・振込先口座（ご本人名義）を書いて、カード・証明書（原本）と一緒に送ってください。</span>
      <a href="/docs/yuso-moushikomisho.pdf" target="_blank" rel="noopener" class="ys-btn" style="background:#fff;color:#1f1d2e;border:1.5px solid #d6dff0">⬇ 申込書をダウンロード（PDF）</a>
    </div>
  </section>`;
  const faq = `<div style="${card};overflow:hidden">${YUSO_FAQ.map(([q, a], i) => `<details class="kt-q"${i === 0 ? ' open' : ''}><summary><b><span style="color:#6d4fc2">Q.</span> ${esc(q)}</b><i aria-hidden="true"></i></summary><p><b style="color:#6d4fc2">A.</b> ${esc(a)}</p></details>`).join('')}</div>`;
  const IRAI = url + 'irai/';
  const cta = (t) => `<section style="margin:24px 12px 0"><a href="${IRAI}" style="display:flex;align-items:center;gap:12px;background:#000;color:#fff;border-radius:18px;padding:16px;text-decoration:none;box-shadow:0 6px 18px rgba(0,0,0,.18)"><span style="font-size:26px">📝</span><span style="flex:1;display:flex;flex-direction:column;gap:2px"><small style="font-size:11px;font-weight:800;opacity:.8">${t}</small><b style="font-size:16px">郵送買取を依頼する</b><small style="font-size:11px;opacity:.85">カードを選ぶと買取金額の目安がすぐ分かります</small></span><span style="font-size:20px;font-weight:900">›</span></a></section>`;
  let body = read(path.join('tools', 'yuso-body.html')).replace('<!--SIM-->', cta('流れを確認したら')).replace('<!--DM-->', '').replace('<!--FAQ-->', faq)
    .split('href="#ys-sim"').join(`href="${IRAI}"`).replace('カードを選んで金額をチェック ›', '郵送買取を依頼する ›').replace('カードを選んで申し込む ›', '郵送買取を依頼する ›');
  body = `<style>
.rk.kt { padding: 0 0 40px; max-width: 520px; }
.ys-note { font-size: 11px; color: #5b5675; line-height: 1.6; }
.ys-btn { display: block; width: 100%; text-align: center; border: 0; border-radius: 12px; padding: 13px 0; font-size: 14px; font-weight: 900; font-family: inherit; cursor: pointer; text-decoration: none; }
.ys-r { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-top: 1px solid #eef2f9; }
.ys-sw { position: relative; }
.ys-sw input { width: 100%; box-sizing: border-box; height: 48px; border: 2px solid #2f63b8; border-radius: 12px; padding: 0 40px 0 38px; font-size: 16px; font-family: inherit; background: #fff url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' fill='none' stroke='%232f63b8' stroke-width='2.4' stroke-linecap='round'%3E%3Ccircle cx='8' cy='8' r='6'/%3E%3Cpath d='M12.5 12.5 17 17'/%3E%3C/svg%3E") no-repeat 12px center; -webkit-appearance: none; appearance: none; }
.ys-sw input::-webkit-search-cancel-button { display: none; }
.ys-sw input::placeholder { color: #9aa3b8; font-size: 13px; }
.ys-sw button { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 34px; height: 34px; border: 0; border-radius: 50%; background: #eef2f9; color: #5b5675; font-size: 18px; line-height: 1; cursor: pointer; }
.ys-f { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
.ys-f button { flex: none; border: 1.5px solid #d6dff0; background: #fff; color: #1f1d2e; border-radius: 999px; padding: 7px 12px; font-size: 12px; font-weight: 800; font-family: inherit; cursor: pointer; }
.ys-f button[aria-pressed="true"] { background: #1f1d2e; color: #fff; border-color: #1f1d2e; }
.ys-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
.ys-c { position: relative; display: flex; flex-direction: column; gap: 3px; padding: 6px; border: 2px solid #e6ebf5; border-radius: 12px; background: #fff; cursor: pointer; text-align: left; font-family: inherit; color: #1f1d2e; }
.ys-c.on { border-color: #2f63b8; background: #eef4ff; }
.ys-c img, .ys-c .ph { width: 100%; aspect-ratio: 5 / 7; object-fit: cover; border-radius: 6px; background: #eef2f9; }
.ys-c .n { font-size: 10.5px; font-weight: 800; line-height: 1.3; overflow-wrap: anywhere; }
.ys-c .r { font-size: 9.5px; color: #5b5675; }
.ys-c .p { font-size: 12px; font-weight: 900; color: #dc2626; }
.ys-c .ck { position: absolute; top: 4px; right: 4px; width: 24px; height: 24px; border-radius: 50%; background: #2f63b8; color: #fff; font-size: 13px; font-weight: 900; display: none; align-items: center; justify-content: center; border: 2px solid #fff; }
.ys-c.on .ck { display: flex; }
.ys-r .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ys-r .tx b { font-size: 13px; overflow-wrap: anywhere; } .ys-r .tx small { font-size: 10.5px; color: #5b5675; overflow-wrap: anywhere; }
.ys-r .pr { font-size: 13.5px; color: #dc2626; font-weight: 900; white-space: nowrap; }
.ys-add { flex: none; width: 34px; height: 34px; border-radius: 10px; border: 0; background: #2f63b8; color: #fff; font-size: 18px; font-weight: 900; cursor: pointer; }
.ys-add.on { background: #e7f0ff; color: #2f63b8; }
.ys-q { display: flex; align-items: center; border: 1.5px solid #d6dff0; border-radius: 10px; overflow: hidden; }
.ys-q button { width: 30px; height: 30px; border: 0; background: #fff; color: #2f63b8; font-size: 16px; font-weight: 900; cursor: pointer; }
.ys-q b { width: 26px; text-align: center; font-size: 13px; }
.ys-cr { display: flex; flex-direction: column; gap: 6px; padding: 10px 0; border-top: 1px solid #eef2f9; }
.ys-cr .nm { font-size: 13px; line-height: 1.4; overflow-wrap: anywhere; }
.ys-cr .rw { display: flex; align-items: center; gap: 8px; }
.ys-cr small { flex: 1; min-width: 0; font-size: 10.5px; color: #5b5675; line-height: 1.5; overflow-wrap: anywhere; }
.ys-sub { flex: none; min-width: 88px; text-align: right; font-size: 14px; font-weight: 900; white-space: nowrap; }
.kt-q { border-top: 1px solid #efeaf9; } .kt-q:first-child { border-top: 0; }
.kt-q summary { list-style: none; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 14px 16px; font-size: 13.5px; line-height: 1.5; }
.kt-q summary::-webkit-details-marker { display: none; }
.kt-q summary i { flex: none; width: 24px; height: 24px; border-radius: 50%; background: #f3effc; position: relative; }
.kt-q summary i::before, .kt-q summary i::after { content: ""; position: absolute; left: 7px; top: 11px; width: 10px; height: 2px; background: #6d4fc2; }
.kt-q summary i::after { transform: rotate(90deg); } .kt-q[open] summary i::after { display: none; }
.kt-q p { margin: 0 16px 14px; font-size: 12.5px; line-height: 1.8; color: #5b5675; background: #faf8ff; border-radius: 10px; padding: 10px 12px; }
</style>
<div style="background:#f2f5fc;color:#1f1d2e;display:flex;flex-direction:column;padding-top:4px">
${body}
</div>`;
  const js = `(function () {
  var DM = ${JSON.stringify(X_DM_ID)}, KEY = 'ys-cart', data = null, byId = {}, aliases = {}, titles = [], cart = {}, cur = [], shown = 0, rf = 'all';
  try { cart = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) {}
  var $ = function (id) { return document.getElementById(id); };
  var yen = function (n) { return '¥' + Math.round(n).toLocaleString('ja-JP'); };
  var esc = function (v) { return String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var norm = function (v) { return String(v || '').toLowerCase().normalize('NFKC').replace(/[\\u3041-\\u3096]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); }).replace(/[\\s・　]/g, ''); };
  function save() { try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (e) {} }
  function load(cb) {
    if (data) return cb();
    fetch('/data/ua2-buy.json').then(function (r) { return r.json(); }).then(function (j) {
      aliases = j.aliases || {}; titles = j.titles || []; data = j.rows.map(function (r) { var o = { id: r[0], name: r[1], rar: r[2], model: r[3], title: r[4], price: r[5], img: r[6] || '' }; o.key = norm(o.name + o.rar + o.model + o.title + (aliases[o.title] || '')); byId[o.id] = o; return o; });
      Object.keys(cart).forEach(function (k) { if (!byId[k]) delete cart[k]; }); cb();
    }).catch(function () { $('ysRes').innerHTML = '<p class="ys-note">買取表を読み込めませんでした。時間をおいて再度お試しください。</p>'; });
  }
  var RF = [['all', 'すべて'], ['s3', '★★★'], ['s2', '★★'], ['s1', '★'], ['ap', 'AP'], ['etc', 'その他']];
  var rfOf = function (r) { return /^AP/.test(r) ? 'ap' : /★★★/.test(r) ? 's3' : /★★/.test(r) ? 's2' : /★/.test(r) ? 's1' : 'etc'; };
  var nm = function (o) { return /^アクションポイントカード/.test(o.name) ? 'APカード ' + (String(o.name).match(/[(（](.+?)[)）]/) || [, ''])[1] : o.name; };
  function card(o) { var on = cart[o.id] > 0;
    return '<button type="button" class="ys-c' + (on ? ' on' : '') + '" data-add="' + esc(o.id) + '" aria-pressed="' + on + '">' + (o.img ? '<img src="' + esc(o.img) + '" alt="" loading="lazy" decoding="async">' : '<span class="ph"></span>') +
      '<span class="n">' + esc(/^アクションポイントカード/.test(o.name) ? 'APカード ' + String(o.model).split('-').pop() : o.name) + '</span><span class="r">' + esc(o.rar) + '</span><span class="p">' + yen(o.price) + '</span><span class="ck">✓</span></button>'; }
  function show(list, more) {
    cur = list; shown = more ? shown + 30 : 30;
    var f = rf === 'all' ? cur : cur.filter(function (o) { return rfOf(o.rar) === rf; });
    $('ysRes').innerHTML = f.length ? f.slice(0, shown).map(card).join('') : '<p class="ys-note" style="grid-column:1/-1;padding:6px 0">該当するカードがありません。買取表に載っていないカードは「リスト外のカード」に枚数を入れてください。</p>';
    $('ysMore').style.display = f.length > shown ? 'block' : 'none';
    var have = {}; cur.forEach(function (o) { have[rfOf(o.rar)] = 1; });
    $('ysF').innerHTML = cur.length ? RF.filter(function (x) { return x[0] === 'all' || have[x[0]]; }).map(function (x) { return '<button type="button" data-rf="' + x[0] + '" aria-pressed="' + (rf === x[0]) + '">' + x[1] + '</button>'; }).join('') : '';
  }
  function find() {
    var t = $('ysT').value, raw = $('ysQ').value.trim(), qs = raw ? raw.split(/[\\s　]+/).map(norm).filter(Boolean) : [];
    $('ysClr').hidden = !raw; rf = 'all';
    if (!t && !qs.length) { cur = []; $('ysHit').textContent = ''; $('ysF').innerHTML = ''; $('ysMore').style.display = 'none'; $('ysRes').innerHTML = '<p class="ys-note" style="grid-column:1/-1;padding:6px 0">カード名を入力するか、作品を選ぶとカードが表示されます。</p>'; return; }
    var list = data.filter(function (o) { return (!t || o.title === t) && qs.every(function (q) { return o.key.indexOf(q) >= 0; }); }).sort(function (a, b) { return b.price - a.price; });
    $('ysHit').textContent = '（' + list.length.toLocaleString() + '件）';
    show(list);
  }
  function fillTitles() { if ($('ysT').options.length > 1) return; titles.forEach(function (t) { var n = data.filter(function (o) { return o.title === t; }).length; var op = document.createElement('option'); op.value = t; op.textContent = t + '（' + n + '）'; $('ysT').appendChild(op); }); }
  function render() {
    var ids = Object.keys(cart).filter(function (k) { return cart[k] > 0 && byId[k]; }), n = 0, t = 0;
    $('ysCart').innerHTML = ids.length ? ids.map(function (k) { var o = byId[k], q = cart[k]; n += q; t += o.price * q;
      return '<div class="ys-cr"><b class="nm">' + esc(nm(o)) + '（' + esc(o.rar) + '）</b><div class="rw"><small>' + esc(o.model) + '<br>1枚 ' + yen(o.price) + '</small><span class="ys-q"><button type="button" data-dec="' + esc(k) + '" aria-label="1枚減らす">−</button><b>' + q + '</b><button type="button" data-inc="' + esc(k) + '" aria-label="1枚増やす">＋</button></span><span class="ys-sub">' + yen(o.price * q) + '</span></div></div>';
    }).join('') : '<p class="ys-note" style="padding:10px 0">まだカードが選ばれていません。上のカードをタップして追加してください。</p>';
    $('ysCnt').textContent = n; $('ysTotal').textContent = yen(t);
    [].forEach.call(document.querySelectorAll('.ys-c'), function (b) { var on = cart[b.dataset.add] > 0; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  }
  function text() {
    var ids = Object.keys(cart).filter(function (k) { return cart[k] > 0 && byId[k]; }), n = 0, t = 0, lines = ['【ユニアリ郵送買取の申し込み】'];
    ids.forEach(function (k) { var o = byId[k], q = cart[k]; n += q; t += o.price * q; lines.push(o.name + '（' + o.rar + '）' + o.model + ' ×' + q + '　' + yen(o.price * q)); });
    lines.push('合計 ' + n + '枚　目安 ' + yen(t));
    var ex = parseInt($('ysExtra').value, 10); if (ex > 0) lines.push('リスト外のカード：' + ex + '枚');
    lines.push('（' + new Date().toLocaleDateString('ja-JP') + ' laurier-shop.com/yuso/irai/ より）');
    return { s: lines.join('\\n'), n: n + (ex > 0 ? ex : 0) };
  }
  function copy(str) { if (navigator.clipboard) return navigator.clipboard.writeText(str); var ta = document.createElement('textarea'); ta.value = str; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) {} ta.remove(); return Promise.resolve(); }
  var tmr; $('ysQ').addEventListener('input', function () { clearTimeout(tmr); tmr = setTimeout(function () { load(function () { fillTitles(); find(); }); }, 150); });
  $('ysQ').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); this.blur(); } });
  $('ysClr').addEventListener('click', function () { $('ysQ').value = ''; load(find); $('ysQ').focus(); });
  $('ysT').addEventListener('change', function () { load(find); });
  $('ysMore').addEventListener('click', function () { show(cur, true); });
  $('ysF').addEventListener('click', function (e) { var b = e.target.closest('[data-rf]'); if (!b) return; rf = b.dataset.rf; show(cur); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-add],[data-inc],[data-dec]'); if (!b) return;
    var k = b.dataset.add || b.dataset.inc || b.dataset.dec;
    if (b.dataset.add) cart[k] = cart[k] > 0 ? 0 : 1; else if (b.dataset.inc) cart[k] = (cart[k] || 0) + 1; else cart[k] = Math.max(0, (cart[k] || 0) - 1);
    if (!cart[k]) delete cart[k]; save(); render();
    if (b.dataset.add) { b.classList.toggle('on', cart[k] > 0); b.setAttribute('aria-pressed', cart[k] > 0); }
  });
  $('ysCopy').addEventListener('click', function () { var t = text(); if (!t.n) { $('ysMsg').textContent = 'カードを1枚以上選んでください。'; return; } copy(t.s).then(function () { $('ysMsg').textContent = 'コピーしました。XのDMに貼り付けて送信してください。'; }); });
  $('ysDm').addEventListener('click', function () { var t = text(); if (!t.n) { $('ysMsg').textContent = 'カードを1枚以上選んでください。'; return; }
    copy(t.s).catch(function () {}); $('ysMsg').textContent = 'DMを開きます（内容はコピー済みです。入っていなければ貼り付けてください）';
    window.open('https://x.com/messages/compose?recipient_id=' + DM + '&text=' + encodeURIComponent(t.s), '_blank', 'noopener'); });
  load(function () { fillTitles(); render(); });
})();`;
  const crumbs = [['TOP', '/'], ['ユニアリ郵送買取', url]];
  const ld = [crumbsLd(crumbs), { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: YUSO_FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }];
  let html = rankShell(s, writeSharedCss(s), {
    title: 'ユニオンアリーナ（ユニアリ）郵送買取の流れ｜全国対応・送るだけ｜ローリエ本舗 2号店',
    desc: 'ユニアリ（ユニオンアリーナ）の郵送買取。全国どこからでも、秋葉原のローリエ本舗 2号店にカードを送るだけ。買取表からカードを選ぶと買取金額の目安がすぐ分かり、XのDMで申し込めます。査定は到着から3営業日以内、承諾から4営業日以内にお振込。',
    url, image: OG_RANK, ld, crumbs, body });
  html = html.replace('<main class="rk">', '<main class="rk kt">');
  if (!YUSO_PUBLIC) html = html.replace('</head>', '<meta name="robots" content="noindex,nofollow">\n</head>');
  write(path.join(OUT, url, 'index.html'), html);
  // 公開準備中：サイトからの導線・サイトマップ・検索には出さない（YUSO_PUBLIC を true にすると出す）
  if (YUSO_PUBLIC) sitemap.push([url, TODAY, 'daily', '0.8']);
  // ---- 依頼ページ ----
  const style = body.slice(0, body.indexOf('</style>') + 8);
  const steps = [['1', 'カードを<br>選ぶ'], ['2', 'XのDMで<br>送る'], ['3', '申込番号<br>が届く'], ['4', '申込書・証明書<br>と一緒に発送']];
  const ibody = `${style}
<div style="background:#f2f5fc;color:#1f1d2e;display:flex;flex-direction:column;padding-top:4px">
  <section style="position:relative;margin:0 12px;border-radius:24px;overflow:hidden;background:linear-gradient(150deg,#111 0%,#1e3a8a 60%,#2f63b8 100%);color:#fff;padding:20px 18px 16px">
    <span style="display:inline-block;background:rgba(255,255,255,.18);font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">ユニオンアリーナ（ユニアリ）郵送買取</span>
    <h1 style="margin:8px 0 4px;font-size:26px;line-height:1.3">郵送買取を依頼する</h1>
    <span style="font-size:12.5px;line-height:1.7;opacity:.95">送るカードを選ぶと、買取金額の目安がすぐ分かります。そのままXのDMで申し込めます。</span>
    <div style="margin-top:14px;background:#fff;border-radius:16px;padding:12px 6px;display:flex;justify-content:space-between;color:#1f1d2e">${steps.map(([n, t]) => `<span style="flex:1;display:flex;flex-direction:column;align-items:center;gap:5px;text-align:center"><span style="width:32px;height:32px;border-radius:50%;background:#000;color:#fff;font-weight:900;font-size:14px;display:flex;align-items:center;justify-content:center">${n}</span><span style="font-size:10px;font-weight:800;line-height:1.35">${t}</span></span>`).join('')}</div>
  </section>
  <section style="margin:14px 12px 0;background:#fff;border-radius:18px;box-shadow:0 4px 16px rgba(80,50,160,.08);padding:14px;font-size:12.5px;line-height:1.85;color:#5b5675">
    <b style="color:#1f1d2e;font-size:13.5px">依頼の前に確認してください</b><br>
    ・<b style="color:#1f1d2e">送料はお客様のご負担</b>です（キャンセル時の返送料も）<br>
    ・お申し込みの<b style="color:#1f1d2e">翌日までに到着</b>すると、お申し込み日の買取価格で買い取ります<br>
    ・本人確認のため<b style="color:#1f1d2e">住民票の写しなどの証明書（原本）</b>が必要です<br>
    ・18歳未満・高校在学中の方は<a href="/docs/kaitori-douisho.pdf" target="_blank" rel="noopener" style="color:#2563eb;font-weight:700">保護者の同意書</a>が必要です<br>
    <a href="${url}" style="color:#2563eb;font-weight:800">› 郵送買取の流れ・送り方・よくある質問を見る</a>
  </section>
  ${sim}
  ${dm}
  <section style="margin:24px 12px 28px;display:flex;gap:8px"><a href="${url}" class="ys-btn" style="flex:1;background:#fff;color:#1f1d2e;border:1.5px solid #d6dff0">郵送買取の流れ</a><a href="/akiba2/ua/" class="ys-btn" style="flex:1;background:linear-gradient(90deg,#2f63b8,#4a82d0);color:#fff">ユニアリ買取表</a></section>
</div>`;
  const icrumbs = [['TOP', '/'], ['ユニアリ郵送買取', url], ['郵送買取を依頼する', IRAI]];
  let ihtml = rankShell(s, writeSharedCss(s), {
    title: 'ユニアリ郵送買取を依頼する｜カードを選ぶと買取金額の目安がすぐ分かる｜ローリエ本舗 2号店',
    desc: 'ユニオンアリーナ（ユニアリ）の郵送買取の申し込みページ。2号店の買取表から送るカードを選ぶと、買取金額の目安がすぐ分かります。選んだリストはそのままXのDMで送れます。',
    url: IRAI, image: OG_RANK, ld: [crumbsLd(icrumbs)], crumbs: icrumbs, body: ibody, script: js });
  ihtml = ihtml.replace('<main class="rk">', '<main class="rk kt">');
  if (!YUSO_PUBLIC) ihtml = ihtml.replace('</head>', '<meta name="robots" content="noindex,nofollow">\n</head>');
  write(path.join(OUT, IRAI, 'index.html'), ihtml);
  if (YUSO_PUBLIC) sitemap.push([IRAI, TODAY, 'daily', '0.7']);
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
