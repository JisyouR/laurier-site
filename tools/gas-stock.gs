/**
 * 店頭在庫（ユニアリ）をサイトに渡す  …  サイトの GAS（買取表のAPI）に、このファイルを足して使います
 *
 * 【やること】
 *  1. master のスプレッドシートに「在庫」という名前のシートを足し、POSから出したCSVを A1 から貼る（1行目は見出しのまま）
 *  2. doGet の最初に、次の1行を足す
 *        if (e && e.parameter && e.parameter.api === 'stock') return stockOutput_();
 *  3. 「デプロイを管理」→ 新しいバージョンでデプロイし直す（URLは今のまま）
 *
 * 【サイトに出ていくもの】 masterのID・本店の枚数・2号店の枚数・入庫日 だけ。販売金額・原価・商品名は出しません。
 * 【毎日の作業】 「在庫」シートの中身を、新しいCSVで丸ごと貼り替えるだけ。
 *
 * 【注意】 CSVには販売金額と原価の列があります。master のスプレッドシートをリンクで共有している間は、
 *          「在庫」シートを開いた人にもその列が見えます。見せたくないときは、貼ったあとに stockTrim を実行すると
 *          販売金額・原価の列だけを消せます（stockTrimAuto を1回実行しておくと、貼るたびに自動で消します）。
 */
var STOCK_SS_ID = '1I0pbSPHgtVZ46-h5TsqPZkIjxqTjiGPi_5p5EKd-HgM';   // 在庫シートのあるスプレッドシート（master と同じ）
var STOCK_SHEET = '在庫';
var MASTER_SS_ID = '1I0pbSPHgtVZ46-h5TsqPZkIjxqTjiGPi_5p5EKd-HgM';
var MASTER_GID = 1450887011;          // master のシート
var MASTER_RECORE_COL = 15;           // 見出し「Recore ID」が見つからないときに使う列（O列＝15）

function stockNorm_(v) { return String(v == null ? '' : v).replace(/[\s\u3000]+/g, ' ').trim(); }
function stockDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Tokyo', "yyyy-MM-dd'T'HH:mm:ss'+09:00'");
  var m = String(v || '').match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return '';
  var p = function (x) { return ('0' + (x || 0)).slice(-2); };
  return m[1] + '-' + p(m[2]) + '-' + p(m[3]) + 'T' + p(m[4]) + ':' + p(m[5]) + ':' + p(m[6]) + '+09:00';
}

// master：Recore ID（＝POSの商品名）→ masterID の数字
function stockMaster_() {
  var ss = SpreadsheetApp.openById(MASTER_SS_ID), sh = null, all = ss.getSheets();
  for (var i = 0; i < all.length; i++) if (all[i].getSheetId() === MASTER_GID) sh = all[i];
  if (!sh) throw new Error('master のシートが見つかりません');
  var v = sh.getDataRange().getValues(), hr = -1, cId = -1, cRe = -1;
  for (var r = 0; r < Math.min(6, v.length) && hr < 0; r++) {
    for (var c = 0; c < v[r].length; c++) {
      var t = stockNorm_(v[r][c]).toLowerCase();
      if (t === 'masterid') { cId = c; hr = r; }
      if (t === 'recore id' || t === 'recoreid') cRe = c;
    }
  }
  if (cId < 0) throw new Error('master に「masterID」の列が見つかりません');
  if (cRe < 0) cRe = MASTER_RECORE_COL - 1;
  var map = {};
  for (var k = hr + 1; k < v.length; k++) {
    var name = stockNorm_(v[k][cRe]), id = parseInt(String(v[k][cId]).replace(/\D/g, ''), 10);
    if (name && id > 0 && !(name in map)) map[name] = id;
  }
  return map;
}

// 在庫シートを読んで、カードごとにまとめる
function stockRead_() {
  if (!STOCK_SS_ID) throw new Error('STOCK_SS_ID が未設定です');
  var sh = SpreadsheetApp.openById(STOCK_SS_ID).getSheetByName(STOCK_SHEET);
  if (!sh) throw new Error('「' + STOCK_SHEET + '」シートがありません');
  var v = sh.getDataRange().getValues();
  if (v.length < 2) return { updated: '', items: [], miss: [] };
  var H = v[0].map(stockNorm_), col = function (n) { var i = H.indexOf(n); if (i < 0) throw new Error('在庫シートに「' + n + '」の列がありません'); return i; };
  var cShop = col('店舗名'), cName = col('商品名'), cCat = col('商品完全カテゴリ名'), cQty = col('在庫点数(販売可)(合計)'), cIn = col('入庫日');
  var cUpd = H.indexOf('在庫更新日');
  var master = stockMaster_(), by = {}, miss = {}, updated = '';
  for (var r = 1; r < v.length; r++) {
    var name = stockNorm_(v[r][cName]); if (!name) continue;
    var qty = Math.floor(Number(v[r][cQty]) || 0);
    var u = stockDate_(cUpd >= 0 ? v[r][cUpd] : ''), d = stockDate_(v[r][cIn]);
    if (u > updated) updated = u;
    if (d > updated) updated = d;
    if (qty <= 0) continue;
    var id = master[name];
    if (!id) { if (String(v[r][cCat]).indexOf('シングルカード') >= 0) miss[name] = (miss[name] || 0) + qty; continue; }   // BOX・デッキ・オリパなどは数えない
    var shop = String(v[r][cShop]), e = by[id] || (by[id] = [id, 0, 0, '']);
    if (shop.indexOf('2号店') >= 0) e[2] += qty; else if (shop.indexOf('本店') >= 0) e[1] += qty; else continue;
    if (d.slice(0, 10) > e[3]) e[3] = d.slice(0, 10);
  }
  var items = []; for (var k in by) if (by[k][1] + by[k][2] > 0) items.push(by[k]);
  var ml = []; for (var m in miss) ml.push([m, miss[m]]);
  return { updated: updated, items: items, miss: ml };
}

function stockApi_() {
  try { var d = stockRead_(); return { updated: d.updated, items: d.items, miss: d.miss.length }; }
  catch (err) { return { error: String(err && err.message || err) }; }
}
function stockOutput_() {
  return ContentService.createTextOutput(JSON.stringify(stockApi_())).setMimeType(ContentService.MimeType.JSON);
}

// 手で実行：master と結びつかなかった商品を「在庫_未一致」シートに書き出す（確認用）
function stockWriteMiss() {
  var d = stockRead_(), ss = SpreadsheetApp.openById(STOCK_SS_ID);
  var sh = ss.getSheetByName('在庫_未一致') || ss.insertSheet('在庫_未一致');
  sh.clear();
  var rows = [['商品名（masterのRecore IDに無いもの）', '枚数']].concat(d.miss);
  sh.getRange(1, 1, rows.length, 2).setValues(rows);
  Logger.log('一致 ' + d.items.length + '種／未一致 ' + d.miss.length + '種');
}

// 手で実行：「在庫」シートから、販売金額・原価の列だけを消す（サイトの表示には使っていない列）
function stockTrim() {
  var sh = SpreadsheetApp.openById(STOCK_SS_ID).getSheetByName(STOCK_SHEET);
  if (!sh || sh.getLastColumn() < 1) return;
  var H = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  for (var c = H.length - 1; c >= 0; c--) {
    var t = stockNorm_(H[c]);
    if (t === '販売金額' || t.indexOf('原価') === 0) sh.deleteColumn(c + 1);
  }
}
// 1回だけ手で実行：シートが書き換わるたびに stockTrim を自動で動かす
function stockTrimAuto() {
  var ts = ScriptApp.getProjectTriggers();
  for (var i = 0; i < ts.length; i++) if (ts[i].getHandlerFunction() === 'stockTrim') ScriptApp.deleteTrigger(ts[i]);
  ScriptApp.newTrigger('stockTrim').forSpreadsheet(STOCK_SS_ID).onChange().create();
}
