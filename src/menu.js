// ログイン中のメニュー（ヘッダーの ≡ を押すと右から出る）。ログインしているページでだけ読み込まれる
(function () {
  if (window.__lsMenu) return; window.__lsMenu = 1;
  var box = null, lastFocus = null;
  var CSS = '#lsMenu{position:fixed;inset:0;z-index:1000;display:none}#lsMenu.on{display:block}' +
    '#lsMenu .bg{position:absolute;inset:0;background:rgba(20,16,40,.45);opacity:0;transition:opacity .2s}' +
    '#lsMenu .pn{position:absolute;top:0;right:0;bottom:0;width:min(84vw,320px);background:#fff;box-shadow:-8px 0 30px rgba(20,16,40,.18);transform:translateX(100%);transition:transform .22s ease;display:flex;flex-direction:column;overflow-y:auto;font-family:inherit}' +
    '#lsMenu.in .bg{opacity:1}#lsMenu.in .pn{transform:none}' +
    '#lsMenu .hd{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;background:linear-gradient(135deg,#6d4aa6,#4a5fc0 60%,#2f63b8);color:#fff}' +
    '#lsMenu .hd b{font-size:15px}#lsMenu .hd small{display:block;font-size:11.5px;font-weight:700;opacity:.9;margin-top:2px;word-break:break-all}' +
    '#lsMenu .x{flex:none;width:40px;height:40px;border:0;border-radius:10px;background:rgba(255,255,255,.18);color:#fff;font-size:22px;line-height:1;cursor:pointer}' +
    '#lsMenu h3{margin:16px 16px 4px;font-size:11.5px;font-weight:800;color:#8a849e;letter-spacing:.04em}' +
    '#lsMenu a,#lsMenu .out{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:48px;padding:0 16px;border:0;border-bottom:1px solid #f1eff7;background:none;width:100%;box-sizing:border-box;font-family:inherit;font-size:14.5px;font-weight:800;color:#1e1b2e;text-decoration:none;text-align:left;cursor:pointer}' +
    '#lsMenu a:after{content:"›";color:#b9b2d0;font-size:20px;font-weight:700}#lsMenu a:active,#lsMenu .out:active{background:#f6f3fc}' +
    '#lsMenu .out{margin-top:auto;border-top:1px solid #f1eff7;border-bottom:0;color:#c23b3b;justify-content:center;min-height:54px}' +
    '@media (prefers-reduced-motion:reduce){#lsMenu .bg,#lsMenu .pn{transition:none}}';
  var LINKS = [['マイページ', [['マイページ', '/mypage/'], ['お気に入りのカード', '/favorites/'], ['資産推移', '/favorites/#chart']]],
    ['本店', [['ポケカ・PSA買取表', '/honten/'], ['ポケカ・PSA価格変動', '/honten/changes/'], ['ユニアリ買取表', '/honten/ua/'], ['ユニアリ価格変動', '/honten/ua/changes/'], ['査定状況', '/satei/?s=honten']]],
    ['2号店', [['ポケカ・PSA買取表', '/akiba2/pokeca/'], ['ポケカ・PSA価格変動', '/akiba2/pokeca/changes/'], ['ユニアリ買取表', '/akiba2/ua/'], ['ユニアリ価格変動', '/akiba2/ua/changes/'], ['査定状況', '/satei/?s=nigo']]],
    ['サイト', [['TOPページ', '/'], ['抽選・予約情報', '/chusen/'], ['メディア', '/media/'], ['相場まとめ', '/souba/'], ['買取の流れ・必要なもの', '/kaitori/'], ['運営者情報', '/about/']]]];
  function make() {
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    box = document.createElement('div'); box.id = 'lsMenu'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'メニュー');
    var h = '<div class="bg" data-x></div><nav class="pn"><div class="hd"><div><b>メニュー</b><small id="lsMenuMail">ログイン中</small></div><button class="x" data-x aria-label="閉じる">×</button></div>';
    LINKS.forEach(function (g) { h += '<h3>' + g[0] + '</h3>' + g[1].map(function (l) { return '<a href="' + l[1] + '">' + l[0] + '</a>'; }).join(''); });
    h += '<button class="out" type="button" id="lsMenuOut">ログアウト</button></nav>';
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
      if (t.tagName === 'A') close();   // 同じページ内（#chart など）への移動でも閉じる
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
