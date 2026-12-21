// 管理画面の「記事」タブ（一覧・書く画面）。build.mjs が管理画面のHTMLにそのまま埋め込む
// mediaRender / mediaEsc / mediaImg / mediaToc は media-render.mjs から先に埋め込まれている
(function () {
  var root = document.getElementById('med'), nav = document.getElementById('admNav'), app = document.getElementById('app');
  if (!root || !nav) return;
  var S = { items: [], filter: 'all', art: null, dirty: false, hook: true, focus: -1, preview: false, msg: '', msgKind: '' };
  var CATS = ['新弾情報', 'お知らせ', '買取情報', 'コラム'];
  var TABLES = [['', '付けない'], ['honten/', '本店 ポケカ・PSA買取表'], ['honten/ua/', '本店 ユニアリ買取表'], ['akiba2/ua/', '2号店 ユニアリ買取表'], ['akiba2/pokeca/', '2号店 ポケカ買取表']];
  var LINKS = [['', '行き先を選ぶ'], ['/honten/', '本店 ポケカ・PSA買取表を見る'], ['/honten/ua/', '本店 ユニアリ買取表を見る'], ['/akiba2/ua/', '2号店 ユニアリ買取表を見る'], ['/akiba2/pokeca/', '2号店 ポケカ買取表を見る'], ['/chusen/', '抽選・予約情報を見る'], ['/kaitori/', '買取の流れ・必要なものを見る']];
  var NAMES = { p: '文章', h2: '見出し', h3: '小見出し', ul: 'リスト', ol: '番号リスト', table: '表', img: '画像', card: 'カードの価格', btn: 'ボタン' };
  var E = mediaEsc;
  function api(path, body) {
    var opt = { credentials: 'same-origin', cache: 'no-store' };
    if (body) { opt.method = 'POST'; opt.headers = { 'content-type': 'application/json' }; opt.body = JSON.stringify(body); }
    return fetch('api/' + path, opt).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { j.status = r.status; throw j; } return j; }); });
  }
  function pad(n) { return ('0' + n).slice(-2); }
  function dt(t) { if (!t) return '—'; var x = new Date(t); return x.getFullYear() + '/' + (x.getMonth() + 1) + '/' + x.getDate() + ' ' + pad(x.getHours()) + ':' + pad(x.getMinutes()); }
  function toLocal(t) { var x = t ? new Date(t) : new Date(); return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate()) + 'T' + pad(x.getHours()) + ':' + pad(x.getMinutes()); }
  function kind(a) { return a.status !== 'published' ? 'draft' : (new Date(a.publish_at) > new Date() ? 'sched' : 'live'); }
  var KIND = { draft: '下書き', sched: '予約', live: '公開中' };

  // ---------- 上のタブ（集計／記事） ----------
  nav.innerHTML = '<button type="button" data-v="stats" class="on">集計</button><button type="button" data-v="med">記事</button>';
  nav.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var v = b.getAttribute('data-v');
    if (v === 'stats' && !leaveOk()) return;
    [].forEach.call(nav.children, function (x) { x.classList.toggle('on', x === b); });
    app.hidden = v !== 'stats'; root.hidden = v !== 'med';
    if (v === 'med') { S.art = null; loadList(); }
  });
  function leaveOk() { return !S.art || !S.dirty || confirm('保存していない変更があります。このまま移動しますか？'); }
  window.addEventListener('beforeunload', function (e) { if (S.art && S.dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- 一覧 ----------
  function loadList() {
    root.innerHTML = '<p class="sub">読み込み中…</p>';
    api('articles').then(function (j) { S.items = j.items || []; S.hook = j.hook !== false; renderList(); })
      .catch(function (e) { root.innerHTML = '<div class="nf"><h1>記事を読み込めませんでした</h1><p>' + (e.status === 401 ? 'もう一度、管理画面を開き直してください。' : '管理者のメールアドレスでログインしているか確認してください。') + '</p></div>'; });
  }
  function renderList() {
    var n = { all: S.items.length, live: 0, sched: 0, draft: 0 };
    S.items.forEach(function (a) { n[kind(a)]++; });
    var rows = S.items.filter(function (a) { return S.filter === 'all' || kind(a) === S.filter; });
    root.innerHTML = '<div class="md-hd"><h1>記事</h1><button type="button" class="md-pri" id="mdNew">＋ 新しい記事を書く</button></div>'
      + (S.msg ? '<p class="md-msg ' + S.msgKind + '">' + E(S.msg) + '</p>' : '')
      + (S.hook ? '' : '<p class="md-msg warn">サイトをすぐ作り直すための設定（MEDIA_BUILD_HOOK）がまだありません。公開した記事は、次の自動更新（毎日お昼ごろ）でサイトに出ます。</p>')
      + '<div class="md-fl">' + [['all', 'すべて'], ['live', '公開中'], ['sched', '予約'], ['draft', '下書き']].map(function (f) { return '<button type="button" data-f="' + f[0] + '" class="' + (S.filter === f[0] ? 'on' : '') + '">' + f[1] + ' ' + n[f[0]] + '</button>'; }).join('') + '</div>'
      + (rows.length ? '<div class="md-list">' + rows.map(function (a) {
        var k = kind(a), th = mediaImg(a.thumb, 240);
        return '<button type="button" class="md-row" data-id="' + a.id + '"><span class="th">' + (th ? '<img src="' + E(th) + '" alt="" loading="lazy">' : '') + '</span><span class="tt"><b>' + E(a.title) + '</b><small>'
          + (a.category ? '<i class="cat">' + E(a.category) + '</i>' : '') + '<i class="st ' + k + '">' + KIND[k] + '</i>' + (k === 'draft' ? '更新 ' + dt(a.updated_at) : (k === 'sched' ? dt(a.publish_at) + ' に公開' : dt(a.publish_at) + ' 公開')) + '</small></span><span class="go">編集 ›</span></button>';
      }).join('') + '</div>' : '<p class="md-empty">' + (S.items.length ? 'この状態の記事はありません。' : 'まだ記事がありません。「新しい記事を書く」から始めてください。') + '</p>')
      + '<p class="sub" style="margin-top:14px">公開・更新すると、数分後にサイトへ反映されます。記事のページは「速報」の一覧にも並びます。</p>';
    S.msg = '';
    document.getElementById('mdNew').onclick = function () { openArt({ id: 0, title: '', category: CATS[0], thumb: '', summary: '', related: '', body: [{ t: 'p', x: '' }], status: 'draft', publish_at: null }); };
    [].forEach.call(root.querySelectorAll('.md-fl button'), function (b) { b.onclick = function () { S.filter = b.getAttribute('data-f'); renderList(); }; });
    [].forEach.call(root.querySelectorAll('.md-row'), function (b) { b.onclick = function () { api('articles?id=' + b.getAttribute('data-id')).then(function (j) { openArt(j.article); }).catch(function () { alert('記事を開けませんでした'); }); }; });
  }

  // ---------- 書く画面 ----------
  function openArt(a) {
    a.body = Array.isArray(a.body) ? a.body : []; if (!a.body.length) a.body.push({ t: 'p', x: '' });
    a.mode = a.status !== 'published' ? 'draft' : (new Date(a.publish_at) > new Date() ? 'sched' : 'live');
    a.at = toLocal(a.publish_at);
    S.art = a; S.dirty = false; S.focus = -1; S.preview = false; S.msg = ''; renderEdit(); window.scrollTo(0, 0);
  }
  function blockHtml(b, i) {
    var h = '<div class="md-b" data-i="' + i + '"><div class="md-bh"><b>' + NAMES[b.t] + '</b><span><button type="button" data-a="up" aria-label="上へ"' + (i ? '' : ' disabled') + '>↑</button><button type="button" data-a="down" aria-label="下へ"' + (i < S.art.body.length - 1 ? '' : ' disabled') + '>↓</button><button type="button" data-a="del" aria-label="このブロックを消す">✕</button></span></div>';
    var v = E(b.x || '');
    if (b.t === 'h2' || b.t === 'h3') h += '<input data-k="x" value="' + v + '" placeholder="' + (b.t === 'h2' ? '見出し（目次にも出ます）' : '小見出し') + '" class="' + b.t + '">';
    else if (b.t === 'p') h += '<textarea data-k="x" rows="4" placeholder="ここに文章を書く">' + v + '</textarea>';
    else if (b.t === 'ul' || b.t === 'ol') h += '<textarea data-k="x" rows="4" placeholder="1行に1つずつ書く">' + v + '</textarea>';
    else if (b.t === 'table') h += '<textarea data-k="x" rows="4" placeholder="発売日｜2027年1月23日（金）&#10;価格｜1BOX 0,000円">' + v + '</textarea><small>1行に1項目。「｜」の左が項目名、右が内容です。</small>';
    else if (b.t === 'img') h += '<input data-k="u" value="' + E(b.u || '') + '" placeholder="Googleドライブの画像のURLを貼る" inputmode="url"><input data-k="c" value="' + E(b.c || '') + '" placeholder="画像の説明（なくてもOK）">' + (mediaImg(b.u) ? '<img class="pv" src="' + E(mediaImg(b.u, 600)) + '" alt="">' : '') + '<small>ドライブの共有は「リンクを知っている全員」にしてください。</small>';
    else if (b.t === 'card') h += '<input data-k="u" value="' + E(b.u || '') + '" placeholder="カードのページのURLを貼る（例：https://laurier-shop.com/akiba2/ua/c/10439/）" inputmode="url"><small>公開するときに、そのカードの今の買取価格が自動で入ります。</small>';
    else if (b.t === 'btn') h += '<select data-a="preset">' + LINKS.map(function (l) { return '<option value="' + l[0] + '"' + (l[0] === (b.u || '') ? ' selected' : '') + '>' + l[1] + '</option>'; }).join('') + '<option value="*"' + (b.u && !LINKS.some(function (l) { return l[0] === b.u; }) ? ' selected' : '') + '>自分でURLを入れる</option></select><input data-k="l" value="' + E(b.l || '') + '" placeholder="ボタンの文字"><input data-k="u" value="' + E(b.u || '') + '" placeholder="行き先のURL（/ から始まるサイト内か、https://…）" inputmode="url">';
    return h + '</div>';
  }
  function previewHtml() {
    var a = S.art, th = mediaImg(a.thumb, 1200), toc = mediaToc(a.body);
    return '<div class="md-pvw"><p class="sub">プレビュー（実際のページに近い見た目です）</p><div class="md-pvp"><p><i class="cat">' + E(a.category || 'カテゴリなし') + '</i></p><h1>' + E(a.title || '（タイトル未入力）') + '</h1>' + (th ? '<img class="hero" src="' + E(th) + '" alt="">' : '')
      + (toc.length > 1 ? '<div class="toc"><b>目次</b>' + toc.map(function (t, i) { return '<span>' + (i + 1) + '. ' + E(t) + '</span>'; }).join('') + '</div>' : '')
      + '<div class="ar-body">' + mediaRender(a.body, { preview: true }) + '</div></div></div>';
  }
  function renderEdit() {
    var a = S.art;
    root.innerHTML = '<div class="md-bar"><button type="button" class="md-back" id="mdBack">‹ 記事の一覧</button><span id="mdSaved" class="' + S.msgKind + '">' + E(S.msg) + '</span><button type="button" id="mdPv">' + (S.preview ? '編集に戻る' : 'プレビュー') + '</button><button type="button" class="md-pri" id="mdSave">' + saveLabel() + '</button></div>'
      + (S.preview ? previewHtml() : '<div class="md-ed"><div class="md-main"><label class="md-f"><span>タイトル</span><input id="mdTitle" class="ttl" maxlength="120" value="' + E(a.title) + '" placeholder="例：【1/23発売】新弾ブースターパックの発売情報・予約まとめ"></label>'
      + '<div class="md-f"><span>本文</span><div class="md-tools"><button type="button" data-in="b"><b>B</b> 太字</button><button type="button" data-in="a">リンク</button><i>文字を選んでから押します</i></div><div id="mdBlocks">' + a.body.map(blockHtml).join('') + '</div>'
      + '<div class="md-add"><i>追加する：</i>' + ['p', 'h2', 'h3', 'ul', 'ol', 'table', 'img', 'card', 'btn'].map(function (t) { return '<button type="button" data-add="' + t + '">＋' + NAMES[t] + '</button>'; }).join('') + '</div></div></div>'
      + '<aside class="md-side"><div class="md-f"><span>状態</span><div class="md-seg" id="mdMode">' + [['draft', '下書き'], ['sched', '予約'], ['live', '公開']].map(function (m) { return '<button type="button" data-m="' + m[0] + '" class="' + (a.mode === m[0] ? 'on' : '') + '">' + m[1] + '</button>'; }).join('') + '</div></div>'
      + '<label class="md-f" id="mdAtF"' + (a.mode === 'draft' ? ' hidden' : '') + '><span>' + (a.mode === 'sched' ? '公開する日時' : '公開日時') + '</span><input type="datetime-local" id="mdAt" value="' + E(a.at) + '"><small id="mdAtN"></small></label>'
      + '<label class="md-f"><span>カテゴリ</span><input id="mdCat" list="mdCats" maxlength="30" value="' + E(a.category) + '"><datalist id="mdCats">' + CATS.map(function (c) { return '<option value="' + c + '">'; }).join('') + '</datalist></label>'
      + '<label class="md-f"><span>サムネイル画像</span><input id="mdThumb" value="' + E(a.thumb) + '" placeholder="Googleドライブの画像のURLを貼る" inputmode="url"><span id="mdThPv">' + (mediaImg(a.thumb) ? '<img class="pv" src="' + E(mediaImg(a.thumb, 600)) + '" alt="">' : '') + '</span><small>一覧と、SNSで共有したときに出る画像です。</small></label>'
      + '<label class="md-f"><span>一覧に出す説明文</span><textarea id="mdSum" rows="3" maxlength="200" placeholder="記事の内容を1〜2文で">' + E(a.summary) + '</textarea><small>検索結果にも出ます。</small></label>'
      + '<label class="md-f"><span>関連する買取表</span><select id="mdRel">' + TABLES.map(function (t) { return '<option value="' + t[0] + '"' + (t[0] === a.related ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select><small>記事の下に、買取表へのボタンが付きます。</small></label>'
      + (a.id ? '<button type="button" class="md-del" id="mdDel">この記事を削除</button>' : '') + '</aside></div>');
    bindEdit();
  }
  function saveLabel() { var a = S.art; return a.mode === 'draft' ? '下書き保存' : (a.mode === 'sched' ? '予約する' : (a.id && a.status === 'published' ? '更新する' : '公開する')); }
  function touch() { S.dirty = true; var m = document.getElementById('mdSaved'); if (m) { m.textContent = '保存していない変更があります'; m.className = ''; } }
  function redrawBlocks(focusI) {
    var box = document.getElementById('mdBlocks'); box.innerHTML = S.art.body.map(blockHtml).join('');
    if (focusI != null) { var el = box.querySelector('.md-b[data-i="' + focusI + '"] textarea, .md-b[data-i="' + focusI + '"] input'); if (el) el.focus(); }
  }
  function bindEdit() {
    var a = S.art;
    document.getElementById('mdBack').onclick = function () { if (leaveOk()) { S.art = null; loadList(); } };
    document.getElementById('mdPv').onclick = function () { S.preview = !S.preview; renderEdit(); window.scrollTo(0, 0); };
    document.getElementById('mdSave').onclick = save;
    if (S.preview) return;
    var on = function (id, key) { var el = document.getElementById(id); el.addEventListener('input', function () { a[key] = el.value; touch(); }); return el; };
    on('mdTitle', 'title'); on('mdCat', 'category'); on('mdSum', 'summary'); on('mdAt', 'at');
    document.getElementById('mdRel').onchange = function () { a.related = this.value; touch(); };
    on('mdThumb', 'thumb').addEventListener('change', function () { document.getElementById('mdThPv').innerHTML = mediaImg(a.thumb) ? '<img class="pv" src="' + E(mediaImg(a.thumb, 600)) + '" alt="">' : ''; });
    document.getElementById('mdMode').onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return; a.mode = b.getAttribute('data-m');
      if (a.mode === 'sched' && new Date(a.at) <= new Date()) a.at = toLocal(new Date(Date.now() + 864e5));
      if (a.mode === 'live' && new Date(a.at) > new Date()) a.at = toLocal();
      touch(); var keep = S.dirty; renderEdit(); S.dirty = keep; touch();
    };
    var del = document.getElementById('mdDel');
    if (del) del.onclick = function () {
      if (!confirm('「' + a.title + '」を削除します。元に戻せません。よろしいですか？')) return;
      api('articles/delete', { id: a.id }).then(function (j) { S.art = null; S.dirty = false; S.msg = '記事を削除しました。' + (j.rebuild === 'ok' ? '数分後にサイトからも消えます。' : ''); S.msgKind = 'ok'; loadList(); }).catch(function () { alert('削除できませんでした'); });
    };
    var box = document.getElementById('mdBlocks');
    box.addEventListener('input', function (e) { var d = e.target.closest('.md-b'), k = e.target.getAttribute('data-k'); if (!d || !k) return; a.body[+d.getAttribute('data-i')][k] = e.target.value; touch(); });
    box.addEventListener('focusin', function (e) { var d = e.target.closest('.md-b'); if (d) { S.focus = +d.getAttribute('data-i'); S.el = e.target; } });
    box.addEventListener('change', function (e) {
      var d = e.target.closest('.md-b'); if (!d) return; var i = +d.getAttribute('data-i'), b = a.body[i];
      if (e.target.getAttribute('data-a') === 'preset') { var v = e.target.value; if (v && v !== '*') { b.u = v; b.l = e.target.options[e.target.selectedIndex].text; } touch(); redrawBlocks(); }
      else if (b.t === 'img' && e.target.getAttribute('data-k') === 'u') redrawBlocks();
    });
    box.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-a]'); if (!btn) return; var i = +btn.closest('.md-b').getAttribute('data-i'), act = btn.getAttribute('data-a'), B = a.body;
      if (act === 'del') { if ((B[i].x || B[i].u || B[i].l) && !confirm('このブロックを消しますか？')) return; B.splice(i, 1); if (!B.length) B.push({ t: 'p', x: '' }); S.focus = -1; redrawBlocks(); }
      else { var j = act === 'up' ? i - 1 : i + 1; if (j < 0 || j >= B.length) return; var t = B[i]; B[i] = B[j]; B[j] = t; S.focus = j; redrawBlocks(); }
      touch();
    });
    root.querySelector('.md-add').onclick = function (e) {
      var b = e.target.closest('button[data-add]'); if (!b) return; var t = b.getAttribute('data-add'), at = S.focus >= 0 && S.focus < a.body.length ? S.focus + 1 : a.body.length;
      a.body.splice(at, 0, t === 'img' || t === 'card' ? { t: t, u: '' } : t === 'btn' ? { t: t, l: '', u: '' } : { t: t, x: '' });
      S.focus = at; touch(); redrawBlocks(at);
    };
    root.querySelector('.md-tools').onclick = function (e) {
      var b = e.target.closest('button[data-in]'), el = S.el; if (!b) return;
      if (!el || !document.body.contains(el) || el.tagName !== 'TEXTAREA') { alert('文章・リスト・表のどれかの中で、文字を選んでから押してください。'); return; }
      var s = el.selectionStart, en = el.selectionEnd, sel = el.value.slice(s, en), ins;
      if (b.getAttribute('data-in') === 'b') ins = '**' + (sel || '太字にする文字') + '**';
      else { var u = prompt('リンク先のURL（https://… か、サイト内なら /chusen/ のように）', 'https://'); if (!u) return; ins = '[' + (sel || 'リンクの文字') + '](' + u.trim() + ')'; }
      el.value = el.value.slice(0, s) + ins + el.value.slice(en); el.focus(); el.setSelectionRange(s, s + ins.length);
      a.body[+el.closest('.md-b').getAttribute('data-i')].x = el.value; touch();
    };
  }
  function save() {
    var a = S.art, btn = document.getElementById('mdSave');
    if (!String(a.title || '').trim()) { alert('タイトルを入れてください。'); return; }
    var at = a.mode === 'draft' ? (a.publish_at || null) : new Date(a.at);
    if (a.mode !== 'draft' && isNaN(at)) { alert('公開日時を入れてください。'); return; }
    if (a.mode === 'sched' && at <= new Date()) { alert('予約は、今より先の日時にしてください。'); return; }
    if (a.mode === 'live' && at > new Date()) at = new Date();
    if (a.mode === 'live' && !(a.id && a.status === 'published') && !confirm('この記事を公開します。数分後にサイトに出ます。よろしいですか？')) return;
    btn.disabled = true; btn.textContent = '保存中…';
    api('articles', { id: a.id || 0, title: a.title, category: a.category, thumb: a.thumb, summary: a.summary, related: a.related, body: a.body,
      status: a.mode === 'draft' ? 'draft' : 'published', publish_at: at ? new Date(at).toISOString() : null })
      .then(function (j) {
        a.id = j.id; a.status = a.mode === 'draft' ? 'draft' : 'published'; a.publish_at = at ? new Date(at).toISOString() : null; S.dirty = false; S.msgKind = 'ok';
        S.msg = a.mode === 'draft' ? '下書きを保存しました ' + dt(new Date())
          : j.scheduled ? '予約しました。' + dt(a.publish_at) + ' を過ぎると、1時間以内に公開されます'
          : j.rebuild === 'ok' ? '保存しました。数分後にサイトに出ます'
          : j.rebuild === 'nohook' ? '保存しました。サイトには次の自動更新（毎日お昼ごろ）で出ます' : '保存しました。ただ、サイトの作り直しを始められませんでした（次の自動更新で出ます）';
        if (j.rebuild === 'fail' || j.rebuild === 'nohook') S.msgKind = 'warn';
        var keep = S.preview; renderEdit(); S.preview = keep;
      })
      .catch(function (e) { btn.disabled = false; btn.textContent = saveLabel(); alert(e && e.message ? e.message : (e && e.status === 401 ? '管理画面を開き直してから、もう一度保存してください。（書いた内容はこの画面に残っています）' : '保存できませんでした。通信の状態を確認して、もう一度お試しください。')); });
  }
})();
