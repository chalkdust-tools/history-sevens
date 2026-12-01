/* History Sevens ― 歴史をつなぐ ― engine.js
 * 七並べの規則だけを扱う（画面には触れない）。規則は「開発企画書 v0.2」2〜3章による。
 *   makeDeck(data)          カードデータ → 山札（不変）
 *   newGame(deck, opts)     起点札（各地域の7番）を場に置き、残り48枚を配る。先手は無作為
 *   act(g, action)          {type:"play", card} / {type:"pass"} を実行し、起きたことを返す
 *   publicView(g, p)        p から見える情報だけ（CPU はこれしか受け取らない）
 *   timeline / comparison   年表用（場に出た札だけ）
 * 状態 g は素のオブジェクト。変更は act() だけが行う。
 */
(function (root) {
  "use strict";

  const DEFAULT_RULES = Object.freeze({
    passes: 3,          // パスできる回数（回復なし）。使い切った後に出せないと脱落
  });

  // ---------- 乱数 ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function randomSeed() { return ((Math.random() * 2147483647) >>> 0) || 1; }
  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function fmtYear(y) { return y < 0 ? "前" + (-y) : String(y); }
  function err(code, msg) { const e = new Error(msg || code); e.code = code; return e; }

  // ---------- 山札 ----------
  function makeDeck(data) {
    const ranks = data.ranks || 13, startRank = data.startRank || 7;
    const suits = data.suits.map((s, i) => Object.freeze(Object.assign({ index: i }, s)));
    const sIndex = {}; suits.forEach((s) => { sIndex[s.id] = s.index; });
    const byId = {};
    const grid = suits.map(() => new Array(ranks + 2).fill(null));
    const cards = data.cards.map((c) => {
      const s = sIndex[c.suit];
      if (s === undefined) throw err("BAD_DATA", "地域が無い: " + c.suit);
      if (!(c.rank >= 1 && c.rank <= ranks)) throw err("BAD_DATA", "番号が範囲外: " + c.id);
      if (byId[c.id]) throw err("BAD_DATA", "同じ札が2枚: " + c.id);
      if (grid[s][c.rank]) throw err("BAD_DATA", "同じ位置に2枚: " + c.id);
      const card = Object.freeze(Object.assign({}, c, { s: s }));
      byId[c.id] = card; grid[s][c.rank] = c.id;
      return card;
    });
    suits.forEach((s, si) => {
      for (let r = 1; r <= ranks; r++) if (!grid[si][r]) throw err("BAD_DATA", s.name + " の " + r + " 番が無い");
      for (let r = 2; r <= ranks; r++) {
        if (!(byId[grid[si][r]].year > byId[grid[si][r - 1]].year)) throw err("BAD_DATA", s.name + " の年が古い順でない: " + r);
      }
    });
    return Object.freeze({ suits, cards, byId, grid: grid.map((g) => Object.freeze(g)), ranks, startRank, title: data.title || "", mode: data.mode || "fixed" });
  }

  // ---------- 対戦の開始 ----------
  /* opts: { seed, players: [{name, kind:"human"|"cpu", ai, mark}], rules } */
  function newGame(deck, opts) {
    opts = opts || {};
    const rules = Object.assign({}, DEFAULT_RULES, opts.rules || {});
    const seed = (opts.seed >>> 0) || randomSeed();
    const specs = opts.players || [{ name: "P1" }, { name: "P2" }, { name: "P3" }, { name: "P4" }];
    const n = specs.length;
    if (n < 2 || n > 6) throw err("BAD_PLAYERS", "人数は2〜6人");
    const rng = mulberry32(seed);
    const g = {
      v: 2, seed, rules, deck, n,
      players: specs.map((p, i) => ({
        i, name: p.name || "P" + (i + 1), kind: p.kind || "cpu", ai: p.ai || null, mark: p.mark || null,
        passesLeft: rules.passes, passesUsed: 0, played: 0,
        status: "play", place: 0, outAt: null,
      })),
      hands: specs.map(() => []),
      dealt: null,
      board: deck.suits.map(() => new Array(deck.ranks + 2).fill(null)),
      placed: {},
      neutral: [], neutralFrom: {},   // 脱落者の札（公開の中立札）でまだ置けないもの
      turn: 0, starter: 0, moveNo: 0, log: [],
      over: false, winner: null, endReason: null, ranking: null,
    };
    // 起点札（各地域の7番）は最初から場に置く
    deck.suits.forEach((s, si) => place(g, deck.grid[si][deck.startRank], null, "start"));
    // 残り48枚をシャッフルして配る
    const rest = shuffle(deck.cards.filter((c) => c.rank !== deck.startRank).map((c) => c.id), rng);
    rest.forEach((id, k) => { g.hands[k % n].push(id); });
    g.dealt = g.hands.map((h) => h.slice());
    // 先手は無作為、以後時計回り
    g.starter = g.turn = Math.floor(rng() * n);
    g.log.push({ t: "begin", starter: g.starter });
    return g;
  }

  function place(g, id, by, kind) {
    const c = g.deck.byId[id];
    g.board[c.s][c.rank] = id;
    g.placed[id] = { by, kind, move: g.moveNo, order: Object.keys(g.placed).length };
  }
  function removeFromHand(g, p, id) {
    const h = g.hands[p], k = h.indexOf(id);
    if (k < 0) throw err("NOT_IN_HAND", "手札にない札");
    h.splice(k, 1);
  }

  // ---------- 出せる札 ----------
  /* 場の連続区間の両端に隣り合う番号だけ置ける（場は常に7番を含む連続区間） */
  function playableOn(board, deck, id) {
    const c = deck.byId[id];
    if (!c) return false;
    const b = board[c.s];
    if (b[c.rank]) return false;
    return !!(b[c.rank - 1] || b[c.rank + 1]);
  }
  function isPlayable(g, id) { return playableOn(g.board, g.deck, id); }
  function legalCards(g, p) { return g.hands[p].filter((id) => isPlayable(g, id)); }
  /* 地域ごとの両端：場の区間 [lo, hi] と、次に置ける番号 */
  function ends(board, deck, s) {
    const b = board[s];
    let lo = deck.startRank, hi = deck.startRank;
    while (lo > 1 && b[lo - 1]) lo--;
    while (hi < deck.ranks && b[hi + 1]) hi++;
    return { lo, hi, next: [lo > 1 ? lo - 1 : null, hi < deck.ranks ? hi + 1 : null] };
  }
  function options(g, p) {
    const legal = legalCards(g, p), pl = g.players[p];
    return {
      legal, canPass: pl.passesLeft > 0,
      mustPass: !legal.length && pl.passesLeft > 0,
      mustPlay: legal.length > 0 && pl.passesLeft <= 0,
      willBeOut: !legal.length && pl.passesLeft <= 0,
    };
  }

  // ---------- 行動 ----------
  function act(g, action) {
    if (g.over) throw err("OVER", "対戦は終わっています");
    const p = g.turn, pl = g.players[p];
    if (action.p !== undefined && action.p !== p) throw err("NOT_YOUR_TURN", "手番ではありません");
    if (pl.status !== "play") throw err("NOT_ACTIVE", "この人は対戦を終えています");
    const ev = { p, type: action.type, auto: [] };
    if (action.type === "play") {
      const id = action.card;
      if (g.hands[p].indexOf(id) < 0) throw err("NOT_IN_HAND", "手札にない札");
      if (!isPlayable(g, id)) throw err("NOT_PLAYABLE", "まだつながらない札");
      removeFromHand(g, p, id);
      place(g, id, p, "play");
      pl.played++;
      ev.card = id;
      g.log.push({ t: "play", p, card: id, move: g.moveNo });
      ev.auto = placeNeutrals(g);
      if (!g.hands[p].length) { endGame(g, p, "empty"); ev.over = true; ev.win = true; }
    } else if (action.type === "pass") {
      if (pl.passesLeft > 0) {
        pl.passesLeft--; pl.passesUsed++;
        ev.left = pl.passesLeft;
        g.log.push({ t: "pass", p, left: pl.passesLeft, move: g.moveNo });
      } else {
        if (legalCards(g, p).length) throw err("MUST_PLAY", "パスを使い切っています。出せる札を出してください");
        ev.type = "out";
        ev.cards = eliminate(g, p);
        ev.auto = placeNeutrals(g);
      }
    } else {
      throw err("BAD_ACTION", "不明な行動: " + action.type);
    }
    g.moveNo++;
    if (!g.over) {
      const alive = g.players.filter((x) => x.status === "play");
      if (alive.length === 1) { endGame(g, alive[0].i, "survivor"); ev.over = true; }
      else g.turn = nextActive(g, p);
    }
    return ev;
  }

  /* 脱落：手札は公開の中立札になる（置けるものは placeNeutrals が自動で置く） */
  function eliminate(g, p) {
    const pl = g.players[p];
    const cards = g.hands[p].slice().sort((a, b) => g.deck.byId[a].s - g.deck.byId[b].s || g.deck.byId[a].rank - g.deck.byId[b].rank);
    pl.status = "out";
    pl.outAt = g.moveNo;
    cards.forEach((id) => { g.neutral.push(id); g.neutralFrom[id] = p; });
    g.hands[p] = [];
    g.log.push({ t: "out", p, cards: cards.slice(), move: g.moveNo });
    return cards;
  }

  /* 置ける中立札を、なくなるまで自動で置く（手番・パスは消費しない） */
  function placeNeutrals(g) {
    const placed = [];
    let found = true;
    while (found) {
      found = false;
      for (let k = 0; k < g.neutral.length; k++) {
        const id = g.neutral[k];
        if (isPlayable(g, id)) {
          g.neutral.splice(k, 1);
          place(g, id, g.neutralFrom[id], "neutral");
          placed.push(id);
          found = true;
          break;
        }
      }
    }
    if (placed.length) g.log.push({ t: "neutral", cards: placed.slice(), move: g.moveNo });
    return placed;
  }

  function nextActive(g, from) {
    for (let k = 1; k <= g.n; k++) {
      const q = (from + k) % g.n;
      if (g.players[q].status === "play") return q;
    }
    return -1;
  }

  /* 勝者が決まれば終了。参考順位：勝者 → 残っていた人（手札の少ない順） → 脱落した人（後に脱落した人が上） */
  function endGame(g, winner, reason) {
    g.over = true;
    g.winner = winner;
    g.endReason = reason;   // "empty"＝手札を出し切った / "survivor"＝ほかが全員脱落
    g.turn = -1;
    g.players[winner].status = "win";
    const others = g.players.filter((pl) => pl.i !== winner);
    const alive = others.filter((pl) => pl.status === "play")
      .sort((a, b) => g.hands[a.i].length - g.hands[b.i].length || a.i - b.i);
    const outs = others.filter((pl) => pl.status === "out").sort((a, b) => b.outAt - a.outAt);
    g.ranking = [winner].concat(alive.map((pl) => pl.i), outs.map((pl) => pl.i));
    g.ranking.forEach((p, k) => { g.players[p].place = k + 1; });
    alive.forEach((pl) => { pl.status = "left"; });
    g.log.push({ t: "end", winner, reason });
  }

  // ---------- 公開情報（CPU にはこれだけを渡す） ----------
  function publicView(g, p) {
    const log = g.log.map((e) => Object.assign({}, e, e.cards ? { cards: e.cards.slice() } : {}));
    return {
      deck: g.deck, rules: g.rules, me: p,
      hand: g.hands[p].slice(),
      board: g.board.map((row) => row.slice()),
      neutral: g.neutral.slice(),
      turn: g.turn, moveNo: g.moveNo, over: g.over,
      players: g.players.map((pl) => ({
        i: pl.i, name: pl.name, status: pl.status,
        passesLeft: pl.passesLeft, passesUsed: pl.passesUsed,
        handCount: g.hands[pl.i].length,
      })),
      log,
    };
  }

  // ---------- 年表（場に出た札だけ） ----------
  function timeline(g) {
    return Object.keys(g.placed).map((id) => {
      const c = g.deck.byId[id], pl = g.placed[id];
      return { card: c, suit: g.deck.suits[c.s], by: pl.by, kind: pl.kind, move: pl.move };
    }).sort((a, b) => a.card.year - b.card.year || a.card.s - b.card.s);
  }
  /* 地域横断の比較年表：年ごとに1行、列は地域。同じ年の出来事は同じ行 */
  function comparison(g) {
    const rows = [];
    timeline(g).forEach((x) => {
      let row = rows.length && rows[rows.length - 1].year === x.card.year ? rows[rows.length - 1] : null;
      if (!row) { row = { year: x.card.year, cells: g.deck.suits.map(() => []) }; rows.push(row); }
      row.cells[x.card.s].push(x);
    });
    return rows;
  }

  /* 検査（テスト用）：手札＋場＋中立札＝52枚・重複なし・場は地域ごとに7番を含む連続区間 */
  function audit(g) {
    const seen = {};
    let n = 0;
    const mark = (id, where) => { if (seen[id]) throw err("AUDIT", "重複 " + id + " " + where); seen[id] = 1; n++; };
    g.hands.forEach((h) => h.forEach((id) => mark(id, "hand")));
    g.neutral.forEach((id) => mark(id, "neutral"));
    g.board.forEach((row, s) => {
      row.forEach((id, r) => {
        if (!id) return;
        const c = g.deck.byId[id];
        if (c.s !== s || c.rank !== r) throw err("AUDIT", "位置ちがい " + id);
        mark(id, "board");
      });
      const e = ends(g.board, g.deck, s);
      for (let r = 1; r <= g.deck.ranks; r++) {
        const inRun = r >= e.lo && r <= e.hi;
        if (!!row[r] !== inRun) throw err("AUDIT", "場が連続していない " + g.deck.suits[s].name + " " + r);
      }
    });
    if (n !== g.deck.cards.length) throw err("AUDIT", "枚数 " + n);
    g.neutral.forEach((id) => { if (isPlayable(g, id)) throw err("AUDIT", "置ける中立札が残っている " + id); });
    return true;
  }

  root.HSV = root.HSV || {};
  root.HSV.Engine = {
    DEFAULT_RULES, mulberry32, randomSeed, shuffle, fmtYear,
    makeDeck, newGame, act, isPlayable, playableOn, legalCards, ends, options,
    nextActive, publicView, timeline, comparison, audit,
  };
})(typeof window !== "undefined" ? window : globalThis);
