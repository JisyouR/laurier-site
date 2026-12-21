// ログイン中のメニュー（ヘッダーの ≡ を押すと右から出る）。ログインしているページでだけ読み込まれる
(function () {
  if (window.__lsMenu) return; window.__lsMenu = 1;
  var box = null, lastFocus = null;
  var ZAIKO = 0;   // 店頭在庫のページがあるとき、ビルドで 1 に書き換える
  var CSS = '#lsMenu{position:fixed;inset:0;z-index:1000;display:none}#lsMenu.on{display:block}' +
    '#lsMenu .bg{position:absolute;inset:0;background:rgba(20,16,40,.45);opacity:0;transition:opacity .2s}' +
    '#lsMenu .pn{position:absolute;top:0;right:0;bottom:0;width:min(88vw,360px);background:#f4f2fb;box-shadow:-8px 0 30px rgba(20,16,40,.18);transform:translateX(100%);transition:transform .22s ease;display:flex;flex-direction:column;overflow-y:auto;font-family:inherit;color:#1e1b2e}' +
    '#lsMenu.in .bg{opacity:1}#lsMenu.in .pn{transform:none}' +
    '#lsMenu .hd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 12px 14px 16px;background:linear-gradient(135deg,#6d4aa6,#4a5fc0 60%,#2f63b8);color:#fff}' +
    '#lsMenu .hd b{font-size:16px}#lsMenu .hd small{display:block;font-size:11.5px;font-weight:700;opacity:.9;margin-top:2px;word-break:break-all}' +
    '#lsMenu .x{flex:none;width:40px;height:40px;border:0;border-radius:10px;background:rgba(255,255,255,.18);color:#fff;font-size:22px;line-height:1;cursor:pointer}' +
    '#lsMenu .bd{padding:14px 14px 18px;display:flex;flex-direction:column;gap:12px}' +
    '#lsMenu a{color:#1e1b2e;text-decoration:none;-webkit-tap-highlight-color:transparent}#lsMenu a:active{opacity:.7}' +
    '#lsMenu svg{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
    '#lsMenu .q3{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}' +
    '#lsMenu .q3 a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:76px;padding:8px 4px;border-radius:14px;background:#fff;border:1px solid #e7e3f1;font-size:12px;font-weight:800;text-align:center;line-height:1.3}' +
    '#lsMenu .q3 svg{width:24px;height:24px;color:#5b3db3}#lsMenu .q3 a.fv svg{color:#d6336c}' +
    '#lsMenu .zk{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:14px;background:linear-gradient(135deg,#5b3db3,#2f63b8);color:#fff;box-shadow:0 6px 16px rgba(61,61,179,.22)}' +
    '#lsMenu .zk i{flex:none;width:40px;height:40px;border-radius:12px;background:rgba(255,255,255,.18);display:flex;align-items:center;justify-content:center}#lsMenu .zk svg{width:22px;height:22px}' +
    '#lsMenu .zk span{flex:1;min-width:0}#lsMenu .zk b{display:block;font-size:14.5px}#lsMenu .zk small{display:block;font-size:11px;margin-top:1px;opacity:.95}#lsMenu .zk em{font-style:normal;font-size:20px;opacity:.9}' +
    '#lsMenu .st2{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
    '#lsMenu .st{border-radius:14px;background:#fff;border:1px solid #e7e3f1;overflow:hidden;min-width:0}' +
    '#lsMenu .st h3{margin:0;padding:8px 12px;font-size:13.5px;font-weight:900;color:#fff}#lsMenu .st.h h3{background:#6d4aa6}#lsMenu .st.n h3{background:#1f5aa8}' +
    '#lsMenu .st a{display:flex;align-items:center;min-height:44px;padding:4px 12px;font-size:12.5px;font-weight:800;line-height:1.35;border-top:1px solid #f1eff7}#lsMenu .st h3+a{border-top:0}' +
    '#lsMenu .gl{margin:4px 2px -4px;font-size:11.5px;font-weight:800;color:#8a849e;letter-spacing:.04em}' +
    '#lsMenu .ls{border-radius:14px;background:#fff;border:1px solid #e7e3f1;overflow:hidden}' +
    '#lsMenu .ls a{display:flex;align-items:center;gap:10px;min-height:46px;padding:0 14px;font-size:13.5px;font-weight:800;border-top:1px solid #f1eff7}#lsMenu .ls a:first-child{border-top:0}' +
    '#lsMenu .ls svg{flex:none;width:18px;height:18px;color:#6d4aa6}#lsMenu .ls span{flex:1;min-width:0}#lsMenu .ls a:after{content:"›";color:#b9b2d0;font-size:19px}' +
    '#lsMenu .out{margin:auto 14px 18px;flex:none;height:46px;border:1px solid #f0c9c9;border-radius:12px;background:#fff;color:#c23b3b;font-family:inherit;font-size:13.5px;font-weight:800;cursor:pointer}' +
    '@media (prefers-reduced-motion:reduce){#lsMenu .bg,#lsMenu .pn{transition:none}}';
  var IC = { my: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>', fav: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>', chart: '<path d="M4 19V5M4 19h16"/><path d="M8 15l4-5 3 3 5-7"/>',
    box: '<path d="M3 8l9-5 9 5v8l-9 5-9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/>', home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>', lot: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M9 6v12" stroke-dasharray="2 2"/>',
    media: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9h5v4H7zM15 9h2M15 13h2M7 16h10"/>', trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>', doc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>' };
  function svg(k) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + IC[k] + '</svg>'; }
  var STORES = [['本店', 'h', [['ポケカ・PSA買取表', '/honten/'], ['ポケカ・PSA価格変動', '/honten/changes/'], ['ユニアリ買取表', '/honten/ua/'], ['ユニアリ価格変動', '/honten/ua/changes/'], ['査定状況', '/satei/?s=honten']]],
    ['2号店', 'n', [['ポケカ・PSA買取表', '/akiba2/pokeca/'], ['ポケカ・PSA価格変動', '/akiba2/pokeca/changes/'], ['ユニアリ買取表', '/akiba2/ua/'], ['ユニアリ価格変動', '/akiba2/ua/changes/'], ['査定状況', '/satei/?s=nigo']]]];
  var SITE = [['home', 'TOPページ', '/'], ['lot', '抽選・予約情報', '/chusen/'], ['media', 'メディア', '/media/'], ['trend', '相場まとめ', '/souba/'], ['doc', '買取の流れ・必要なもの', '/kaitori/'], ['info', '運営者情報', '/about/']];
  function make() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    box = document.createElement('div'); box.id = 'lsMenu'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'メニュー');
    var h = '<div class="bg" data-x></div><nav class="pn"><div class="hd"><div><b>メニュー</b><small id="lsMenuMail">ログイン中</small></div><button class="x" data-x aria-label="閉じる">×</button></div><div class="bd">';
    h += '<div class="q3"><a href="/mypage/">' + svg('my') + 'マイページ</a><a class="fv" href="/favorites/">' + svg('fav') + 'お気に入り</a><a href="/favorites/#chart">' + svg('chart') + '資産推移</a></div>';
    if (ZAIKO) h += '<a class="zk" href="/zaiko/"><i>' + svg('box') + '</i><span><b>ユニアリ店頭在庫</b><small>本店・2号店の在庫をまとめて</small></span><em aria-hidden="true">›</em></a>';
    h += '<div class="st2">' + STORES.map(function (s) { return '<section class="st ' + s[1] + '"><h3>' + s[0] + '</h3>' + s[2].map(function (l) { return '<a href="' + l[1] + '">' + l[0] + '</a>'; }).join('') + '</section>'; }).join('') + '</div>';
    h += '<p class="gl">サイト</p><div class="ls">' + SITE.map(function (l) { return '<a href="' + l[2] + '">' + svg(l[0]) + '<span>' + l[1] + '</span></a>'; }).join('') + '</div>';
    h += '</div><button class="out" type="button" id="lsMenuOut">ログアウト</button></nav>';
    box.innerHTML = h; document.body.appendChild(box);
    box.addEventListener('click', function (e) {
      var t = e.target;
      if (t.hasAttribute && t.hasAttribute('data-x')) { close(); return; }
      if (t.id === 'lsMenuOut') {
        t.disabled = true; t.textContent = 'ログアウト中…';
        fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}' })
          .then(function () { try { sessionStorage.removeItem('favk'); } catch (x) {} location.href = '/'; })
          .catch(function () { t.disabled = false; t.textContent = 'ログアウト'; });
        return;
      }
      if (t.closest && t.closest('a')) close();   // 同じページ内（#chart など）への移動でも閉じる
    });
    // だれでログインしているかを出す（取れなくてもメニューは使える）
    fetch('/api/auth/me', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (j && j.email) document.getElementById('lsMenuMail').textContent = j.email;
    }).catch(function () {});
  }
  function open() {
    if (!box) make();
    lastFocus = document.activeElement;
    box.classList.add('on'); document.documentElement.style.overflow = 'hidden';
    requestAnimationFrame(function () { requestAnimationFrame(function () { box.classList.add('in'); }); });
    var x = box.querySelector('.x'); if (x) x.focus();
  }
  function close() {
    if (!box) return;
    box.classList.remove('in'); document.documentElement.style.overflow = '';
    setTimeout(function () { box.classList.remove('on'); }, 220);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.g-ham');
    if (b) { e.preventDefault(); open(); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && box && box.classList.contains('on')) close(); });
})();
