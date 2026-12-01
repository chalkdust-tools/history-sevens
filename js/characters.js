/* History Sevens ― characters.js
 * 対戦相手の演出：肖像（自作の SVG・暫定素材）とセリフ。
 * セリフはゲーム上の創作で、史実の発言ではない。CPU の強さ・判断には関係しない。
 *   portrait(id)          肖像の SVG 文字列
 *   line(id, event, rng)  場面に合うセリフ（無ければ null）
 * 場面：start 開始 / play 札を出す / run 自分の札が続く / chain 連鎖を起こした / block わざとパス /
 *       pass 出せずにパス / low 残りわずか / out 脱落 / win 勝利 / lose 負け /
 *       youWin あなたが勝った / youOut あなたが脱落 / rival 宿敵として迎える
 *       （v0.3）勝敗の場面別：winStreak winRival winClose winComeback winCrush winOut /
 *       youWinRival youWinStreak youWinComeback youWinBreak  → finale(id, 状況, rng) で選ぶ
 */
(function (root) {
  "use strict";

  // 肖像（64×64。丸く切り抜いて使う）。人物の特徴だけを記号的に描いた暫定素材
  const SKIN = "#efcfa9", SKIN_D = "#d9b086", INK = "#2b2418";
  const face = (rx, ry) => `<ellipse cx="32" cy="31" rx="${rx}" ry="${ry}" fill="${SKIN}"/>
    <ellipse cx="${32 - rx + 1}" cy="32" rx="2" ry="3" fill="${SKIN_D}"/><ellipse cx="${32 + rx - 1}" cy="32" rx="2" ry="3" fill="${SKIN_D}"/>`;
  const PORTRAITS = {
    // ナポレオン：横向きの二角帽・三色の帽章・紺の軍服に金の襟
    rush: `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs><radialGradient id="bgN" cx="50%" cy="35%" r="70%"><stop offset="0" stop-color="#8fb0d8"/><stop offset="1" stop-color="#2c4f8a"/></radialGradient></defs>
      <rect width="64" height="64" fill="url(#bgN)"/>
      <path d="M4 64 C6 50 18 44 32 44 C46 44 58 50 60 64 Z" fill="#1f2c55"/>
      <path d="M23 44 L32 56 L41 44 L37 41 L27 41 Z" fill="#f4efe2"/>
      <path d="M21 45 L27 41 L30 50 Z M43 45 L37 41 L34 50 Z" fill="#c9a24a"/>
      <circle cx="26" cy="54" r="1.3" fill="#c9a24a"/><circle cx="38" cy="54" r="1.3" fill="#c9a24a"/>
      <rect x="28" y="38" width="8" height="6" fill="${SKIN_D}"/>
      ${face(10, 12)}
      <path d="M23 25 C25 20 30 22 33 21 C31 25 27 26 23 28 Z" fill="#3a2a1c"/>
      <path d="M26.5 30 h4 M33.5 30 h4" stroke="${INK}" stroke-width="1.4" stroke-linecap="round"/>
      <circle cx="28.5" cy="32.3" r="1.1" fill="${INK}"/><circle cx="35.5" cy="32.3" r="1.1" fill="${INK}"/>
      <path d="M32 33 L31 37 L33 37" stroke="${SKIN_D}" stroke-width="1" fill="none"/>
      <path d="M28.5 39.5 Q32 40.6 35.5 39.2" stroke="#8a4a3a" stroke-width="1.3" fill="none" stroke-linecap="round"/>
      <path d="M6 24 C14 6 50 6 58 24 C50 19 14 19 6 24 Z" fill="#141414"/>
      <path d="M6 24 C14 21 50 21 58 24" stroke="#c9a24a" stroke-width="1" fill="none"/>
      <circle cx="47" cy="17.5" r="2.6" fill="#2a4fa0"/><circle cx="47" cy="17.5" r="1.7" fill="#fff"/><circle cx="47" cy="17.5" r="0.9" fill="#c8202e"/>
      <path d="M47 15 L47 10" stroke="#c9a24a" stroke-width="0.9"/>
    </svg>`,
    // マキャヴェリ：黒い帽子・深紅の長衣・細面に薄い笑み
    scheme: `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs><radialGradient id="bgM" cx="50%" cy="35%" r="70%"><stop offset="0" stop-color="#c9a6c0"/><stop offset="1" stop-color="#5a2350"/></radialGradient></defs>
      <rect width="64" height="64" fill="url(#bgM)"/>
      <path d="M5 64 C7 50 19 45 32 45 C45 45 57 50 59 64 Z" fill="#7a1a2a"/>
      <path d="M26 45 C28 49 36 49 38 45 L36 42 L28 42 Z" fill="#f2ece0"/>
      <path d="M32 47 L32 64" stroke="#5a1220" stroke-width="1.5"/>
      <rect x="28.5" y="38" width="7" height="6" fill="${SKIN_D}"/>
      ${face(8.5, 12.5)}
      <path d="M23.5 24 C23 30 23.5 34 24.5 37 L24 28 Z M40.5 24 C41 30 40.5 34 39.5 37 L40 28 Z" fill="#2a2018"/>
      <path d="M26.5 29 L30.5 28.3 M33.5 28.3 L37.5 29.5" stroke="${INK}" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M27.3 31.8 Q28.8 31 30.2 31.8 M33.8 31.8 Q35.2 31 36.7 31.8" stroke="${INK}" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      <path d="M32 32 L31 37 L33 37.3" stroke="${SKIN_D}" stroke-width="1" fill="none"/>
      <path d="M28.5 40 Q32 40.8 36.2 39" stroke="#7a3a32" stroke-width="1.2" fill="none" stroke-linecap="round"/>
      <path d="M21.5 25 C21 12 43 12 42.5 25 C38 21.5 26 21.5 21.5 25 Z" fill="#151515"/>
    </svg>`,
    // 徳川家康：烏帽子・黒の装束・口ひげとあごひげ・ふくよかな顔
    patient: `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs><radialGradient id="bgI" cx="50%" cy="35%" r="70%"><stop offset="0" stop-color="#e3d29a"/><stop offset="1" stop-color="#7a6a2a"/></radialGradient></defs>
      <rect width="64" height="64" fill="url(#bgI)"/>
      <path d="M1 64 C3 48 17 43 32 43 C47 43 61 48 63 64 Z" fill="#1d1d26"/>
      <path d="M25 43 L32 54 L39 43" stroke="#f4efe2" stroke-width="2.4" fill="none"/>
      <path d="M27 43 L32 50 L37 43" stroke="#7a1f2b" stroke-width="1.6" fill="none"/>
      <rect x="27.5" y="38" width="9" height="6" fill="${SKIN_D}"/>
      ${face(11, 11.5)}
      <path d="M26.5 29.5 h4 M33.5 29.5 h4" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M27.3 32.3 h2.4 M34.3 32.3 h2.4" stroke="${INK}" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M32 32.5 L31 36 L33 36.2" stroke="${SKIN_D}" stroke-width="1" fill="none"/>
      <path d="M27.5 38 Q30 36.6 32 37.8 Q34 36.6 36.5 38" stroke="#2a2018" stroke-width="1.6" fill="none" stroke-linecap="round"/>
      <path d="M29.5 41.5 Q32 46.5 34.5 41.5 Z" fill="#2a2018"/>
      <path d="M21 23 C22 18 42 18 43 23 Z" fill="#141414"/>
      <path d="M24 21 L25.5 3.5 C30 1.5 36.5 2.5 38.5 6 L40 21 Z" fill="#111"/>
      <path d="M25 16 C30 14.5 36 14.5 39.5 16" stroke="#3a3a3a" stroke-width="1" fill="none"/>
    </svg>`,
  };

  // セリフ（ゲーム上の創作）
  const LINES = {
    rush: {
      start: ["余の進軍を止められる者はおらぬ。", "迅速こそ勝利の母だ。", "さあ、前進だ！"],
      play: ["前進あるのみ！", "一気に押し通る。", "この勢い、止まらぬぞ。"],
      run: ["道は開けた。続け！", "見よ、余の札が並ぶ。"],
      chain: ["見たか、戦線が一気に動いたぞ！"],
      pass: ["……補給を待つ。", "これは退却ではない。再編だ。"],
      block: ["ここは一歩も譲らぬ。"],
      low: ["勝利は目前だ！", "あと一押しだ。"],
      out: ["……ここが余のワーテルローか。", "包囲された……無念。"],
      win: ["勝利！ 余の辞書に「足止め」の文字はない。", "見たか、電撃戦とはこういうものだ。"],
      lose: ["次の戦役で取り返す。", "戦は一度では終わらぬ。"],
      youWin: ["見事だ。だが次は余が勝つ。", "なかなかの将器だな。"],
      youOut: ["戦場から去るがよい。", "退くのも勇気だ。……もう遅いがな。"],
      rival: ["また会ったな、好敵手よ。", "今日こそ決着をつけよう。"],
    },
    scheme: {
      start: ["さて、誰から崩れてもらおうか。", "目的のためなら、手段は選ばぬ。", "人は見たいものしか見ない。"],
      play: ["計算どおり。", "ここは譲ってやろう……今はな。", "ふむ、悪くない。"],
      run: ["私の道だけが開く。結構なことだ。"],
      chain: ["他人のつまずきは、私の好機だ。"],
      pass: ["ふむ、読み違えたか。", "……今は動かぬが吉。"],
      block: ["その札、まだ出させはしない。", "待つのも策のうちだよ。", "君の次の一手、見えているよ。"],
      low: ["さあ、仕上げといこう。"],
      out: ["運命の女神に見放されたか。", "策士、策に溺れる……か。"],
      win: ["すべては計画どおりだ。", "恐れられる方が、愛されるより安全なのさ。"],
      lose: ["今回は玉座を譲ろう。次はない。", "……覚えておくよ。"],
      youWin: ["なかなかの策士だね。覚えておこう。", "君を甘く見ていたようだ。"],
      youOut: ["詰んだね。気の毒に。", "パスは計画的に使うものだよ。"],
      rival: ["おや、また君か。楽しませてくれよ。", "君の癖は、もう読んである。"],
    },
    patient: {
      start: ["急がず、焦らず、参ろうか。", "勝ちは、待った者のところへ来る。", "よろしゅう頼む。"],
      play: ["ここは一枚。", "うむ、頃合いじゃ。", "ほれ、これでどうじゃ。"],
      run: ["時は来た。一気に参る。", "溜めた札、ここで出し切るぞ。"],
      chain: ["棚からぼた餅じゃな。"],
      pass: ["重荷を背負うて、遠き道を……", "まだ、そのときではない。"],
      block: ["待つも戦のうちよ。", "鳴くまで待とうぞ。"],
      low: ["天下は、もう目の前よ。"],
      out: ["……これも天命か。", "堪忍が足りなんだのう。"],
      win: ["待った甲斐があったわい。", "最後に笑う者が勝つのじゃ。"],
      lose: ["負けを知ることも、また肝要じゃ。", "次は、もう少し待ってみるかの。"],
      youWin: ["若いのに見事な辛抱じゃ。", "ほう、やりおるわ。"],
      youOut: ["焦りは禁物じゃぞ。", "急いては事を仕損じる、とな。"],
      rival: ["また手合わせ願おうか。", "おぬしとの勝負は、気が抜けぬ。"],
    },
  };

  /* v0.3：勝敗の場面ごとのセリフ（勝ち名乗り・負け惜しみ）。{n}＝連敗・連勝の数、{k}＝あなたの残り枚数
   *   winStreak   あなたが連敗中（2連敗以上）     winRival  宿敵としてまた勝った
   *   winClose    あなたがあと一歩（残り2枚以下）まで迫っていた
   *   winComeback CPU が一時はいちばん不利だった（逆転勝ち）
   *   winCrush    あなたの手札が6枚以上残った     winOut    あなたが脱落していた
   *   youWinRival 宿敵があなたに倒された           youWinStreak あなたが連勝中
   *   youWinComeback あなたが逆転で勝った          youWinBreak  あなたの連敗が止まった
   */
  const FINALE = {
    rush: {
      winStreak: ["これで{n}連敗か。余の連勝の良い引き立て役だ。", "{n}連敗してまだ降伏せぬか。根性だけは認めよう。", "{n}戦続けて余の勝ち。歴史書にそう書いておけ。"],
      winRival: ["宿敵と呼ぶには、少々歯ごたえが足りぬな。", "今日も余の凱旋門をくぐってもらうぞ。", "何度挑んでも同じこと。余が勝つのが歴史だ。"],
      winClose: ["あと一歩だったな。戦場では、その一歩がすべてだ。", "勝ちを目前に足が止まった。そこが凡将との差だ。", "惜しい？ 惜しいだけでは領土は増えぬぞ。"],
      winComeback: ["劣勢？ 敵を油断させるための演出だよ。", "追い詰めたつもりか。余は包囲されてからが強い。", "逆転こそ戦の華。マレンゴを思い出すわ。"],
      winCrush: ["手札が{k}枚も残っておるぞ。行軍が遅すぎる。", "{k}枚も抱えたまま終戦とは、補給過多だな。"],
      winOut: ["戦場を去った者に、勝利を語る資格はない。", "脱落した者の札も、余の進軍路に使わせてもらった。"],
      youWinRival: ["余が負けた……？ これは何かの間違いだ！", "ぐぬ……今日のところはワーテルローとしておく。", "見事だ。だが余は必ずエルバから戻るぞ。"],
      youWinStreak: ["{n}連勝だと？ 余の戦術を盗んだな。", "調子に乗るなよ。連勝は余が止める。"],
      youWinComeback: ["あの劣勢から……どこで戦線が崩れたのだ。"],
      youWinBreak: ["ふん、たまには勝たせてやらねば張り合いがない。"],
    },
    scheme: {
      winStreak: ["{n}連敗だね。学ばない人は扱いやすくて助かるよ。", "{n}回続けて同じ罠に。もはや才能だね。", "{n}連敗か。次も期待しているよ。私の勝ちをね。"],
      winRival: ["宿敵？ 私には良いお得意様だよ。", "君の癖は全部書き留めた。続編が書けそうだ。", "また私か、と思ったろう？ そう、また私だ。"],
      winClose: ["勝てると思わせてから奪う。一番効く負かし方さ。", "希望を持たせてから奪う。いい顔をしているね。", "惜しかったね。……本当に、そう思っているよ。ふふ。"],
      winComeback: ["劣勢に見せたのは、君を油断させるためさ。", "優位に立つと、人は守りを忘れる。君もね。"],
      winCrush: ["{k}枚も残して終わりかい？ 札集めが趣味かな。", "その{k}枚、記念に取っておくといい。"],
      winOut: ["退場した君の分まで勝っておいた。礼はいらない。", "君の札は、私が有効に使わせてもらったよ。"],
      youWinRival: ["……私が読み違えた？ 認めたくないものだね。", "見事だ。初めて君を、敵として尊重しよう。", "覚えておくよ。……ずっとね。"],
      youWinStreak: ["{n}連勝か。そろそろ君を研究するとしよう。", "勝っているときほど、人は足元を見ないものだ。"],
      youWinComeback: ["あそこから巻き返すとは。評価を改めねばね。"],
      youWinBreak: ["ようやく一勝か。おめでとう、と言っておこう。"],
    },
    patient: {
      winStreak: ["これで{n}連敗か。重荷を負うて遠き道を、じゃな。", "{n}度負けてまだ挑むか。辛抱は見どころがある。", "{n}連敗とな。焦りが顔に出ておるぞ。"],
      winRival: ["また会うたな。そして、また勝たせてもろうた。", "おぬしの手は読めておる。年寄りをなめるでない。", "宿敵と思うてくれるか。光栄じゃが、まだ早い。"],
      winClose: ["あと一歩、そこで急いたのが命取りよ。", "勝ちが見えたときこそ危うい。覚えておきなされ。", "惜しかったのう。じゃが惜しいでは天下は取れぬ。"],
      winComeback: ["負けておるように見えたか？ 待っておっただけよ。", "最後に笑う者が勝つ。何度も言うておろう。"],
      winCrush: ["{k}枚も抱えたままか。重荷が過ぎたのう。", "{k}枚とな。急がば回れ、とは言うたがのう。"],
      winOut: ["おぬしの札、ありがたく使わせてもろうた。", "脱落した者の札で天下を取る。これも戦の習いよ。"],
      youWinRival: ["む……三方ヶ原以来の悔しさよ。", "負けは負けじゃ。この借りは必ず返すぞ。", "わしを待たせて、出し抜いたか……。"],
      youWinStreak: ["{n}連勝か。勝って兜の緒を締めよ、じゃぞ。", "勢いはいつまでも続かぬ。わしは待つぞ。"],
      youWinComeback: ["あの劣勢から返すとは。辛抱が身についたのう。"],
      youWinBreak: ["ようやく勝ったか。待った甲斐があったのう。"],
    },
  };
  // 勝ち名乗りの一般形を増やす（v0.3）
  const MORE_WIN = {
    rush: ["これぞアウステルリッツの太陽だ！", "遅い、遅すぎる。戦場は待ってくれぬぞ。", "余の前進を、パスで止められると思ったか？"],
    scheme: ["君がパスを使うたび、私の計算は楽になったよ。", "君は、始まる前に負けていたのさ。", "悪く思わないでくれ。これも政治だ。"],
    patient: ["鳴かぬなら鳴くまで待つ。ほれ、このとおり。", "焦ったのう。わしは待っておっただけじゃ。", "勝ちは、熟した柿のように落ちてくるもんじゃ。"],
  };
  const MORE_YOUWIN = {
    rush: ["……今日は霧が深かっただけだ。", "撤退ではない。次の戦役への転進だ。"],
    scheme: ["……運命の女神は気まぐれだね。", "今回だけは、君に花を持たせてあげよう。"],
    patient: ["……うむ、今日はおぬしの日じゃった。", "年寄りに勝って嬉しいか。……嬉しいじゃろうな。"],
  };
  Object.keys(FINALE).forEach((id) => {
    LINES[id].win = LINES[id].win.concat(MORE_WIN[id]);
    LINES[id].youWin = LINES[id].youWin.concat(MORE_YOUWIN[id]);
    Object.assign(LINES[id], FINALE[id]);
  });

  // 場面ごとの「しゃべる確率」（毎回しゃべるとうるさいので）
  const CHANCE = { start: 0.5, play: 0.15, run: 0.5, chain: 1, pass: 0.6, block: 0.8, low: 0.7, out: 1, win: 1, lose: 1, youWin: 1, youOut: 0.8, rival: 1 };

  const fill = (s, vars) => s.replace(/\{(\w)\}/g, (m, k) => (vars && vars[k] !== undefined ? vars[k] : m));
  function line(id, event, rng, always, vars) {
    const set = LINES[id] && LINES[id][event];
    if (!set || !set.length) return null;
    const r = rng || Math.random;
    if (!always && r() >= (CHANCE[event] === undefined ? 0.5 : CHANCE[event])) return null;
    return fill(set[Math.floor(r() * set.length)], vars);
  }

  /* 勝敗の場面に合う勝ち名乗り・負け惜しみを選ぶ。
   * c = { cpuWon, rival, loseStreak, winStreak, close, comeback, crush, out, k }
   * 当てはまる場面を強い順に並べ、たいていはいちばん強い場面、ときどき次の場面か一般形（くり返しを減らす）。
   * 返り値 { text, kind, tag }（tag は演出の見出しに添える短い言葉） */
  function finale(id, c, rng) {
    const r = rng || Math.random, cand = [];
    if (c.cpuWon) {
      if (c.rival) cand.push(["winRival", "宿敵"]);
      if (c.loseStreak >= 3) cand.push(["winStreak", c.loseStreak + "連敗"]);
      if (c.close) cand.push(["winClose", "あと一歩"]);
      if (c.comeback) cand.push(["winComeback", "逆転勝ち"]);
      if (c.out) cand.push(["winOut", "あなたは脱落"]);
      if (c.crush) cand.push(["winCrush", "圧勝"]);
      if (c.loseStreak === 2) cand.push(["winStreak", "2連敗"]);
      cand.push(["win", ""]);
    } else {
      if (c.rival) cand.push(["youWinRival", "宿敵撃破"]);
      if (c.loseStreakBefore >= 2) cand.push(["youWinBreak", "連敗ストップ"]);
      if (c.winStreak >= 2) cand.push(["youWinStreak", c.winStreak + "連勝"]);
      if (c.comeback) cand.push(["youWinComeback", "逆転勝ち"]);
      cand.push(["youWin", ""]);
    }
    // 宿敵撃破はいつも専用。それ以外は 70% でいちばん強い場面
    let pick = cand[0];
    if (!(c.rival && !c.cpuWon) && cand.length > 1 && r() >= 0.7) pick = cand[1 + Math.floor(r() * (cand.length - 1))];
    const n = c.cpuWon ? c.loseStreak : c.winStreak;
    const text = line(id, pick[0], r, true, { n, k: c.k });
    return { text, kind: pick[0], tag: cand[0][1] };
  }
  function portrait(id) { return PORTRAITS[id] || ""; }

  root.HSV.Characters = { PORTRAITS, LINES, CHANCE, line, finale, portrait };
})(typeof window !== "undefined" ? window : globalThis);
