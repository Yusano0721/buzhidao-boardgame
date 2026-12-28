/* 《不知道》UI 增强层：纯展示，不触碰游戏逻辑。
 * app.js / pages_app.js 在渲染模板中调用 BZUI.oppStats / BZUI.myStats / BZUI.avatar，
 * 并在每次 render() 末尾调用 BZUI.enhance(gs, me)。
 */
(function () {
  "use strict";

  const esc = (s) =>
    String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function hashHue(str) {
    let h = 0;
    for (const ch of String(str || "")) h = (h * 31 + ch.codePointAt(0)) >>> 0;
    return h % 360;
  }

  function pips(cur, max, kind) {
    const total = Math.max(cur, max, 0);
    let html = "";
    for (let i = 0; i < total; i++) html += `<i class="pip ${i < cur ? "on" : ""}"></i>`;
    const low = kind === "hp" && cur > 0 && cur <= 2 ? " low" : "";
    return `<span class="pips pips-${kind}${low}">${html}</span>`;
  }

  function avatar(p, size) {
    const ch = Array.from((p.name || "?").trim())[0] || "?";
    return `<span class="avatar ${p.is_ai ? "is-ai" : ""} ${size || ""}" style="--hue:${hashHue(p.id || p.name)}">${esc(ch)}</span>`;
  }

  function coreStats(p) {
    return `
      <span class="stat stat-hp" title="生命 ${p.hp}/${p.max_hp}"><b class="stat-ico">♥</b>${pips(p.hp, p.max_hp, "hp")}<em>${p.hp}</em></span>
      <span class="stat stat-armor" title="护甲 ${p.armor}/${p.max_armor}"><b class="stat-ico">⛨</b>${pips(p.armor, p.max_armor, "armor")}<em>${p.armor}</em></span>
      <span class="stat stat-coin" title="金币"><b class="coin-ico"></b><em>${p.coins}</em></span>`;
  }

  function oppStats(p) {
    return `<div class="stat-row" data-pid="${esc(p.id)}">${coreStats(p)}</div>`;
  }

  function myStats(me, f, handCostSum, isMyTurn) {
    const used = f.item_plays_used || 0;
    const limit = f.item_plays_limit || 1;
    const teamBadge = me.team
      ? ` <span class="badge ${me.team === "blue" ? "badge-team-blue" : "badge-team-red"}">${me.team === "blue" ? "蓝队" : "红队"}</span>`
      : "";
    return `
      <span class="me-plate" data-pid="${esc(me.id)}">${avatar(me, "lg")}${esc(me.name)}${teamBadge}${isMyTurn ? ' <span class="badge badge-turn">你的回合</span>' : ""}</span>
      ${coreStats(me)}
      <span class="stat-mini ${used >= limit ? "warn" : ""}" title="本回合已出非能力牌 / 上限">出牌 <b>${used}/${limit}</b></span>
      <span class="stat-mini" title="手牌价格总和（凑齐13可触发【13点】）">总价 <b>${handCostSum}</b></span>`;
  }

  /* ---------------- render 后增强 ---------------- */
  const mem = { stats: {}, turnKey: null, diceKey: null };
  const PHASES = [
    ["start", "起始"],
    ["prepare", "准备"],
    ["shop", "商店"],
    ["action", "行动"],
  ];

  function phaseTrack(phase) {
    const idx = PHASES.findIndex(([k]) => k === phase);
    return PHASES.map(([k, label], i) => {
      let cls = "";
      if (i === idx) cls = "current";
      else if (i < idx) cls = k === "shop" ? "skipped" : "done";
      if (k === "shop" && phase === "action") cls = "done"; // 无法区分是否开过店，统一视为已过
      return `${i ? '<span class="phase-link"></span>' : ""}<span class="phase-step ${cls}"><span class="dot"></span>${label}</span>`;
    }).join("");
  }

  function ensureBanner() {
    let el = document.getElementById("turnBanner");
    if (!el) {
      el = document.createElement("div");
      el.id = "turnBanner";
      el.className = "turn-banner";
      el.innerHTML = '<div class="turn-banner-inner"></div>';
      document.body.appendChild(el);
    }
    return el;
  }

  function showBanner(title, sub) {
    const el = ensureBanner();
    el.querySelector(".turn-banner-inner").innerHTML = `${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ""}`;
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
  }

  function floatNum(anchor, text, cls) {
    const host = anchor.closest(".opponent-card, .player-dock") || anchor;
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    const a = anchor.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    const n = document.createElement("span");
    n.className = `float-num ${cls}`;
    n.textContent = text;
    n.style.left = `${a.left - h.left + a.width / 2 - 10 + (Math.random() * 16 - 8)}px`;
    n.style.top = `${a.top - h.top - 6}px`;
    host.appendChild(n);
    setTimeout(() => n.remove(), 1400);
  }

  function diffStats(gs) {
    gs.players.forEach((p) => {
      const prev = mem.stats[p.id];
      mem.stats[p.id] = { hp: p.hp, armor: p.armor, coins: p.coins };
      if (!prev) return;
      const row = document.querySelector(`[data-pid="${CSS.escape(String(p.id))}"]`);
      if (!row) return;
      const scope = row.closest(".opponent-card, .player-dock") || row;
      const pick = (sel) => scope.querySelector(sel) || row;
      const dHp = p.hp - prev.hp, dAr = p.armor - prev.armor, dCo = p.coins - prev.coins;
      if (dHp) floatNum(pick(".stat-hp"), `${dHp > 0 ? "+" : ""}${dHp}`, dHp > 0 ? "hp-up" : "hp-down");
      if (dAr) floatNum(pick(".stat-armor"), `${dAr > 0 ? "+" : ""}${dAr}`, "armor");
      if (dCo) floatNum(pick(".stat-coin"), `${dCo > 0 ? "+" : ""}${dCo}`, "coin");
      if (dHp < 0) {
        scope.classList.remove("hit-shake");
        void scope.offsetWidth;
        scope.classList.add("hit-shake");
      }
    });
  }

  function enhance(gs, me) {
    if (!gs || !me) return;
    const isMyTurn = gs.current_player_id === me.id && gs.phase !== "game_over";
    document.body.classList.toggle("bz-my-turn", isMyTurn);

    // 中央舞台：阶段条 + 状态类
    const stage = document.getElementById("centerStage");
    if (stage) {
      stage.classList.toggle("stage-over", gs.phase === "game_over");
      stage.classList.toggle("stage-shop", gs.phase === "shop");
      if (gs.phase !== "game_over" && !stage.querySelector(".phase-track")) {
        const t = document.createElement("div");
        t.className = "phase-track";
        t.innerHTML = phaseTrack(gs.phase);
        stage.prepend(t);
      }
    }

    // 扇形手牌
    const hand = document.getElementById("myHandCards");
    if (hand) {
      const cards = Array.from(hand.children).filter((c) => c.classList.contains("game-card"));
      hand.classList.toggle("fan", cards.length > 0);
      const mid = (cards.length - 1) / 2;
      cards.forEach((c, i) => {
        const off = i - mid;
        c.style.setProperty("--off", off.toFixed(2));
        c.style.setProperty("--abs", Math.abs(off).toFixed(2));
        c.style.zIndex = String(i + 1);
        c.style.animationDelay = `${i * 0.04}s`;
      });
    }

    // 骰子
    const dice = document.getElementById("diceWidget");
    if (dice && gs.last_dice) {
      const key = JSON.stringify(gs.last_dice) + gs.version;
      if (key !== mem.diceKey && mem.diceKey !== null) {
        dice.classList.remove("roll");
        void dice.offsetWidth;
        dice.classList.add("roll");
      }
      mem.diceKey = key;
    }

    // 回合横幅
    const turnKey = `${gs.turn_number}|${gs.current_player_id}|${me.id}`;
    if (turnKey !== mem.turnKey) {
      const first = mem.turnKey === null;
      mem.turnKey = turnKey;
      if (gs.phase === "game_over") {
        /* 结算由舞台显示 */
      } else if (isMyTurn) {
        showBanner("你的回合", `第 ${gs.turn_number} 回合`);
      } else if (!first) {
        const cur = gs.players.find((p) => p.id === gs.current_player_id);
        if (cur) showBanner(`${cur.name} 的回合`, `第 ${gs.turn_number} 回合`);
      }
    }

    diffStats(gs);
  }

  function reset() {
    mem.stats = {};
    mem.turnKey = null;
    mem.diceKey = null;
    document.body.classList.remove("bz-my-turn");
  }

  window.BZUI = { avatar, oppStats, myStats, enhance, reset, pips };
})();
