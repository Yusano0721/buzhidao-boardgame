/* 《不知道》共享渲染与交互层 (BZRender)
 * 同时服务于服务端版 (app.js) 与 GitHub Pages 静态/MQTT 版 (pages_app.js)
 * 涵盖：增量渲染(E1)、统一渲染(E2)、点头像选目标(A1)、伤害预估(A2)、灰牌原因与反应角标(A3)、
 * 等待响应提示条(A4)、抽屉化挂起弹窗(A5)、出牌动画与最近出牌区(A6)、手牌悬停放大(A7)、
 * 结束行动防误触与超上限预警(A8)、分组着色可筛选战报(B1)、图标化状态(B2)、关键词高亮(B3)、
 * 紧凑能力区(B4)、对手席位分层(B5)、事件翻牌演出(B6)、精确阶段条(B7)、顶栏收纳(C1)、
 * 大厅重排与联动(C2)、终局庆典演出(C3)、新手引导(C4)、联机状态灯(C5)、快捷键(D1)、
 * 减少动效(D2)、色弱友好(D4)。
 */
(function () {
  "use strict";

  const BASIC_IDS = new Set(["item_xiaodao", "item_bengdai", "item_hujia"]);
  const REACTION_IDS = new Set(["item_buzhun", "item_guanqiantouzi", "item_yuchujingren"]);
  const SHOP_ONLY_IDS = new Set(["item_jiedai", "item_zhekouquan"]);
  const DAMAGE_IDS = new Set([
    "item_xiaodao", "item_zhadan", "item_dianju", "item_yishibishou",
    "item_shuangrenjujian", "item_kexuelao", "item_lunpandu",
    "item_wangzhesangzhong", "item_cijian", "item_jujian",
    "item_pindian", "item_caiquan", "item_kuojian", "item_shuangrenjian",
  ]);

  const FLAG_META = {
    smoke_prevent: { icon: "🐉", name: "神龙烟雾", desc: "下回合开始前防止下次受到的伤害" },
    sharp_bonus: { icon: "🔪", name: "磨刀石", desc: "下一次造成的伤害额外提高" },
    debt_due: { icon: "🏦", name: "借贷待还", desc: "下个回合结束时需偿还 4 金币" },
    chocolate_tokens: { icon: "🍫", name: "巧克力", desc: "积攒巧克力计数" },
    free_xiaodao_remaining: { icon: "⏱️", name: "幻世免费小刀", desc: "本回合剩余不计入出牌次数的小刀次数" },
    skip_action: { icon: "🚫", name: "乐不思蜀", desc: "将跳过行动阶段" },
    stargaze_next: { icon: "🔭", name: "观星", desc: "下回合可预知并调整事件" },
    temp_hp_loss: { icon: "⏳", name: "临时生命", desc: "下回合开始时将失去对应的临时生命" },
    alien_mod: { icon: "👽", name: "外星改造", desc: "可将能力牌视为其他手牌道具打出" },
    kuihua_mod: { icon: "📕", name: "葵花宝典", desc: "每回合可花 2 金币额外增加 1 次出牌" },
  };

  const GLOSSARY = {
    "伤害": "优先消耗护甲，超出部分扣除生命值",
    "失去生命": "无视护甲，直接扣除生命值",
    "护甲": "每 1 点护甲抵挡 1 点伤害并在抵挡后消耗",
    "不计入出牌次数": "打出此牌不消耗本回合 1 次非能力牌上限",
    "鞭尸": "大乱斗行动阶段弃 1 张带伤害的牌，压制阵亡幽灵 2 回合",
    "血月": "第 12 回合起所有伤害额外 +1",
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, "&#39;");
  }

  function loadPref(key, fallback) {
    try {
      const v = localStorage.getItem("bz_pref_" + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) {
      return fallback;
    }
  }

  function savePref(key, val) {
    try {
      localStorage.setItem("bz_pref_" + key, JSON.stringify(val));
    } catch (e) {}
  }

  function cardIcon(card) {
    const name = (card && card.name) || "";
    if (card && card.category === "ability") return "✨";
    if (name.includes("刀") || name.includes("剑") || name.includes("匕首") || name.includes("电锯")) return "⚔️";
    if (name.includes("护甲") || name.includes("盾") || name.includes("烟雾") || name.includes("沙防")) return "🛡️";
    if (name.includes("绷带") || name.includes("生命") || name.includes("治疗")) return "❤️";
    if (name.includes("骰") || name.includes("赌") || name.includes("拼点") || name.includes("猜拳") || name.includes("读博")) return "🎲";
    if (name.includes("不准") || name.includes("取消") || name.includes("乐不思蜀")) return "🚫";
    if (name.includes("借贷") || name.includes("折扣") || name.includes("垄断")) return "💰";
    if (name.includes("炸弹")) return "💣";
    if (name.includes("观星") || name.includes("幻世")) return "⏳";
    return "🃏";
  }

  function phaseLabel(phase) {
    return {
      start: "起始阶段",
      prepare: "准备阶段",
      shop: "商店采购",
      action: "行动阶段",
      ghost: "幽灵回合",
      game_over: "游戏结束",
    }[phase] || phase;
  }

  function detectCardRole(card) {
    if (!card) return "economy";
    if (card.category === "basic" || BASIC_IDS.has(card.id)) return "basic";
    if (card.category === "ability") return "ability";
    const t = `${card.name || ""} ${card.effect || ""}`;
    if (/不准|取消|乐不思蜀|语出惊人|灌铅/.test(t)) return "reaction";
    if (DAMAGE_IDS.has(card.id)) return "attack";
    if (/护甲|盾|烟雾|沙防/.test(t)) return "defense";
    if (/恢复|生命|治疗/.test(t)) return "heal";
    return "economy";
  }

  function highlightEffectHtml(text) {
    const escaped = escapeHtml(text || "");
    // 单遍替换，避免后续数字正则二次破坏已生成的 title 属性 HTML
    return escaped.replace(/(不计入出牌次数|失去生命|伤害|护甲|金币|生命|鞭尸|[+-]?\d+)/g, (m) => {
      if (/^[+-]?\d+$/.test(m)) {
        return `<strong class="kw-num">${m}</strong>`;
      }
      let cls = "kw-neutral";
      if (m === "伤害" || m === "失去生命" || m === "鞭尸") cls = "kw-dmg";
      else if (m === "护甲") cls = "kw-armor";
      else if (m === "金币") cls = "kw-coin";
      else if (m === "生命") cls = "kw-heal";
      else if (m === "不计入出牌次数") cls = "kw-free";
      const tip = GLOSSARY[m] ? ` title="${escapeAttr(GLOSSARY[m])}"` : "";
      return `<span class="kw ${cls}"${tip}>${m}</span>`;
    });
  }

  function teamBadgeHtml(team, isMate) {
    if (!team) return "";
    const isBlue = team === "blue";
    const shape = isBlue ? "●" : "◆";
    const label = isBlue ? "蓝队" : "红队";
    return `<span class="badge ${isBlue ? "badge-team-blue" : "badge-team-red"}">${shape} ${label}${isMate ? "·队友" : ""}</span>`;
  }

  // ============ 主控制器实例 ============
  function createRenderer(adapter) {
    const prefersReduced = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

    const ui = {
      useRawCardArt: loadPref("rawArt", false),
      reduceMotion: loadPref("reduceMotion", prefersReduced),
      logFilter: loadPref("logFilter", "all"),
      collapsedTurns: new Set(),
      collapsedMateHands: new Set(),
      endArmTimer: null,
      endArmed: false,
      drawerCollapsed: false,
      hoveredCardId: null,
      lastGs: null,
      lastMe: null,
      lastEventKey: null,
      lastPlaySeq: 0,
      lastLogSig: "",
      lastLogCount: 0,
      lastTickerText: "",
      stageKey: "",
      pendingSignature: null,
      selectedCardUids: [],
      bloodMoonShown: false,
      tourDone: loadPref("tourDone", false),
      tourActive: false,
      tourPaused: false,
      tourTimer: null,
      tourStep: 0,
    };

    document.body.classList.toggle("reduce-motion", !!ui.reduceMotion);

    function showToast(msg) {
      if (adapter.showToast) { adapter.showToast(msg); return; }
      const el = $("toast");
      if (!el) return;
      el.textContent = msg;
      el.classList.add("show");
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => el.classList.remove("show"), 2600);
    }

    // ============ C1 顶栏设置收纳 & C5 联机状态灯 ============
    function initTopbarSettings() {
      const btnSettings = $("btnOpenSettings");
      const menu = $("settingsMenu");
      if (btnSettings && menu) {
        btnSettings.addEventListener("click", (e) => {
          e.stopPropagation();
          menu.classList.toggle("open");
        });
        document.addEventListener("click", (e) => {
          if (!menu.contains(e.target) && e.target !== btnSettings) {
            menu.classList.remove("open");
          }
        });
      }

      const syncSfx = () => {
        const el = $("btnToggleSfx");
        if (el && window.BZSFX) {
          el.textContent = window.BZSFX.isMuted() ? "🔇 音效：关" : "🔊 音效：开";
        }
      };
      syncSfx();
      if ($("btnToggleSfx") && window.BZSFX) {
        $("btnToggleSfx").addEventListener("click", () => {
          window.BZSFX.toggle();
          syncSfx();
        });
      }

      const syncArt = () => {
        const el = $("btnToggleCardStyle");
        if (el) {
          el.textContent = ui.useRawCardArt ? "🖼️ 卡面：原版 PNG" : "🎨 卡面：高清羊皮纸";
        }
      };
      syncArt();
      if ($("btnToggleCardStyle")) {
        $("btnToggleCardStyle").addEventListener("click", () => {
          ui.useRawCardArt = !ui.useRawCardArt;
          savePref("rawArt", ui.useRawCardArt);
          syncArt();
          ui.stageKey = "";
          if (ui.lastGs) rerenderNow();
        });
      }

      const syncMotion = () => {
        document.body.classList.toggle("reduce-motion", !!ui.reduceMotion);
        const el = $("btnToggleMotion");
        if (el) el.textContent = ui.reduceMotion ? "✨ 动效：精简" : "✨ 动效：完整";
      };
      syncMotion();
      if ($("btnToggleMotion")) {
        $("btnToggleMotion").addEventListener("click", () => {
          ui.reduceMotion = !ui.reduceMotion;
          savePref("reduceMotion", ui.reduceMotion);
          syncMotion();
        });
      }

      if ($("btnReplayTour")) {
        $("btnReplayTour").addEventListener("click", () => {
          if (menu) menu.classList.remove("open");
          ui.tourDone = false;
          ui.tourPaused = false;
          savePref("tourDone", false);
          if (ui.lastGs) startTour(true);
          else showToast("进入对局后将自动展示新手引导");
        });
      }
    }

    function setConnectionStatus(status, label) {
      const dot = $("connStatusPill");
      if (!dot) return;
      dot.className = `pill pill-conn conn-${status}`;
      const map = {
        local: "🖥️ 本地",
        connected: "🟢 已联机",
        reconnecting: "🟡 重连中",
        offline: "🔴 已断开",
      };
      dot.textContent = label || map[status] || map.local;
    }

    // ============ C2 大厅重排：动态热座列表 & 2v2 自动联动 ============
    function initLobbyHelpers() {
      const hotList = $("hotseatPlayersList");
      const addHotseatRow = (defaultName) => {
        if (!hotList) return;
        const count = hotList.querySelectorAll(".hotseat-row").length;
        if (count >= 4) return;
        const row = document.createElement("div");
        row.className = "hotseat-row";
        row.innerHTML = `
          <span class="hotseat-idx">玩家 ${count + 1}</span>
          <input type="text" class="hotseat-name-input" value="${escapeAttr(defaultName || `玩家${count + 1}`)}" maxlength="12" placeholder="输入昵称" />
          <button type="button" class="btn btn-ghost btn-sm btn-del-hotseat" title="移除">✕</button>
        `;
        row.querySelector(".btn-del-hotseat").addEventListener("click", () => {
          if (hotList.querySelectorAll(".hotseat-row").length <= 2) {
            showToast("热座模式至少需要 2 名真人玩家");
            return;
          }
          row.remove();
          refreshHotseatIndices();
          syncRuleModeUI();
        });
        hotList.appendChild(row);
        refreshHotseatIndices();
      };

      const refreshHotseatIndices = () => {
        if (!hotList) return;
        const rows = hotList.querySelectorAll(".hotseat-row");
        rows.forEach((r, i) => {
          const idx = r.querySelector(".hotseat-idx");
          if (idx) idx.textContent = `玩家 ${i + 1}`;
          const del = r.querySelector(".btn-del-hotseat");
          if (del) del.disabled = rows.length <= 2;
        });
        if ($("btnAddHotseatPlayer")) {
          $("btnAddHotseatPlayer").disabled = rows.length >= 4;
        }
      };

      if (hotList && !hotList.children.length) {
        addHotseatRow("玩家甲");
        addHotseatRow("玩家乙");
      }
      if ($("btnAddHotseatPlayer")) {
        $("btnAddHotseatPlayer").addEventListener("click", () => {
          addHotseatRow("");
          syncRuleModeUI();
        });
      }

      function syncRuleModeUI() {
        const active = document.querySelector("#gameRuleMode .seg.active");
        const is2v2 = active && active.dataset.val === "2v2";
        if ($("rowRevealTeammate")) {
          $("rowRevealTeammate").style.display = is2v2 ? "flex" : "none";
        }
        // 2v2 自动锁定 4 人并提示补齐 AI
        const soloHint = $("solo2v2Hint");
        const soloGrp = $("soloAiCount");
        if (soloGrp) {
          soloGrp.querySelectorAll(".seg").forEach((b) => {
            if (is2v2) {
              b.classList.toggle("active", b.dataset.val === "3");
              b.disabled = b.dataset.val !== "3";
            } else {
              b.disabled = false;
            }
          });
        }
        if (soloHint) soloHint.style.display = is2v2 ? "block" : "none";

        const hotAiGrp = $("hotseatAiCount");
        const hotHint = $("hotseat2v2Hint");
        if (hotAiGrp && hotList) {
          const humans = hotList.querySelectorAll(".hotseat-row").length;
          const needAi = Math.max(0, 4 - humans);
          hotAiGrp.querySelectorAll(".seg").forEach((b) => {
            const v = parseInt(b.dataset.val, 10);
            if (is2v2) {
              b.classList.toggle("active", v === needAi);
              b.disabled = v !== needAi;
            } else {
              b.disabled = humans + v > 4;
              if (b.disabled && b.classList.contains("active")) {
                b.classList.remove("active");
                const z = hotAiGrp.querySelector('.seg[data-val="0"]');
                if (z) z.classList.add("active");
              }
            }
          });
          if (hotHint) {
            hotHint.style.display = is2v2 ? "block" : "none";
            hotHint.textContent = `2v2 需满 4 人：当前 ${humans} 名真人，已自动补齐 ${needAi} 名 AI。`;
          }
        }
      }

      document.querySelectorAll(".mode-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          document.querySelectorAll(".mode-tab").forEach((t) => t.classList.remove("active"));
          document.querySelectorAll(".mode-panel").forEach((p) => p.classList.remove("active"));
          tab.classList.add("active");
          const panel = $("panel-" + tab.dataset.mode);
          if (panel) panel.classList.add("active");
        });
      });

      document.querySelectorAll(".seg-group").forEach((grp) => {
        grp.querySelectorAll(".seg").forEach((btn) => {
          btn.addEventListener("click", () => {
            if (btn.disabled) return;
            grp.querySelectorAll(".seg").forEach((b) => b.classList.remove("active"));
            btn.classList.add("active");
            if (grp.id === "gameRuleMode") syncRuleModeUI();
          });
        });
      });

      syncRuleModeUI();
    }

    function getHotseatNames() {
      const inputs = document.querySelectorAll("#hotseatPlayersList .hotseat-name-input");
      if (inputs.length) {
        return Array.from(inputs)
          .map((inp, i) => inp.value.trim() || `玩家${i + 1}`)
          .slice(0, 4);
      }
      const raw = ($("hotseatNames") && $("hotseatNames").value.trim()) || "";
      return raw.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
    }

    // ============ A3 灰牌原因 & 反应角标 ============
    function getCardPlayStatus(gs, me, c) {
      if (REACTION_IDS.has(c.id)) {
        return { playable: false, isReaction: true, badgeText: "⚡反应", reason: "反应牌：在对手出牌或掷骰时自动弹窗触发" };
      }
      if (SHOP_ONLY_IDS.has(c.id) && gs.phase !== "shop") {
        return { playable: false, isReaction: true, badgeText: "🏪商店", reason: "仅可在商店采购阶段打出" };
      }
      if (gs.current_player_id !== me.id) {
        return { playable: false, isReaction: false, reason: "等待轮到你的回合" };
      }
      if (gs.pending) {
        return { playable: false, isReaction: false, reason: "请先完成当前待处理的响应" };
      }
      const f = me.flags || {};
      if ((f.blocked_card_uids || []).includes(c.uid)) {
        return { playable: false, isReaction: false, reason: "本回合已被【不准】禁止再次打出" };
      }
      if (gs.phase === "shop") {
        if (c.id === "item_jiedai") return { playable: true, isReaction: false, reason: "" };
        if (c.id === "item_zhekouquan") {
          if (gs.shop_type === "basic") return { playable: false, isReaction: false, reason: "折扣券不能用于基础商店" };
          return { playable: true, isReaction: false, reason: "" };
        }
        return { playable: false, isReaction: false, reason: "当前在商店阶段，请先结束采购再出牌" };
      }
      if (gs.phase !== "action") {
        return { playable: false, isReaction: false, reason: `当前为${phaseLabel(gs.phase)}，行动阶段才可出牌` };
      }
      if (c.category === "ability") {
        const hasDup = (me.abilities || []).some((a) => a.id === c.id);
        if (hasDup && !f.alien_mod) return { playable: false, isReaction: false, reason: "已装备同名能力牌，不可重复装备" };
        if (me.max_abilities <= 0 && !f.alien_mod) return { playable: false, isReaction: false, reason: "当前没有可用的能力槽位" };
        return { playable: true, isReaction: false, reason: "" };
      }
      if (c.id === "item_dianju") {
        const otherNonBasic = (me.hand || []).filter((x) => x.uid !== c.uid && x.category === "item" && !BASIC_IDS.has(x.id));
        if (otherNonBasic.length < 3) {
          return { playable: false, isReaction: false, reason: `电锯需另弃 3 张非基础道具牌（当前仅 ${otherNonBasic.length} 张）` };
        }
      }
      if (["item_mofangzhe", "item_yinshuaji", "item_jiqvshengming"].includes(c.id) && me.hand.length < 2) {
        return { playable: false, isReaction: false, reason: "需要至少 1 张其他手牌配合打出" };
      }
      const freeIds = ["item_shafang", "item_dubo", "item_neihejiasu"];
      const isFree =
        freeIds.includes(c.id) ||
        (c.id === "item_bengdai" && !f.used_free_bandage_this_turn) ||
        (c.id === "item_xiaodao" && (f.free_xiaodao_remaining || 0) > 0) ||
        (f.free_card_uids || []).includes(c.uid);
      if (!isFree && f.item_plays_used >= f.item_plays_limit) {
        return { playable: false, isReaction: false, reason: `本回合出牌次数已用完 (${f.item_plays_used}/${f.item_plays_limit})` };
      }
      return { playable: true, isReaction: false, reason: "" };
    }

    // ============ A2 伤害预估 ============
    function estimateDamageForCard(gs, me, cardId, target, fixedDmg) {
      if (!target || !target.alive) return null;
      const f = (me && me.flags) || {};
      const tf = target.flags || {};

      let base = fixedDmg || 0;
      let hits = 1;
      let note = "";
      let ignoreArmor = false;
      if (!base && cardId) {
        const deadCnt = (gs.players || []).filter((p) => !p.alive).length;
        const handCostSum = (me.hand || []).reduce((s, c) => s + (c.cost || 0), 0);
        const has13 = (me.abilities || []).some((a) => a.id === "ability_13dian") && handCostSum === 13;
        const hasGreat = (me.abilities || []).some((a) => a.id === "ability_juwuqidashi");
        const map = {
          item_xiaodao: { b: 1 },
          item_cijian: { b: 1, hits: 2 },
          item_jujian: { b: 2 },
          item_shuangrenjian: { b: 1, note: "自伤1" },
          item_shuangrenjujian: { b: 2, note: "自伤1" },
          item_dianju: { b: 3 },
          item_zhadan: { b: 2, note: "群伤" },
          item_kuojian: { b: 1, note: "至多2目标" },
          item_yishibishou: { b: 1 + (me.max_hp - me.hp) },
          item_wangzhesangzhong: { b: 1 + deadCnt },
          item_pindian: { b: 1, note: "拼点胜" },
          item_caiquan: { b: 1, note: "猜拳胜" },
          item_kexuelao: { b: 2, note: "掷骰" },
          item_lunpandu: { b: 2, note: "1/6" },
        };
        const info = map[cardId];
        if (!info) return null;
        base = info.b;
        hits = (info.hits || 1) * (has13 ? 2 : 1);
        note = info.note || "";
        if (hasGreat && ["item_jujian", "item_shuangrenjujian", "item_dianju", "item_zhadan"].includes(cardId)) {
          note = note ? `${note}·4-6翻倍` : "4-6翻倍";
        }
      }
      if (!base) return null;

      if (tf.smoke_prevent > 0) {
        return { text: "🐉 烟雾抵挡", lethal: false, note };
      }

      const bm = gs.blood_moon_active ? 1 : 0;
      const sharp = fixedDmg ? 0 : (f.sharp_bonus || 0);
      let remArmor = ignoreArmor ? 0 : target.armor;
      let armorLost = 0;
      let hpLost = 0;
      for (let i = 0; i < hits; i++) {
        const hitDmg = base + bm + (i === 0 ? sharp : 0);
        const blocked = Math.min(remArmor, hitDmg);
        remArmor -= blocked;
        armorLost += blocked;
        hpLost += Math.max(0, hitDmg - blocked);
      }
      const parts = [];
      if (armorLost > 0) parts.push(`⛨-${armorLost}`);
      if (hpLost > 0) parts.push(`♥-${hpLost}`);
      const lethal = hpLost >= target.hp;
      let text = `预计 ${parts.join(" ") || "0伤"}`;
      if (lethal) text += " 💀斩杀";
      if (note) text += ` (${note})`;
      return { text, lethal, note };
    }

    function refreshDamagePreviews() {
      const gs = ui.lastGs;
      const me = ui.lastMe;
      const row = $("opponentsRow");
      if (!row || !gs || !me) return;

      const pend = gs.pending;
      const needMe = pend && (pend.multi ? (pend.waiting_players || []).includes(me.id) : pend.player_id === me.id);
      const activeTargetPick = !!(needMe && pend.target_pick);
      if (!activeTargetPick && ui.hoveredCardId) {
        const stillPlayable =
          gs.phase === "action" &&
          gs.current_player_id === me.id &&
          !gs.pending &&
          (me.hand || []).some((c) => c.id === ui.hoveredCardId && getCardPlayStatus(gs, me, c).playable);
        if (!stillPlayable) ui.hoveredCardId = null;
      }
      const cardId = activeTargetPick ? pend.preview_card_id : ui.hoveredCardId;
      const fixedDmg = activeTargetPick ? pend.preview_damage : 0;
      const validIds = activeTargetPick ? new Set((pend.options || []).map((o) => o.value)) : null;

      row.querySelectorAll(".opponent-card").forEach((cardEl) => {
        const pid = cardEl.dataset.pid;
        const old = cardEl.querySelector(".dmg-preview-pill");
        if (!cardId && !fixedDmg) {
          if (old) old.remove();
          return;
        }
        const target = gs.players.find((p) => p.id === pid);
        const isEnemy = !me.team || target.team !== me.team;
        const allowed = validIds ? validIds.has(pid) : (target && target.alive && isEnemy);
        const est = allowed ? estimateDamageForCard(gs, me, cardId, target, fixedDmg) : null;
        if (!est) {
          if (old) old.remove();
          return;
        }
        const pill = old || document.createElement("div");
        pill.className = `dmg-preview-pill ${est.lethal ? "lethal" : ""}`;
        pill.textContent = est.text;
        if (!old) cardEl.appendChild(pill);
      });
    }

    // ============ B2 状态标签图标化 ============
    function renderFlagsHtml(f) {
      if (!f) return "";
      const list = [];
      if (f.smoke_prevent > 0) list.push({ k: "smoke_prevent", v: `×${f.smoke_prevent}` });
      if (f.sharp_bonus > 0) list.push({ k: "sharp_bonus", v: `+${f.sharp_bonus}` });
      if (f.debt_due > 0) list.push({ k: "debt_due", v: `×${f.debt_due}` });
      if (f.chocolate_tokens > 0) list.push({ k: "chocolate_tokens", v: `×${f.chocolate_tokens}` });
      if (f.free_xiaodao_remaining > 0) list.push({ k: "free_xiaodao_remaining", v: `×${f.free_xiaodao_remaining}` });
      if (f.skip_action_next || f.skip_action_this_turn) list.push({ k: "skip_action", v: "" });
      if (f.stargaze_next) list.push({ k: "stargaze_next", v: "" });
      if (f.temp_hp_loss > 0) list.push({ k: "temp_hp_loss", v: `-${f.temp_hp_loss}` });
      if (f.alien_mod) list.push({ k: "alien_mod", v: "" });
      if (f.kuihua_mod) list.push({ k: "kuihua_mod", v: "" });
      return list
        .map(({ k, v }) => {
          const m = FLAG_META[k] || { icon: "•", name: k, desc: "" };
          return `<span class="flag-icon-pill" title="${escapeAttr(m.name + "：" + m.desc)}"><i>${m.icon}</i>${v ? `<b>${escapeHtml(v)}</b>` : ""}</span>`;
        })
        .join("");
    }

    // ============ 卡牌元素构建与增量同步 ============
    function buildCardInner(card, opts) {
      const isAbility = card.category === "ability";
      const isBasic = card.category === "basic" || BASIC_IDS.has(card.id);
      const displayPrice = opts.overridePrice !== undefined ? opts.overridePrice : card.cost;
      const priceHtml = opts.discounted ? `<span class="cost-old">${card.cost}</span>${displayPrice}` : `${displayPrice}`;
      const badgeHtml = opts.badgeText ? `<span class="card-react-badge">${escapeHtml(opts.badgeText)}</span>` : "";
      const kbdHtml = opts.shortcut ? `<kbd class="card-kbd">${opts.shortcut}</kbd>` : "";
      const reasonHtml = opts.disabledReason && !opts.playable
        ? `<div class="card-reason-tip">${escapeHtml(opts.disabledReason)}</div>`
        : "";

      if (ui.useRawCardArt) {
        return `
          <img class="raw-card-img" src="${escapeAttr(card.image)}" alt="${escapeAttr(card.name)}" />
          ${opts.discounted ? `<span class="raw-card-overlay-price">折后 ${displayPrice}金</span>` : ""}
          ${badgeHtml}
          ${kbdHtml}
          ${reasonHtml}
          <button class="card-zoom-btn" title="放大查看">🔍</button>
        `;
      }
      return `
        <button class="card-zoom-btn" title="查看原版卡面图">🔍</button>
        ${badgeHtml}
        ${kbdHtml}
        <div class="card-title-bar">${escapeHtml(card.name)}</div>
        <div class="card-art-slot">${cardIcon(card)}</div>
        <div class="card-effect-text">${highlightEffectHtml(card.effect)}</div>
        ${card.flavor ? `<div class="card-flavor-hover">“${escapeHtml(card.flavor)}”</div>` : ""}
        <div class="card-footer">
          <span class="card-type-badge">${isAbility ? "能力" : isBasic ? "基础" : "道具"}</span>
          <span class="card-cost-circle ${opts.discounted ? "discounted" : ""}">${priceHtml}</span>
        </div>
        ${reasonHtml}
      `;
    }

    function createCardElement(card, opts = {}) {
      const div = document.createElement("div");
      updateCardElement(div, card, opts);
      return div;
    }

    function updateCardElement(div, card, opts = {}) {
      const isAbility = card.category === "ability";
      const isBasic = card.category === "basic" || BASIC_IDS.has(card.id);
      const role = detectCardRole(card);
      div.dataset.uid = card.uid || card.id || "";
      div.dataset.cardId = card.id || "";
      div.className = `game-card ${isAbility ? "type-ability" : isBasic ? "type-basic" : "type-item"} role-${role} ${ui.useRawCardArt ? "raw-mode" : ""} ${opts.playable ? "playable" : ""} ${opts.isReaction ? "reaction-card" : ""} ${opts.disabled ? "disabled-card" : ""} ${opts.sold ? "sold-card" : ""}`;
      if (opts.disabledReason && !opts.playable) div.title = opts.disabledReason;
      else div.removeAttribute("title");

      const sig = `${card.id}|${ui.useRawCardArt}|${opts.overridePrice ?? card.cost}|${!!opts.discounted}|${opts.badgeText || ""}|${opts.shortcut || ""}|${opts.disabledReason || ""}`;
      if (div.dataset.renderSig !== sig) {
        div.dataset.renderSig = sig;
        div.innerHTML = buildCardInner(card, opts);
        const zoomBtn = div.querySelector(".card-zoom-btn");
        if (zoomBtn) {
          zoomBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            openCardPreview(card.name, card.image, card.effect, card.flavor);
          });
        }
      }

      div._onCardClick = opts.onClick || null;
      if (!div.dataset.clickBound) {
        div.dataset.clickBound = "1";
        div.addEventListener("click", () => {
          if (ui.hoveredCardId) {
            ui.hoveredCardId = null;
            refreshDamagePreviews();
          }
          if (div._onCardClick) div._onCardClick();
          else if (div.dataset.disabledTip) showToast("ℹ️ " + div.dataset.disabledTip);
        });
        div.addEventListener("mouseenter", () => {
          const isFineHover = !window.matchMedia || window.matchMedia("(hover: hover) and (pointer: fine)").matches;
          if (isFineHover && div.classList.contains("playable") && DAMAGE_IDS.has(div.dataset.cardId)) {
            ui.hoveredCardId = div.dataset.cardId;
            refreshDamagePreviews();
          }
        });
        div.addEventListener("mouseleave", () => {
          if (ui.hoveredCardId === div.dataset.cardId) {
            ui.hoveredCardId = null;
            refreshDamagePreviews();
          }
        });
      }
      div.dataset.disabledTip = !opts.playable && opts.disabledReason ? opts.disabledReason : "";
    }

    // ============ A6 飞牌动画 ============
    function spawnFlyCard(play) {
      if (ui.reduceMotion || !play || !play.card) return;
      const stage = $("centerStage");
      if (!stage) return;
      const srcEl = document.querySelector(`.opponent-card[data-pid="${CSS.escape(play.player_id)}"]`) || $("playerDock");
      if (!srcEl) return;
      const sRect = srcEl.getBoundingClientRect();
      const tRect = stage.getBoundingClientRect();

      const ghost = document.createElement("div");
      ghost.className = "fly-card-ghost";
      ghost.innerHTML = `<span class="fly-ico">${cardIcon(play.card)}</span><strong>${escapeHtml(play.card.name)}</strong>`;
      ghost.style.left = `${sRect.left + sRect.width / 2 - 58}px`;
      ghost.style.top = `${sRect.top + Math.min(40, sRect.height / 2) - 24}px`;
      document.body.appendChild(ghost);

      const dx = (tRect.left + tRect.width / 2) - (sRect.left + sRect.width / 2);
      const dy = (tRect.top + tRect.height / 2) - (sRect.top + Math.min(40, sRect.height / 2));
      requestAnimationFrame(() => {
        ghost.style.transform = `translate(${dx}px, ${dy}px) scale(1.12)`;
        ghost.style.opacity = "0";
      });
      setTimeout(() => ghost.remove(), 680);
    }

    // ============ 增量渲染：对手席位 (E1 + A1 + B2 + B5 + D4) ============
    function renderOpponents(gs, me) {
      const row = $("opponentsRow");
      if (!row) return;
      const myId = me.id;
      const opponents = gs.players.filter((p) => p.id !== myId);
      const pend = gs.pending;
      const needMe = pend && (pend.multi ? (pend.waiting_players || []).includes(myId) : pend.player_id === myId);
      const targetPickSet = needMe && pend.target_pick ? new Set((pend.options || []).map((o) => o.value)) : null;

      const canWhipBase =
        gs.game_mode !== "2v2" &&
        gs.current_player_id === myId &&
        gs.phase === "action" &&
        !gs.pending &&
        me.alive &&
        !(me.flags && me.flags.used_corpse_whip_this_turn) &&
        (me.hand || []).some((c) => DAMAGE_IDS.has(c.id));

      // 按 data-pid 复用节点
      const existing = new Map();
      Array.from(row.children).forEach((el) => {
        if (el.dataset && el.dataset.pid) existing.set(el.dataset.pid, el);
        else el.remove();
      });

      const keepIds = new Set(opponents.map((p) => p.id));
      existing.forEach((el, pid) => { if (!keepIds.has(pid)) el.remove(); });

      opponents.forEach((p) => {
        const isTurn = p.id === gs.current_player_id && gs.phase !== "game_over";
        const isSelectable = !!(targetPickSet && targetPickSet.has(p.id));
        const teamCls = p.team ? `team-${p.team}` : "";
        let card = existing.get(p.id);
        if (!card) {
          card = document.createElement("div");
          card.dataset.pid = p.id;
          row.appendChild(card);
        } else {
          row.appendChild(card);
        }

        const wasDead = card.classList.contains("dead");
        const nowDead = !p.alive;
        card.className = `opponent-card ${teamCls} ${isTurn ? "active-turn" : "compact-opp"} ${nowDead ? "dead" : ""} ${isSelectable ? "target-selectable" : ""}`;
        if (!wasDead && nowDead && !ui.reduceMotion) {
          card.classList.add("just-died");
          setTimeout(() => card.classList.remove("just-died"), 900);
        } else if (wasDead && !nowDead && !ui.reduceMotion) {
          card.classList.add("just-revived");
          setTimeout(() => card.classList.remove("just-revived"), 1100);
        }

        const flagsHtml = renderFlagsHtml(p.flags);
        const abHtml = p.abilities
          .map(
            (a) =>
              `<span class="ability-tag" title="${escapeAttr(a.effect)}" data-zoom-img="${escapeAttr(a.image)}" data-zoom-title="${escapeAttr(a.name)}" data-zoom-desc="${escapeAttr(a.effect)}">✨ ${escapeHtml(a.name)}</span>`
          )
          .join("");
        const teamBadge = teamBadgeHtml(p.team, me.team && p.team === me.team);

        let deadRow = "";
        if (!p.alive && gs.game_mode !== "2v2") {
          const sil = (p.flags && p.flags.ghost_silenced_turns) || 0;
          const ghostInfo = sil > 0 ? `🪦 鞭尸压制（剩 ${sil} 回合）` : "👻 幽灵活跃（5-6 袭击）";
          deadRow = `
            <div class="whip-row">
              <span>${ghostInfo}</span>
              ${canWhipBase ? `<button class="btn-whip" data-whip-pid="${escapeAttr(p.id)}" title="弃置 1 张带伤害的牌（不计入出牌次数）压制该幽灵 2 回合">🗡️ 鞭尸</button>` : ""}
            </div>
          `;
        } else if (!p.alive && gs.game_mode === "2v2") {
          deadRow = `<div class="whip-row"><span>✨ 能力已冻结，队友可跳回合复活（每队限1次）</span></div>`;
        }

        let mateHandRow = "";
        if (gs.game_mode === "2v2" && p.team === me.team && p.hand && p.hand.length > 0) {
          const isOpen = ui.collapsedMateHands.has(p.id); // 默认折叠，点击展开 (B5)
          const chips = p.hand
            .map((c) => `<span class="mate-card-chip" data-zoom-img="${escapeAttr(c.image)}" data-zoom-title="${escapeAttr(c.name)}" data-zoom-desc="${escapeAttr(c.effect)}">${cardIcon(c)} ${escapeHtml(c.name)}(${c.cost})</span>`)
            .join("");
          mateHandRow = `
            <div class="mate-hand-row ${isOpen ? "open" : ""}">
              <button type="button" class="mate-hand-toggle" data-toggle-mate="${escapeAttr(p.id)}">
                👁️ 队友手牌 (${p.hand.length}) ${isOpen ? "▾" : "▸"}
              </button>
              <div class="mate-hand-chips">${chips}</div>
            </div>
          `;
        }

        const contentSig = JSON.stringify({
          n: p.name, hp: p.hp, mhp: p.max_hp, ar: p.armor, mar: p.max_armor,
          co: p.coins, hc: p.hand_count, al: p.alive, tr: isTurn, sel: isSelectable,
          ab: abHtml, fl: flagsHtml, dr: deadRow, mh: mateHandRow,
        });

        if (card.dataset.contentSig !== contentSig) {
          card.dataset.contentSig = contentSig;
          card.innerHTML = `
            ${isSelectable ? '<div class="target-reticle">🎯 点击选为目标</div>' : ""}
            <div class="opp-head">
              <div class="opp-name">
                ${BZUI.avatar(p)}${escapeHtml(p.name)}
                ${teamBadge}
                ${p.is_ai ? '<span class="badge badge-ai">AI</span>' : ""}
                ${isTurn ? '<span class="badge badge-turn">回合中</span>' : ""}
                ${!p.alive ? '<span class="badge badge-dead">已阵亡</span>' : ""}
              </div>
              <span class="stat-hand" title="手牌数量">🃏 ${p.hand_count}</span>
            </div>
            <div class="bz-stat-wrap">${BZUI.oppStats(p)}</div>
            <div class="mini-abilities">${abHtml || '<span class="muted-xs">无生效能力</span>'}${flagsHtml}</div>
            ${mateHandRow}
            ${deadRow}
          `;
          card.querySelectorAll("[data-zoom-img]").forEach((el) => {
            el.addEventListener("click", (e) => {
              e.stopPropagation();
              openCardPreview(el.dataset.zoomTitle, el.dataset.zoomImg, el.dataset.zoomDesc);
            });
          });
          card.querySelectorAll("[data-whip-pid]").forEach((btn) => {
            btn.addEventListener("click", (e) => {
              e.stopPropagation();
              adapter.sendAction("corpse_whip", { target_pid: btn.dataset.whipPid });
            });
          });
          card.querySelectorAll("[data-toggle-mate]").forEach((btn) => {
            btn.addEventListener("click", (e) => {
              e.stopPropagation();
              const mp = btn.dataset.toggleMate;
              if (ui.collapsedMateHands.has(mp)) ui.collapsedMateHands.delete(mp);
              else ui.collapsedMateHands.add(mp);
              rerenderNow();
            });
          });
        }

        card.onclick = isSelectable
          ? () => adapter.sendAction("resolve_pending", { payload: { choice: p.id } })
          : null;
      });
    }

    // ============ 中央舞台 (A1/A4/A6/B6/B7/C3) ============
    function buildWaitingBannerHtml(gs, me) {
      const pend = gs.pending;
      if (!pend) return "";
      const needMe = pend.multi ? (pend.waiting_players || []).includes(me.id) : pend.player_id === me.id;
      if (needMe) {
        if (pend.target_pick) {
          const fallbackBtns = (pend.options || [])
            .map((o) => `<button class="btn btn-primary btn-sm" data-quick-target="${escapeAttr(o.value)}">🎯 ${escapeHtml(o.label)}</button>`)
            .join("");
          return `
            <div class="target-pick-bar">
              <div class="target-pick-title">🎯 ${escapeHtml(pend.title)} — 请直接点击上方发光的对手卡片</div>
              <div class="target-pick-quick">${fallbackBtns}</div>
            </div>
          `;
        }
        return "";
      }
      // A4: 等待其他玩家响应/反制的非阻塞提示条
      let waiterNames = [];
      if (pend.multi && pend.waiting_players) {
        waiterNames = pend.waiting_players.map((id) => {
          const pl = gs.players.find((x) => x.id === id);
          return pl ? pl.name : id;
        });
      } else if (pend.player_id) {
        const pl = gs.players.find((x) => x.id === pend.player_id);
        if (pl) waiterNames = [pl.name];
      }
      const who = waiterNames.length ? waiterNames.join("、") : "其他玩家";
      const isCounter = /不准|反制|灌铅|语出惊人/.test(pend.title || "");
      const msg = isCounter
        ? `⏳ 等待 ${who} 决定是否反制（${pend.title}）…`
        : `⏳ 等待 ${who} 响应：${pend.title}…`;
      return `<div class="waiting-banner"><span class="waiting-pulse"></span>${escapeHtml(msg)}</div>`;
    }

    function buildRecentPlaysHtml(gs) {
      const plays = (gs.recent_plays || []).slice(-3).reverse();
      if (!plays.length) return "";
      const items = plays
        .map((pl) => {
          const arrow = pl.target_name ? ` → <em>${escapeHtml(pl.target_name)}</em>` : "";
          return `<button type="button" class="recent-play-chip" data-zoom-img="${escapeAttr(pl.card.image)}" data-zoom-title="${escapeAttr(pl.card.name)}" data-zoom-desc="${escapeAttr(pl.card.effect)}">
            <span class="rp-who">${escapeHtml(pl.player_name)}${arrow}</span>
            <span class="rp-card">${cardIcon(pl.card)} ${escapeHtml(pl.card.name)}</span>
          </button>`;
        })
        .join("");
      return `<div class="recent-plays-strip"><span class="rp-label">最近出牌</span>${items}</div>`;
    }

    function renderCenterStage(gs, me) {
      const stage = $("centerStage");
      if (!stage) return;
      const isMyTurn = gs.current_player_id === me.id;
      const cur = gs.players.find((p) => p.id === gs.current_player_id);

      // A6 飞牌触发检测
      const plays = gs.recent_plays || [];
      const newestPlay = plays.length ? plays[plays.length - 1] : null;
      if (newestPlay && newestPlay.seq > ui.lastPlaySeq) {
        if (ui.lastPlaySeq > 0) spawnFlyCard(newestPlay);
        ui.lastPlaySeq = newestPlay.seq;
      }

      // 血月首次触发演出
      if (gs.blood_moon_active && !ui.bloodMoonShown) {
        ui.bloodMoonShown = true;
        if (window.BZUI && BZUI.showBanner) {
          BZUI.showBanner("🩸 血月降临", "第 12 回合起所有伤害额外 +1");
        }
      } else if (!gs.blood_moon_active) {
        ui.bloodMoonShown = false;
      }

      // C3 终局庆典演出
      if (gs.phase === "game_over") {
        const key = `over|${gs.version}`;
        if (ui.stageKey === key) return;
        ui.stageKey = key;

        const winner = gs.players.find((p) => p.id === gs.winner_id);
        let winText = "全员阵亡 · 平局！";
        let winnerAvatarHtml = `<div class="winner-crown">🏆</div>`;
        if (gs.game_mode === "2v2" && gs.winner_team) {
          const teamName = gs.winner_team === "red" ? "◆ 红队" : "● 蓝队";
          const mates = gs.players.filter((p) => p.team === gs.winner_team);
          winText = `${teamName}（${escapeHtml(mates.map((m) => m.name).join(" & "))}）获得 2v2 胜利！`;
          winnerAvatarHtml = `<div class="winner-avatars">${mates.map((m) => BZUI.avatar(m, "xl")).join("")}</div>`;
        } else if (winner) {
          winText = `${escapeHtml(winner.name)} 获得最终胜利！`;
          winnerAvatarHtml = `<div class="winner-avatars">${BZUI.avatar(winner, "xl")}</div>`;
        }
        const sbHtml = window.BZUI && BZUI.scoreboard ? BZUI.scoreboard(gs) : "";
        const confettiHtml = ui.reduceMotion
          ? ""
          : `<div class="confetti-burst" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => `<i style="--ci:${i}"></i>`).join("")}</div>`;

        stage.innerHTML = `
          <div class="gameover-celebration">
            ${confettiHtml}
            <div class="hero-ornament">🏆 荣耀结算 🏆</div>
            ${winnerAvatarHtml}
            <h2 class="gameover-title">${winText}</h2>
            <p class="hero-desc gameover-sub">本局共进行了 ${gs.turn_number} 个回合${gs.blood_moon_active ? " · 🩸 血月加速已触发" : ""}</p>
            ${sbHtml}
            <div class="gameover-actions">
              ${adapter.canRestart() ? '<button class="btn btn-primary btn-lg" id="btnRestartGame">🔄 再来一局（沿用本局设置）</button>' : ""}
              <button class="btn btn-secondary btn-lg" id="btnBackLobby2">🏠 返回大厅</button>
            </div>
          </div>
        `;
        if ($("btnRestartGame")) $("btnRestartGame").addEventListener("click", () => adapter.restartGame());
        if ($("btnBackLobby2")) $("btnBackLobby2").addEventListener("click", () => adapter.leaveRoom());
        return;
      }

      const waitHtml = buildWaitingBannerHtml(gs, me);
      const recentHtml = buildRecentPlaysHtml(gs);
      const phaseTrackHtml = window.BZUI && BZUI.phaseTrack ? `<div class="phase-track">${BZUI.phaseTrack(gs)}</div>` : "";

      if (gs.phase === "shop") {
        ui.stageKey = `shop|${gs.version}|${ui.useRawCardArt}`;
        const isBasicShop = gs.shop_type === "basic";
        const hasRefresh = !isBasicShop && me.abilities.some((a) => a.id === "ability_shuaxin") && !me.flags.used_refresh_this_turn && me.coins >= 2;
        const shopTitle = isBasicShop
          ? `🧰 基础商店（${escapeHtml(cur.name)} · 已购 ${gs.basic_bought_total || 0}/${gs.basic_bought_limit || 3}，同名本回合递增加价）`
          : `🏪 随机商店（${escapeHtml(cur.name)} 正在挑选 · 3道具+1能力）`;
        stage.innerHTML = `
          ${phaseTrackHtml}
          ${waitHtml}
          <div class="stage-header">
            <div class="stage-title">${shopTitle}</div>
            ${
              isMyTurn
                ? `<div class="stage-btn-group">
                    ${hasRefresh ? '<button class="btn btn-secondary btn-sm" id="btnShopRefresh">🔄 刷新商店 (2金)</button>' : ""}
                    <button class="btn btn-primary btn-sm" id="btnShopClose">✓ 结束采购 <kbd class="btn-kbd">Space</kbd></button>
                   </div>`
                : `<span class="pill pill-wait-shop">等待 ${escapeHtml(cur.name)} 选购...</span>`
            }
          </div>
          <div class="shop-grid" id="shopGrid"></div>
          ${recentHtml}
        `;
        const grid = $("shopGrid");
        gs.shop_items.forEach((entry) => {
          const canBuy = isMyTurn && !entry.sold && me.coins >= entry.effective_price && !gs.pending;
          const reason = !isMyTurn ? "非你的回合" : entry.sold ? (isBasicShop ? "已达单次 3 张上限" : "已售罄") : (me.coins < entry.effective_price ? `金币不足（需 ${entry.effective_price} 金）` : "");
          const wrap = document.createElement("div");
          wrap.className = "shop-card-wrap";
          wrap.appendChild(createCardElement(entry.card, {
            playable: canBuy,
            disabled: !canBuy && !entry.sold,
            disabledReason: reason,
            sold: entry.sold,
            overridePrice: entry.effective_price,
            discounted: !isBasicShop && entry.effective_price < entry.card.cost,
            onClick: () => { if (canBuy) adapter.sendAction("shop_buy", { card_uid: entry.card.uid }); },
          }));
          if (isBasicShop) {
            const note = document.createElement("div");
            note.className = "basic-price-note";
            const step = entry.card.id === "item_bengdai" ? 2 : 1;
            note.textContent = entry.sold ? "已达单次 3 张上限" : `当前 ${entry.effective_price} 金 · 买后 +${step} 金`;
            wrap.appendChild(note);
          }
          grid.appendChild(wrap);
        });
        if ($("btnShopRefresh")) $("btnShopRefresh").addEventListener("click", () => adapter.sendAction("shop_refresh"));
        if ($("btnShopClose")) $("btnShopClose").addEventListener("click", () => adapter.sendAction("shop_close"));
        bindStageLinks(stage);
        return;
      }

      if (gs.phase === "ghost") {
        ui.stageKey = `ghost|${gs.version}`;
        stage.innerHTML = `
          ${phaseTrackHtml}
          ${waitHtml}
          <div class="ghost-stage-box">
            <div class="hero-ornament">👻 大乱斗幽灵回合</div>
            <h3>${escapeHtml(cur ? cur.name : "")} 正在尝试幽灵袭击</h3>
            <p class="hero-desc">掷出 5 或 6 点可对任意一名存活玩家造成 1 点伤害。</p>
          </div>
          ${recentHtml}
        `;
        bindStageLinks(stage);
        return;
      }

      const ev = gs.current_event;
      const evKey = ev ? `${gs.turn_number}|${ev.id || ev.name}` : "none";
      const isNewEvent = ev && evKey !== ui.lastEventKey;
      ui.lastEventKey = evKey;

      const stageSig = `ev|${evKey}|${gs.phase}|${gs.opened_shop_this_turn}|${waitHtml}|${recentHtml}`;
      if (ui.stageKey === stageSig) return;
      ui.stageKey = stageSig;

      if (ev) {
        stage.innerHTML = `
          ${phaseTrackHtml}
          ${waitHtml}
          <div class="stage-header">
            <div class="stage-title">📜 本回合事件</div>
            <button class="btn btn-ghost btn-sm" id="btnZoomEvent">🔍 查看事件原图</button>
          </div>
          <div class="event-banner-card ${isNewEvent && !ui.reduceMotion ? "event-flip-in" : ""}">
            ${ev.image ? `<img class="event-thumb" src="${escapeAttr(ev.image)}" alt="${escapeAttr(ev.name)}" id="imgEventThumb" />` : ""}
            <div class="event-body">
              <div class="event-banner-top">
                <span class="event-banner-title">${escapeHtml(ev.name)}</span>
                <span class="event-type-tag">事件牌</span>
              </div>
              ${ev.flavor ? `<div class="event-flavor">${escapeHtml(ev.flavor)}</div>` : ""}
              <div class="event-effect">${highlightEffectHtml(ev.effect || "")}</div>
            </div>
          </div>
          ${recentHtml}
        `;
        const openEv = () => openCardPreview(ev.name, ev.image, ev.effect, ev.flavor);
        if ($("btnZoomEvent")) $("btnZoomEvent").addEventListener("click", openEv);
        if ($("imgEventThumb")) $("imgEventThumb").addEventListener("click", openEv);
      } else {
        stage.innerHTML = `
          ${phaseTrackHtml}
          ${waitHtml}
          <div class="stage-empty-wait">等待回合开始...</div>
          ${recentHtml}
        `;
      }
      bindStageLinks(stage);
    }

    function bindStageLinks(stage) {
      stage.querySelectorAll("[data-zoom-img]").forEach((el) => {
        el.addEventListener("click", () => openCardPreview(el.dataset.zoomTitle, el.dataset.zoomImg, el.dataset.zoomDesc));
      });
      stage.querySelectorAll("[data-quick-target]").forEach((btn) => {
        btn.addEventListener("click", () => adapter.sendAction("resolve_pending", { payload: { choice: btn.dataset.quickTarget } }));
      });
    }

    // ============ B1 战报升级（按回合分组、玩家着色、筛选、保留滚动位置 + 舞台浮条） ============
    function formatLogHtml(text, players) {
      let html = escapeHtml(text || "");
      // 玩家名称着色
      (players || []).forEach((p) => {
        if (!p.name) return;
        const hue = window.BZUI && BZUI.hashHue ? BZUI.hashHue(p.id || p.name) : 30;
        const escName = escapeHtml(p.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        html = html.replace(new RegExp(escName, "g"), `<b class="log-pname" style="--lhue:${hue}">${escapeHtml(p.name)}</b>`);
      });
      html = html.replace(/(\d+\s*点伤害|伤害\s*\+\d+)/g, '<span class="log-kw-dmg">$1</span>');
      html = html.replace(/([+-]?\d+\s*枚?金币)/g, '<span class="log-kw-coin">$1</span>');
      html = html.replace(/(\d+\s*点?护甲)/g, '<span class="log-kw-armor">$1</span>');
      return html;
    }

    function showStageTicker(item) {
      if (!item || item.kind === "turn") return;
      const stage = $("centerStage");
      if (!stage) return;
      let el = stage.querySelector(".stage-log-ticker");
      if (!el) {
        el = document.createElement("div");
        el.className = "stage-log-ticker";
        stage.appendChild(el);
      }
      el.className = `stage-log-ticker kind-${item.kind || "info"} show`;
      el.textContent = item.text;
      clearTimeout(showStageTicker._t);
      showStageTicker._t = setTimeout(() => el.classList.remove("show"), 2600);
    }

    function ensureLogFilterBar() {
      const col = document.querySelector(".log-column");
      if (!col || col.querySelector(".log-filter-bar")) return;
      const hdr = col.querySelector(".log-header");
      if (!hdr) return;
      const bar = document.createElement("div");
      bar.className = "log-filter-bar";
      bar.innerHTML = `
        <button type="button" class="log-filter-btn" data-lf="all">全部</button>
        <button type="button" class="log-filter-btn" data-lf="mine">与我</button>
        <button type="button" class="log-filter-btn" data-lf="damage">伤害</button>
      `;
      bar.querySelectorAll(".log-filter-btn").forEach((b) => {
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          ui.logFilter = b.dataset.lf;
          savePref("logFilter", ui.logFilter);
          ui.lastLogSig = "";
          if (ui.lastGs) renderLogs(ui.lastGs, ui.lastMe);
        });
      });
      hdr.insertAdjacentElement("afterend", bar);
    }

    function renderLogs(gs, me) {
      ensureLogFilterBar();
      const list = $("logList");
      if (!list) return;
      document.querySelectorAll(".log-filter-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.lf === ui.logFilter);
      });

      const logs = gs.logs || [];
      // 舞台最新一条提示
      if (logs.length > ui.lastLogCount && ui.lastLogCount > 0) {
        const latest = logs[logs.length - 1];
        if (latest && latest.text !== ui.lastTickerText) {
          ui.lastTickerText = latest.text;
          showStageTicker(latest);
        }
      }
      ui.lastLogCount = logs.length;

      const sig = `${logs.length}|${logs.length ? logs[logs.length - 1].text : ""}|${ui.logFilter}|${Array.from(ui.collapsedTurns).join(",")}`;
      if (sig === ui.lastLogSig) return;
      ui.lastLogSig = sig;

      const wasAtBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 36;
      const prevScroll = list.scrollTop;

      const filtered = logs.filter((item) => {
        if (ui.logFilter === "damage") {
          return item.kind === "damage" || /伤害|阵亡|幽灵|鞭尸|血月|失去.*生命/.test(item.text || "");
        }
        if (ui.logFilter === "mine" && me) {
          return item.kind === "turn" || (item.text || "").includes(me.name);
        }
        return true;
      });

      // 按 turn 分组
      const groups = [];
      let curGrp = null;
      filtered.forEach((item) => {
        const t = item.turn || 0;
        if (!curGrp || curGrp.turn !== t) {
          curGrp = { turn: t, items: [] };
          groups.push(curGrp);
        }
        if (item.kind !== "turn") curGrp.items.push(item);
      });

      const latestTurn = groups.length ? groups[groups.length - 1].turn : 0;
      list.innerHTML = "";
      groups.forEach((grp) => {
        if (!grp.items.length) return;
        const sec = document.createElement("div");
        const isCollapsed = ui.collapsedTurns.has(grp.turn);
        sec.className = `log-turn-group ${isCollapsed ? "collapsed" : ""}`;
        const hdr = document.createElement("button");
        hdr.type = "button";
        hdr.className = "log-turn-hdr";
        hdr.innerHTML = `<span>${grp.turn > 0 ? `第 ${grp.turn} 回合` : "开局"} (${grp.items.length})</span><i>${isCollapsed ? "▸" : "▾"}</i>`;
        hdr.addEventListener("click", () => {
          if (ui.collapsedTurns.has(grp.turn)) ui.collapsedTurns.delete(grp.turn);
          else ui.collapsedTurns.add(grp.turn);
          ui.lastLogSig = "";
          renderLogs(gs, me);
        });
        sec.appendChild(hdr);

        if (!isCollapsed) {
          const body = document.createElement("div");
          body.className = "log-turn-body";
          grp.items.forEach((item) => {
            const div = document.createElement("div");
            div.className = `log-item ${item.kind || "info"}`;
            div.innerHTML = formatLogHtml(item.text, gs.players);
            body.appendChild(div);
          });
          sec.appendChild(body);
        }
        list.appendChild(sec);
      });

      if (!list.children.length) {
        list.innerHTML = `<div class="muted-xs log-empty">当前筛选条件下暂无战报</div>`;
      }

      if (wasAtBottom || latestTurn <= 1) list.scrollTop = list.scrollHeight;
      else list.scrollTop = prevScroll;
    }

    // ============ 己方操作区（E1 增量手牌 + B4 紧凑能力 + A8 防误触与超5张预警 + D1 快捷键标） ============
    function clearEndArm() {
      ui.endArmed = false;
      clearTimeout(ui.endArmTimer);
      ui.endArmTimer = null;
    }

    function ensurePlayerDockSkeleton() {
      const dock = $("playerDock");
      if (!dock) return null;
      if (!dock.querySelector(".dock-top")) {
        dock.innerHTML = `
          <div class="dock-top">
            <div class="dock-stats" id="dockStats"></div>
            <div class="dock-actions" id="dockActions"></div>
          </div>
          <div class="dock-abilities-bar" id="dockAbilitiesBar"></div>
          <div class="dock-body dock-body-full">
            <div class="hand-zone">
              <div class="zone-label" id="handZoneLabel"></div>
              <div class="hand-cards" id="myHandCards"></div>
            </div>
          </div>
        `;
      }
      return dock;
    }

    function renderPlayerDock(gs, me) {
      const dock = ensurePlayerDockSkeleton();
      if (!dock) return;
      const isMyTurn = gs.current_player_id === me.id && gs.phase !== "game_over";
      const f = me.flags || {};
      const handCostSum = (me.hand || []).reduce((s, c) => s + (c.cost || 0), 0);

      // 1. 顶部数值条
      const statsEl = $("dockStats");
      const statsHtml = `${BZUI.myStats(me, f, handCostSum, isMyTurn)}${renderFlagsHtml(f)}`;
      if (statsEl.dataset.sig !== statsHtml) {
        statsEl.dataset.sig = statsHtml;
        statsEl.innerHTML = statsHtml;
      }

      // 2. 操作按钮区
      const actionsEl = $("dockActions");
      let actionBtns = "";
      const playableCount = (me.hand || []).filter((c) => getCardPlayStatus(gs, me, c).playable).length;
      const hasUnusedAction = isMyTurn && gs.phase === "action" && (f.item_plays_used < f.item_plays_limit) && playableCount > 0;
      if (!isMyTurn || gs.phase !== "action") clearEndArm();

      if (isMyTurn && !gs.pending) {
        if (gs.phase === "prepare") {
          const earnAmt = me.abilities.some((a) => a.id === "ability_zili") ? 4 : 2;
          actionBtns = `
            <button class="btn btn-primary" id="btnPrepEarn">💰 赚钱 (+${earnAmt}金) <kbd class="btn-kbd">E</kbd></button>
            <button class="btn btn-secondary" id="btnPrepShop">🏪 随机商店 (3+1) <kbd class="btn-kbd">S</kbd></button>
            <button class="btn btn-secondary" id="btnPrepBasicShop">🧰 基础商店 (限3张) <kbd class="btn-kbd">B</kbd></button>
          `;
        } else if (gs.phase === "action") {
          const earnAmt = me.abilities.some((a) => a.id === "ability_zili") ? 4 : 2;
          const canEarn = f.item_plays_used === 0 && !f.played_any_card_this_turn;
          const endLabel = ui.endArmed
            ? `⚠️ 还有可出牌，再点确认结束`
            : `⏭️ 结束行动 <kbd class="btn-kbd">Space</kbd>`;
          actionBtns = `
            <button class="btn btn-primary" id="btnActEarn" ${canEarn ? "" : "disabled title='本阶段已出牌，无法赚钱'"}>💰 赚钱 (+${earnAmt}金) <kbd class="btn-kbd">E</kbd></button>
            <button class="btn ${ui.endArmed ? "btn-warn-armed" : "btn-danger"}" id="btnEndAction">${endLabel}</button>
          `;
        }
        if (me.abilities.some((a) => a.id === "ability_jiasushu") && !f.used_haste_this_turn && me.coins >= 3) {
          actionBtns += `<button class="btn btn-ghost btn-sm" id="btnActHaste">⚡ 加速术 (-3金 出牌+1)</button>`;
        }
        if (f.kuihua_mod && !f.used_kuihua_this_turn && me.coins >= 2) {
          actionBtns += `<button class="btn btn-ghost btn-sm" id="btnActKuihua">📕 葵花宝典 (-2金 出牌+1)</button>`;
        }
        if (me.abilities.some((a) => a.id === "ability_chongzhu") && !f.used_reforge_this_turn && me.hand.length > 0) {
          actionBtns += `<button class="btn btn-ghost btn-sm" id="btnActReforge">🔨 重铸 (弃1摸1)</button>`;
        }
      } else if (gs.phase !== "game_over") {
        const cur = gs.players.find((p) => p.id === gs.current_player_id);
        actionBtns = `<span class="wait-turn-label">⏳ 等待 ${cur ? escapeHtml(cur.name) : ""} 操作...</span>`;
      }

      if (actionsEl.dataset.sig !== actionBtns) {
        actionsEl.dataset.sig = actionBtns;
        actionsEl.innerHTML = actionBtns;
        if ($("btnPrepEarn")) $("btnPrepEarn").addEventListener("click", () => adapter.sendAction("prepare_earn"));
        if ($("btnPrepShop")) $("btnPrepShop").addEventListener("click", () => adapter.sendAction("prepare_shop"));
        if ($("btnPrepBasicShop")) $("btnPrepBasicShop").addEventListener("click", () => adapter.sendAction("prepare_basic_shop"));
        if ($("btnActEarn")) $("btnActEarn").addEventListener("click", () => adapter.sendAction("action_earn"));
        if ($("btnEndAction")) {
          $("btnEndAction").addEventListener("click", () => {
            if (hasUnusedAction && !ui.endArmed) {
              ui.endArmed = true;
              clearTimeout(ui.endArmTimer);
              ui.endArmTimer = setTimeout(() => {
                ui.endArmed = false;
                rerenderNow();
              }, 3200);
              rerenderNow();
              return;
            }
            clearEndArm();
            adapter.sendAction("end_action");
          });
        }
        if ($("btnActHaste")) $("btnActHaste").addEventListener("click", () => adapter.sendAction("active_ability", { ability_key: "haste" }));
        if ($("btnActKuihua")) $("btnActKuihua").addEventListener("click", () => adapter.sendAction("active_ability", { ability_key: "kuihua" }));
        if ($("btnActReforge")) $("btnActReforge").addEventListener("click", () => adapter.sendAction("active_ability", { ability_key: "reforge" }));
      }

      // 3. B4 紧凑能力徽章条（不占手牌区宽度，悬停浮出全文，点击放大原图）
      const abBar = $("dockAbilitiesBar");
      const abSig = JSON.stringify((me.abilities || []).map((a) => a.uid || a.id)) + `|${me.max_abilities}`;
      if (abBar.dataset.sig !== abSig) {
        abBar.dataset.sig = abSig;
        const badges = (me.abilities || []).map((a) => `
          <button type="button" class="my-ability-badge" data-ab-uid="${escapeAttr(a.uid || a.id)}">
            <span class="ab-badge-name">✨ ${escapeHtml(a.name)}</span>
            <span class="ab-popover"><strong>${escapeHtml(a.name)}</strong><span>${highlightEffectHtml(a.effect)}</span></span>
          </button>
        `).join("");
        abBar.innerHTML = `
          <span class="ab-bar-label">✨ 生效能力 (${me.abilities.length}/${me.max_abilities})</span>
          <div class="ab-badge-strip">${badges || '<span class="muted-xs">暂无生效能力牌</span>'}</div>
        `;
        abBar.querySelectorAll(".my-ability-badge").forEach((btn, idx) => {
          const a = me.abilities[idx];
          if (a) btn.addEventListener("click", () => openCardPreview(a.name, a.image, a.effect, a.flavor));
        });
      }

      // 4. A8 手牌标题与超 5 张预警
      const overCnt = Math.max(0, (me.hand || []).length - 5);
      const labelEl = $("handZoneLabel");
      const tipText = isMyTurn && (gs.phase === "action" || gs.phase === "shop")
        ? "点击亮边卡牌打出（数字键 1~9 快捷出牌，悬停放大）"
        : "等待出牌时机（悬停可放大查看效果）";
      labelEl.innerHTML = `
        <span>🃏 我的手牌 (<strong>${me.hand.length}</strong>/5)</span>
        ${overCnt > 0 ? `<span class="hand-over-warn">⚠️ 超上限！回合末将弃 ${overCnt} 张</span>` : ""}
        <span class="zone-subtip">— ${tipText}</span>
      `;

      // 5. E1 增量复用手牌 DOM 节点（不重播 fanIn，不打断悬停）
      const handEl = $("myHandCards");
      if (!me.hand.length) {
        handEl.innerHTML = `<div class="hand-empty-tip">暂无手牌，可在准备阶段打开商店购买卡牌。</div>`;
        handEl.classList.remove("fan");
      } else {
        const emptyTip = handEl.querySelector(".hand-empty-tip");
        if (emptyTip) emptyTip.remove();

        const existingCards = new Map();
        Array.from(handEl.children).forEach((el) => {
          if (el.classList.contains("game-card") && el.dataset.uid) existingCards.set(el.dataset.uid, el);
          else el.remove();
        });

        const keepUids = new Set(me.hand.map((c) => c.uid));
        existingCards.forEach((el, uid) => { if (!keepUids.has(uid)) el.remove(); });

        me.hand.forEach((c, idx) => {
          const st = getCardPlayStatus(gs, me, c);
          const opts = {
            playable: st.playable,
            isReaction: st.isReaction,
            badgeText: st.badgeText || "",
            disabled: !st.playable && !st.isReaction,
            disabledReason: st.reason,
            shortcut: idx < 9 ? String(idx + 1) : "",
            onClick: st.playable ? () => adapter.sendAction("play_card", { card_uid: c.uid }) : null,
          };
          let cardEl = existingCards.get(c.uid);
          if (!cardEl) {
            cardEl = createCardElement(c, opts);
            if (!ui.reduceMotion) cardEl.classList.add("card-enter");
            handEl.appendChild(cardEl);
          } else {
            cardEl.classList.remove("card-enter");
            updateCardElement(cardEl, c, opts);
            handEl.appendChild(cardEl);
          }
        });
      }
    }

    // ============ A1 + A5 挂起弹窗（点选目标不遮挡；选项/数字改为可收起的底部抽屉） ============
    function renderPendingModal(gs, me) {
      const modal = $("pendingModal");
      const body = $("pendingModalBody");
      const pend = gs.pending;

      if (!pend) {
        modal.style.display = "none";
        modal.classList.remove("as-drawer", "drawer-collapsed");
        ui.pendingSignature = null;
        ui.drawerCollapsed = false;
        return;
      }

      const needMe = pend.multi ? (pend.waiting_players || []).includes(me.id) : pend.player_id === me.id;
      if (!needMe || pend.target_pick) {
        // A1: target_pick 改为直接点对手卡片 + 舞台条，不弹窗遮挡桌面
        // A4: 非本人需要响应时也不弹窗，由舞台顶部 waiting-banner 提示
        modal.style.display = "none";
        return;
      }

      const sig = JSON.stringify({ t: pend.title, d: pend.description, v: gs.version, pid: me.id });
      if (ui.pendingSignature === sig && modal.style.display === "flex") return;
      ui.pendingSignature = sig;
      ui.selectedCardUids = [];
      ui.drawerCollapsed = false;

      const isDrawer = pend.type === "choose_option" || pend.type === "choose_number";
      modal.classList.toggle("as-drawer", isDrawer);
      modal.classList.remove("drawer-collapsed");
      modal.style.display = "flex";

      let eventHeader = "";
      let descText = pend.description || "";
      if (pend.event && pend.event.flavor) {
        eventHeader = `<div class="event-flavor modal-ev-flavor">${escapeHtml(pend.event.flavor)}</div>`;
        if (descText.trim() === pend.event.flavor.trim()) descText = "请选择你的应对方式：";
      }

      const peekBtnHtml = isDrawer
        ? `<button type="button" class="btn btn-ghost btn-sm" id="btnToggleDrawerPeek">👁️ 查看牌桌</button>`
        : "";

      if (pend.type === "choose_option") {
        body.innerHTML = `
          <div class="modal-top-bar">
            <h3>${escapeHtml(pend.title)}</h3>
            ${peekBtnHtml}
          </div>
          <div class="drawer-content">
            ${eventHeader}
            ${descText ? `<p class="modal-desc">${highlightEffectHtml(descText)}</p>` : ""}
            <div class="choice-list" id="pendChoices"></div>
          </div>
        `;
        const list = $("pendChoices");
        (pend.options || []).forEach((opt) => {
          const btn = document.createElement("button");
          btn.className = "choice-btn";
          btn.disabled = !!opt.disabled;
          btn.textContent = opt.label;
          btn.addEventListener("click", () => adapter.sendAction("resolve_pending", { payload: { choice: opt.value } }));
          list.appendChild(btn);
        });
      } else if (pend.type === "choose_number") {
        const mn = pend.min || 1;
        const mx = pend.max || 1;
        const def = pend.default || mn;
        body.innerHTML = `
          <div class="modal-top-bar">
            <h3>${escapeHtml(pend.title)}</h3>
            ${peekBtnHtml}
          </div>
          <div class="drawer-content">
            <p class="modal-desc">${highlightEffectHtml(descText)}</p>
            <div class="num-picker-row">
              <input type="range" id="pendRange" min="${mn}" max="${mx}" value="${def}" class="num-range" />
              <strong id="pendRangeVal" class="num-range-val">${def}</strong>
            </div>
            <button class="btn btn-primary btn-lg" id="btnConfirmNum">确认数量</button>
          </div>
        `;
        $("pendRange").addEventListener("input", (e) => { $("pendRangeVal").textContent = e.target.value; });
        $("btnConfirmNum").addEventListener("click", () => adapter.sendAction("resolve_pending", { payload: { number: parseInt($("pendRange").value, 10) } }));
      } else if (pend.type === "choose_cards") {
        const minSel = pend.min_select ?? 1;
        const maxSel = pend.max_select ?? 1;
        body.innerHTML = `
          <h3>${escapeHtml(pend.title)}</h3>
          <p class="modal-desc">${highlightEffectHtml(descText)}（需选 ${minSel}${maxSel > minSel ? "~" + maxSel : ""} 张）</p>
          <div class="card-select-grid" id="pendCardGrid"></div>
          <div class="modal-footer-actions">
            ${minSel === 0 ? '<button class="btn btn-ghost" id="btnSkipCards">跳过不选</button>' : ""}
            <button class="btn btn-primary" id="btnConfirmCards" ${minSel > 0 ? "disabled" : ""}>确认选择 (0)</button>
          </div>
        `;
        const grid = $("pendCardGrid");
        const updateBtn = () => {
          const cnt = ui.selectedCardUids.length;
          $("btnConfirmCards").textContent = `确认选择 (${cnt})`;
          $("btnConfirmCards").disabled = cnt < minSel || cnt > maxSel;
        };
        (pend.cards || []).forEach((c) => {
          const wrap = document.createElement("div");
          wrap.className = "selectable-card-wrap";
          wrap.appendChild(createCardElement(c, { playable: true }));
          wrap.addEventListener("click", () => {
            const idx = ui.selectedCardUids.indexOf(c.uid);
            if (idx >= 0) {
              ui.selectedCardUids.splice(idx, 1);
              wrap.classList.remove("selected");
            } else if (maxSel === 1) {
              ui.selectedCardUids = [c.uid];
              grid.querySelectorAll(".selectable-card-wrap").forEach((w) => w.classList.remove("selected"));
              wrap.classList.add("selected");
            } else if (ui.selectedCardUids.length < maxSel) {
              ui.selectedCardUids.push(c.uid);
              wrap.classList.add("selected");
            }
            updateBtn();
          });
          grid.appendChild(wrap);
        });
        if ($("btnSkipCards")) $("btnSkipCards").addEventListener("click", () => adapter.sendAction("resolve_pending", { payload: { card_uids: [] } }));
        $("btnConfirmCards").addEventListener("click", () => adapter.sendAction("resolve_pending", { payload: { card_uids: ui.selectedCardUids.slice() } }));
      }

      if ($("btnToggleDrawerPeek")) {
        $("btnToggleDrawerPeek").addEventListener("click", () => {
          ui.drawerCollapsed = !ui.drawerCollapsed;
          modal.classList.toggle("drawer-collapsed", ui.drawerCollapsed);
          $("btnToggleDrawerPeek").textContent = ui.drawerCollapsed ? "⬆️ 展开选项" : "👁️ 查看牌桌";
        });
      }
    }

    // ============ C4 首次对局新手引导气泡 ============
    const TOUR_STEPS = [
      { sel: "#dockActions", title: "① 准备与行动操作", text: "准备阶段可以在「赚钱 / 随机商店 / 基础商店」三选一；行动阶段可以出牌或赚钱，还支持 E / S / B / Space 快捷键。" },
      { sel: "#myHandCards", title: "② 手牌悬停与出牌", text: "亮边卡牌可以直接点击（或按数字键 1~9）打出；悬停在牌上会自动放大看全文，悬停伤害牌还会在对手头上预估伤害。" },
      { sel: "#centerStage", title: "③ 中央舞台与目标点选", text: "这里展示本回合事件、商店和最近出牌。出伤害牌选目标时无需弹窗，直接点击上方发光的对手卡片即可。" },
      { sel: ".log-column", title: "④ 分组可筛选战报", text: "战报按回合自动分组，可筛选「与我相关」或「只看伤害」；手机竖屏时点击战报标题即可展开或收起。" },
    ];

    function clearTourTimer() {
      if (ui.tourTimer) {
        clearTimeout(ui.tourTimer);
        ui.tourTimer = null;
      }
    }

    function removeTour(keepStep) {
      clearTourTimer();
      const oldLayer = $("bzTourLayer");
      if (oldLayer) oldLayer.remove();
      const oldPop = $("bzTourPopover");
      if (oldPop) oldPop.remove();
      document.querySelectorAll(".tour-focus").forEach((el) => el.classList.remove("tour-focus"));
      if (!keepStep) {
        ui.tourActive = false;
        ui.tourPaused = false;
      }
    }

    function positionTourPopover(pop, target) {
      const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
      const vw = (window.visualViewport && window.visualViewport.width) || window.innerWidth;
      const rect = target.getBoundingClientRect();
      const pw = Math.min(340, vw - 24);
      pop.style.width = `${pw}px`;
      const ph = Math.min(pop.offsetHeight || 160, vh - 24);
      const left = Math.max(12, Math.min(vw - pw - 12, rect.left + rect.width / 2 - pw / 2));

      let top;
      const spaceAbove = rect.top - 16;
      const spaceBelow = vh - rect.bottom - 16;
      if (spaceAbove >= ph) {
        top = rect.top - ph - 12;
      } else if (spaceBelow >= ph) {
        top = rect.bottom + 12;
      } else {
        top = Math.max(12, Math.min(vh - ph - 12, (vh - ph) / 2));
      }
      top = Math.max(12, Math.min(vh - ph - 12, top));
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    }

    function renderTourStep() {
      if (ui.tourDone) {
        removeTour(false);
        return;
      }
      // 若当前存在首回合事件/选择弹窗，暂缓展示，等弹窗结束后再恢复，避免遮挡
      if (ui.lastGs && ui.lastGs.pending) {
        removeTour(true);
        ui.tourActive = true;
        ui.tourPaused = true;
        return;
      }
      removeTour(true);
      if (ui.tourStep >= TOUR_STEPS.length) {
        ui.tourDone = true;
        ui.tourActive = false;
        ui.tourPaused = false;
        savePref("tourDone", true);
        return;
      }
      const step = TOUR_STEPS[ui.tourStep];
      const target = document.querySelector(step.sel);
      if (!target) {
        ui.tourStep += 1;
        renderTourStep();
        return;
      }

      // 将目标滚动到可视区域内，避免手机端气泡落到屏幕外
      try {
        target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      } catch (e) {
        try { target.scrollIntoView(false); } catch (e2) {}
      }

      ui.tourActive = true;
      ui.tourPaused = false;
      target.classList.add("tour-focus");

      // 背景遮罩和气泡分离挂载到 body，避免 .tour-focus (z-index: 185) 反过来压住气泡
      const layer = document.createElement("div");
      layer.id = "bzTourLayer";
      layer.className = "tour-layer";
      layer.setAttribute("aria-hidden", "true");
      document.body.appendChild(layer);

      const pop = document.createElement("div");
      pop.id = "bzTourPopover";
      pop.className = "tour-popover parchment-panel";
      pop.innerHTML = `
        <div class="tour-step-tag">新手引导 ${ui.tourStep + 1} / ${TOUR_STEPS.length}</div>
        <h4>${step.title}</h4>
        <p>${step.text}</p>
        <div class="tour-btns">
          <button type="button" class="btn btn-ghost btn-sm" id="btnTourSkip">跳过引导</button>
          <button type="button" class="btn btn-primary btn-sm" id="btnTourNext">${ui.tourStep === TOUR_STEPS.length - 1 ? "我知道了" : "下一步 →"}</button>
        </div>
      `;
      document.body.appendChild(pop);
      positionTourPopover(pop, target);

      $("btnTourSkip").addEventListener("click", () => {
        ui.tourDone = true;
        savePref("tourDone", true);
        removeTour(false);
      });
      $("btnTourNext").addEventListener("click", () => {
        ui.tourStep += 1;
        renderTourStep();
      });
    }

    function startTour(manual = false) {
      if (ui.tourDone) return;
      if (!manual && window.innerWidth <= 768) {
        // 手机端不自动弹出教程，避免遮挡或卡住操作，玩家可在「设置」里手动查看
        return;
      }
      if (!manual && (ui.tourActive || ui.tourTimer)) return;
      clearTourTimer();
      ui.tourStep = 0;
      ui.tourPaused = false;
      ui.tourTimer = setTimeout(() => {
        ui.tourTimer = null;
        renderTourStep();
      }, manual ? 80 : 650);
    }

    // ============ D1 键盘快捷键 ============
    function initShortcuts() {
      document.addEventListener("keydown", (e) => {
        const tag = (e.target && e.target.tagName) || "";
        if (["INPUT", "TEXTAREA", "SELECT"].includes(tag)) return;

        if (e.key === "Escape") {
          if ($("infoModal") && $("infoModal").style.display === "flex") {
            $("infoModal").style.display = "none";
            return;
          }
          if ($("settingsMenu")) $("settingsMenu").classList.remove("open");
          if (ui.tourActive) { ui.tourDone = true; savePref("tourDone", true); removeTour(); return; }
          if ($("pendingModal") && $("pendingModal").classList.contains("as-drawer") && $("pendingModal").style.display === "flex") {
            const peek = $("btnToggleDrawerPeek");
            if (peek) peek.click();
          }
          return;
        }

        const gs = ui.lastGs;
        const me = ui.lastMe;
        if (!gs || !me || $("gameView").style.display === "none") return;
        if ($("infoModal") && $("infoModal").style.display === "flex") return;
        if ($("privacyMask") && $("privacyMask").style.display === "flex") return;
        if (gs.pending || gs.current_player_id !== me.id) return;

        const key = e.key.toLowerCase();
        if (key === "e") {
          const btn = $("btnPrepEarn") || $("btnActEarn");
          if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
        } else if (key === "s" && gs.phase === "prepare") {
          const btn = $("btnPrepShop");
          if (btn) { e.preventDefault(); btn.click(); }
        } else if (key === "b" && gs.phase === "prepare") {
          const btn = $("btnPrepBasicShop");
          if (btn) { e.preventDefault(); btn.click(); }
        } else if (e.code === "Space") {
          const btn = $("btnShopClose") || $("btnEndAction");
          if (btn) { e.preventDefault(); btn.click(); }
        } else if (/^[1-9]$/.test(e.key)) {
          const idx = parseInt(e.key, 10) - 1;
          const card = (me.hand || [])[idx];
          if (card && getCardPlayStatus(gs, me, card).playable) {
            e.preventDefault();
            adapter.sendAction("play_card", { card_uid: card.uid });
          }
        }
      });
    }

    // ============ 预览 / 图鉴 / 规则 ============
    function openCardPreview(title, imgUrl, desc, flavor) {
      $("infoModalTitle").textContent = `原版卡面：${title}`;
      $("infoModalContent").innerHTML = `
        <div class="center-text">
          <img src="${escapeAttr(imgUrl)}" alt="${escapeAttr(title)}" class="preview-card-img" />
          ${flavor ? `<p class="preview-flavor">“${escapeHtml(flavor)}”</p>` : ""}
          <p class="preview-desc">${highlightEffectHtml(desc || "")}</p>
        </div>
      `;
      $("infoModal").style.display = "flex";
    }

    async function openCatalogModal() {
      const cat = await adapter.getCatalog();
      if (!cat) return;
      const total = (cat.items ? cat.items.length : 0) + (cat.abilities ? cat.abilities.length : 0) + (cat.events ? cat.events.length : 0);
      $("infoModalTitle").textContent = `📚 《不知道》全卡牌图鉴（共 ${total} 张）`;
      const content = $("infoModalContent");
      content.innerHTML = `
        <div class="catalog-tabs">
          <button class="btn btn-primary btn-sm" data-cat="items">基础与道具 (${cat.items.length})</button>
          <button class="btn btn-ghost btn-sm" data-cat="abilities">能力牌 (${cat.abilities.length})</button>
          <button class="btn btn-ghost btn-sm" data-cat="events">事件牌 (${cat.events.length})</button>
        </div>
        <div class="catalog-grid" id="catalogGrid"></div>
      `;
      const renderCat = (k) => {
        const grid = $("catalogGrid");
        grid.innerHTML = "";
        if (k === "events") {
          cat.events.forEach((ev) => {
            const div = document.createElement("div");
            div.className = "catalog-event-card";
            div.innerHTML = `
              <div class="catalog-ev-head">
                <strong>📜 ${escapeHtml(ev.name)}</strong>
                <button class="btn btn-ghost btn-sm">🔍 原图</button>
              </div>
              <div class="catalog-ev-flavor">${escapeHtml(ev.flavor)}</div>
              <div class="catalog-ev-eff">${highlightEffectHtml(ev.effect)}</div>
            `;
            div.querySelector("button").addEventListener("click", () => openCardPreview(ev.name, ev.image, ev.effect, ev.flavor));
            grid.appendChild(div);
          });
        } else {
          (k === "items" ? cat.items : cat.abilities).forEach((c) => {
            grid.appendChild(createCardElement(c, { playable: true, onClick: () => openCardPreview(c.name, c.image, c.effect, c.flavor) }));
          });
        }
      };
      content.querySelectorAll("[data-cat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          content.querySelectorAll("[data-cat]").forEach((b) => { b.classList.remove("btn-primary"); b.classList.add("btn-ghost"); });
          btn.classList.add("btn-primary");
          btn.classList.remove("btn-ghost");
          renderCat(btn.dataset.cat);
        });
      });
      renderCat("items");
      $("infoModal").style.display = "flex";
    }

    function openRulesModal() {
      $("infoModalTitle").textContent = "📖 《不知道》V2 卡牌对战规则说明书";
      $("infoModalContent").innerHTML = `
        <div class="rules-prose">
          <h4>一、两种对战模式</h4>
          <ul>
            <li><strong>⚔️ 大乱斗模式（2~4人）</strong>：最后唯一存活者获胜。阵亡玩家化为幽灵，轮到自己回合可掷一次骰（5-6 点对任意存活玩家造成 1 点伤害）；存活玩家每回合行动阶段可额外弃 1 张带伤害的牌（不计入出牌次数）对死亡玩家<strong>鞭尸</strong>，压制其接下来 2 个幽灵回合无法攻击。</li>
            <li><strong>🛡️ 2v2 组队模式（4人）</strong>：◆红队与 ●蓝队交错落座，击倒敌方全员获胜。每队整局限 <strong>1 次复活</strong>：存活队友可在回合最开始选择跳过自身一整个回合，以 <strong>2 生命、5 金币、保留原生效能力牌</strong> 复活队友。</li>
          </ul>
          <h4>二、初始状态与上限</h4>
          <ul>
            <li>每位玩家初始 <strong>6 点生命</strong>（上限 6）、<strong>0 点护甲</strong>（初始上限 2，最高 4）、<strong>5 枚金币</strong>。</li>
            <li>手牌上限在 <strong>回合结束时结算</strong>（最多保留 5 张，回合内可暂时超过）。</li>
            <li>同时最多生效 <strong>2 张能力牌</strong>（【祭坛】可扩至 3 张），同名能力牌不可重复装备。</li>
          </ul>
          <h4>三、回合流程与双商店</h4>
          <ul>
            <li><strong>1. 起始阶段</strong>：摸取 1 张事件牌并结算；随后获得 1 金币固定收入（【自立】除外）。</li>
            <li><strong>2. 准备阶段（三选一）</strong>：① <strong>赚钱</strong>（+2金）；② <strong>随机商店</strong>（固定展示 <strong>3 道具 + 1 能力</strong>，能力牌每种 2 张）；③ <strong>基础商店</strong>（小刀/护甲/绷带，每次限买 3 张，同名本回合递增加价：小刀/护甲 +1 金，绷带 +2 金）。</li>
            <li><strong>3. 行动阶段（二选一）</strong>：① <strong>赚钱</strong>（+2金）；② <strong>出牌</strong>（每回合限打 1 张非能力牌；能力牌、每回合第一张绷带及标注“不计入出牌次数”的牌不占上限）。</li>
          </ul>
          <h4>四、快捷键速查</h4>
          <p><kbd>E</kbd> 赚钱 · <kbd>S</kbd> 随机商店 · <kbd>B</kbd> 基础商店 · <kbd>1~9</kbd> 打出对应手牌 · <kbd>Space</kbd> 结束采购/行动 · <kbd>Esc</kbd> 关闭弹窗或查看牌桌。</p>
        </div>
      `;
      $("infoModal").style.display = "flex";
    }

    // ============ 主渲染入口 ============
    function renderGame(snap) {
      if (!snap || !snap.state) return;
      const gs = snap.state;
      const myId = snap.viewer_id || adapter.getPlayerId();
      const me = gs.players.find((p) => p.id === myId) || gs.players[0];
      const cur = gs.players.find((p) => p.id === gs.current_player_id);

      ui.lastGs = gs;
      ui.lastMe = me;

      const modeBadge = gs.game_mode === "2v2" ? "【2v2】" : "【大乱斗】";
      const bmBadge = gs.blood_moon_active ? " · 🩸血月(伤害+1)" : (gs.blood_moon_enabled ? ` · 🩸血月(${gs.blood_moon_turn}回合)` : "");
      $("lblTurnPhase").textContent = `${modeBadge} 第 ${gs.turn_number} 回合 · ${cur ? cur.name : ""} · ${phaseLabel(gs.phase)}${bmBadge}`;
      $("lblTurnPhase").classList.toggle("pill-blood", !!gs.blood_moon_active);

      $("cntEventDeck").textContent = gs.event_deck_count;
      if ($("cntItemDeck")) $("cntItemDeck").textContent = gs.item_deck_count ?? gs.shop_deck_count;
      if ($("cntAbilityDeck")) $("cntAbilityDeck").textContent = gs.ability_deck_count ?? 0;
      $("cntDiscard").textContent = gs.discard_count;

      // 骰子展示与自动隐藏统一交由 BZUI.enhance 按 seq 控制，防止重复跳动或残留
      renderOpponents(gs, me);
      renderCenterStage(gs, me);
      renderLogs(gs, me);
      renderPlayerDock(gs, me);
      renderPendingModal(gs, me);
      refreshDamagePreviews();
      if (window.BZUI) BZUI.enhance(gs, me);

      if (ui.tourPaused && !gs.pending && gs.phase !== "game_over") {
        ui.tourPaused = false;
        renderTourStep();
      } else if (ui.tourActive && !ui.tourPaused && gs.pending) {
        removeTour(true);
        ui.tourActive = true;
        ui.tourPaused = true;
      } else if (
        !ui.tourDone &&
        !ui.tourActive &&
        !ui.tourTimer &&
        !gs.pending &&
        (gs.phase === "prepare" || gs.phase === "action") &&
        window.innerWidth > 768
      ) {
        startTour(false);
      }
    }

    function rerenderNow() {
      if (ui.lastGs && adapter.getSnapshot) {
        const snap = adapter.getSnapshot();
        if (snap && snap.started) renderGame(snap);
      }
    }

    function reset() {
      clearEndArm();
      removeTour(false);
      clearTimeout(showStageTicker._t);
      ui.hoveredCardId = null;
      ui.lastGs = null;
      ui.lastMe = null;
      ui.lastEventKey = null;
      ui.lastPlaySeq = 0;
      ui.lastLogSig = "";
      ui.lastLogCount = 0;
      ui.lastTickerText = "";
      ui.stageKey = "";
      ui.pendingSignature = null;
      ui.collapsedTurns.clear();
      ui.bloodMoonShown = false;
      const dice = $("diceWidget");
      if (dice) {
        dice.classList.remove("roll");
        dice.style.display = "none";
      }
      document.querySelectorAll(".stage-log-ticker").forEach((el) => el.remove());
      const dock = $("playerDock");
      if (dock) dock.innerHTML = "";
      const row = $("opponentsRow");
      if (row) row.innerHTML = "";
    }

    initTopbarSettings();
    initLobbyHelpers();
    initShortcuts();

    if ($("btnOpenCatalog")) $("btnOpenCatalog").addEventListener("click", openCatalogModal);
    if ($("btnOpenRules")) $("btnOpenRules").addEventListener("click", openRulesModal);
    if ($("btnCloseInfoModal")) $("btnCloseInfoModal").addEventListener("click", () => { $("infoModal").style.display = "none"; });
    if ($("infoModal")) $("infoModal").addEventListener("click", (e) => { if (e.target === $("infoModal")) $("infoModal").style.display = "none"; });

    return {
      renderGame,
      reset,
      getHotseatNames,
      setConnectionStatus,
      openCardPreview,
      openCatalogModal,
      openRulesModal,
      teamBadgeHtml,
      escapeHtml,
      escapeAttr,
      showToast,
    };
  }

  window.BZRender = { create: createRenderer, escapeHtml, escapeAttr, teamBadgeHtml };
})();
