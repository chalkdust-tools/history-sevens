/* History Sevens ― view.js
 * 画面の組み立てだけを行う（規則の判断は Engine、進行は app.js）。
 * 状態 g と表示用の ui を受け取り、DOM を作り直す。デザイン変更はこのファイルと css/style.css で済む。
 */
(function (root) {
  "use strict";
  const E = root.HSV.Engine;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const yr = (y) => E.fmtYear(y);

  function pips(left, total) {
    let s = "";
    for (let k = 0; k < total; k++) s += k < left ? "●" : "○";
    return s;
  }
  function nameOf(g, p, human) { return p === human ? "あなた" : g.players[p].name; }
  function statusText(pl) {
    return { win: "勝ち", out: "脱落", left: "残り" }[pl.status] || "";
  }
  /* 場の札の出どころ */
  function sourceText(g, pl, human) {
    if (pl.kind === "start") return "起点";
    if (pl.kind === "neutral") return "中立（" + nameOf(g, pl.by, human) + "の札）";
    return nameOf(g, pl.by, human);
  }
  function sourceMark(g, pl) {
    if (pl.kind === "start") return "起";
    if (pl.kind === "neutral") return "中";
    return g.players[pl.by].mark || g.players[pl.by].name.charAt(0);
  }

  // ---------- 相手の席 ----------
  function seats(g, ui) {
    $("seats").innerHTML = g.players.filter((pl) => pl.kind !== "human").map((pl) => {
      const n = g.hands[pl.i].length;
      const cls = ["seat"];
      if (g.turn === pl.i && !g.over) cls.push("turn");
      if (pl.status !== "play") cls.push("st-" + pl.status);
      const bub = ui.bubbles[pl.i];
      const st = root.HSV.AI.STRATEGIES[pl.ai] || {};
      const sp = ui.speech && ui.speech[pl.i];
      if (pl.status === "win") cls.push("mood-win");
      else if (g.over && g.winner === ui.human) cls.push("mood-lose");
      if (sp) cls.push("speaking");
      const rival = ui.rival === pl.ai;
      return `<div class="${cls.join(" ")}" data-p="${pl.i}">
        <div class="face" style="--pc:${st.color || "#444"}">${root.HSV.Characters.portrait(pl.ai) || esc(pl.mark || "")}</div>
        ${sp ? `<div class="speech" role="status">${esc(sp.text)}</div>` : ""}
        <div class="seat-main">
          <div class="who"><span class="nm">${esc(pl.name)}</span><span class="style">${esc(st.style || "")}</span>
            ${rival ? `<span class="rival" title="あなたに最も勝ち越している相手">宿敵</span>` : ""}
            ${statusText(pl) ? `<span class="badge">${esc(statusText(pl))}</span>` : ""}</div>
          <div class="meta"><span class="cnt" aria-label="手札${n}枚"><i class="back"></i>×${n}</span>
            <span class="pips" title="パス残り${pl.passesLeft}回" aria-label="パス残り${pl.passesLeft}回">${pips(pl.passesLeft, g.rules.passes)}</span></div>
          <div class="bubble ${bub ? bub.cls || "" : ""}">${bub ? esc(bub.text) : ""}</div>
        </div>
      </div>`;
    }).join("");
  }

  // ---------- 場（1マス） ----------
  function cellHtml(g, ui, cid, extraCls) {
    const d = g.deck, c = d.byId[cid], s = d.suits[c.s], pl = g.placed[cid], human = ui.human;
    const cls = ["cell"].concat(extraCls || []);
    if (c.rank === d.startRank) cls.push("seven");
    let inner, label;
    let style = "";
    if (pl) {
      cls.push("placed", "k-" + pl.kind);
      const ch = ui.chain ? ui.chain[cid] : undefined;
      // 連鎖の強調：最初の描画だけ動かし、その後は静かな輪だけ残す（描き直しで動きをくり返さない）
      // 並ぶ時刻（--dl）は音と同じ計算：最初の札まで chainLead、以後 chainStep ごと
      let order = "";
      if (typeof ch === "number") {
        cls.push("t" + (ui.chainTier || 1));
        if (ui.chainFresh) { cls.push("chain"); style = `;--dl:${(ui.chainLead || 0) + ch * (ui.chainStep || 0)}ms`; } else cls.push("chained");
        order = `<i class="cn" aria-hidden="true">${ch + 1}</i>`;
      } else if (ui.flash && ui.flash[cid]) cls.push("new");
      if (ui.trigger === cid) cls.push(ui.chainFresh ? "trigger" : "trigger-was");
      if (ui.last === cid) cls.push("last");
      inner = `<span class="no">${c.rank}</span><b class="y">${yr(c.year)}</b><span class="lb">${esc(c.label)}</span>` +
        `<i class="by" title="${esc(sourceText(g, pl, human))}">${esc(sourceMark(g, pl))}</i>` + order;
      label = `${s.name} ${c.rank}番 ${yr(c.year)}年 ${c.label}（${sourceText(g, pl, human)}）`;
    } else {
      const open = E.isPlayable(g, cid);
      if (open) cls.push("open");
      const myTurn = !g.over && g.turn === human;
      const mine = g.hands[human] && g.hands[human].indexOf(cid) >= 0;
      if (open && mine && ui.hint && myTurn) cls.push("mine");
      if (ui.sel === cid) cls.push("target");
      inner = `<span class="no">${c.rank}</span><span class="y ghost">${yr(c.year)}</span>`;
      label = `${s.name} ${c.rank}番 ${yr(c.year)}年の札（まだ出ていない${open ? "・ここに置ける" : ""}）`;
    }
    return `<button type="button" class="${cls.join(" ")}" data-id="${cid}" style="--c:${s.color};--hc:${c.rank + 1};--hr:${c.s + 1}${style}" aria-label="${esc(label)}">${inner}</button>`;
  }

  /* 中立札の連鎖の説明（場の上に短く出す） */
  let bannerTimer = 0;
  function chainBanner(html, ms, tier) {
    const b = $("chainBanner");
    clearTimeout(bannerTimer);
    if (!html) { b.hidden = true; return; }
    b.innerHTML = html;
    b.hidden = false;
    b.className = "chain-banner t" + (tier || 1);
    void b.offsetWidth; b.classList.add("show");
    bannerTimer = setTimeout(() => { b.hidden = true; }, ms || 3200);
  }
  /* 連鎖の枚数を数え上げる（札が1枚並ぶたびに呼ばれる） */
  function chainCount(k) {
    const c = document.querySelector("#chainBanner .cb-count");
    if (!c) return;
    c.textContent = k;
    c.classList.remove("bump"); void c.offsetWidth; c.classList.add("bump");
  }

  /* 勝敗の演出（場の上に重ねる。null で消す） */
  function finale(html, cls) {
    const f = $("finale");
    if (!html) { f.hidden = true; f.innerHTML = ""; return; }
    f.className = "finale " + (cls || "");
    f.innerHTML = html;
    f.hidden = false;
  }

  /* 全体表示：地域ごとに1行、7番を中央に左右へ */
  function board(g, ui) {
    const d = g.deck, parts = [];
    d.suits.forEach((s, si) => {
      parts.push(`<div class="rhead" style="--c:${s.color};--hr:${si + 1}"><span class="mk">${esc(s.mark)}</span><span class="rn">${esc(s.name)}</span></div>`);
      for (let r = 1; r <= d.ranks; r++) parts.push(cellHtml(g, ui, d.grid[si][r]));
    });
    $("board").innerHTML = parts.join("");
  }

  /* 小さい画面：地域ごとに「次に置ける札・両端の札・間の枚数」だけを見せる */
  function boardEnds(g, ui) {
    const d = g.deck;
    $("boardEnds").innerHTML = d.suits.map((s, si) => {
      const e = E.ends(g.board, d, si);
      const slot = (r, side) => (r ? cellHtml(g, ui, d.grid[si][r], ["slot", side]) : `<div class="cell edge ${side}" aria-hidden="true">端</div>`);
      const mid = e.hi - e.lo - 1;
      let center;
      if (e.lo === e.hi) center = cellHtml(g, ui, d.grid[si][e.lo], ["wide"]);
      else {
        center = cellHtml(g, ui, d.grid[si][e.lo], ["endcard"]) +
          `<div class="between" aria-label="間に${mid}枚">${mid > 0 ? "…" + mid + "枚…" : "‐"}</div>` +
          cellHtml(g, ui, d.grid[si][e.hi], ["endcard"]);
      }
      return `<div class="erow" style="--c:${s.color}">
        <div class="ehead" title="${esc(s.name)}"><span class="mk">${esc(s.mark)}</span><span class="rn">${esc(s.short || s.name)}</span><span class="span">${e.hi - e.lo + 1}/13</span></div>
        <div class="estrip">${slot(e.next[0], "lside")}${center}${slot(e.next[1], "rside")}</div></div>`;
    }).join("");
  }

  // ---------- 中立札 ----------
  function neutral(g, ui) {
    const el = $("neutral");
    if (!g.neutral.length) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    const d = g.deck;
    el.innerHTML = `<span class="nt-h">公開の中立札<small>（脱落した人の札。つながると自動で並ぶ）</small></span>` + g.neutral.slice()
      .sort((a, b) => d.byId[a].s - d.byId[b].s || d.byId[a].rank - d.byId[b].rank)
      .map((id) => {
        const c = d.byId[id], s = d.suits[c.s];
        return `<button type="button" class="nchip" data-id="${id}" style="--c:${s.color}" title="${esc(c.title)}">${esc(s.mark)}${c.rank} ${yr(c.year)}</button>`;
      }).join("");
  }

  // ---------- 手札 ----------
  function hand(g, ui) {
    const d = g.deck, el = $("hand"), p = ui.human;
    const myTurn = !g.over && g.turn === p;
    const ids = g.hands[p].slice().sort((a, b) => d.byId[a].s - d.byId[b].s || d.byId[a].rank - d.byId[b].rank);
    if (!ids.length) {
      const pl = g.players[p];
      el.innerHTML = `<div class="hand-empty">${pl.status === "win" ? "勝ち！" : pl.status === "out" ? "脱落しました（手札は中立札になりました）" : ""}</div>`;
      return;
    }
    el.innerHTML = ids.map((cid) => {
      const c = d.byId[cid], s = d.suits[c.s];
      const cls = ["card"];
      const can = E.isPlayable(g, cid);
      if (can && ui.hint && myTurn) cls.push("can");
      if (ui.sel === cid) cls.push("sel");
      return `<button type="button" class="${cls.join(" ")}" data-id="${cid}" style="--c:${s.color}" aria-pressed="${ui.sel === cid}"
        aria-label="${esc(s.name + " " + c.rank + "番 " + yr(c.year) + "年 " + c.label + (can && ui.hint ? "（出せる）" : ""))}">
        <span class="band"><span class="bm">${esc(s.mark)}</span><span class="bn">${esc(s.short || "")}</span><span class="rk">${c.rank}</span></span>
        <b class="y">${yr(c.year)}</b><span class="lb">${esc(c.label)}</span></button>`;
    }).join("");
  }

  // ---------- 自分の情報・操作 ----------
  function meBar(g, ui) {
    const p = ui.human, pl = g.players[p], d = g.deck;
    const myTurn = !g.over && g.turn === p && pl.status === "play";
    const o = myTurn ? E.options(g, p) : null;
    let status;
    if (g.over) status = g.winner === p ? "あなたの勝ち" : "対戦終了";
    else if (pl.status === "out") status = "脱落";
    else if (myTurn) status = o.willBeOut ? "出せる札もパスもありません" : o.mustPass ? "出せる札がありません" : o.mustPlay ? "パスなし・出すしかない" : "あなたの番";
    else status = g.players[g.turn].name + " の番";
    $("meInfo").innerHTML = `<span class="turnflag ${myTurn ? "on" : ""}">${esc(status)}</span>
      <span class="pips" aria-label="パス残り${pl.passesLeft}回">パス ${pips(pl.passesLeft, g.rules.passes)}</span>`;
    const info = ui.info ? d.byId[ui.info] : null;
    if (info) {
      const s = d.suits[info.s], placed = g.placed[info.id];
      const known = placed || g.hands[p].indexOf(info.id) >= 0 || g.neutral.indexOf(info.id) >= 0;
      const notYet = !placed && !g.over && g.hands[p].indexOf(info.id) >= 0 && !E.isPlayable(g, info.id);
      $("detail").innerHTML = `<span class="chip" style="--c:${s.color}">${esc(s.name)} ${info.rank}番</span>` +
        (notYet ? `<span class="ng">まだつながらない</span>` : "") +
        `<b>${yr(info.year)}年</b> <span class="tt">${known ? esc(info.title) : "の札はまだ場に出ていません"}</span>`;
    } else {
      // 自分の番の案内：いま何ができるかを一言で（はじめての人がパスと脱落のしくみで迷わないように）
      let hint = "";
      if (myTurn) {
        if (o.willBeOut) hint = "出せる札もパスもありません。「脱落する」を押すと、手札は公開の中立札になります";
        else if (!o.legal.length) hint = `出せる札がありません。「パス」を押してください（パスは残り${pl.passesLeft}回）`;
        else if (o.mustPlay) hint = "パスを使い切りました。光っている札から1枚出してください";
        else hint = "手札を選んで「出す」。2回たたくとすぐ出せます";
      }
      $("detail").innerHTML = hint ? `<span class="hint">${hint}</span>` : "";
    }
    const bp = $("btnPlay"), bs = $("btnPass");
    bp.disabled = !(myTurn && ui.sel && E.isPlayable(g, ui.sel));
    if (myTurn && o.willBeOut) {
      bs.textContent = "脱落する"; bs.disabled = false; bs.className = "act pass urgent";
    } else {
      bs.textContent = "パス（残り" + pl.passesLeft + "）";
      bs.disabled = !(myTurn && pl.passesLeft > 0);
      bs.className = "act pass" + (myTurn && o.mustPass ? " urgent" : "");
    }
  }

  function log(lines) {
    $("log").innerHTML = lines.slice(-2).map((l) => `<div class="ln">${l}</div>`).join("");
  }

  // ---------- 通知 ----------
  let toastTimer = 0;
  function toast(msg, ms) {
    const t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || 2200);
  }

  // ---------- 小窓 ----------
  let lastFocus = null, onClose = null;
  function openModal(title, bodyHtml, footHtml, opts) {
    opts = opts || {};
    lastFocus = document.activeElement;
    onClose = opts.onClose || null;
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = bodyHtml;
    $("modalFoot").innerHTML = footHtml || "";
    $("modal").className = "modal" + (opts.wide ? " wide" : "");
    $("modal").hidden = false;
    $("app").setAttribute("inert", "");
    $("modalBody").scrollTop = 0;
    ($("modal").querySelector("[data-autofocus]") || $("modalClose")).focus();
  }
  function closeModal() {
    if ($("modal").hidden) return;
    $("modal").hidden = true;
    $("app").removeAttribute("inert");
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
    const cb = onClose; onClose = null;
    if (cb) cb();
  }
  function modalOpen() { return !$("modal").hidden; }

  // ---------- 年表（場に出た札だけ） ----------
  function timelineHtml(g, tab, human) {
    const t = E.timeline(g);
    const tabs = `<div class="tabs" role="tablist">
      <button type="button" role="tab" data-tab="region" aria-selected="${tab === "region"}" class="tab ${tab === "region" ? "on" : ""}">地域別年表</button>
      <button type="button" role="tab" data-tab="compare" aria-selected="${tab === "compare"}" class="tab ${tab === "compare" ? "on" : ""}">比較年表</button></div>`;
    const mineN = t.filter((x) => x.by === human && x.kind === "play").length;
    const note = `<p class="tl-note">場に出た${t.length}枚だけを表示しています（まだ出ていない札は入れていません）。★ はあなたが出した札（${mineN}枚）、<span class="kmark k-neutral">中</span> は脱落者の札が自動で並んだ中立札、<span class="kmark k-start">起</span> は起点。</p>`;
    let body;
    if (tab === "compare") {
      const rows = E.comparison(g);
      body = `<div class="cmp-detail" id="tlDetail">札をたたくと解説が出ます。</div>
        <div class="cmp-wrap"><table class="cmp"><thead><tr><th class="cy">年</th>${g.deck.suits.map((s) => `<th style="--c:${s.color}"><span class="mk">${esc(s.mark)}</span>${esc(s.short || s.name)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map((row) => `<tr><th class="cy">${yr(row.year)}</th>${row.cells.map((list) => `<td>${list.map((x) =>
          `<button type="button" class="cmp-card k-${x.kind} ${x.by === human && x.kind === "play" ? "mine" : ""}" data-tl="${x.card.id}" style="--c:${x.suit.color}">${x.by === human && x.kind === "play" ? "★" : ""}${esc(x.card.label)}${x.kind === "neutral" ? `<span class="kmark k-neutral">中</span>` : x.kind === "start" ? `<span class="kmark k-start">起</span>` : ""}</button>`).join("")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    } else {
      body = `<div class="tl-regions">` + g.deck.suits.map((s, si) => {
        const rows = t.filter((x) => x.card.s === si).sort((a, b) => a.card.rank - b.card.rank);
        return `<section class="tl-region" style="--c:${s.color}"><h3><span class="mk">${esc(s.mark)}</span>${esc(s.name)}<small>${rows.length}/13枚</small></h3>
          <ol class="tl">${rows.map((x) => {
            const mine = x.by === human && x.kind === "play";
            return `<li class="tl-item ${mine ? "mine" : ""} k-${x.kind}" style="--c:${s.color}"><details><summary>
              <span class="no">${x.card.rank}</span><b class="y">${yr(x.card.year)}</b><span class="lb">${esc(x.card.label)}</span>
              <span class="who">${mine ? "★ " : ""}${esc(sourceText(g, g.placed[x.card.id], human))}</span></summary>
              <div class="tl-desc"><div class="tt">${esc(x.card.title)}</div><div>${esc(x.card.desc)}</div></div></details></li>`;
          }).join("")}</ol></section>`;
      }).join("") + `</div>`;
    }
    return tabs + note + body;
  }
  function tlDetailHtml(g, id, human) {
    const c = g.deck.byId[id], s = g.deck.suits[c.s], pl = g.placed[id];
    return `<span class="chip" style="--c:${s.color}">${esc(s.name)} ${c.rank}番</span><b>${yr(c.year)}年</b> ${esc(c.title)}<br><small>${esc(c.desc)}（${esc(sourceText(g, pl, human))}）</small>`;
  }

  root.HSV.View = {
    $, esc, yr, pips, seats, board, boardEnds, neutral, hand, meBar, log, toast, chainBanner, chainCount, finale,
    openModal, closeModal, modalOpen, timelineHtml, tlDetailHtml, nameOf, statusText, sourceText,
  };
})(window);
