// 記事の本文（ブロックの並び）を HTML にする。サイトを作るとき（build.mjs）と、管理画面のプレビューの両方で使う
// ※ このファイルは管理画面にもそのまま埋め込むので、import は書かない・古い書き方（var / function）で書く
export function mediaEsc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
// リンク先に使ってよいURLだけ通す（https:// か http:// か、サイト内の /…）
export function mediaUrl(u) { u = String(u == null ? '' : u).trim(); return /^https?:\/\/[^\s"'<>]+$/i.test(u) || /^\/[^\s"'<>]*$/.test(u) ? u : ''; }
// Googleドライブの共有URL → 画像として表示できるURL（それ以外のURLはそのまま）
export function mediaImg(u, w) {
  u = mediaUrl(u); if (!u) return '';
  var m = u.match(/drive\.google\.com\/file\/d\/([\w-]{10,})/) || u.match(/drive\.google\.com\/(?:open|uc|thumbnail)\?(?:[^#]*&)?id=([\w-]{10,})/) || u.match(/lh3\.googleusercontent\.com\/d\/([\w-]{10,})/);
  return m ? 'https://lh3.googleusercontent.com/d/' + m[1] + '=w' + (w || 1200) : u;
}
// 文の中の飾り： **太字** と [文字](URL)
export function mediaInline(s) {
  return mediaEsc(s).replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, function (all, t, u) { u = mediaUrl(u.replace(/&amp;/g, '&')); return u ? '<a href="' + mediaEsc(u) + '"' + (/^https?:/i.test(u) ? ' target="_blank" rel="noopener"' : '') + '>' + t + '</a>' : t; })
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
}
export function mediaLines(s) { return String(s == null ? '' : s).split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean); }
// 見出し（h2）の一覧。目次に使う
export function mediaToc(blocks) { var out = []; (blocks || []).forEach(function (b) { if (b && b.t === 'h2' && String(b.x || '').trim()) out.push(String(b.x).trim()); }); return out; }
// ctx.card(url) … カードページのURLから { name, title, price, img, url } を返す（見つからなければ null）
export function mediaRender(blocks, ctx) {
  ctx = ctx || {}; var h2 = 0;
  return (blocks || []).map(function (b) {
    if (!b || typeof b !== 'object') return '';
    var x = String(b.x == null ? '' : b.x).trim();
    if (b.t === 'h2') return x ? '<h2 id="s' + (++h2) + '">' + mediaEsc(x) + '</h2>' : '';
    if (b.t === 'h3') return x ? '<h3>' + mediaEsc(x) + '</h3>' : '';
    if (b.t === 'p') return x ? '<p>' + mediaInline(x).replace(/\r?\n/g, '<br>') + '</p>' : '';
    if (b.t === 'ul' || b.t === 'ol') { var li = mediaLines(x); return li.length ? '<' + b.t + '>' + li.map(function (l) { return '<li>' + mediaInline(l.replace(/^(?:[・\-*]|\d+[.)．])\s*/, '')) + '</li>'; }).join('') + '</' + b.t + '>' : ''; }
    if (b.t === 'table') { var rows = mediaLines(x).map(function (l) { return l.split(/\s*[|｜\t]\s*/); }); return rows.length ? '<div class="ar-tb"><table>' + rows.map(function (r) { return '<tr><th>' + mediaInline(r[0] || '') + '</th><td>' + mediaInline(r.slice(1).join('｜')) + '</td></tr>'; }).join('') + '</table></div>' : ''; }
    if (b.t === 'img') { var src = mediaImg(b.u); return src ? '<figure class="ar-img"><img src="' + mediaEsc(src) + '" alt="' + mediaEsc(b.c || '') + '" loading="lazy" decoding="async">' + (b.c ? '<figcaption>' + mediaEsc(b.c) + '</figcaption>' : '') + '</figure>' : ''; }
    if (b.t === 'btn') { var u = mediaUrl(b.u); return u && b.l ? '<p class="ar-btn"><a href="' + mediaEsc(u) + '">' + mediaEsc(b.l) + ' ›</a></p>' : ''; }
    if (b.t === 'card') {
      var c = ctx.card ? ctx.card(b.u) : null;
      if (!c) return ctx.preview ? '<div class="ar-card ph">カードの価格：公開するときに、このカードの今の買取価格が入ります<br><small>' + mediaEsc(b.u || '（カードのページのURLが未入力です）') + '</small></div>' : '';
      return '<a class="ar-card" href="' + mediaEsc(c.url) + '">' + (c.img ? '<img src="' + mediaEsc(c.img) + '" alt="" loading="lazy" decoding="async">' : '') + '<span><small>' + mediaEsc(c.title || '') + '</small><b>' + mediaEsc(c.name) + '</b><small>ローリエ本舗の買取価格</small><em>' + mediaEsc(c.price) + '</em></span><i aria-hidden="true">›</i></a>';
    }
    return '';
  }).join('\n');
}
export var MEDIA_CSS = '.ar-body{font-size:15px;line-height:1.9;color:#1e1b2e}.ar-body p{margin:0 0 14px}.ar-body h2{font-size:18px;font-weight:900;line-height:1.5;margin:26px 0 12px;padding-left:10px;border-left:4px solid #6d4aa6;scroll-margin-top:12px}.ar-body h3{font-size:16px;font-weight:900;margin:20px 0 8px}'
  + '.ar-body ul,.ar-body ol{margin:0 0 14px;padding-left:1.4em}.ar-body li{margin:2px 0}.ar-body a{color:#5b3db3;font-weight:bold}'
  + '.ar-tb{margin:0 0 14px;border:1px solid #e7e3f1;border-radius:12px;overflow:hidden;background:#fff}.ar-tb table{width:100%;border-collapse:collapse;font-size:13.5px;line-height:1.6}.ar-tb th{width:32%;max-width:130px;background:#f6f3fc;text-align:left;font-weight:bold;padding:10px 12px;vertical-align:top}.ar-tb td{padding:10px 12px}.ar-tb tr+tr th,.ar-tb tr+tr td{border-top:1px solid #f1eff7}'
  + '.ar-img{margin:0 0 14px}.ar-img img{display:block;width:100%;height:auto;border-radius:12px;background:#e4e0ee}.ar-img figcaption{font-size:12px;color:#6b6780;margin-top:4px;line-height:1.6}'
  + '.ar-btn{margin:0 0 14px}.ar-btn a{display:flex;align-items:center;justify-content:center;min-height:48px;padding:6px 14px;border-radius:12px;background:#fff;border:1px solid #d9d4e8;color:#1e1b2e!important;text-decoration:none;font-size:14px;line-height:1.4;text-align:center}'
  + '.ar-card{display:flex;align-items:center;gap:12px;margin:0 0 14px;padding:12px;border-radius:14px;background:#fff;border:1px solid #e7e3f1;box-shadow:0 6px 20px rgba(91,61,179,.10);color:#1e1b2e!important;text-decoration:none;line-height:1.45}.ar-card img{flex:none;width:64px;aspect-ratio:5/7;object-fit:contain;border-radius:6px;background:#f6f3fc}.ar-card span{flex:1;min-width:0;display:flex;flex-direction:column}.ar-card small{font-size:11px;color:#6b6780;font-weight:normal}.ar-card b{font-size:14px;margin-bottom:4px}.ar-card em{font-style:normal;font-size:20px;font-weight:900;color:#dc2626}.ar-card i{font-style:normal;color:#9a96ab;font-size:20px}.ar-card.ph{display:block;border-style:dashed;border-color:#b9a9e8;background:#f6f3fc;box-shadow:none;font-size:13px;font-weight:bold}';
