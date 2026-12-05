/* History Sevens ― sound.js（v0.3 の効果音。公開版 v1.1 で BGM を追加：場面ごとの自作曲4曲・効果音とは別に音量と入り切り）
 * 効果音。音源ファイルは使わず、ブラウザの Web Audio で毎回合成する（素材の権利の心配がない）。
 *   play(name, {delay, step, n, cpu})  鳴らす。消音中・音が使えない環境では何もしない
 *   unlock()                   最初のクリックで呼ぶ（ブラウザは操作の前に音を出させない）
 *   setMuted / isMuted / setVolume(0〜1) / getVolume
 *   chainTier(n)               連鎖の枚数 → 段階 1〜4（音と見た目で共通に使う）
 *   history                    直近に頼まれた音の記録（テスト用）
 *
 * 場面ごとに「音色の系統」を分けて、聞き分けられるようにしている：
 *   place  札を出す ……… 打楽器（紙をはじく音＋木の音。音程なし）。CPU は少し低く小さい
 *   pass   パス ………… 木魚のような「コン、コン」2打（低く下がる）
 *   chain / neutral / chainEnd  連鎖 …… 鈴・ベル（澄んだ音。枚数で段階的に華やかになる）
 *   out    脱落 ………… すべり笛のように落ちていく音＋鈍い「ドン」
 *   win    あなたの勝利 … 金管のファンファーレ（長調）
 *   rivalWin 宿敵撃破 … ファンファーレ＋シンバル＋きらめき（いちばん派手）
 *   lose   あなたの敗北 … しょんぼりしたトロンボーン（短調で下がる「ワ・ワ・ワ・ワ〜ン」）
 *   jingle（CPU の勝ち名乗り）… 人物ごとの短い節
 *          rush ナポレオン：小太鼓のロール＋ラッパ ／ scheme マキャヴェリ：はじく弦の下降＋含み笑い ／
 *          patient 家康：太鼓＋五音音階の琴
 *   taunt  CPU のからかい … 子どものはやし歌の節（ソミラソミ）
 *   deal 配る / select 札を選ぶ / voice セリフ
 */
(function (root) {
  "use strict";
  let ctx = null, master = null, outNode = null, muted = false, volume = 0.7;
  const OUT_GAIN = 0.8;   // 音量 1.0 のときの最終的な大きさ
  const history = [];

  function ensure() {
    if (ctx) return ctx;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = volume * OUT_GAIN;
      // 大きな和音でも割れないように軽く抑える
      const comp = ctx.createDynamicsCompressor ? ctx.createDynamicsCompressor() : null;
      if (comp) { comp.threshold.value = -14; comp.ratio.value = 6; comp.connect(ctx.destination); outNode = comp; }
      else outNode = ctx.destination;
      master.connect(outNode);
    } catch (e) { ctx = null; }
    return ctx;
  }
  function unlock() {
    const c = ensure();
    if (c && c.state === "suspended" && c.resume) c.resume().then(() => { if (want && !cur) bgm(want); }).catch(() => {});
    else if (c && want && !cur) bgm(want);
  }

  /* 音の部品 */
  function tone(c, t, freq, dur, opt) {
    opt = opt || {};
    const o = c.createOscillator(), g = c.createGain();
    o.type = opt.type || "sine";
    o.frequency.setValueAtTime(freq, t);
    if (opt.to) o.frequency.exponentialRampToValueAtTime(opt.to, t + (opt.glide || dur));
    if (opt.detune) o.detune.value = opt.detune;
    let out = g;
    if (opt.lp) {   // こもらせる（金管・トロンボーン風）
      const f = c.createBiquadFilter();
      f.type = "lowpass"; f.frequency.setValueAtTime(opt.lp, t); f.Q.value = opt.lpq || 1;
      if (opt.lpTo) f.frequency.exponentialRampToValueAtTime(opt.lpTo, t + dur);
      g.connect(f); out = f;
    }
    if (opt.vib) {  // ビブラート
      const l = c.createOscillator(), lg = c.createGain();
      l.frequency.value = opt.vib; lg.gain.value = opt.vibDepth || 6;
      l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t + dur + 0.05);
    }
    const peak = opt.gain || 0.3, atk = opt.attack || 0.008;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + atk);
    if (opt.hold) g.gain.setValueAtTime(peak, t + atk + opt.hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); out.connect(opt.dest || master);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(c, t, dur, opt) {
    opt = opt || {};
    const n = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, opt.decay || 3);
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf;
    f.type = opt.filter || "bandpass";
    f.frequency.setValueAtTime(opt.freq || 2200, t);
    if (opt.freqTo) f.frequency.exponentialRampToValueAtTime(opt.freqTo, t + dur);
    f.Q.value = opt.q || 0.8;
    g.gain.value = opt.gain || 0.4;
    src.connect(f); f.connect(g); g.connect(opt.dest || master);
    src.start(t);
  }
  const NOTE = (semi) => 440 * Math.pow(2, semi / 12);   // 0 = ラ(A4)、3 = ド(C5)
  const bell = (c, t, semi, dur, gain) => {               // 鈴・ベル：基音＋高い倍音
    tone(c, t, NOTE(semi), dur, { gain });
    tone(c, t, NOTE(semi) * 2.76, dur * 0.45, { gain: gain * 0.28 });
    tone(c, t, NOTE(semi + 12), dur * 0.6, { gain: gain * 0.3 });
  };
  const brass = (c, t, semi, dur, gain) => tone(c, t, NOTE(semi), dur, { type: "sawtooth", gain, attack: 0.03, lp: 2400, lpTo: 900, hold: dur * 0.4 });
  const drum = (c, t, f, gain) => { tone(c, t, f, 0.35, { gain, to: f * 0.45, glide: 0.25 }); noise(c, t, 0.06, { freq: 900, gain: gain * 0.4, decay: 4 }); };
  const snare = (c, t, gain) => noise(c, t, 0.08, { freq: 3800, q: 0.5, gain, decay: 3 });
  const pluck = (c, t, semi, gain) => tone(c, t, NOTE(semi), 0.32, { type: "triangle", gain, attack: 0.003 });
  const cymbal = (c, t, gain) => noise(c, t, 1.4, { filter: "highpass", freq: 6500, gain, decay: 2.2 });

  /* 連鎖の段階：1枚＝1 ／ 2〜3枚＝2 ／ 4〜6枚＝3 ／ 7枚以上＝4 */
  function chainTier(n) { return n >= 7 ? 4 : n >= 4 ? 3 : n >= 2 ? 2 : 1; }
  // 連鎖で上がっていく音階（長調のアルペジオ）
  const CHAIN_SCALE = [3, 7, 10, 15, 19, 22, 27, 31, 34, 39, 43, 46];

  const SFX = {
    // 札を出す：紙の「パシッ」＋木の「コッ」。CPU は低め・小さめ
    place(c, t, o) {
      const k = o && o.cpu ? 0.7 : 1;
      noise(c, t, 0.07, { freq: o && o.cpu ? 1900 : 2600, q: 0.7, gain: 0.55 * k, decay: 4 });
      tone(c, t, o && o.cpu ? 150 : 190, 0.09, { type: "triangle", gain: 0.25 * k, to: 110 });
    },
    select(c, t) { tone(c, t, 1400, 0.04, { gain: 0.07 }); },
    // パス：木魚のような2打（「コン、コン」と下がる）
    pass(c, t) {
      tone(c, t, 820, 0.09, { type: "sine", gain: 0.28, to: 700 });
      tone(c, t + 0.16, 560, 0.12, { type: "sine", gain: 0.24, to: 470 });
      noise(c, t, 0.02, { freq: 1500, gain: 0.12 });
    },
    // 脱落：すべり笛で落ちて「ドン」
    out(c, t) {
      tone(c, t, 900, 0.75, { type: "sine", gain: 0.2, to: 110, vib: 9, vibDepth: 18 });
      drum(c, t + 0.72, 90, 0.4);
    },
    // 連鎖の始まり：段階に応じて「ふわっ」と上がる風の音＋きらめき
    chain(c, t, o) {
      const tier = (o && o.tier) || 1;
      noise(c, t, 0.25 + tier * 0.1, { freq: 800, freqTo: 3000 + tier * 1500, q: 1.2, gain: 0.08 + tier * 0.04, decay: 1.2 });
      if (tier >= 2) tone(c, t, NOTE(27), 0.2, { gain: 0.06, to: NOTE(34) });
    },
    // 中立札が1枚並ぶ：ベル。step ごとに音階を上がり、段階が上がるほど長く・厚く
    neutral(c, t, o) {
      const step = (o && o.step) || 0, tier = (o && o.tier) || 1;
      const s = CHAIN_SCALE[Math.min(step, CHAIN_SCALE.length - 1)];
      const dur = [0, 0.32, 0.42, 0.55, 0.7][tier];
      bell(c, t, s, dur, 0.17 + tier * 0.015);
      noise(c, t, 0.04, { freq: 3500, gain: 0.15 });
      if (tier >= 2) tone(c, t, NOTE(s + 7), dur * 0.7, { gain: 0.05 });                     // 5度の重ね
      if (tier >= 3) tone(c, t, NOTE(s - 12), dur, { type: "triangle", gain: 0.08 });        // 低音の支え
      if (tier >= 4) tone(c, t + 0.04, NOTE(s + 12), dur * 0.8, { gain: 0.05, detune: 8 });  // きらきらした揺れ
    },
    // 連鎖の締め：段階1は無し／2 小さなきらめき／3 上がるアルペジオ／4 和音とシンバル
    chainEnd(c, t, o) {
      const tier = (o && o.tier) || 1;
      if (tier === 2) { bell(c, t, 27, 0.35, 0.1); bell(c, t + 0.08, 34, 0.4, 0.09); }
      if (tier === 3) [15, 19, 22, 27, 31].forEach((s, i) => bell(c, t + i * 0.055, s, 0.5, 0.1));
      if (tier === 4) {
        [15, 19, 22, 27, 31, 34, 39].forEach((s, i) => bell(c, t + i * 0.045, s, 0.6, 0.09));
        [3, 7, 10, 15].forEach((s) => brass(c, t + 0.33, s, 0.8, 0.06));
        cymbal(c, t + 0.33, 0.18);
      }
    },
    // あなたの勝利：金管ファンファーレ（ド・ミ・ソ・ドー）
    win(c, t) {
      [[3, 0, 0.13], [7, 0.13, 0.13], [10, 0.26, 0.13], [15, 0.39, 0.8]].forEach(([s, d, l]) => brass(c, t + d, s, l, 0.11));
      brass(c, t + 0.39, 10, 0.8, 0.07); brass(c, t + 0.39, 7, 0.8, 0.06);
      drum(c, t + 0.39, 110, 0.3);
    },
    // 宿敵撃破：ファンファーレを2段＋シンバル＋上がっていくきらめき
    rivalWin(c, t) {
      [[3, 0], [3, 0.1], [3, 0.2], [7, 0.3], [10, 0.45]].forEach(([s, d]) => brass(c, t + d, s, 0.12, 0.11));
      [15, 10, 7, 3].forEach((s, i) => brass(c, t + 0.62, s, 1.1, 0.07 - i * 0.008));
      brass(c, t + 0.62, 22, 1.1, 0.06);
      drum(c, t + 0.62, 100, 0.35); cymbal(c, t + 0.62, 0.22);
      [27, 31, 34, 39, 43, 46].forEach((s, i) => bell(c, t + 0.75 + i * 0.07, s, 0.5, 0.07));
    },
    // あなたの敗北：しょんぼりトロンボーン（ワ・ワ・ワ・ワ〜ン）
    lose(c, t) {
      [[-10, 0, 0.3], [-11, 0.32, 0.3], [-12, 0.64, 0.3]].forEach(([s, d, l]) =>
        tone(c, t + d, NOTE(s), l, { type: "sawtooth", gain: 0.3, attack: 0.04, lp: 1300, lpTo: 600, hold: 0.12 }));
      tone(c, t + 0.96, NOTE(-13), 1.0, { type: "sawtooth", gain: 0.32, attack: 0.04, lp: 1300, lpTo: 380, hold: 0.4, vib: 6, vibDepth: 7 });
    },
    // CPU のからかい：はやし歌の節（ソ・ミ・ラ・ソ・ミ）
    taunt(c, t, o) {
      const ty = o && o.who === "scheme" ? "triangle" : o && o.who === "patient" ? "triangle" : "square";
      [[10, 0, 0.17], [7, 0.18, 0.17], [12, 0.36, 0.12], [10, 0.5, 0.17], [7, 0.68, 0.25]].forEach(([s, d, l]) =>
        tone(c, t + d, NOTE(s + 12), l, { type: ty, gain: ty === "square" ? 0.21 : 0.3 }));
    },
    // CPU の勝ち名乗り：人物ごとの短い節
    jingle(c, t, o) {
      const who = o && o.who;
      if (who === "rush") {        // ナポレオン：小太鼓のロール＋ラッパ（ド・ミ・ソ・ミ・ソー）
        for (let i = 0; i < 8; i++) snare(c, t + i * 0.035, 0.12 + i * 0.02);
        [[3, 0.3, 0.12], [7, 0.43, 0.12], [10, 0.56, 0.12], [7, 0.69, 0.1], [10, 0.8, 0.5]].forEach(([s, d, l]) => brass(c, t + d, s, l, 0.1));
        drum(c, t + 0.8, 120, 0.3);
      } else if (who === "scheme") { // マキャヴェリ：はじく弦で半音ずつ下がる＋含み笑いのような2音
        [15, 14, 13, 12, 8].forEach((s, i) => pluck(c, t + i * 0.11, s, 0.18));
        pluck(c, t + 0.55, -2, 0.16); pluck(c, t + 0.55, 3, 0.1);
        [0.75, 0.9].forEach((d) => tone(c, t + d, NOTE(-5), 0.1, { type: "triangle", gain: 0.1, to: NOTE(-7) }));
      } else {                     // 家康：太鼓「ドン・ドン」＋琴の五音音階
        drum(c, t, 70, 0.45); drum(c, t + 0.22, 70, 0.4);
        [[15, 0.42], [17, 0.52], [22, 0.62], [20, 0.72], [15, 0.85]].forEach(([s, d]) => pluck(c, t + d, s, 0.16));
        drum(c, t + 0.85, 60, 0.35);
      }
    },
    // 配る：札を切る音
    deal(c, t) { for (let i = 0; i < 6; i++) noise(c, t + i * 0.045, 0.04, { freq: 3000 + i * 150, gain: 0.25, decay: 5 }); },
    // セリフ：短い「ぽろん」
    voice(c, t) { tone(c, t, NOTE(10), 0.08, { gain: 0.07 }); tone(c, t + 0.07, NOTE(14), 0.1, { gain: 0.06 }); },
  };

  // ================= BGM（開発版 v0.5 の自作曲から、七並べに使う4曲。既存作品の旋律は使っていない） =================
  /* 書き方：mel = [[半音, 拍], …]（半音 null は休み。ラ(A4)=0）、chords = [[根音, "m"|"M"|"7", 拍], …]
   * drums = 1小節16分音符の並び（k 大太鼓 / s 小太鼓 / h ハイハット / t ティンパニ / . なし） */
  const TRACKS = {
    // タイトル：笛と弦でゆっくり（ニ短調）
    title: { bpm: 76, vol: 0.8, lead: "flute", pad: true, bass: "slow", drums: ["t...............", "................"],
      chords: [[-7, "m", 4], [-11, "M", 4], [-16, "M", 4], [-9, "M", 4], [-7, "m", 4], [-14, "m", 4], [-12, "M", 4], [-12, "7", 4]],
      mel: [[0, 1], [5, 1], [7, 1], [8, 1], [10, 1.5], [8, .5], [7, 1], [5, 1], [3, 2], [0, 1], [3, 1], [7, 3], [null, 1],
        [8, 1], [7, 1], [5, 1], [0, 1], [1, 1.5], [0, .5], [-2, 1], [1, 1], [0, 1], [4, 1], [7, 1], [10, 1], [12, 3], [null, 1]] },
    // 対戦：緊張した速い曲（イ短調）
    battle: { bpm: 138, lead: "lead", pad: false, bass: "ostinato", drums: ["k...s..kk.k.s...", "k...s..kk.k.s.ss"],
      chords: [[-12, "m", 4], [-16, "M", 4], [-14, "M", 4], [-17, "M", 4], [-12, "m", 4], [-16, "M", 4], [-19, "m", 4], [-17, "M", 4]],
      mel: [[7, .5], [7, .5], [12, 1], [10, .5], [7, .5], [5, 1], [3, 1], [5, .5], [7, .5], [8, 1], [7, 1],
        [5, .5], [5, .5], [10, 1], [8, .5], [5, .5], [2, 1], [-1, 1], [2, 1], [7, 2],
        [12, .5], [10, .5], [7, 1], [12, .5], [10, .5], [7, 1], [8, 1], [7, .5], [5, .5], [3, 2],
        [5, .5], [7, .5], [8, 1], [12, 1], [8, 1], [7, 1], [11, 1], [14, 1], [null, 1]] },
    // 勝利の結果：明るい凱歌（ハ長調）
    victory: { bpm: 120, lead: "brass", pad: true, bass: "march", drums: ["k...s...k.k.s...", "k...s...k.k.s.s."],
      chords: [[-9, "M", 4], [-16, "M", 4], [-14, "M", 4], [-9, "M", 4]],
      mel: [[3, 1], [7, 1], [10, 1], [15, 1], [12, 1.5], [10, .5], [8, 1], [12, 1], [10, 1], [8, .5], [7, .5], [5, 1], [2, 1], [3, 3], [null, 1]] },
    // 敗北の結果：静かな哀歌（イ短調）
    defeat: { bpm: 66, vol: 0.5, lead: "flute", pad: true, bass: "slow", drums: ["................"],
      chords: [[-12, "m", 4], [-19, "m", 4], [-17, "M", 4], [-12, "m", 4]],
      mel: [[7, 2], [5, 1], [3, 1], [2, 2], [0, 2], [-1, 1], [2, 1], [5, 1], [3, 1], [0, 4]] },
  };
  const CHORD = { m: [0, 3, 7], M: [0, 4, 7], "7": [0, 4, 7, 10] };
  /* 曲を「拍 → 音」の並びに直す（1周ぶん） */
  function compile(tr) {
    const ev = [];
    let b = 0;
    tr.mel.forEach(([s, l]) => { if (s !== null) ev.push({ b, i: tr.lead, s, l }); b += l; });
    let cb = 0;
    tr.chords.forEach(([r, q, l]) => {
      if (tr.pad) CHORD[q].forEach((iv) => ev.push({ b: cb, i: "pad", s: r + 12 + iv, l }));
      if (tr.bass === "slow") ev.push({ b: cb, i: "bass", s: r - 12, l });
      else if (tr.bass === "march") [0, 1, 2, 3].forEach((k) => ev.push({ b: cb + k, i: "bass", s: r - 12 + (k % 2 ? 7 : 0), l: .9 }));
      else if (tr.bass === "ostinato") for (let k = 0; k < l * 2; k++) ev.push({ b: cb + k / 2, i: "bass", s: r - 12 + (k % 4 === 2 ? 12 : 0), l: .45 });
      for (let bar = 0; bar < l / 4; bar++) {
        const pat = tr.drums[((cb / 4) + bar) % tr.drums.length];
        for (let k = 0; k < 16; k++) if (pat[k] !== ".") ev.push({ b: cb + bar * 4 + k / 4, i: "d" + pat[k] });
      }
      cb += l;
    });
    return { ev: ev.sort((x, y) => x.b - y.b), beats: Math.max(b, cb), spb: 60 / tr.bpm };
  }
  const INST = {
    lead: (c, t, s, d, out) => { tone(c, t, NOTE(s), d * 0.95, { type: "square", gain: 0.06, attack: 0.02, lp: 2000, lpTo: 1200, hold: d * 0.5, vib: 5, vibDepth: 4, dest: out });
      tone(c, t, NOTE(s), d * 0.95, { type: "sawtooth", gain: 0.03, attack: 0.02, lp: 1400, hold: d * 0.5, detune: 7, dest: out }); },
    brass: (c, t, s, d, out) => tone(c, t, NOTE(s), d * 0.95, { type: "sawtooth", gain: 0.07, attack: 0.04, lp: 2600, lpTo: 1000, hold: d * 0.5, dest: out }),
    flute: (c, t, s, d, out) => tone(c, t, NOTE(s), d * 0.98, { gain: 0.09, attack: 0.06, hold: d * 0.6, vib: 5, vibDepth: 5, dest: out }),
    pad: (c, t, s, d, out) => { tone(c, t, NOTE(s), d, { type: "sawtooth", gain: 0.018, attack: 0.25, lp: 900, hold: d * 0.7, dest: out });
      tone(c, t, NOTE(s), d, { type: "sawtooth", gain: 0.014, attack: 0.25, lp: 900, hold: d * 0.7, detune: -9, dest: out }); },
    bass: (c, t, s, d, out) => tone(c, t, NOTE(s), d * 0.9, { type: "triangle", gain: 0.12, attack: 0.01, hold: d * 0.4, dest: out }),
    dk: (c, t, s, d, out) => tone(c, t, 110, 0.25, { gain: 0.22, to: 45, glide: 0.18, dest: out }),
    ds: (c, t, s, d, out) => noise(c, t, 0.1, { freq: 2600, q: 0.6, gain: 0.12, decay: 3, dest: out }),
    dh: (c, t, s, d, out) => noise(c, t, 0.03, { filter: "highpass", freq: 8000, gain: 0.05, decay: 4, dest: out }),
    dt: (c, t, s, d, out) => { tone(c, t, 82, 0.6, { gain: 0.2, to: 70, dest: out }); noise(c, t, 0.08, { freq: 500, gain: 0.06, decay: 3, dest: out }); },
  };
  const BGM_GAIN = 0.9;
  let bgmBus = null, bgmVol = 0.4, bgmMuted = false, cur = null, want = null, bgmTimer = 0;
  function bgmReady() {
    const c = ensure();
    if (!c) return null;
    if (!bgmBus) {
      bgmBus = c.createGain();
      bgmBus.gain.value = bgmMuted ? 0 : bgmVol * BGM_GAIN;
      bgmBus.connect(outNode || c.destination);
    }
    return c;
  }
  /* 場面の曲を流す（name = null で止める）。同じ曲ならそのまま。前の曲は少しずつ消す */
  function bgm(name) {
    want = name && TRACKS[name] ? name : null;
    const c = bgmReady();
    if (!c || c.state !== "running") return false;
    if (cur && cur.name === want) return true;
    if (cur) {
      const old = cur;
      try { old.gain.gain.setTargetAtTime(0.0001, c.currentTime, 0.25); } catch (e) { /* 何もしない */ }
      setTimeout(() => { try { old.gain.disconnect(); } catch (e) { /* 何もしない */ } }, 1500);
      cur = null;
    }
    clearInterval(bgmTimer);
    if (!want) return true;
    const song = compile(TRACKS[want]);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.setTargetAtTime(TRACKS[want].vol || 1, c.currentTime + 0.05, 0.4);
    g.connect(bgmBus);
    cur = { name: want, song, gain: g, t0: c.currentTime + 0.12, k: 0, loop: 0 };
    const tick = () => {
      if (!cur || cur.gain !== g) return;
      const horizon = c.currentTime + 0.6;
      const len = song.beats * song.spb;
      for (;;) {
        const e = song.ev[cur.k];
        const at = cur.t0 + cur.loop * len + e.b * song.spb;
        if (at > horizon) break;
        if (at > c.currentTime - 0.05) { try { INST[e.i](c, Math.max(at, c.currentTime), e.s, (e.l || 0.25) * song.spb, g); } catch (x) { /* 何もしない */ } }
        cur.k++;
        if (cur.k >= song.ev.length) { cur.k = 0; cur.loop++; }
      }
    };
    tick();
    bgmTimer = setInterval(tick, 200);
    return true;
  }

  function play(name, opt) {
    opt = opt || {};
    history.push({ name, step: opt.step || 0, delay: opt.delay || 0, tier: opt.tier || 0, who: opt.who || null, muted });
    if (history.length > 400) history.shift();
    if (muted || volume <= 0 || !SFX[name]) return false;
    const c = ensure();
    if (!c || c.state !== "running") return false;
    try { SFX[name](c, c.currentTime + (opt.delay || 0), opt); } catch (e) { return false; }
    return true;
  }

  /* テスト用：音を画面の外で波形にする（耳で聞かずに、長さ・大きさ・高さを確かめる）。
   * list = [[name, opt], …]（opt.delay は開始の秒）。音量・消音に関係なく、そのままの大きさで作る */
  function renderOffline(list, secs) {
    const OAC = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    if (!OAC) return Promise.resolve(null);
    const rate = 22050, oc = new OAC(1, Math.ceil(rate * (secs || 4)), rate);
    const saved = master;
    master = oc.createGain(); master.connect(oc.destination);
    try { list.forEach(([name, opt]) => SFX[name](oc, (opt && opt.delay) || 0, opt || {})); }
    finally { master = saved; }
    return oc.startRendering().then((b) => ({ data: b.getChannelData(0), rate }));
  }

  /* テスト用：BGM を画面の外で波形にする（secs 秒ぶん） */
  function renderBgm(name, secs) {
    const OAC = root.OfflineAudioContext || root.webkitOfflineAudioContext;
    if (!OAC || !TRACKS[name]) return Promise.resolve(null);
    const rate = 22050, oc = new OAC(1, Math.ceil(rate * secs), rate);
    const g = oc.createGain(); g.gain.value = TRACKS[name].vol || 1; g.connect(oc.destination);
    const song = compile(TRACKS[name]), len = song.beats * song.spb;
    for (let loop = 0; loop * len < secs; loop++) song.ev.forEach((e) => {
      const at = loop * len + e.b * song.spb;
      if (at < secs) INST[e.i](oc, at, e.s, (e.l || 0.25) * song.spb, g);
    });
    return oc.startRendering().then((b) => ({ data: b.getChannelData(0), rate, loopSecs: len, notes: song.ev.length }));
  }

  root.HSV.Sound = {
    play, unlock, history, chainTier, renderOffline, renderBgm, names: Object.keys(SFX), bgm, TRACKS: Object.keys(TRACKS),
    bgmNow() { return cur ? cur.name : null; },
    bgmWanted() { return want; },
    setBgmVolume(v) { bgmVol = Math.max(0, Math.min(1, Number(v) || 0)); if (bgmBus) bgmBus.gain.value = bgmMuted ? 0 : bgmVol * BGM_GAIN; },
    getBgmVolume() { return bgmVol; },
    setBgmMuted(v) { bgmMuted = !!v; if (bgmBus) bgmBus.gain.value = bgmMuted ? 0 : bgmVol * BGM_GAIN; },
    isBgmMuted() { return bgmMuted; },
    setMuted(v) { muted = !!v; },
    isMuted() { return muted; },
    setVolume(v) { volume = Math.max(0, Math.min(1, Number(v) || 0)); if (master) master.gain.value = volume * OUT_GAIN; },
    getVolume() { return volume; },
  };
})(window);
