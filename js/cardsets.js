/* History Sevens ― cardsets.js
 * 対戦に使う52枚（4地域×13枚）を決める。結果は Engine.makeDeck にそのまま渡せる形。
 *   fixed(data)              基本セット52枚（data/selection.json で選んだ固定の札）
 *   random(data, rng)        4地域の全札（data.pool）から各13枚を引き、年代順に1〜13番を振る
 *   build(data, mode, seed)  配り番号から決まる（同じ番号・同じ方式なら同じ52枚＝再戦できる）
 *
 * 引き方：地域ごとに同じ年の札を1枚にしぼり（どれを残すかは無作為）、年の古い順に並べて
 * 13の区間に等分し、各区間から1枚ずつ無作為に選ぶ。古代から現代まで偏りなく並び、同じ年は入らない。
 */
(function (root) {
  "use strict";
  const E = root.HSV.Engine;

  const MODES = Object.freeze({
    random: { id: "random", name: "毎回ちがうカード", desc: "500枚から、地域ごとに古代〜現代の13枚を引く" },
    fixed: { id: "fixed", name: "基本セット", desc: "いつも同じ52枚（v0.1 で試遊した札）" },
  });

  function fixed(data) {
    return { mode: "fixed", title: data.title || "基本セット", suits: data.suits, cards: data.cards, ranks: data.ranks, startRank: data.startRank };
  }

  function random(data, rng) {
    const R = data.ranks || 13;
    const cards = [];
    data.suits.forEach((s) => {
      const pool = E.shuffle(data.pool.filter((c) => c.suit === s.id), rng);
      const byYear = new Map();
      pool.forEach((c) => { if (!byYear.has(c.year)) byYear.set(c.year, c); });
      const uniq = Array.from(byYear.values()).sort((a, b) => a.year - b.year);
      const n = uniq.length;
      if (n < R) throw new Error(s.name + " の札が " + n + " 枚しかない（" + R + " 枚必要）");
      for (let k = 0; k < R; k++) {
        const lo = Math.floor(k * n / R), hi = Math.floor((k + 1) * n / R);
        const c = uniq[lo + Math.floor(rng() * (hi - lo))];
        cards.push(Object.assign({}, c, { rank: k + 1 }));
      }
    });
    return { mode: "random", title: "毎回ちがうカード", suits: data.suits, cards, ranks: R, startRank: data.startRank };
  }

  function build(data, mode, seed) {
    if (mode === "fixed") return fixed(data);
    return random(data, E.mulberry32(((seed >>> 0) ^ 0x9e3779b9) >>> 0));
  }

  /* 地域ごとの札の山の大きさ（説明・テスト用） */
  function poolStats(data) {
    return data.suits.map((s) => {
      const cs = data.pool.filter((c) => c.suit === s.id);
      return { suit: s.id, name: s.name, cards: cs.length, years: new Set(cs.map((c) => c.year)).size };
    });
  }

  root.HSV.CardSets = { MODES, fixed, random, build, poolStats };
})(typeof window !== "undefined" ? window : globalThis);
