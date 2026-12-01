/* History Sevens ― ai.js
 * CPU の考え方（開発企画書 v0.2 4章）。
 * どの性格も choose(view, rng) → {type:"play", card} / {type:"pass"} を返すだけ。
 * view は Engine.publicView(g, p)：自分の手札・公開盤面・中立札・他者の残り枚数とパス数・行動履歴だけ。
 * 他者の手札はこのファイルからは見えない（g を受け取らない）。
 *
 * 出す札ごとに「自分の後続札を解禁する利益」「他者を助ける可能性」「残りパスの価値」を評価し、
 * 性格ごとに重みを変える。パスも候補の一つとして点数を比べる。
 */
(function (root) {
  "use strict";
  const E = root.HSV.Engine;

  function legal(v) { return v.hand.filter((id) => E.playableOn(v.board, v.deck, id)); }

  /* 札 id を出したら何が起きるか（公開情報だけで計算）
   *  unlockMine   新しく置けるようになる自分の札の数
   *  unlockOthers 新しく置けるようになる他者の札の数（自分の手札でも中立札でもない＝だれかの手札）
   *  chainMine    開いた側に続く自分の札の数（他者の札に当たるまで）
   *  closes       新しく何も開かない（すき間・端）
   */
  function evaluate(v, id) {
    const d = v.deck, c = d.byId[id], R = d.ranks, s = c.s;
    const mine = new Set(v.hand), neutral = new Set(v.neutral);
    const b = v.board[s].slice();
    const frontier = (bb) => {
      const f = [];
      for (let r = 1; r <= R; r++) if (!bb[r] && (bb[r - 1] || bb[r + 1])) f.push(r);
      return f;
    };
    const before = frontier(b);
    b[c.rank] = id;
    // 置けるようになった中立札は自動で並ぶ
    let moved = true;
    while (moved) {
      moved = false;
      for (let r = 1; r <= R; r++) {
        const k = d.grid[s][r];
        if (!b[r] && neutral.has(k) && (b[r - 1] || b[r + 1])) { b[r] = k; moved = true; }
      }
    }
    const after = frontier(b).filter((r) => before.indexOf(r) < 0);
    let unlockMine = 0, unlockOthers = 0, chainMine = 0;
    after.forEach((r) => {
      if (mine.has(d.grid[s][r])) unlockMine++; else unlockOthers++;
      const dir = r < c.rank ? -1 : 1;
      for (let q = r; q >= 1 && q <= R && mine.has(d.grid[s][q]); q += dir) chainMine++;
    });
    return { id, card: c, unlockMine, unlockOthers, chainMine, closes: after.length === 0 };
  }

  function opponents(v) { return v.players.filter((q) => q.i !== v.me && q.status === "play"); }
  function minOppHand(v) { return Math.min.apply(null, opponents(v).map((q) => q.handCount).concat([99])); }

  /* 候補（出す札とパス）を点数で比べる */
  function decide(v, rng, scoreCard, passScore) {
    const L = legal(v), me = v.players[v.me];
    if (!L.length) return { type: "pass" };          // 出せない（パス、または脱落）
    let best = null, bestScore = -Infinity;
    L.forEach((id) => {
      const s = scoreCard(evaluate(v, id)) + rng() * 0.05;  // 同点は無作為
      if (s > bestScore) { best = id; bestScore = s; }
    });
    if (me.passesLeft > 0) {
      const ps = passScore();
      if (ps > bestScore) return { type: "pass" };
    }
    return { type: "play", card: best };
  }

  const STRATEGIES = {
    /* 速攻派：手札を減らすことを優先し、連続して出せる自分の札を解禁する */
    rush: {
      id: "rush", style: "速攻派", name: "ナポレオン", mark: "ナ", color: "#2c4f8a",
      desc: "手札を減らすことが第一。自分の札が続けて出せるようになる札から出す。パスはほとんど使わない。",
      choose(v, rng) {
        return decide(v, rng,
          (a) => 1 + 3 * a.unlockMine + 1.2 * a.chainMine - 0.4 * a.unlockOthers,
          () => -Infinity);
      },
    },

    /* 策略派：相手の残り手札・パス数を見て、相手に有利な番号を止める */
    scheme: {
      id: "scheme", style: "策略派", name: "マキャヴェリ", mark: "マ", color: "#6a2a5e",
      desc: "相手の残り枚数とパスを観察し、相手に道を開く札を止める。パスで相手を締め上げる。",
      choose(v, rng) {
        const me = v.players[v.me], opp = opponents(v);
        // 相手が上がりに近い・パスが少ないほど、相手を助ける札は重い
        const danger = opp.reduce((m, q) => Math.max(m, (q.handCount <= 3 ? 1.6 : 1) * (q.passesLeft === 0 ? 1.3 : 1)), 1);
        const squeezed = opp.filter((q) => q.passesLeft <= 1).length;   // パスの少ない相手は止めれば脱落に近づく
        return decide(v, rng,
          (a) => 1 + 2 * a.unlockMine + 0.6 * a.chainMine - 2.2 * danger * a.unlockOthers + (a.closes ? 1.5 : 0),
          () => {
            if (v.hand.length <= 2) return -Infinity;
            const base = me.passesLeft >= 2 ? -1.0 : -3.5;
            return base + 0.6 * squeezed;
          });
      },
    },

    /* 忍耐派：序盤は選択肢とパスを温存し、終盤に連続札をまとめて処理する */
    patient: {
      id: "patient", style: "忍耐派", name: "家康", mark: "家", color: "#5a5a1e",
      desc: "序盤は相手を助けない札でしのぎ、パスと連続札を温存する。終盤に連続札で一気に出し切る。",
      choose(v, rng) {
        const me = v.players[v.me];
        const late = v.hand.length <= 5 || minOppHand(v) <= 3;
        if (late) {
          return decide(v, rng,
            (a) => 1 + 3.5 * a.unlockMine + 1.5 * a.chainMine - 0.8 * a.unlockOthers,
            () => (me.passesLeft >= 1 && v.hand.length > 2 ? -2 : -Infinity));
        }
        // 序盤：自分の連続札は温存（開かない）、だれも得しない札でしのぐ。相手を助けるしかなければパスで待つ
        return decide(v, rng,
          (a) => 1 - 0.8 * a.unlockMine - 0.3 * a.chainMine - 1.6 * a.unlockOthers + (a.closes ? 2.5 : 0),
          () => (me.passesLeft === v.rules.passes ? -0.3 : -6));   // 序盤に使うのは1回まで
      },
    },

    /* （テスト用）素直：出せる札の最初の1枚を出す。人間の代わりに使う */
    basic: {
      id: "basic", style: "素直", name: "素直", mark: "素", color: "#555", hidden: true,
      desc: "出せる札があれば最初の1枚を出す。",
      choose(v) {
        const L = legal(v);
        return L.length ? { type: "play", card: L[0] } : { type: "pass" };
      },
    },
  };

  /* 対戦で使う3性格（自由対戦では席を無作為に入れ替える） */
  const LINEUP = ["rush", "scheme", "patient"];

  function choose(view, aiId, rng) {
    const st = STRATEGIES[aiId] || STRATEGIES.rush;
    return st.choose(view, rng || Math.random);
  }

  root.HSV.AI = { STRATEGIES, LINEUP, evaluate, legal, choose };
})(typeof window !== "undefined" ? window : globalThis);
