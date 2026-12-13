/* ===== アクセス解析（Googleアナリティクス） =====
   測定IDは各ページの <head> にある Google tag と、下の GA_ID の両方に入っています。

   アナリティクスでの見え方（例）
     ページタイトル：「2号店ユニアリ｜犬夜叉」「本店｜価格変動」
     ページパス    ：/akiba2/ua/title/a1b2c3（タイトルの英数字ID。日本語は入れない） ・ /honten/changes ・ /akiba2/pokeca/search
     イベント      ：view_title（タイトルを見た）／view_changes（価格変動を見た）／search（検索した）
     パラメータ    ：store（店舗）・page_kind（ページの種類）・title_name（タイトル名）
                     ※ レポートで使うには「カスタム定義」に登録が必要 */
(function () {
  var GA_ID = 'G-MHK8NGCECM';

  if (!GA_ID || typeof window.gtag !== 'function') { window.trackView = function () {}; window.trackEvent = function () {}; return; }
  // 読み込みと初期設定は各ページの <head> の Google tag で行う（Search Console の確認にも使われる）

  function kindOf(section, name) {
    if (section === '査定状況') return '査定状況';
    if (section === '相場まとめ') return name ? '相場まとめ記事' : '相場まとめ一覧';
    if (section === '全店TOP') return 'TOP';
    if (!name) return '買取表TOP';
    if (name === '価格変動') return '価格変動';
    if (name === '検索') return '検索';
    return 'タイトル';
  }
  // タイトル名から英数字のIDを作る（買取表のURL #t=… と同じIDがあればそれを使う）
  function idOf(name, slug) {
    if (slug && /^[0-9A-Za-z_-]+$/.test(slug)) return slug;
    var h = 5381;
    for (var i = 0; i < name.length; i++) h = ((h * 33) ^ name.charCodeAt(i)) >>> 0;
    return 'x' + h.toString(36);
  }
  function pathOf(kind, name, slug) {
    var base = location.pathname.replace(/[^/]*$/, '');   // 例：/akiba2/ua/
    if (kind === '相場まとめ記事' || kind === '相場まとめ一覧') return location.pathname;
    if (kind === 'タイトル') return base + 'title/' + idOf(name, slug);
    if (kind === '価格変動') return base + 'changes';
    if (kind === '検索') return base + 'search';
    if (kind === '査定状況') return base + (name === '2号店' ? 'nigo' : 'honten');
    return base;
  }

  var last = '';
  // 例：trackView('2号店ユニアリ', '犬夜叉') → 「2号店ユニアリ｜犬夜叉」として記録
  window.trackView = function (section, name, slug) {
    var title = section + (name ? '｜' + name : '');
    if (title === last) return;
    last = title;
    var kind = kindOf(section, name);
    var params = {
      store: section,
      page_kind: kind,
      title_name: kind === 'タイトル' ? name : ''
    };
    gtag('event', 'page_view', Object.assign({
      page_title: title,
      page_location: location.origin + pathOf(kind, name, slug)
    }, params));
    if (kind === 'タイトル') gtag('event', 'view_title', params);
    if (kind === '価格変動') gtag('event', 'view_changes', params);
    if (kind === '相場まとめ記事') gtag('event', 'view_report', params);
  };
  window.trackEvent = function (name, params) { gtag('event', name, params || {}); };
})();
