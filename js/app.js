/* History Sevens ― app.js
 * 進行役：対戦の開始・手番の進行・CPU の待ち時間・入力・設定・記録・小窓・演出（音・セリフ・連鎖の説明）。
 * 規則は Engine、カード構成は CardSets、CPU の判断は AI（公開情報だけを渡す）、
 * 音は Sound、肖像とセリフは Characters、描画は View に任せる。
 */
(function (root) {
  "use strict";
  const H = root.HSV;
  const E = H.Engine, AI = H.AI, V = H.View, CS = H.CardSets, SND = H.Sound, CH = H.Characters;
  const $ = V.$, esc = V.esc, yr = V.yr;

  const VERSION = "v1.1";
  const SETTINGS_KEY = "hsv_settings_v1";
  const STATS_KEY = "hsv_stats_v2";
  const SPEED = { slow: 1300, normal: 750, fast: 320 };
  const FAST_FORWARD = 110;
  const CHAIN_LEAD = 150;          // 連鎖の最初の札が並ぶまで（ミリ秒）
  // 中立札が1枚ずつ並ぶ間隔：枚数が多いほど速く（長い連鎖でも待たせすぎない）
  const chainStep = (n) => (n <= 3 ? 380 : n <= 6 ? 300 : 220);
  // 勝敗の演出の長さ（ミリ秒）。タップで飛ばせる。「短め」はどれも FINALE_SHORT
  const FINALE_MS = { lose: 2600, loseHard: 3100, win: 2600, rival: 3200 };
  const FINALE_SHORT = 1100;
  const VOLUMES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  const SPEECH_MS = 2600;
  const HUMAN = 0;
  const PASS_CHOICES = [1, 2, 3, 4, 5];

  // ---------- 保存 ----------
  function load(key) {
    try { return JSON.parse(localStorage.getItem(key) || "null"); } catch (e) { return null; }
  }
  function save(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* 保存できない環境でも遊べる */ }
  }
  function cleanSettings(s) {
    s = s && typeof s === "object" ? s : {};
    return {
      passes: PASS_CHOICES.indexOf(s.passes) >= 0 ? s.passes : 3,
      hint: s.hint !== false,
      speed: SPEED[s.speed] ? s.speed : "normal",
      cards: CS.MODES[s.cards] ? s.cards : "random",
      sound: s.sound !== false,
      volume: VOLUMES.indexOf(s.volume) >= 0 ? s.volume : 70,
      bgm: s.bgm !== false,                                              // v1.1：BGM（効果音とは別に入り切り・音量）
      bgmVolume: VOLUMES.indexOf(s.bgmVolume) >= 0 ? s.bgmVolume : 40,
      fx: s.fx === "short" ? "short" : "full",
      guided: s.guided === true,      // 「はじめての方へ」の図解を見たか
    };
  }
  function cleanStats(s) {
    s = s && typeof s === "object" ? s : {};
    const n = (v) => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    const rv = s.rivals && typeof s.rivals === "object" ? s.rivals : {};
    const rivals = {};
    AI.LINEUP.forEach((id) => {
      const r = rv[id] && typeof rv[id] === "object" ? rv[id] : {};
      rivals[id] = { games: n(r.games), ahead: n(r.ahead), behind: n(r.behind), wins: n(r.wins) };
    });
    return { games: n(s.games), wins: n(s.wins), outs: n(s.outs), winStreak: n(s.winStreak), loseStreak: n(s.loseStreak), bestStreak: n(s.bestStreak), rivals };
  }

  // ---------- 状態 ----------
  const params = new URLSearchParams(location.search);
  const S = {
    data: root.HSV_DATA,
    settings: cleanSettings(load(SETTINGS_KEY)),
    stats: cleanStats(load(STATS_KEY)),
    g: null, rng: null, talk: null, gen: 0, timer: 0, extraDelay: 0,
    fast: false, recorded: false, resultShown: false, finale: null, finaleWait: 0, track: null, chainTimers: [],
    logLines: [], tlTab: "region", speechTimers: {},
    instant: params.get("instant") === "1", // テスト用：待ち時間なし
    ui: { human: HUMAN, sel: null, info: null, hint: true, bubbles: {}, flash: null, last: null, speech: {}, chain: null, trigger: null, rival: null },
  };
  SND.setMuted(!S.settings.sound);
  SND.setVolume(S.settings.volume / 100);
  SND.setBgmMuted(!S.settings.bgm);
  SND.setBgmVolume(S.settings.bgmVolume / 100);

  /* 自由対戦：あなた＋3性格の CPU（席は配りごとに無作為） */
  function playersFor(seed) {
    const order = E.shuffle(AI.LINEUP.slice(), E.mulberry32((seed ^ 0x2c1b3c6d) >>> 0));
    return [{ name: "あなた", kind: "human", mark: "あ" }].concat(order.map((id) => {
      const st = AI.STRATEGIES[id];
      return { name: st.name, kind: "cpu", ai: id, mark: st.mark };
    }));
  }

  const deckOf = () => S.g.deck;
  const nameOf = (p) => V.nameOf(S.g, p, HUMAN);
  const cardText = (id) => { const d = deckOf(), c = d.byId[id]; return d.suits[c.s].mark + c.rank + " " + yr(c.year) + " " + c.label; };
  function addLog(html) { S.logLines.push(html); if (S.logLines.length > 40) S.logLines.shift(); }
  function myTurn() { return S.g && !S.g.over && S.g.turn === HUMAN && S.g.players[HUMAN].status === "play"; }
  function cpuOf(aiId) { return S.g.players.find((p) => p.ai === aiId); }

  /* 宿敵：あなたより上位になった回数が下位を3回以上上回る相手（いちばん多い1人） */
  function rivalId() {
    let best = null, bestDiff = 2;
    AI.LINEUP.forEach((id) => {
      const r = S.stats.rivals[id], diff = r.ahead - r.behind;
      if (r.games >= 3 && diff > bestDiff) { best = id; bestDiff = diff; }
    });
    return best;
  }

  // ---------- セリフ ----------
  function say(p, event, always) {
    const pl = S.g.players[p];
    if (!pl || pl.kind !== "cpu") return false;
    const text = CH.line(pl.ai, event, S.talk, always);
    if (!text) return false;
    S.ui.speech[p] = { text, event };
    clearTimeout(S.speechTimers[p]);
    const my = S.gen;
    S.speechTimers[p] = setTimeout(() => {
      if (my !== S.gen) return;
      delete S.ui.speech[p];
      if (S.g) V.seats(S.g, S.ui);
    }, S.instant ? 50 : SPEECH_MS);
    addLog(`<span class="say">${esc(pl.name)}「${esc(text)}」</span>`);
    return true;
  }
  function sayOne(players, event, always) {
    const list = players.slice();
    E.shuffle(list, S.talk);
    for (const p of list) if (say(p, event, always)) return p;
    return null;
  }

  // ---------- 対戦の開始 ----------
  function start(seed, passes, mode) {
    hideCover();
    S.gen++;
    clearTimeout(S.timer);
    clearTimeout(S.finaleTimer);
    Object.values(S.speechTimers).forEach(clearTimeout);
    seed = (seed >>> 0) || E.randomSeed();
    mode = mode || S.settings.cards;
    const deck = E.makeDeck(CS.build(S.data, mode, seed));
    S.g = E.newGame(deck, { seed, players: playersFor(seed), rules: { passes: passes || S.settings.passes } });
    S.rng = E.mulberry32((S.g.seed ^ 0x5bd1e995) >>> 0);
    S.talk = E.mulberry32((S.g.seed ^ 0x1234567) >>> 0);
    S.fast = false; S.recorded = false; S.resultShown = false; S.extraDelay = 0;
    S.finale = null; S.finaleWait = 0;
    S.track = { minHuman: S.g.hands[HUMAN].length, behind: {} };
    S.logLines = [];
    Object.assign(S.ui, { sel: null, info: null, bubbles: {}, flash: {}, last: null, speech: {}, chain: null, trigger: null, rival: rivalId() });
    deck.suits.forEach((s, si) => { S.ui.flash[deck.grid[si][deck.startRank]] = 1; });
    clearChainTimers();
    V.chainBanner(null);
    V.finale(null);
    addLog(`各地域の起点（7番）を場に置き、残り48枚を12枚ずつ配りました（${esc(CS.MODES[mode].name)}）。`);
    addLog(`先手は <b>${esc(nameOf(S.g.starter))}</b>（くじ引き）。`);
    SND.play("deal");
    SND.bgm("battle");
    // 開始のひとこと：宿敵がいればその人、いなければだれか1人
    const rv = S.ui.rival && cpuOf(S.ui.rival);
    if (rv) say(rv.i, "rival", true);
    else sayOne(S.g.players.filter((p) => p.kind === "cpu").map((p) => p.i), "start");
    if (S.g.starter === HUMAN) V.toast("あなたが先手です");
    render();
    S.ui.flash = null;
    schedule();
  }

  // ---------- 手番の進行 ----------
  function delay() {
    if (S.instant) return 0;
    const extra = S.extraDelay; S.extraDelay = 0;
    if (S.fast) return FAST_FORWARD + Math.min(extra, 600);
    const d = SPEED[S.settings.speed];
    return (S.g.players[HUMAN].status === "play" ? d : Math.min(d, 450)) + extra;
  }
  function schedule() {
    clearTimeout(S.timer);
    const g = S.g;
    if (!g || coverOpen()) return;      // タイトル画面の間は進めない
    if (g.over) { onOver(); return; }
    if (V.modalOpen()) return;          // 小窓を閉じたら再開
    if (g.players[g.turn].kind === "human") { render(); return; }
    const my = S.gen;
    S.timer = setTimeout(() => {
      if (my !== S.gen || V.modalOpen() || S.g.over) return;
      const p = S.g.turn;
      const view = E.publicView(S.g, p);          // CPU には公開情報だけを渡す
      const hadLegal = AI.legal(view).length > 0;
      const a = AI.choose(view, S.g.players[p].ai, S.rng);
      const ev = a.type === "play" ? AI.evaluate(view, a.card) : null;
      apply(a, { hadLegal, eval: ev });
    }, delay());
  }

  function apply(action, info) {
    let ev;
    try { ev = E.act(S.g, action); }
    catch (e) { V.toast(e.message); render(); return null; }
    describe(ev, info || {});
    render();
    S.ui.flash = null;
    schedule();
    return ev;
  }

  /* 起きたことを、記録・音・セリフ・強調表示にする */
  function describe(ev, info) {
    const g = S.g, d = deckOf(), p = ev.p, nm = esc(nameOf(p)), cpu = p !== HUMAN;
    S.ui.flash = {};
    S.ui.chain = null;
    S.ui.trigger = null;
    if (ev.type === "play") {
      S.ui.flash[ev.card] = 1;
      S.ui.last = ev.card;
      addLog(`<b>${nm}</b>：${esc(cardText(ev.card))}`);
      SND.play("place", { cpu });
      if (cpu) {
        S.ui.bubbles[p] = { text: cardText(ev.card), cls: "b-play" };
        if (!ev.over) {
          if (g.hands[p].length <= 2) say(p, "low");
          else if (info.eval && info.eval.unlockMine > 0) say(p, "run");
          else say(p, "play");
        }
      }
    } else if (ev.type === "pass") {
      addLog(`<b>${nm}</b>：パス（残り${ev.left}）`);
      SND.play("pass");
      if (cpu) {
        S.ui.bubbles[p] = { text: "パス（残り" + ev.left + "）", cls: "b-pass" };
        say(p, info.hadLegal ? "block" : "pass");
      }
    } else if (ev.type === "out") {
      addLog(`<b>${nm}</b> は出せる札もパスもなく脱落。手札${ev.cards.length}枚は公開の中立札になりました。`);
      SND.play("out");
      if (cpu) {
        S.ui.bubbles[p] = { text: "脱落", cls: "b-out" }; say(p, "out", true);
        // はじめの数局だけ：中立札のしくみを一言で
        if (S.stats.games < 3 && !S.tipNeutral) { S.tipNeutral = true; V.toast(`${g.players[p].name}の手札${ev.cards.length}枚は公開の「中立札」に。つながると自動で場に並びます`, 4200); }
      }
      else {
        V.toast("脱落… 手札は中立札になりました", 2600);
        sayOne(g.players.filter((q) => q.kind === "cpu" && q.status === "play").map((q) => q.i), "youOut");
      }
    }
    S.finaleWait = 0;
    if (ev.auto && ev.auto.length) S.finaleWait = showChain(ev);
    track();
    if (ev.over) {
      const w = g.winner;
      addLog(`<b>${esc(nameOf(w))}</b> の勝ち！（${g.endReason === "empty" ? "手札を出し切った" : "ほかの全員が脱落"}）`);
      if (w !== HUMAN) S.ui.bubbles[w] = { text: "勝ち！", cls: "b-done" };
      // 勝ち名乗り・音・演出は onOver（連鎖を見届けてから）
    } else if (p === HUMAN && g.players[HUMAN].status === "out") {
      addLog("勝者が決まるまで CPU が続けます。");
    }
  }

  /* 勝敗のセリフ用に、対戦の流れを覚えておく：
   *   minHuman あなたの手札がいちばん少なくなったとき（あと一歩だったか）
   *   behind[p] 序盤を過ぎて、残っている人の中でいちばん手札が多く、先頭と3枚以上離れたことがある（逆転の判定） */
  function track() {
    const g = S.g, t = S.track;
    if (!t) return;
    if (g.players[HUMAN].status === "play") t.minHuman = Math.min(t.minHuman, g.hands[HUMAN].length);
    if (g.moveNo < 8) return;
    const live = g.players.filter((q) => q.status === "play").map((q) => q.i);
    if (live.length < 2) return;
    const n = live.map((q) => g.hands[q].length), hi = Math.max.apply(null, n), lo = Math.min.apply(null, n);
    if (hi - lo >= 3) live.forEach((q, k) => { if (n[k] === hi) t.behind[q] = true; });
  }

  /* 中立札の連鎖：きっかけの札 → 並んだ札を順に光らせ、音と短い説明を出す */
  function clearChainTimers() { S.chainTimers.forEach(clearTimeout); S.chainTimers = []; }
  /* 連鎖の段階の見出し（音の段階と同じ） */
  const CHAIN_WORD = ["", "連鎖！", "連鎖！", "大連鎖！", "超連鎖！！"];
  function showChain(ev) {
    const g = S.g, d = deckOf(), auto = ev.auto, n = auto.length;
    const tier = SND.chainTier(n), step = chainStep(n);
    S.ui.chain = {};
    S.ui.chainFresh = true;
    S.ui.chainStep = S.instant ? 0 : step;
    S.ui.chainLead = S.instant ? 0 : CHAIN_LEAD;
    S.ui.chainTier = tier;
    auto.forEach((id, k) => { S.ui.chain[id] = k; });
    const owners = Array.from(new Set(auto.map((id) => g.placed[id].by))).map((q) => esc(nameOf(q)));
    // 地域ごとに「何番が置かれた → 何番が並んだ」
    const bySuit = {};
    auto.forEach((id) => { const c = d.byId[id]; (bySuit[c.s] = bySuit[c.s] || []).push(c.rank); });
    const parts = Object.keys(bySuit).map((s) => `${esc(d.suits[s].mark)} ${bySuit[s].join("→")}番`);
    let why;
    if (ev.type === "play") {
      S.ui.trigger = ev.card;
      const c = d.byId[ev.card];
      why = `<b>${esc(nameOf(ev.p))}</b>が ${esc(d.suits[c.s].mark)}${c.rank}番を出したので、となりの中立札が置けるようになりました。`;
    } else {
      why = `<b>${esc(nameOf(ev.p))}</b>の脱落で中立札になった札のうち、すぐ置ける札がありました。`;
    }
    // 見出しの枚数は、札が並ぶのに合わせて 1, 2, 3… と数え上がる（音・光と同じ時刻）
    const startN = S.instant ? n : 0;
    const html = `<span class="cb-tag t${tier}">${CHAIN_WORD[tier]}<b class="cb-count" aria-hidden="true">${startN}</b><small>枚</small></span>${why}<br><span class="cb-list">中立札（${owners.join("・")}の札）${n}枚が自動で並んだ：${parts.join("　")}</span>`;
    const total = S.ui.chainLead + n * S.ui.chainStep;
    V.chainBanner(html, S.instant ? 200 : 2400 + total, tier);
    addLog(`<span class="chainlog">連鎖${n >= 4 ? "（" + CHAIN_WORD[tier].replace(/！/g, "") + "）" : ""}：中立札 ${n}枚（${esc(auto.map(cardText).join("、"))}）が自動で並びました。</span>`);
    clearChainTimers();
    SND.play("chain", { tier });
    auto.forEach((id, k) => {
      const at = S.ui.chainLead + k * S.ui.chainStep;
      SND.play("neutral", { delay: at / 1000, step: k, tier });
      if (!S.instant) S.chainTimers.push(setTimeout(() => V.chainCount(k + 1), at));
    });
    if (tier >= 2) SND.play("chainEnd", { delay: (total + 120) / 1000, tier });
    if (ev.type === "play" && ev.p !== HUMAN && !ev.over) say(ev.p, "chain");
    const wait = S.instant ? 0 : total + (tier >= 3 ? 650 : 350);
    S.extraDelay = wait;   // 連鎖を見届けてから次の手番へ
    return wait;
  }

  function onOver() {
    const g = S.g;
    $("btnFast").hidden = true;
    if (!S.recorded) {
      S.recorded = true;
      const me = g.players[HUMAN];
      S.stats.games++;
      S.prevLoseStreak = S.stats.loseStreak;
      if (g.winner === HUMAN) {
        S.stats.wins++; S.stats.winStreak++; S.stats.loseStreak = 0;
        S.stats.bestStreak = Math.max(S.stats.bestStreak, S.stats.winStreak);
      } else { S.stats.loseStreak++; S.stats.winStreak = 0; }
      if (me.status === "out") S.stats.outs++;
      g.players.filter((p) => p.kind === "cpu").forEach((p) => {
        const r = S.stats.rivals[p.ai];
        if (!r) return;
        r.games++;
        if (p.place < me.place) r.ahead++; else r.behind++;
        if (g.winner === p.i) r.wins++;
      });
      save(STATS_KEY, S.stats);
      S.finale = makeFinale();
      const f = S.finale;
      S.ui.speech[f.p] = { text: f.text, event: f.kind };
      addLog(`<span class="say">${esc(g.players[f.p].name)}「${esc(f.text)}」</span>`);
    }
    render();
    if (S.resultShown) return;
    S.resultShown = true;
    const my = S.gen, f = S.finale;
    // 連鎖で終わったときは、並び終わるのを待ってから演出
    const wait = S.instant ? 0 : S.fast ? Math.min(S.finaleWait, 600) : S.finaleWait;
    S.finaleWait = 0;
    const short = S.fast || S.settings.fx === "short";
    const dur = S.instant ? 0 : short ? FINALE_SHORT : FINALE_MS[f.size];
    const begin = () => {
      if (my !== S.gen) return;
      finaleSounds(f, short);
      if (!S.instant) V.finale(finaleHtml(f, short), f.cls + (short ? " short" : ""));
      S.finaleTimer = setTimeout(endFinale, dur);
    };
    if (wait) setTimeout(begin, wait); else begin();
  }
  /* 演出を終えて結果へ（タップで早めることもできる） */
  function endFinale() {
    clearTimeout(S.finaleTimer);
    V.finale(null);
    if (S.g && S.g.over && S.finale) SND.bgm(S.finale.won ? "victory" : "defeat");
    if (S.g && S.g.over && !V.modalOpen()) showResults();
  }

  /* 勝敗の状況をまとめ、だれが何を言うかを決める */
  function makeFinale() {
    const g = S.g, w = g.winner, me = g.players[HUMAN], st = S.stats, t = S.track || { minHuman: 12, behind: {} };
    const cpus = g.players.filter((q) => q.kind === "cpu");
    if (w !== HUMAN) {
      const wp = g.players[w];
      const c = {
        cpuWon: true, rival: S.ui.rival === wp.ai, loseStreak: st.loseStreak,
        close: t.minHuman <= 2,
        comeback: !!t.behind[w], out: me.status === "out",
        crush: me.status === "play" && g.hands[HUMAN].length >= 6, k: g.hands[HUMAN].length,
      };
      const r = CH.finale(wp.ai, c, S.talk);
      const hard = c.rival || c.loseStreak >= 3 || c.close;   // 特に悔しい場面：からかいの節も鳴らす
      return Object.assign(r, { p: w, ai: wp.ai, won: false, hard, cls: "fin-lose" + (hard ? " hard" : ""), size: hard ? "loseHard" : "lose", ctx: c });
    }
    // あなたの勝ち：宿敵がいればその人が、いなければいちばん惜しかった CPU が悔しがる
    const rv = S.ui.rival && cpuOf(S.ui.rival);
    const loser = rv || cpus.slice().sort((a, b) => g.hands[a.i].length - g.hands[b.i].length || a.i - b.i)[0];
    const c = { cpuWon: false, rival: !!rv, winStreak: st.winStreak, loseStreakBefore: S.prevLoseStreak || 0, comeback: !!t.behind[HUMAN] };
    const r = CH.finale(loser.ai, c, S.talk);
    return Object.assign(r, { p: loser.i, ai: loser.ai, won: true, hard: false, cls: rv ? "fin-win fin-rival" : "fin-win", size: rv ? "rival" : "win", ctx: c });
  }
  function finaleSounds(f, short) {
    SND.bgm(null);                                  // 勝敗の演出のあいだは BGM を止める（結果の画面で流し直す）
    if (f.won) { SND.play(f.size === "rival" ? "rivalWin" : "win"); return; }
    if (short) { SND.play("jingle", { who: f.ai }); SND.play("lose", { delay: 0.6 }); return; }
    SND.play("jingle", { who: f.ai });
    if (f.hard) { SND.play("taunt", { delay: 1.0, who: f.ai }); SND.play("lose", { delay: 1.95 }); }
    else SND.play("lose", { delay: 1.05 });
  }
  function finaleHtml(f, short) {
    const g = S.g, pl = g.players[f.p], st = AI.STRATEGIES[f.ai];
    let title, sub;
    if (f.won) {
      title = f.size === "rival" ? "宿敵撃破！" : "あなたの勝ち！";
      sub = f.size === "rival" ? `${esc(pl.name)}をついに下した` : g.endReason === "empty" ? "手札を出し切った" : "最後まで生き残った";
    } else {
      title = `${esc(pl.name)}の勝ち`;
      sub = esc(st.style) + "・" + (g.endReason === "empty" ? "手札を出し切った" : "ほかの全員が脱落");
    }
    const conf = f.won && !short ? `<div class="fin-confetti" aria-hidden="true">${confetti(f.size === "rival" ? 46 : 28)}</div>` : "";
    return `${f.won ? `<div class="fin-rays" aria-hidden="true"></div>` : ""}${conf}
      <div class="fin-card">
        ${f.tag ? `<div class="fin-tag">${esc(f.tag)}</div>` : ""}
        <div class="fin-title">${title}</div>
        <div class="fin-sub">${sub}</div>
        <div class="fin-who"><span class="fin-face ${f.won ? "mood-lose" : "mood-win"}" style="--pc:${st.color}">${CH.portrait(f.ai)}</span>
          <div class="fin-line"><b>${esc(pl.name)}</b>「${esc(f.text)}」</div></div>
        <div class="fin-skip">タップで結果へ</div>
      </div>`;
  }
  function confetti(n) {
    const cols = ["#f4d06f", "#ffffff", "#e0584a", "#4a8fe0", "#5fc28a", "#c9a24a"];
    const r = E.mulberry32(S.g.seed);
    let s = "";
    for (let i = 0; i < n; i++) {
      s += `<i style="--x:${Math.round(r() * 100)}%;--c:${cols[i % cols.length]};--dl:${Math.round(r() * 700)}ms;--dr:${Math.round(r() * 720 - 360)}deg;--sx:${Math.round(r() * 160 - 80)}px"></i>`;
    }
    return s;
  }

  // ---------- 描画 ----------
  function render() {
    const g = S.g;
    if (!g) return;
    S.ui.hint = S.settings.hint;
    const a = document.activeElement;
    const focusId = a && a.dataset ? a.dataset.id : null;
    const box = focusId && a.closest("#hand, #board, #boardEnds");
    V.seats(g, S.ui);
    V.board(g, S.ui);
    V.boardEnds(g, S.ui);
    S.ui.chainFresh = false;
    V.neutral(g, S.ui);
    V.hand(g, S.ui);
    V.meBar(g, S.ui);
    V.log(S.logLines);
    $("btnFast").hidden = !(!g.over && g.players[HUMAN].status !== "play" && !S.fast && !S.instant);
    soundButton();
    if (box) {
      const el = document.querySelector(`#${box.id} [data-id="${focusId}"]`);
      if (el) el.focus({ preventScroll: true });
    }
    if (S.ui.sel) {
      const el = document.querySelector(`#hand [data-id="${S.ui.sel}"]`);
      if (el && el.scrollIntoView && $("hand").scrollWidth > $("hand").clientWidth) el.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }
  function soundButton() {
    const b = $("btnSound"), on = S.settings.sound;
    b.textContent = on ? "🔊" : "🔇";
    b.setAttribute("aria-pressed", String(!on));
    b.setAttribute("aria-label", on ? "効果音を消す" : "効果音を出す");
    b.title = on ? "効果音：あり（押すと消音）" : "効果音：消音中（押すと鳴らす）";
  }
  function setSound(on) {
    S.settings.sound = !!on;
    SND.setMuted(!on);
    save(SETTINGS_KEY, S.settings);
    soundButton();
    if (on) { SND.unlock(); SND.play("select"); }
  }

  // ---------- あなたの操作 ----------
  function notPlayableText(id) {
    const c = deckOf().byId[id];
    return `${c.rank}番（${yr(c.year)}年）は、まだつながりません（場の端のとなりではありません）`;
  }
  function selectCard(id) {
    const g = S.g;
    if (!g || g.hands[HUMAN].indexOf(id) < 0) return;
    if (S.ui.sel === id && myTurn()) {
      if (E.isPlayable(g, id)) { humanPlay(id); return; }
      V.toast(notPlayableText(id));
    }
    S.ui.sel = id;
    S.ui.info = id;
    SND.play("select");
    render();
  }
  function humanPlay(id) {
    id = id || S.ui.sel;
    if (!id || !myTurn()) return null;
    if (!E.isPlayable(S.g, id)) { V.toast(notPlayableText(id)); return null; }
    S.ui.sel = null;
    S.ui.info = id;
    return apply({ type: "play", card: id, p: HUMAN });
  }
  function humanPass() {
    if (!myTurn()) return null;
    const o = E.options(S.g, HUMAN);
    if (!o.canPass && !o.willBeOut) { V.toast("パスを使い切っています。出せる札を出してください"); return null; }
    S.ui.sel = null;
    S.ui.info = null;
    return apply({ type: "pass", p: HUMAN });
  }
  function boardClick(id) {
    const g = S.g;
    if (!g) return;
    if (!g.placed[id] && g.hands[HUMAN].indexOf(id) >= 0) {
      if (S.ui.sel === id) { humanPlay(id); return; }
      selectCard(id);
      return;
    }
    S.ui.info = id;
    render();
  }

  // ---------- 小窓：結果 ----------
  function rivalRows() {
    return AI.LINEUP.map((id) => {
      const st = AI.STRATEGIES[id], r = S.stats.rivals[id];
      const mark = S.ui.rival === id || rivalId() === id ? `<span class="rival">宿敵</span>` : "";
      return `<li><span class="mini">${CH.portrait(id)}</span><b>${esc(st.name)}</b>${mark}
        <span class="rec">あなたより上位 ${r.ahead}回・下位 ${r.behind}回（${r.games}戦、うち勝利 ${r.wins}回）</span></li>`;
    }).join("");
  }
  function showResults() {
    const g = S.g, me = g.players[HUMAN], w = g.winner;
    const won = w === HUMAN;
    const ws = AI.STRATEGIES[g.players[w].ai];
    const rows = g.ranking.map((p) => {
      const pl = g.players[p], st = AI.STRATEGIES[pl.ai];
      return `<tr class="${p === HUMAN ? "you" : ""} ${p === w ? "winner" : ""}">
        <td>${esc(nameOf(p))}${st ? `<small>${esc(st.style)}</small>` : ""}</td>
        <td>${p === w ? "<b>勝ち</b>" : esc(V.statusText(pl))}</td>
        <td>${pl.status === "out" ? "―（中立札へ）" : g.hands[p].length + "枚"}</td><td>${pl.passesUsed}回</td></tr>`;
    }).join("");
    // 勝者（または、あなたが勝ったときは悔しがる CPU）のひとこと：演出と同じセリフ
    const f = S.finale || makeFinale();
    const qpl = g.players[f.p], quote = f.text;
    const st = S.stats;
    const reason = g.endReason === "empty" ? "手札を出し切りました" : "ほかの全員が脱落しました";
    const body = `<div class="result-head ${won ? "won" : "lost"}">
        ${f.tag ? `<div class="rtag">${esc(f.tag)}</div>` : ""}<div class="big">${won ? (f.size === "rival" ? "宿敵撃破！ あなたの勝ち" : "あなたの勝ち！") : "勝者：" + esc(nameOf(w))}</div>
        <div class="fl">${esc(nameOf(w))}${ws ? "（" + esc(ws.style) + "）" : ""}が${reason}。${!won && me.status === "out" ? "あなたは脱落しました。" : ""}</div></div>
      ${qpl && quote ? `<div class="quote"><span class="qface ${qpl.i === w ? "mood-win" : "mood-lose"}">${CH.portrait(qpl.ai)}</span><div class="qtext"><b>${esc(qpl.name)}</b>「${esc(quote)}」</div></div>` : ""}
      <table class="result"><thead><tr><th>名前</th><th>結果</th><th>手札の残り</th><th>パス使用</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="stats">これまでの成績：${st.games}戦 ${st.wins}勝（勝率 ${st.games ? Math.round(100 * st.wins / st.games) : 0}%）・脱落 ${st.outs}回・${st.winStreak ? st.winStreak + "連勝中" : st.loseStreak + "連敗中"}（最高 ${st.bestStreak}連勝）</p>
      <ul class="rivals">${rivalRows()}</ul>
      <p class="seed">配り番号 ${g.seed}（${esc(CS.MODES[g.deck.mode].name)}・パス ${g.rules.passes}回・${g.moveNo}手）</p>`;
    const foot = `<button type="button" class="btn" data-act="timeline">年表を見る</button>
      <button type="button" class="btn" data-act="rematch">同じ配りで再戦</button>
      <button type="button" class="btn primary" data-act="new" data-autofocus>新しく配る</button>`;
    V.openModal("対戦結果", body, foot);
  }

  // ---------- 小窓：年表 ----------
  function showTimeline() {
    const g = S.g;
    const foot = g.over
      ? `<button type="button" class="btn" data-act="results">結果に戻る</button><button type="button" class="btn primary" data-act="new">新しく配る</button>`
      : `<button type="button" class="btn primary" data-act="close">対戦に戻る</button>`;
    V.openModal("年表 ― 場に出た札", V.timelineHtml(g, S.tlTab, HUMAN), foot, { wide: true, onClose: schedule });
  }

  // ---------- 小窓：遊び方（図で見る／くわしいルール） ----------
  /* 図解の札：k = p 置かれた札 / s 起点 / o 出せる場所 / e まだ置けない / n 中立札 / y いま出した札 */
  const gc = (k, no, sub) => `<span class="gc ${k}"><b>${no}</b>${sub ? `<em>${sub}</em>` : ""}</span>`;
  const gpips = (left, total) => `<span class="gpips">${V.pips(left, total)}</span>`;
  const GUIDE = [
    {
      h: "7番から左右へ、となりをつなぐ",
      fig: () => `<div class="gfig"><div class="grow" style="--c:#b0413a">${gc("e", 3)}${gc("o", 4, "出せる")}${gc("p", 5)}${gc("p", 6)}${gc("s", 7, "起点")}${gc("p", 8)}${gc("o", 9, "出せる")}${gc("e", 10)}${gc("e", 11)}</div>
        <div class="gcap">日本の列。いま出せるのは <b>4番</b> と <b>9番</b> だけ</div></div>`,
      txt: `<p>4つの地域の歴史を、年代順につないでいく<b>七並べ</b>です。あなたと CPU 3人の4人で対戦します。</p>
        <p>カードは4地域×13枚。地域ごとに古い順に<b>1〜13番</b>が付いています。各地域の<b>7番ははじめから場</b>にあり、そこから左右へ伸ばしていきます。</p>
        <p>自分の番に出せるのは、<b>並んだ札の両端のとなりの番号</b>だけ。手札の<b>光っている札</b>が、いま出せる札です。</p>
        <p class="gsmall">年号は本当の年です。歴史を知らなくても、番号を見れば遊べます。</p>`,
    },
    {
      h: "パスは3回まで。使い切ると苦しくなる",
      fig: () => `<div class="gfig gsteps">
        <div class="gstep"><div class="gst-h">パス ${gpips(3, 3)}</div><div>出せる札があっても、<b>わざとパス</b>してよい</div></div>
        <div class="garrow" aria-hidden="true">›</div>
        <div class="gstep"><div class="gst-h">パス ${gpips(0, 3)}</div><div>使い切ったら、出せる札は<b>必ず出す</b></div></div>
        <div class="garrow" aria-hidden="true">›</div>
        <div class="gstep bad"><div class="gst-h">出せる札もない</div><div><b>脱落</b>（その対戦は終わり）</div></div></div>`,
      txt: `<p>出せる札があっても、パスして出さずにおけます。あなたが9番を止めている間、10番・11番を持つ相手は出せません。</p>
        <p>ただしパスは<b>1人3回まで</b>（設定で1〜5回）で、<b>回復しません</b>。出せる札がないときもパスを使います。</p>
        <p>パスが残っていないのに出せる札がないと<b>脱落</b>です。画面の「パス ●●●」が残りの回数です。</p>`,
    },
    {
      h: "脱落した人の札は「中立札」になり、自動で並ぶ",
      fig: () => `<div class="gfig">
        <div class="gline"><span class="gwho">家康が脱落</span><span class="garrow" aria-hidden="true">›</span>${gc("n", 9, "中立")}${gc("n", 10, "中立")}<span class="gnote">手札が公開される</span></div>
        <div class="grow" style="--c:#b0413a">${gc("p", 5)}${gc("p", 6)}${gc("s", 7, "起点")}${gc("y", 8, "あなた")}${gc("n c", 9, "①自動")}${gc("n c", 10, "②自動")}${gc("o", 11, "出せる")}</div>
        <div class="gcap">あなたが8番を出すと、中立札の9番・10番が<b>続けて自動で並ぶ</b>（連鎖）</div></div>`,
      txt: `<p>脱落した人の手札は、全員に見える<b>中立札</b>になります（場の下に一覧が出ます）。</p>
        <p>中立札は、だれかの札で<b>となりがつながった瞬間に、自動で場に並びます</b>。手番もパスも使いません。何枚も続けて並ぶのが<b>連鎖</b>です。</p>
        <p>連鎖で列が一気に伸びると、次に出せる番号が変わります。何が起きたかは、場の上に説明が出ます。</p>`,
    },
    {
      h: "勝ち負けと操作",
      fig: () => `<div class="gfig gfoes">${AI.LINEUP.map((id) => { const st = AI.STRATEGIES[id]; return `<div class="gfoe"><span class="mini">${CH.portrait(id)}</span><b>${esc(st.name)}</b><small>${esc(st.style)}</small></div>`; }).join("")}</div>`,
      txt: `<p><b>最初に手札をなくした人</b>の勝ち。ほかの全員が脱落したときは、<b>最後まで残った人</b>の勝ちです。勝者が決まったら、その場で対戦終了です。</p>
        <p><b>操作：</b>手札をたたいて選び「出す」。同じ札をもう一度たたいても出せます。場の札をたたくと、出来事の名前が見られます。</p>
        <p>相手は性格のちがう3人です。CPU はあなたの手札を見ません。人物の肖像とセリフはゲーム上の創作です。</p>`,
    },
  ];
  function guideHtml(k) {
    const pg = GUIDE[k];
    const dots = GUIDE.map((_, i) => `<i class="${i === k ? "on" : ""}"></i>`).join("");
    return `<div class="guide" data-page="${k}">
      <h3 class="gh"><span class="gno">${k + 1}</span>${pg.h}</h3>
      ${pg.fig()}${pg.txt}
      <div class="gnav"><button type="button" class="btn" data-gp="prev" ${k === 0 ? "disabled" : ""}>‹ 前へ</button>
        <span class="gdots" aria-label="${k + 1}/${GUIDE.length}ページ">${dots}</span>
        <button type="button" class="btn ${k < GUIDE.length - 1 ? "primary" : ""}" data-gp="next" ${k === GUIDE.length - 1 ? "disabled" : ""}>次へ ›</button></div></div>`;
  }
  function detailRulesHtml() {
    const d = S.g ? deckOf() : null;
    const sx = d ? d.suits.map((s, si) => {
      const c = d.byId[d.grid[si][d.startRank]];
      return `<li><span class="chip" style="--c:${s.color}">${esc(s.name)}</span> 7番 ${yr(c.year)} ${esc(c.label)}</li>`;
    }).join("") : "";
    const passes = S.g ? S.g.rules.passes : S.settings.passes;
    return `<div class="rules">
      <p><b>4つの地域の歴史を、年代順につないでいく七並べ</b>です。あなたと CPU 3人の4人で対戦します。歴史を知らなくても、札の番号を見れば遊べます。</p>
      <h3>カード</h3>
      <p>日本・中国と朝鮮・ヨーロッパ・西アジアの4地域 × 13枚 ＝ 52枚。地域ごとに古い順に<b>1〜13番</b>の番号があります。<b>7番が起点</b>で、はじめから場に置かれています。</p>
      <p>カードの構成は2通り（設定で切り替え）：<b>毎回ちがうカード</b>（約500枚の歴史カードから、地域ごとに古代〜現代の13枚を引く）／<b>基本セット</b>（いつも同じ52枚）。${sx ? `この対戦の起点：</p><ul class="starts">${sx}</ul>` : "</p>"}
      <h3>進め方</h3>
      <ol>
        <li>残り48枚を、1人12枚ずつ配ります。先手はくじ引き、あとは順番に回ります。</li>
        <li>自分の番には、<b>場の札の両端のとなりの番号</b>を1枚出します（7番から左右へ伸ばしていく）。</li>
        <li>出せる札があっても、わざと<b>パス</b>できます（1人${passes}回まで・回復なし）。</li>
        <li>パスが0回のときは、出せる札を必ず出します。出せる札がなければ<b>脱落</b>です。</li>
        <li>脱落した人の手札は<b>公開の中立札</b>になり、置ける場所ができると自動で場に並びます（<b>連鎖</b>。手番もパスも使いません）。並んだ札は順に光り、何が起きたかを場の上に表示します。</li>
        <li><b>最初に手札をなくした人</b>、または<b>最後まで脱落しなかった人</b>の勝ちです。勝者が決まったら対戦終了。</li>
      </ol>
      <h3>操作</h3>
      <p>手札をたたいて選び「出す」（同じ札を2回たたいても、場の光るマスをたたいても出せます）。光っている札が出せる札、場の点線のマスが置ける場所です。場の札をたたくと出来事名が見られます。🔊 で効果音を消せます。</p>
      <h3>相手</h3>
      <ul class="foes">${AI.LINEUP.map((id) => { const st = AI.STRATEGIES[id]; return `<li><span class="mini">${CH.portrait(id)}</span><b>${esc(st.name)}</b>（${esc(st.style)}）… ${esc(st.desc)}</li>`; }).join("")}</ul>
      <p class="small">CPU は、自分の手札・場・中立札・相手の残り枚数とパス数・これまでの行動だけを見て判断します（あなたの手札は見ません）。人物の肖像・セリフはゲーム上の創作で、史実の発言ではありません。あなたより上位になった回数が多い相手には「宿敵」の印が付きます。</p>
      <h3>コツ</h3>
      <p>正しい札を知っていることと、その札を今出すのが得なことは違います。自分の札がその先に続く札は道を開き、相手の札しか先にない札は止めておくと相手が詰まります。ただしパスは限られています。</p>
      <p class="small">カードの年号・出来事名・解説は、約500枚の歴史カードから選んだもので、教科書との照合は済んでいません。番号はゲーム上の並びで、史実の厳密な前後を表すものではありません。</p>
      <p class="small"><button type="button" class="linkbtn" data-act="about">このゲームについて・利用条件</button>　History Sevens ${VERSION}</p>
    </div>`;
  }
  function rulesBody() {
    const tab = S.rulesTab === "detail" ? "detail" : "guide";
    const tabs = `<div class="tabs" role="tablist">
      <button type="button" role="tab" data-rtab="guide" aria-selected="${tab === "guide"}" class="tab ${tab === "guide" ? "on" : ""}">図で見る</button>
      <button type="button" role="tab" data-rtab="detail" aria-selected="${tab === "detail"}" class="tab ${tab === "detail" ? "on" : ""}">くわしいルール</button></div>`;
    return tabs + (tab === "guide" ? guideHtml(S.guidePage || 0) : detailRulesHtml());
  }
  function rulesFoot() {
    if (S.guideStart) {
      const last = S.rulesTab === "detail" || (S.guidePage || 0) === GUIDE.length - 1;
      return last ? `<button type="button" class="btn primary" data-act="guideGo" data-autofocus>対戦をはじめる</button>`
        : `<button type="button" class="btn" data-act="guideGo" data-autofocus>とばして対戦へ</button>`;
    }
    return `<button type="button" class="btn primary" data-act="close" data-autofocus>閉じる</button>`;
  }
  /* 遊び方を開く。fromStart = タイトルの「対戦をはじめる」から（はじめての人） */
  function showRules(fromStart) {
    S.guideStart = fromStart === true;
    if (S.guideStart) { S.rulesTab = "guide"; S.guidePage = 0; }
    V.openModal("遊び方", rulesBody(), rulesFoot(), { onClose: () => { S.guideStart = false; schedule(); } });
  }
  function rulesRefresh(focusSel) {
    $("modalBody").innerHTML = rulesBody();
    $("modalFoot").innerHTML = rulesFoot();
    $("modalBody").scrollTop = 0;
    const el = focusSel && $("modal").querySelector(focusSel);
    if (el && !el.disabled) el.focus();
  }
  function guideTurn(dir) {
    const k = Math.max(0, Math.min(GUIDE.length - 1, (S.guidePage || 0) + dir));
    if (k === (S.guidePage || 0)) return;
    S.guidePage = k;
    rulesRefresh(`[data-gp="${dir > 0 ? "next" : "prev"}"]`);
    if (k === GUIDE.length - 1 && dir > 0) {      // 最後のページ：次へは押せないので、閉じる・はじめるへ
      const b = $("modalFoot").querySelector("[data-autofocus]");
      if (b) b.focus();
    }
  }

  // ---------- 小窓：このゲームについて ----------
  function showAbout() {
    const body = `<div class="rules about">
      <p><b>History Sevens ― 歴史をつなぐ ―</b>　${VERSION}<br>作者：ChalkDust（制作には AI〔Anthropic の Claude〕を使っています）</p>
      <h3>利用条件</h3>
      <p>Copyright © 2026 ChalkDust. All rights reserved.<br>
      個人で遊ぶこと、学校の授業・家庭学習などで営利を目的とせずに使うこと（画面を映す、ページのアドレスを紹介する など）は自由です。
      <b>作者の許可なく、商用利用・再配布（改変したものを含む）をすることはできません。</b></p>
      <h3>素材について</h3>
      <ul>
        <li>3人の肖像は、このゲームのためにプログラム（SVG）で描いた似顔絵です。実在の肖像画・写真を写したものではありません。</li>
        <li>人物のセリフは、すべてゲーム上の創作です。史実の発言ではありません。</li>
        <li>効果音と BGM は、ブラウザの中でその場で合成しています（録音した音源ファイルは使っていません）。BGM の4曲はこのゲームのための自作で、既存の曲の旋律は使っていません。</li>
        <li>外部の画像・フォント・ライブラリは使っていません（文字は端末に入っている書体で表示します）。</li>
      </ul>
      <h3>カードの内容について</h3>
      <p>カードの年号・出来事名・解説は、作者の別作品「歴史タイムライン・ソリティア」のデータ（約500枚）から選んでいます。AI が作成し AI どうしで点検したもので、<b>教科書・資料集との照合は済んでいません</b>。番号はゲーム上の並びで、史実の厳密な前後を表すものではありません。授業などで使うときは、内容を確かめてください。</p>
      <h3>保存と通信</h3>
      <p>設定と成績は、遊んでいる端末のブラウザ（localStorage）にだけ保存します。名前などの個人情報は集めません。外部との通信もしません（ページの中で通信を禁止しています）。</p>
    </div>`;
    V.openModal("このゲームについて", body, `<button type="button" class="btn primary" data-act="close" data-autofocus>閉じる</button>`, { onClose: schedule });
  }

  // ---------- タイトル画面 ----------
  function coverOpen() { return !$("cover").hidden; }
  function showCover() {
    S.gen++;
    clearTimeout(S.timer); clearTimeout(S.finaleTimer); clearChainTimers();
    Object.values(S.speechTimers).forEach(clearTimeout);
    $("cover").hidden = false;                     // 先に出す（小窓を閉じたときの schedule を止めるため）
    document.body.classList.add("on-cover");
    SND.bgm("title");
    V.closeModal();
    V.chainBanner(null); V.finale(null);
    $("toast").hidden = true;
    $("coverFoes").innerHTML = AI.LINEUP.map((id) => {
      const st = AI.STRATEGIES[id];
      return `<div class="cv-foe"><span class="cv-face" style="--pc:${st.color}">${CH.portrait(id)}</span><b>${esc(st.name)}</b><small>${esc(st.style)}</small></div>`;
    }).join("");
    const st = S.stats;
    $("coverRec").textContent = st.games ? `これまでの成績：${st.games}戦 ${st.wins}勝（勝率 ${Math.round(100 * st.wins / st.games)}%）` : S.settings.guided ? "" : "はじめての方は、「対戦をはじめる」の前に4つの図でルールを紹介します（1分）";
    $("coverVer").textContent = VERSION;
    const b = $("cover").querySelector('[data-cv="start"]');
    if (b) b.focus({ preventScroll: true });
  }
  function hideCover() {
    if (coverOpen()) { $("cover").hidden = true; document.body.classList.remove("on-cover"); }
  }
  function coverStart() {
    if (!S.settings.guided) {              // はじめての人には、先に図解を見せる（1回だけ）
      S.settings.guided = true;
      save(SETTINGS_KEY, S.settings);
      showRules(true);
      return;
    }
    start();
  }
  function toTitle() {
    const g = S.g;
    if (g && !g.over && g.moveNo > 0) {
      V.closeModal();
      V.openModal("タイトルへ", `<p>いまの対戦をやめて、タイトル画面に戻りますか？<br><small>この対戦は成績に記録されません。</small></p>`,
        `<button type="button" class="btn" data-act="close" data-autofocus>対戦を続ける</button><button type="button" class="btn primary" data-act="titleForce">タイトルへ</button>`,
        { onClose: schedule });
      return;
    }
    showCover();
  }

  // ---------- 小窓：設定 ----------
  // 試し聞き：場面ごとの音を聞き比べる
  const TRY = [["place", "出す"], ["pass", "パス"], ["chain1", "連鎖1枚"], ["chain3", "連鎖3枚"], ["chain5", "連鎖5枚"], ["chain8", "連鎖8枚"],
    ["out", "脱落"], ["win", "勝利"], ["rivalWin", "宿敵撃破"], ["lose", "敗北"]];
  function trySound(k) {
    SND.unlock();
    const f = $("settingsForm"), vol = f && f.querySelector('input[name="volume"]');
    if (vol) SND.setVolume(Number(vol.value) / 100);
    const was = SND.isMuted();
    SND.setMuted(false);                      // 試し聞きは消音中でも鳴らす
    const m = /^chain(\d+)$/.exec(k);
    if (m) {
      const n = Number(m[1]), tier = SND.chainTier(n), step = chainStep(n);
      SND.play("chain", { tier });
      for (let i = 0; i < n; i++) SND.play("neutral", { delay: (CHAIN_LEAD + i * step) / 1000, step: i, tier });
      if (tier >= 2) SND.play("chainEnd", { delay: (CHAIN_LEAD + n * step + 120) / 1000, tier });
    } else if (k === "lose") { SND.play("jingle", { who: "rush" }); SND.play("lose", { delay: 1.05 }); }
    else SND.play(k);
    SND.setMuted(was);
  }
  function showSettings() {
    const s = S.settings;
    const radio = (name, val, label, cur) =>
      `<label class="opt"><input type="radio" name="${name}" value="${val}" ${String(cur) === String(val) ? "checked" : ""}><span>${label}</span></label>`;
    const body = `<form class="settings" id="settingsForm">
      <fieldset><legend>カードの構成 <small>（次に配るときから）</small></legend>
        ${radio("cards", "random", "毎回ちがうカード（500枚から）", s.cards)}${radio("cards", "fixed", "基本セット（いつも同じ52枚）", s.cards)}</fieldset>
      <fieldset><legend>パスできる回数 <small>（標準は3回・次に配るときから）</small></legend>
        ${PASS_CHOICES.map((n) => radio("passes", n, n + "回", s.passes)).join("")}</fieldset>
      <fieldset><legend>効果音</legend>
        ${radio("sound", "on", "鳴らす", s.sound ? "on" : "off")}${radio("sound", "off", "消音", s.sound ? "on" : "off")}
        <label class="vol">音量 <input type="range" name="volume" min="0" max="100" step="10" value="${s.volume}" aria-label="音量"><output id="volOut">${s.volume}</output></label>
        <div class="try" role="group" aria-label="試し聞き"><span>試し聞き：</span>${TRY.map(([k, l]) => `<button type="button" class="tbtn" data-snd="${k}">${l}</button>`).join("")}</div></fieldset>
      <fieldset><legend>BGM <small>（効果音とは別に調整できます）</small></legend>
        ${radio("bgm", "on", "流す", s.bgm ? "on" : "off")}${radio("bgm", "off", "止める", s.bgm ? "on" : "off")}
        <label class="vol">BGM の音量 <input type="range" name="bgmVolume" min="0" max="100" step="10" value="${s.bgmVolume}" aria-label="BGM の音量"><output id="bgmOut">${s.bgmVolume}</output></label></fieldset>
      <fieldset><legend>勝敗の演出</legend>
        ${radio("fx", "full", "ふつう（約3秒・タップで飛ばせる）", s.fx)}${radio("fx", "short", "短め（約1秒）", s.fx)}</fieldset>
      <fieldset><legend>出せる札を光らせる</legend>
        ${radio("hint", "on", "光らせる", s.hint ? "on" : "off")}${radio("hint", "off", "光らせない（自分で見つける）", s.hint ? "on" : "off")}</fieldset>
      <fieldset><legend>CPU の速さ</legend>
        ${radio("speed", "slow", "ゆっくり", s.speed)}${radio("speed", "normal", "ふつう", s.speed)}${radio("speed", "fast", "はやい", s.speed)}</fieldset>
    </form>`;
    // タイトル画面から開いたとき（対戦前）は「保存して対戦をはじめる」、対戦中は「タイトルへ」も出す
    const foot = (S.g && !coverOpen() ? `<button type="button" class="btn" data-act="toTitle">タイトルへ</button>` : "") +
      `<button type="button" class="btn" data-act="saveSettings" data-autofocus>保存</button>
      <button type="button" class="btn primary" data-act="saveSettingsNew">${S.g && !coverOpen() ? "保存して新しく配る" : "保存して対戦をはじめる"}</button>`;
    V.openModal("設定", body, foot, { onClose: () => {                // 保存せずに閉じたら、試しに動かした音量・BGM を元に戻す
      SND.setVolume(S.settings.volume / 100); SND.setBgmMuted(!S.settings.bgm); SND.setBgmVolume(S.settings.bgmVolume / 100); schedule(); } });
  }
  function readSettings() {
    const f = $("settingsForm");
    if (!f) return;
    const v = (n) => { const x = f.querySelector(`input[name="${n}"]:checked`); return x ? x.value : null; };
    const vol = f.querySelector('input[name="volume"]'), bv = f.querySelector('input[name="bgmVolume"]');
    S.settings = cleanSettings({ passes: Number(v("passes")), hint: v("hint") !== "off", speed: v("speed"), cards: v("cards"), sound: v("sound") !== "off", volume: vol ? Number(vol.value) : S.settings.volume, fx: v("fx"), guided: S.settings.guided,
      bgm: v("bgm") !== "off", bgmVolume: bv ? Number(bv.value) : S.settings.bgmVolume });
    SND.setMuted(!S.settings.sound);
    SND.setVolume(S.settings.volume / 100);
    SND.setBgmMuted(!S.settings.bgm);
    SND.setBgmVolume(S.settings.bgmVolume / 100);
    save(SETTINGS_KEY, S.settings);
  }

  // ---------- 小窓：確認 ----------
  function confirmNew() {
    const g = S.g;
    if (!(g && !g.over && g.moveNo > 0)) { V.closeModal(); start(); return; }
    V.openModal("新しく配る", `<p>いまの対戦をやめて、新しく配りますか？<br><small>この対戦は成績に記録されません。</small></p>`,
      `<button type="button" class="btn" data-act="close" data-autofocus>対戦を続ける</button><button type="button" class="btn primary" data-act="newForce">新しく配る</button>`,
      { onClose: schedule });
  }

  // ---------- 入力の受け付け ----------
  function onModalAction(act) {
    const g = S.g;
    switch (act) {
      case "close": V.closeModal(); break;
      case "timeline": V.closeModal(); showTimeline(); break;
      case "results": V.closeModal(); showResults(); break;
      case "rematch": V.closeModal(); start(g.seed, g.rules.passes, g.deck.mode); break;
      case "new": case "newForce": V.closeModal(); start(); break;
      case "saveSettings": {
        readSettings(); V.closeModal(); render();
        const later = S.g && (S.settings.passes !== S.g.rules.passes || S.settings.cards !== S.g.deck.mode);
        V.toast("保存しました" + (later ? "（カードの構成とパスの回数は次に配るときから）" : ""));
        break;
      }
      case "saveSettingsNew": readSettings(); V.closeModal(); start(); break;
      case "guideGo": V.closeModal(); start(); break;
      case "about": V.closeModal(); showAbout(); break;
      case "toTitle": toTitle(); break;
      case "titleForce": showCover(); break;
    }
  }

  function bind() {
    // ブラウザは操作の前に音を出させないので、最初の操作で音を使えるようにする
    document.addEventListener("pointerdown", () => SND.unlock(), { capture: true });
    document.addEventListener("keydown", () => SND.unlock(), { capture: true });
    $("hand").addEventListener("click", (e) => {
      const b = e.target.closest("[data-id]");
      if (b) selectCard(b.dataset.id);
    });
    ["board", "boardEnds", "neutral"].forEach((k) => $(k).addEventListener("click", (e) => {
      const b = e.target.closest("[data-id]");
      if (b) boardClick(b.dataset.id);
    }));
    $("btnPlay").addEventListener("click", () => humanPlay());
    $("btnPass").addEventListener("click", () => humanPass());
    $("btnFast").addEventListener("click", () => { S.fast = true; render(); schedule(); });
    $("btnNew").addEventListener("click", confirmNew);
    $("btnRules").addEventListener("click", () => showRules());
    $("cover").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cv]");
      if (!b) return;
      const k = b.dataset.cv;
      if (k === "start") coverStart();
      else if (k === "guide") { S.rulesTab = "guide"; S.guidePage = 0; showRules(); }
      else if (k === "settings") showSettings();
      else if (k === "about") showAbout();
    });
    $("btnSettings").addEventListener("click", showSettings);
    $("btnTimeline").addEventListener("click", showTimeline);
    $("btnSound").addEventListener("click", () => setSound(!S.settings.sound));
    $("chainBanner").addEventListener("click", () => V.chainBanner(null));
    $("modalClose").addEventListener("click", () => V.closeModal());
    $("modal").addEventListener("click", (e) => {
      if (e.target === $("modal")) { V.closeModal(); return; }
      const t = e.target.closest("[data-tab]");
      if (t) {
        S.tlTab = t.dataset.tab;
        $("modalBody").innerHTML = V.timelineHtml(S.g, S.tlTab, HUMAN);
        const nt = $("modalBody").querySelector(`[data-tab="${S.tlTab}"]`);
        if (nt) nt.focus();
        return;
      }
      const rt = e.target.closest("[data-rtab]");
      if (rt) { S.rulesTab = rt.dataset.rtab; rulesRefresh(`[data-rtab="${S.rulesTab}"]`); return; }
      const gp = e.target.closest("[data-gp]");
      if (gp) { guideTurn(gp.dataset.gp === "next" ? 1 : -1); return; }
      const c = e.target.closest("[data-tl]");
      if (c) { $("tlDetail").innerHTML = V.tlDetailHtml(S.g, c.dataset.tl, HUMAN); return; }
      const sb = e.target.closest("[data-snd]");
      if (sb) { trySound(sb.dataset.snd); return; }
      const b = e.target.closest("[data-act]");
      if (b) onModalAction(b.dataset.act);
    });
    $("modal").addEventListener("input", (e) => {
      if (e.target.name === "bgmVolume") { $("bgmOut").textContent = e.target.value; SND.setBgmVolume(Number(e.target.value) / 100); return; }
      if (e.target.name === "bgm") { SND.setBgmMuted(e.target.value === "off"); return; }
      if (e.target.name !== "volume") return;
      $("volOut").textContent = e.target.value;
      SND.setVolume(Number(e.target.value) / 100);
    });
    $("finale").addEventListener("click", endFinale);
    document.addEventListener("keydown", (e) => {
      if (!$("finale").hidden && (e.key === "Escape" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); endFinale(); return; }
      if (e.key === "Escape" && V.modalOpen()) { V.closeModal(); return; }
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && V.modalOpen() && $("modal").querySelector(".guide") && !/^(INPUT|SUMMARY)$/.test(document.activeElement.tagName)) {
        e.preventDefault(); guideTurn(e.key === "ArrowRight" ? 1 : -1); return;
      }
      if (e.key === "Tab" && V.modalOpen()) {
        const f = Array.from($("modal").querySelectorAll("button, summary, input, [tabindex]:not([tabindex='-1'])")).filter((x) => !x.disabled && x.offsetParent !== null);
        if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { f[f.length - 1].focus(); e.preventDefault(); }
        else if (!e.shiftKey && i === f.length - 1) { f[0].focus(); e.preventDefault(); }
      }
    });
  }

  function boot() {
    bind();
    const m = params.get("cards");
    // 配り番号などの指定があればすぐ対戦（共有・テスト用）。なければタイトル画面
    if (params.get("seed") || params.get("instant") || CS.MODES[m]) start(Number(params.get("seed")) >>> 0, null, CS.MODES[m] ? m : null);
    else showCover();
  }

  root.HSV.App = {
    VERSION, start, render, schedule, selectCard, humanPlay, humanPass, boardClick, setSound,
    showResults, showTimeline, showRules, showSettings, showAbout, showCover, toTitle, coverOpen, rivalId, endFinale, trySound, GUIDE,
    // 開発用（画面写真）：いまの対戦の勝敗演出を、時間で消さずにもう一度出す
    replayFinale() { if (S.finale) V.finale(finaleHtml(S.finale, false), S.finale.cls); },
    state: () => S, HUMAN,
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(window);
