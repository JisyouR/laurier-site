/**
 * ローリエ本舗：Netlify のサイト自動更新（GASに貼り付けて使う）
 *
 * 使い方
 *  1. 今の買取表GASのプロジェクトに、このファイルの中身を新しいファイルとして貼り付ける
 *  2. 下の NETLIFY_BUILD_HOOK に、Netlify で作ったビルドフックのURLを貼る（URLはGitHubに保存しないこと）
 *  3. エディタ上部の関数選択で「setupNetlifyTriggers」を選んで ▶実行（1回だけ）
 *     → 毎日お昼にサイトが作り直されます
 *  4. すぐ作り直したいときは「netlifyRebuild」を ▶実行
 *
 * Netlify のクレジット制プランは、公開1回ごとに15クレジット使います。
 * Personal プラン（月1,000クレジット）で毎日1回なら月およそ450クレジット。
 * 無料プラン（月300）に変えたときは REBUILD_DAYS を週2回などに減らしてください。
 */
const NETLIFY_BUILD_HOOK = 'https://api.netlify.com/build_hooks/ここにIDを貼る';
const W = ScriptApp.WeekDay;
const REBUILD_DAYS = [W.MONDAY, W.TUESDAY, W.WEDNESDAY, W.THURSDAY, W.FRIDAY, W.SATURDAY, W.SUNDAY];
const REBUILD_HOUR = 12; // 何時ごろに作り直すか（日本時間。相場まとめ記事が出たあとの時間に）

function netlifyRebuild() {
  if (NETLIFY_BUILD_HOOK.indexOf('ここに') >= 0) throw new Error('NETLIFY_BUILD_HOOK にビルドフックのURLを貼ってください');
  const res = UrlFetchApp.fetch(NETLIFY_BUILD_HOOK + '?trigger_title=' + encodeURIComponent('GASから自動更新'), {
    method: 'post', payload: '{}', contentType: 'application/json', muteHttpExceptions: true
  });
  console.log('Netlify ビルド開始：HTTP ' + res.getResponseCode());
}

function setupNetlifyTriggers() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'netlifyRebuild')
    .forEach(t => ScriptApp.deleteTrigger(t));
  REBUILD_DAYS.forEach(day => {
    ScriptApp.newTrigger('netlifyRebuild').timeBased().onWeekDay(day).atHour(REBUILD_HOUR).inTimezone('Asia/Tokyo').create();
  });
  console.log('自動更新を設定しました：' + REBUILD_DAYS.length + '曜日 × ' + REBUILD_HOUR + '時台');
}
