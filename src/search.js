/* ===== あいまい検索（3つの買取表で共通） =====
   ・ひらがな／カタカナ、全角／半角、大文字／小文字、伸ばし棒・空白の違いは、各ページ側で無視している
   ・ここでは次の3つを足す
     1. ローマ字 → カタカナ（pikachu → ピカチュウ、rizadon → リザードン）
     2. 略称・英語名 → 正式名（ヒロアカ → 僕のヒーローアカデミア、charizard → リザードン）
     3. 見つからないときだけ、小さい文字・濁点の違いも無視してもう一度さがす（ヴ↔ブ、ガ↔カ など）

   ★ 言いかえを増やしたいときは、下の ALIASES に 「'検索された言葉': ['正式名', ...]」 を足すだけ。
     左右とも、ひらがな・カタカナ・大文字小文字はどちらで書いてもOK */
(function () {
  const ALIASES = {
    // ---- ユニオンアリーナの作品（略称） ----
    'ヒロアカ': ['僕のヒーローアカデミア', 'ヒーローアカデミア'],
    'リゼロ': ['Re:ゼロ', 'Reゼロ'],
    'まどマギ': ['まどか☆マギカ', 'まどかマギカ'],
    'まどまぎ': ['まどか☆マギカ', 'まどかマギカ'],
    'ハンタ': ['HUNTER×HUNTER', 'ハンターハンター', 'HUNTER'],
    'ハンターハンター': ['HUNTER×HUNTER', 'HUNTER'],
    'ワンピ': ['ONE PIECE', 'ワンピース'],
    'ワンピース': ['ONE PIECE'],
    'ブリーチ': ['BLEACH'],
    'ブリーチ千年血戦': ['BLEACH 千年血戦篇'],
    'ブルアカ': ['ブルーアーカイブ'],
    'ニケ': ['NIKKE'],
    'ニッケ': ['NIKKE'],
    'SAO': ['ソードアート・オンライン'],
    'ソードアートオンライン': ['ソードアート・オンライン'],
    'コードギアス': ['コードギアス'],
    'ギアス': ['コードギアス'],
    'チェンソーマン': ['チェンソーマン'],
    'チェンソー': ['チェンソーマン'],
    'ダンダダン': ['ダンダダン'],
    'エヴァ': ['エヴァンゲリオン'],
    'シャニマス': ['シャイニーカラーズ'],
    'シャイニーカラーズ': ['シャイニーカラーズ'],
    'ガンダム': ['ガンダム'],
    'ブルロ': ['ブルーロック'],
    'ハイキュー': ['ハイキュー'],
    'トリガ': ['ワールドトリガー'],
    'ワートリ': ['ワールドトリガー'],
    'とある': ['とある魔術の禁書目録', 'とある科学の超電磁砲'],
    'このすば': ['この素晴らしい世界に祝福を'],
    'すぱふぁみ': ['SPY×FAMILY'],
    'スパイファミリー': ['SPY×FAMILY'],
    'スパファミ': ['SPY×FAMILY'],
    'タイバニ': ['TIGER & BUNNY'],
    'うる星': ['うる星やつら'],
    '銀魂': ['銀魂'],
    'ゆるキャン': ['ゆるキャン'],
    '転スラ': ['転生したらスライムだった件'],
    'てんすら': ['転生したらスライムだった件'],
    '魔都精兵': ['魔都精兵のスレイブ'],
    '鬼滅': ['鬼滅の刃'],
    'アイナナ': ['アイドリッシュセブン'],
    'ゴッドイーター': ['GOD EATER'],
    'テイルズ': ['テイルズ オブ'],

    // ---- ポケカ（略称・英語名） ----
    'リザ': ['リザードン'],
    '黒リザ': ['リザードン'],
    'ピカ': ['ピカチュウ'],
    'ブイズ': ['イーブイ', 'ブースター', 'シャワーズ', 'サンダース', 'エーフィ', 'ブラッキー', 'リーフィア', 'グレイシア', 'ニンフィア'],
    'ミュウツ': ['ミュウツー'],
    'マリィ': ['マリィ'],
    'リーリエ': ['リーリエ'],
    'ナンジャモ': ['ナンジャモ'],
    'ルザ': ['ルザミーネ'],
    'サポ': ['サポート'],
    'スペシャルアート': ['SAR'],
    'エスエーアール': ['SAR'],
    'pikachu': ['ピカチュウ'], 'charizard': ['リザードン'], 'mewtwo': ['ミュウツー'], 'mew': ['ミュウ'],
    'eevee': ['イーブイ'], 'umbreon': ['ブラッキー'], 'espeon': ['エーフィ'], 'sylveon': ['ニンフィア'],
    'vaporeon': ['シャワーズ'], 'jolteon': ['サンダース'], 'flareon': ['ブースター'], 'leafeon': ['リーフィア'], 'glaceon': ['グレイシア'],
    'gengar': ['ゲンガー'], 'rayquaza': ['レックウザ'], 'lugia': ['ルギア'], 'hooh': ['ホウオウ'],
    'lucario': ['ルカリオ'], 'greninja': ['ゲッコウガ'], 'gardevoir': ['サーナイト'], 'mimikyu': ['ミミッキュ'],
    'dragonite': ['カイリュー'], 'snorlax': ['カビゴン'], 'blastoise': ['カメックス'], 'venusaur': ['フシギバナ'],
    'arceus': ['アルセウス'], 'giratina': ['ギラティナ'], 'reshiram': ['レシラム'], 'zekrom': ['ゼクロム'],
    'lillie': ['リーリエ'], 'marnie': ['マリィ'], 'iono': ['ナンジャモ'], 'lusamine': ['ルザミーネ'],
    'slowpoke': ['ヤドン'], 'psyduck': ['コダック'], 'magikarp': ['コイキング'], 'gyarados': ['ギャラドス'],
    'tyranitar': ['バンギラス'], 'garchomp': ['ガブリアス'], 'zacian': ['ザシアン'], 'zamazenta': ['ザマゼンタ'],
    'koraidon': ['コライドン'], 'miraidon': ['ミライドン'], 'terapagos': ['テラパゴス']
  };

  const norm = s => String(s).normalize('NFKC').toLowerCase()
    .replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replace(/[\s・･\-‐ー_/／()（）☆★:：×&＆'’.,、。]/g, '');

  // ---- ローマ字 → カタカナ ----
  const R = {
    kya: 'キャ', kyu: 'キュ', kyo: 'キョ', gya: 'ギャ', gyu: 'ギュ', gyo: 'ギョ',
    sha: 'シャ', shu: 'シュ', sho: 'ショ', she: 'シェ', sya: 'シャ', syu: 'シュ', syo: 'ショ',
    ja: 'ジャ', ju: 'ジュ', jo: 'ジョ', je: 'ジェ', jya: 'ジャ', jyu: 'ジュ', jyo: 'ジョ', zya: 'ジャ', zyu: 'ジュ', zyo: 'ジョ',
    cha: 'チャ', chu: 'チュ', cho: 'チョ', che: 'チェ', tya: 'チャ', tyu: 'チュ', tyo: 'チョ',
    nya: 'ニャ', nyu: 'ニュ', nyo: 'ニョ', hya: 'ヒャ', hyu: 'ヒュ', hyo: 'ヒョ',
    bya: 'ビャ', byu: 'ビュ', byo: 'ビョ', pya: 'ピャ', pyu: 'ピュ', pyo: 'ピョ',
    mya: 'ミャ', myu: 'ミュ', myo: 'ミョ', rya: 'リャ', ryu: 'リュ', ryo: 'リョ',
    shi: 'シ', chi: 'チ', tsu: 'ツ', thi: 'ティ', dhi: 'ディ', fa: 'ファ', fi: 'フィ', fe: 'フェ', fo: 'フォ', vu: 'ヴ',
    va: 'ヴァ', vi: 'ヴィ', ve: 'ヴェ', vo: 'ヴォ', ti: 'ティ', di: 'ディ', tu: 'ツ', du: 'ドゥ', wi: 'ウィ', we: 'ウェ', wo: 'ヲ',
    ka: 'カ', ki: 'キ', ku: 'ク', ke: 'ケ', ko: 'コ', ga: 'ガ', gi: 'ギ', gu: 'グ', ge: 'ゲ', go: 'ゴ',
    sa: 'サ', si: 'シ', su: 'ス', se: 'セ', so: 'ソ', za: 'ザ', zi: 'ジ', zu: 'ズ', ze: 'ゼ', zo: 'ゾ', ji: 'ジ',
    ta: 'タ', te: 'テ', to: 'ト', da: 'ダ', de: 'デ', do: 'ド',
    na: 'ナ', ni: 'ニ', nu: 'ヌ', ne: 'ネ', no: 'ノ', ha: 'ハ', hi: 'ヒ', hu: 'フ', fu: 'フ', he: 'ヘ', ho: 'ホ',
    ba: 'バ', bi: 'ビ', bu: 'ブ', be: 'ベ', bo: 'ボ', pa: 'パ', pi: 'ピ', pu: 'プ', pe: 'ペ', po: 'ポ',
    ma: 'マ', mi: 'ミ', mu: 'ム', me: 'メ', mo: 'モ', ya: 'ヤ', yu: 'ユ', yo: 'ヨ',
    ra: 'ラ', ri: 'リ', ru: 'ル', re: 'レ', ro: 'ロ', la: 'ラ', li: 'リ', lu: 'ル', le: 'レ', lo: 'ロ',
    wa: 'ワ', a: 'ア', i: 'イ', u: 'ウ', e: 'エ', o: 'オ'
  };
  function romajiToKana(w) {
    let out = '', i = 0;
    while (i < w.length) {
      const c = w[i], n = w[i + 1];
      if (c === n && /[bcdfghjkmprstvwz]/.test(c)) { out += 'ッ'; i++; continue; }         // kk → ッ
      if (c === 'n' && (n === undefined || n === 'n' || !/[aiueoy]/.test(n))) { out += 'ン'; i += n === 'n' ? 2 : 1; continue; }
      if (c === 'm' && /[bmp]/.test(n || '')) { out += 'ン'; i++; continue; }               // shimbun → シンブン
      if (c === '-') { out += 'ー'; i++; continue; }
      let hit = '';
      for (let len = 3; len >= 1; len--) { const k = w.substr(i, len); if (R[k]) { hit = k; break; } }
      if (!hit) return null;                                                                // ローマ字ではない
      out += R[hit]; i += hit.length;
    }
    return out;
  }

  // ---- 見つからないときの「ゆるい」比べ方：小さい文字・濁点・ヴの違いを無視 ----
  const SMALL = { 'ァ': 'ア', 'ィ': 'イ', 'ゥ': 'ウ', 'ェ': 'エ', 'ォ': 'オ', 'ッ': 'ツ', 'ャ': 'ヤ', 'ュ': 'ユ', 'ョ': 'ヨ', 'ヮ': 'ワ', 'ヵ': 'カ', 'ヶ': 'ケ' };
  const VU = { 'ヴァ': 'バ', 'ヴィ': 'ビ', 'ヴェ': 'ベ', 'ヴォ': 'ボ' };
  const loose = s => norm(s).replace(/ヴ[ァィェォ]/g, m => VU[m]).replace(/ヴ/g, 'ブ').replace(/[ァィゥェォッャュョヮヵヶ]/g, c => SMALL[c])
    .normalize('NFD').replace(/[゙゚]/g, '').normalize('NFC');

  const ALIAS = {};
  Object.keys(ALIASES).forEach(k => { ALIAS[norm(k)] = ALIASES[k].map(norm); });

  /** 1語から、さがす言い方の一覧を作る（どれか1つが当たればOK） */
  function variants(word) {
    const w = norm(word);
    if (!w) return [];
    const out = [w];
    if (/^[a-z-]{2,}$/.test(word.normalize('NFKC').toLowerCase().replace(/\s/g, ''))) {
      const k = romajiToKana(word.normalize('NFKC').toLowerCase().replace(/\s/g, ''));
      if (k && k.length >= 2) out.push(norm(k));
    }
    out.slice().forEach(v => { if (ALIAS[v]) ALIAS[v].forEach(a => out.push(a)); });
    return Array.from(new Set(out.filter(Boolean)));
  }

  /**
   * cards の中から query に合うものを返す。getText(card) はそのカードの検索対象の文字（名前・型番など）
   * 戻り値：{ list, loose }  loose が true なら「ゆるい比べ方」で見つけた結果
   */
  window.fuzzySearch = function (cards, query, getText) {
    const words = String(query || '').split(/[\s　]+/).filter(w => norm(w));
    if (!words.length) return { list: cards, loose: false };
    const vs = words.map(variants);
    const list = cards.filter(c => { const t = getText(c); return vs.every(v => v.some(x => t.includes(x))); });
    if (list.length) return { list, loose: false };
    const lv = vs.map(v => v.map(loose).filter(x => x.length >= 2));
    const list2 = cards.filter(c => {
      const t = c.__loose || (c.__loose = loose(getText(c)));
      return lv.every(v => v.some(x => t.includes(x)));
    });
    return { list: list2, loose: list2.length > 0 };
  };
  window.fuzzyNorm = norm;
})();
