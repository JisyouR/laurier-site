/* お気に入り（買取表の一覧の ♡・拡大表示の ♡・カードページの ♡ で共通）
   ・ログイン中：サーバーに保存
   ・ログインしていない：押すとログインの案内（モーダル）を出す */
(function () {
  var inn = /(^|; )ls_in=1/.test(document.cookie), keys = null, loading = false, waiters = [];
  function save() { try { sessionStorage.setItem('favk', JSON.stringify({ t: Date.now(), k: keys })); } catch (e) {} }
  function load(cb) {
    if (!inn) return;
    if (keys) { cb && cb(); return; }
    cb && waiters.push(cb);
    if (loading) return;
    try { var c = JSON.parse(sessionStorage.getItem('favk') || 'null'); if (c && Date.now() - c.t < 300000) { keys = c.k; done(); return; } } catch (e) {}
    loading = true;
    fetch('/api/fav', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      keys = j ? j.items.map(function (x) { return x.k; }) : []; if (j) save(); done();
    }).catch(function () { keys = []; done(); });
  }
  function done() { loading = false; var w = waiters; waiters = []; w.forEach(function (f) { f(); }); paint(); }
  function has(k) { return !!(keys && keys.indexOf(k) >= 0); }
  function paint() {
    var els = document.querySelectorAll('.cd-fav');
    for (var i = 0; i < els.length; i++) { var on = has(els[i].getAttribute('data-k')); els[i].classList.toggle('on', on); els[i].textContent = on ? '♥' : '♡'; els[i].setAttribute('aria-pressed', on ? 'true' : 'false'); }
    listeners.forEach(function (f) { f(); });
  }
  var listeners = [];

  // ログインの案内（モーダル）
  function loginModal() {
    var m = document.getElementById('favModal');
    if (!m) {
      var st = document.createElement('style');
      st.textContent = '#favModal{position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-end;justify-content:center;background:rgba(30,27,46,.55);opacity:0;transition:opacity .18s}#favModal.show{opacity:1}' +
        '#favModal .sh{width:100%;max-width:420px;background:#fff;border-radius:22px 22px 0 0;padding:22px 20px calc(20px + env(safe-area-inset-bottom));text-align:center;transform:translateY(24px);transition:transform .2s;box-shadow:0 -8px 30px rgba(0,0,0,.2);font-family:inherit}#favModal.show .sh{transform:none}' +
        '@media(min-width:600px){#favModal{align-items:center}#favModal .sh{border-radius:22px}}' +
        '#favModal .ic{width:56px;height:56px;margin:0 auto 10px;border-radius:50%;background:#fdeef3;color:#d6336c;font-size:28px;line-height:56px}' +
        '#favModal h2{font-size:18px;margin:0 0 8px;color:#1e1b2e}#favModal p{font-size:13px;line-height:1.8;color:#6b6780;margin:0 0 14px}' +
        '#favModal ul{list-style:none;margin:0 0 16px;padding:12px 14px;background:#f6f3fc;border-radius:12px;text-align:left;font-size:13px;line-height:1.9;color:#1e1b2e;font-weight:700}#favModal li:before{content:"✓";color:#6d4aa6;font-weight:900;margin-right:8px}' +
        '#favModal a.go{display:block;height:52px;line-height:52px;border-radius:14px;background:linear-gradient(90deg,#6d4aa6,#2f63b8);color:#fff;font-size:16px;font-weight:900;text-decoration:none}' +
        '#favModal small{display:block;font-size:11.5px;color:#9a96ab;margin:8px 0 2px}' +
        '#favModal button.x{margin-top:6px;width:100%;height:44px;border:0;background:none;color:#6b6780;font-size:14px;font-weight:700;font-family:inherit;cursor:pointer}';
      document.head.appendChild(st);
      m = document.createElement('div'); m.id = 'favModal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', 'favModalH');
      m.innerHTML = '<div class="sh"><div class="ic" aria-hidden="true">♥</div><h2 id="favModalH">お気に入りはログインすると使えます</h2>' +
        '<p>気になるカードを保存して、買取価格の値動きをまとめてチェックできます。</p>' +
        '<ul><li>お気に入りのカードを一覧で見られる</li><li>7日間の値動きがグラフで分かる</li><li>所持数を入れると合計の買取額が分かる</li></ul>' +
        '<a class="go" id="favModalGo" href="/login/">ログイン / 新規登録（無料）</a><small>メールアドレスだけで登録できます。パスワードは要りません。</small>' +
        '<button type="button" class="x" id="favModalX">あとで</button></div>';
      document.body.appendChild(m);
      m.addEventListener('click', function (e) { if (e.target === m || e.target.id === 'favModalX') close(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    }
    try { localStorage.setItem('ls_next', location.pathname); } catch (e) {}
    document.getElementById('favModalGo').href = '/login/?next=' + encodeURIComponent(location.pathname);
    m.style.display = 'flex'; requestAnimationFrame(function () { m.classList.add('show'); });
    document.getElementById('favModalGo').focus();
    function close() { m.classList.remove('show'); setTimeout(function () { m.style.display = 'none'; }, 180); }
  }

  function toggle(k, btn) {
    if (!inn) { loginModal(); return; }
    if (!k) return;
    load(function () {
      var on = !has(k); if (btn) btn.disabled = true;
      fetch('/api/fav/set', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ k: k, on: on }) })
        .then(function (r) { return r.json().then(function (j) { return [r, j]; }); }).then(function (x) {
          if (btn) btn.disabled = false;
          if (x[0].status === 401) { inn = false; loginModal(); return; }
          if (!x[0].ok) return;
          if (on) keys.push(k); else keys = keys.filter(function (y) { return y !== k; });
          save(); paint();
        }).catch(function () { if (btn) btn.disabled = false; });
    });
  }

  // 一覧の ♡（カードが描き直されても効くように、document でまとめて受ける。拡大表示が開かないよう先に止める）
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.cd-fav');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    toggle(b.getAttribute('data-k'), b);
  }, true);
  document.addEventListener('keydown', function (e) { if (e.target.classList && e.target.classList.contains('cd-fav') && (e.key === 'Enter' || e.key === ' ')) e.stopPropagation(); }, true);
  // 一覧が描き直されたら、登録済みの ♥ を付け直す
  if (inn && window.MutationObserver) {
    var t; new MutationObserver(function () { clearTimeout(t); t = setTimeout(function () { if (document.querySelector('.cd-fav')) load(paint); }, 80); })
      .observe(document.documentElement, { childList: true, subtree: true });
  }
  if (inn && document.querySelector('.cd-fav')) load(paint);

  window.Fav = { has: has, toggle: toggle, load: load, login: loginModal, loggedIn: function () { return inn; }, onChange: function (f) { listeners.push(f); } };
})();
