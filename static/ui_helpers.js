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
      ? ` <span class="badge ${me.team === "blue" ? "badge-team-blue" : "badge-team-red"}">${me.team === "blue" ? "● 蓝队" : "◆ 红队"}</span>`
      : "";
    return `
      <span class="me-plate" data-pid="${esc(me.id)}">${avatar(me, "lg")}${esc(me.name)}${teamBadge}${isMyTurn ? ' <span class="badge badge-turn">你的回合</span>' : ""}</span>
      ${coreStats(me)}
      <span class="stat-mini ${used >= limit ? "warn" : ""}" title="本回合已出非能力牌 / 上限">出牌 <b>${used}/${limit}</b></span>
      <span class="stat-mini" title="手牌价格总和（凑齐13可触发【13点】）">总价 <b>${handCostSum}</b></span>`;
  }

  /* ---------------- render 后增强（含音效 + 13点/顺子高亮） ---------------- */
  const mem = {
    stats: {},
    turnKey: null,
    diceKey: null,
    diceSeen: false,
    diceHideTimer: null,
    diceRollTimer: null,
    bannerTimer: null,
    lastLogText: null,
    gameOverPlayed: false,
  };

  function findArithmeticTripleIndices(costs) {
    const items = costs.map((v, i) => ({ v: Number(v || 0), i })).sort((a, b) => a.v - b.v);
    for (let a = 0; a < items.length; a++) {
      for (let b = a + 1; b < items.length; b++) {
        const target = items[b].v + (items[b].v - items[a].v);
        for (let c = b + 1; c < items.length; c++) {
          if (items[c].v === target) {
            return new Set([items[a].i, items[b].i, items[c].i]);
          }
        }
      }
    }
    return null;
  }

  function enhanceCombos(me) {
    const handZone = document.querySelector(".hand-zone");
    const handEl = document.getElementById("myHandCards");
    if (!handZone || !handEl || !me) return;
    const oldBar = handZone.querySelector(".combo-hints");
    if (oldBar) oldBar.remove();
    handEl.classList.remove("combo-13-ready");

    const has13 = (me.abilities || []).some((a) => a.id === "ability_13dian");
    const hasShunzi = (me.abilities || []).some((a) => a.id === "ability_shunzi");
    if (!has13 && !hasShunzi) return;

    const pills = [];
    const cards = me.hand || [];
    const sum = cards.reduce((s, c) => s + (Number(c.cost) || 0), 0);

    if (has13) {
      if (sum === 13) {
        handEl.classList.add("combo-13-ready");
        pills.push(`<span class="combo-pill ready">✨ 【13点】已就绪！总价 13/13，下一张牌生效两次！</span>`);
      } else {
        const diffText = sum < 13 ? `差 ${13 - sum} 点` : `超出 ${sum - 13} 点`;
        pills.push(`<span class="combo-pill">✨ 【13点】当前总价 ${sum}/13（${diffText}）</span>`);
      }
    }

    if (hasShunzi) {
      const triple = findArithmeticTripleIndices(cards.map((c) => c.cost || 0));
      const domCards = Array.from(handEl.children).filter((el) => el.classList.contains("game-card"));
      if (triple) {
        pills.push(`<span class="combo-pill shunzi-ready">🃏 【顺子】已激活！已标亮等差三张牌（赚钱额外 +1 金）</span>`);
        domCards.forEach((el, idx) => {
          if (triple.has(idx)) el.classList.add("combo-shunzi-hit");
        });
      } else {
        pills.push(`<span class="combo-pill">🃏 【顺子】尚未凑齐 3 张等差价格手牌</span>`);
      }
    }

    if (pills.length) {
      const bar = document.createElement("div");
      bar.className = "combo-hints";
      bar.innerHTML = pills.join("");
      handZone.insertBefore(bar, handEl);
    }
  }

  function playLogSfx(gs) {
    if (!window.BZSFX || !gs.logs || !gs.logs.length) return;
    const last = gs.logs[gs.logs.length - 1];
    const key = `${gs.turn_number}|${last.text}`;
    if (key === mem.lastLogText) return;
    const isFirst = mem.lastLogText === null;
    mem.lastLogText = key;
    if (isFirst) return;
    const txt = last.text || "";
    if (txt.includes("复活了队友")) window.BZSFX.revive();
    else if (txt.includes("不准") || txt.includes("取消") || txt.includes("鞭尸")) window.BZSFX.counter();
    else if (txt.includes("打出【")) window.BZSFX.card();
  }
  const PHASES = [
    ["start", "起始", "翻开本回合命运事件并结算，获得固定收入"],
    ["prepare", "准备", "三选一：赚钱 (+2金)、随机商店 (3道具+1能力) 或基础商店"],
    ["shop", "商店", "选购卡牌；可使用【借贷】或【折扣券】"],
    ["action", "行动", "二选一：赚钱或出牌（每回合限 1 张非能力牌，能力牌不限）"],
  ];

  function phaseTrack(gsOrPhase) {
    const phase = typeof gsOrPhase === "string" ? gsOrPhase : (gsOrPhase && gsOrPhase.phase);
    const openedShop = typeof gsOrPhase === "object" && gsOrPhase ? !!gsOrPhase.opened_shop_this_turn : false;
    const idx = PHASES.findIndex(([k]) => k === phase);
    return PHASES.map(([k, label, tip], i) => {
      let cls = "";
      if (i === idx) cls = "current";
      else if (i < idx) {
        if (k === "shop") cls = openedShop ? "done" : "skipped";
        else cls = "done";
      }
      const skipNote = k === "shop" && cls === "skipped" ? "（本回合已跳过商店）" : "";
      return `${i ? '<span class="phase-link"></span>' : ""}<span class="phase-step ${cls}" title="${esc(tip + skipNote)}"><span class="dot"></span>${label}</span>`;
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
    clearTimeout(mem.bannerTimer);
    mem.bannerTimer = setTimeout(() => el.classList.remove("show"), 1800);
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

  function triggerOnceClass(el, cls, ms) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    const key = `_tm_${cls}`;
    clearTimeout(el[key]);
    const clear = () => {
      clearTimeout(el[key]);
      el.classList.remove(cls);
    };
    el.addEventListener("animationend", clear, { once: true });
    el[key] = setTimeout(clear, ms);
  }

  function diffStats(gs) {
    let anyDmg = false, anyHeal = false, anyArmor = false, anyCoin = false;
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
        anyDmg = true;
        triggerOnceClass(scope, "hit-shake", 500);
      } else if (dHp > 0) anyHeal = true;
      if (dAr < 0) {
        triggerOnceClass(pick(".stat-armor"), "armor-break", 620);
      } else if (dAr > 0) anyArmor = true;
      if (dCo > 0) anyCoin = true;
    });
    if (window.BZSFX) {
      if (anyDmg) window.BZSFX.hit();
      else if (anyHeal) window.BZSFX.heal();
      else if (anyArmor) window.BZSFX.armor();
      else if (anyCoin) window.BZSFX.coin();
    }
  }

  function buildScoreboard(gs) {
    const players = gs.players || [];
    if (!players.length) return "";

    const awards = {};
    const addAward = (pid, label) => {
      if (!awards[pid]) awards[pid] = [];
      awards[pid].push(label);
    };

    const pickMax = (fn, minVal = 1) => {
      let best = null, bestV = minVal - 1;
      players.forEach((p) => {
        const v = fn(p);
        if (v > bestV) { bestV = v; best = p; }
      });
      return bestV >= minVal ? best : null;
    };

    const dmgKing = pickMax((p) => (p.stats && p.stats.damage_dealt) || 0, 1);
    if (dmgKing) addAward(dmgKing.id, "⚔️ 输出狂魔");

    const coinKing = pickMax((p) => (p.stats && p.stats.coins_earned) || 0, 1);
    if (coinKing) addAward(coinKing.id, "💰 桌游资本家");

    const counterKing = pickMax((p) => (p.stats && p.stats.counters_used) || 0, 1);
    if (counterKing) addAward(counterKing.id, "🚫 反制恶霸");

    const whipKing = pickMax((p) => (p.stats && p.stats.whipped_count) || 0, 1);
    if (whipKing) addAward(whipKing.id, "🪦 惨遭鞭尸王");

    const tankKing = pickMax((p) => (p.stats && p.stats.damage_taken) || 0, 1);
    if (tankKing) addAward(tankKing.id, "🛡️ 挨打之王");

    const dicePlayers = players.filter((p) => p.stats && p.stats.dice_rolls >= 2);
    if (dicePlayers.length >= 2) {
      dicePlayers.sort((a, b) => (b.stats.dice_sum / b.stats.dice_rolls) - (a.stats.dice_sum / a.stats.dice_rolls));
      addAward(dicePlayers[0].id, "🎲 天选欧皇");
      const last = dicePlayers[dicePlayers.length - 1];
      if (last.id !== dicePlayers[0].id) addAward(last.id, "🎲 非洲酋长");
    }

    const rows = players.map((p) => {
      const s = p.stats || {};
      const avgDice = s.dice_rolls > 0 ? `${(s.dice_sum / s.dice_rolls).toFixed(1)} (${s.dice_rolls}次)` : "—";
      const teamTag = p.team
        ? `<span class="badge ${p.team === "blue" ? "badge-team-blue" : "badge-team-red"}">${p.team === "blue" ? "● 蓝" : "◆ 红"}</span> `
        : "";
      const awHtml = (awards[p.id] || []).map((t, ai) => `<span class="award-chip award-flip" style="--ai:${ai}">${t}</span>`).join("");
      const isWin = (gs.game_mode === "2v2" && gs.winner_team && p.team === gs.winner_team) || gs.winner_id === p.id;
      return `
        <tr class="${isWin ? "row-winner" : ""}">
          <td>
            <div class="sb-player">${teamTag}<strong>${esc(p.name)}</strong>${isWin ? " 👑" : ""}</div>
            ${awHtml ? `<div class="sb-awards">${awHtml}</div>` : ""}
          </td>
          <td>${s.damage_dealt || 0}</td>
          <td>${s.damage_taken || 0}</td>
          <td>${s.coins_earned || 0}</td>
          <td>${s.cards_bought || 0}/${s.cards_played || 0}</td>
          <td>${avgDice}</td>
          <td>${s.counters_used || 0}${s.whipped_count ? ` / 🪦${s.whipped_count}` : ""}</td>
        </tr>
      `;
    }).join("");

    return `
      <div class="scoreboard-wrap">
        <div class="scoreboard-title">📊 本局战绩与趣味称号</div>
        <div class="scoreboard-scroll">
          <table class="scoreboard-table">
            <thead>
              <tr>
                <th>玩家 & 称号</th>
                <th>输出</th>
                <th>掉血</th>
                <th>赚金</th>
                <th>买/出牌</th>
                <th>掷骰均点</th>
                <th>反制/被鞭</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function initMobileLogToggle() {
    const col = document.querySelector(".log-column");
    const hdr = col && col.querySelector(".log-header");
    if (!col || !hdr || hdr.dataset.mobileBound) return;
    hdr.dataset.mobileBound = "1";
    hdr.addEventListener("click", () => {
      if (window.innerWidth <= 768) {
        col.classList.toggle("mobile-open");
      }
    });
  }

  function enhance(gs, me) {
    if (!gs || !me) return;
    initMobileLogToggle();
    const isMyTurn = gs.current_player_id === me.id && gs.phase !== "game_over";
    document.body.classList.toggle("bz-my-turn", isMyTurn);
    document.body.classList.toggle("blood-moon-active", !!gs.blood_moon_active);

    // 中央舞台：状态类（阶段条已由 render_shared 精确生成）
    const stage = document.getElementById("centerStage");
    if (stage) {
      stage.classList.toggle("stage-over", gs.phase === "game_over");
      stage.classList.toggle("stage-shop", gs.phase === "shop");
      if (gs.phase !== "game_over" && !stage.querySelector(".phase-track")) {
        const t = document.createElement("div");
        t.className = "phase-track";
        t.innerHTML = phaseTrack(gs);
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

    // 骰子（仅在新 seq 出现时展示、播放一次动画并在 2.8s 后自动隐藏；绝不拼接 gs.version）
    const dice = document.getElementById("diceWidget");
    if (dice) {
      if (!gs.last_dice) {
        if (!mem.diceSeen) mem.diceSeen = true;
        if (mem.diceKey === null) {
          clearTimeout(mem.diceHideTimer);
          clearTimeout(mem.diceRollTimer);
          dice.style.display = "none";
          dice.classList.remove("roll");
        }
      } else {
        const key = gs.last_dice.seq != null
          ? `seq:${gs.last_dice.seq}`
          : `${gs.turn_number}|${gs.last_dice.player_id}|${gs.last_dice.value}|${gs.last_dice.reason}`;
        if (!mem.diceSeen) {
          // 首次进房快照：仅记录当前骰子，不重复弹出历史动画
          mem.diceSeen = true;
          mem.diceKey = key;
          dice.style.display = "none";
          dice.classList.remove("roll");
        } else if (key !== mem.diceKey) {
          mem.diceKey = key;
          const face = document.getElementById("diceFace");
          const info = document.getElementById("diceInfo");
          if (face) face.textContent = `🎲 ${gs.last_dice.value}`;
          if (info) info.textContent = `${gs.last_dice.player_name} · ${gs.last_dice.reason}`;
          dice.style.display = "block";
          clearTimeout(mem.diceRollTimer);
          clearTimeout(mem.diceHideTimer);
          dice.classList.remove("roll");
          void dice.offsetWidth;
          dice.classList.add("roll");
          if (window.BZSFX) window.BZSFX.dice();
          mem.diceRollTimer = setTimeout(() => dice.classList.remove("roll"), 780);
          mem.diceHideTimer = setTimeout(() => {
            dice.classList.remove("roll");
            dice.style.display = "none";
          }, 2800);
        }
      }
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
        if (!first && window.BZSFX) window.BZSFX.turn();
      } else if (!first) {
        const cur = gs.players.find((p) => p.id === gs.current_player_id);
        if (cur) showBanner(`${cur.name} 的回合`, `第 ${gs.turn_number} 回合`);
      }
    }

    if (gs.phase === "game_over" && !mem.gameOverPlayed) {
      mem.gameOverPlayed = true;
      if (window.BZSFX) window.BZSFX.win();
    } else if (gs.phase !== "game_over") {
      mem.gameOverPlayed = false;
    }

    enhanceCombos(me);
    playLogSfx(gs);
    diffStats(gs);
  }

  function reset() {
    mem.stats = {};
    mem.turnKey = null;
    mem.diceKey = null;
    mem.diceSeen = false;
    mem.lastLogText = null;
    mem.gameOverPlayed = false;
    clearTimeout(mem.diceHideTimer);
    clearTimeout(mem.diceRollTimer);
    clearTimeout(mem.bannerTimer);
    const dice = document.getElementById("diceWidget");
    if (dice) {
      dice.classList.remove("roll");
      dice.style.display = "none";
    }
    const banner = document.getElementById("turnBanner");
    if (banner) banner.classList.remove("show");
    document.querySelectorAll(".hit-shake, .armor-break").forEach((el) => {
      el.classList.remove("hit-shake", "armor-break");
    });
    document.querySelectorAll(".float-num").forEach((el) => el.remove());
    document.body.classList.remove("bz-my-turn");
  }

  window.BZUI = { avatar, oppStats, myStats, enhance, reset, pips, scoreboard: buildScoreboard, phaseTrack, showBanner, hashHue };
})();
