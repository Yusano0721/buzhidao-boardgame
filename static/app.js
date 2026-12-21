(() => {
  const state = {
    roomId: null,
    playerId: null,
    mode: "solo",
    snapshot: null,
    eventSource: null,
    useRawCardArt: false,
    catalog: null,
    hotseatPrivacy: true,
    lastHumanViewer: null,
    lanInfo: null,
    selectedCardUids: [],
    pendingSignature: null,
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  async function api(url, method = "GET", body = null) {
    const opts = { method, headers: {} };
    if (body !== null) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    const data = await res.json();
    if (!res.ok && data.error) {
      showToast("⚠️ " + data.error);
    }
    return data;
  }

  function cardIcon(card) {
    const name = card.name || "";
    if (card.category === "ability") return "✨";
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
    const map = {
      start: "起始阶段",
      prepare: "准备阶段",
      shop: "商店采购",
      action: "行动阶段",
      game_over: "游戏结束",
    };
    return map[phase] || phase;
  }

  // ============ 大厅事件绑定 ============
  function initLobby() {
    document.querySelectorAll(".mode-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".mode-tab").forEach((t) => t.classList.remove("active"));
        document.querySelectorAll(".mode-panel").forEach((p) => p.classList.remove("active"));
        tab.classList.add("active");
        $("panel-" + tab.dataset.mode).classList.add("active");
      });
    });

    document.querySelectorAll(".seg-group").forEach((grp) => {
      grp.querySelectorAll(".seg").forEach((btn) => {
        btn.addEventListener("click", () => {
          grp.querySelectorAll(".seg").forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
        });
      });
    });

    $("btnStartSolo").addEventListener("click", async () => {
      const name = $("soloName").value.trim() || "冒险者";
      const aiCount = parseInt(document.querySelector("#soloAiCount .seg.active").dataset.val, 10);
      const res = await api("/api/rooms", "POST", { mode: "solo", name, ai_count: aiCount });
      if (res.ok) enterRoom(res.room_id, res.player_id, "solo");
    });

    $("btnStartHotseat").addEventListener("click", async () => {
      const raw = $("hotseatNames").value.trim();
      const names = raw.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
      if (names.length < 2) {
        showToast("热座模式请至少输入 2 名真人玩家（用逗号分隔）");
        return;
      }
      const aiCount = parseInt(document.querySelector("#hotseatAiCount .seg.active").dataset.val, 10);
      state.hotseatPrivacy = $("hotseatPrivacy").checked;
      const res = await api("/api/rooms", "POST", {
        mode: "hotseat",
        hotseat_names: names.slice(0, 4),
        ai_count: aiCount,
      });
      if (res.ok) enterRoom(res.room_id, res.player_id, "hotseat");
    });

    $("btnCreateOnline").addEventListener("click", async () => {
      const name = $("onlineHostName").value.trim() || "房主";
      const res = await api("/api/rooms", "POST", { mode: "online", name });
      if (res.ok) enterRoom(res.room_id, res.player_id, "online");
    });

    $("btnJoinOnline").addEventListener("click", async () => {
      const name = $("onlineJoinName").value.trim() || "挑战者";
      const code = $("onlineJoinCode").value.trim().toUpperCase();
      if (!code) {
        showToast("请输入 4 位房间号");
        return;
      }
      const res = await api(`/api/rooms/${code}/join`, "POST", { name });
      if (res.ok) enterRoom(res.room_id, res.player_id, "online");
    });

    $("btnWaitAddAi").addEventListener("click", async () => {
      await api(`/api/rooms/${state.roomId}/add_ai`, "POST", {});
    });

    $("btnWaitStart").addEventListener("click", async () => {
      await api(`/api/rooms/${state.roomId}/start`, "POST", {});
    });

    $("btnToggleCardStyle").addEventListener("click", () => {
      state.useRawCardArt = !state.useRawCardArt;
      $("btnToggleCardStyle").textContent = state.useRawCardArt
        ? "🖼️ 卡面：原版 PNG"
        : "🎨 卡面：高清羊皮纸";
      render();
    });

    $("btnLeaveGame").addEventListener("click", leaveRoom);
    $("btnHomeTitle").addEventListener("click", () => {
      if (state.roomId) leaveRoom();
    });

    $("btnPrivacyReady").addEventListener("click", () => {
      $("privacyMask").style.display = "none";
    });

    $("btnOpenCatalog").addEventListener("click", openCatalogModal);
    $("btnOpenRules").addEventListener("click", openRulesModal);
    $("btnCloseInfoModal").addEventListener("click", () => {
      $("infoModal").style.display = "none";
    });
    $("infoModal").addEventListener("click", (e) => {
      if (e.target === $("infoModal")) $("infoModal").style.display = "none";
    });

    // 加载联机地址提示（公网部署时直接显示当前域名，本地运行时显示局域网地址）
    const isLocalHost = ["127.0.0.1", "localhost"].includes(window.location.hostname);
    if (!isLocalHost) {
      const pubUrl = window.location.origin;
      state.lanInfo = { lan_url: pubUrl };
      $("lanBanner").innerHTML = `公网联机地址：<strong>${pubUrl}</strong>（直接把网址和 4 位房间号发给好友即可联机）`;
    } else {
      api("/api/local_info").then((info) => {
        state.lanInfo = info;
        if (info && info.lan_url) {
          $("lanBanner").innerHTML = `本地联机地址：<strong>${info.lan_url}</strong>（部署到云端后会自动显示公网网址）`;
        }
      });
    }
  }

  function enterRoom(roomId, playerId, mode) {
    state.roomId = roomId;
    state.playerId = playerId;
    state.mode = mode;
    state.lastHumanViewer = null;
    state.pendingSignature = null;

    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }

    const q = mode === "hotseat" ? "" : `?player_id=${encodeURIComponent(playerId)}`;
    const es = new EventSource(`/api/rooms/${roomId}/events${q}`);
    state.eventSource = es;

    es.onmessage = (ev) => {
      try {
        const snap = JSON.parse(ev.data);
        onSnapshot(snap);
      } catch (e) {
        console.error("Failed to parse SSE snapshot", e);
      }
    };
    es.onerror = () => {
      // EventSource 自动重连
    };

    $("topbarGameStatus").style.display = "flex";
    $("btnLeaveGame").style.display = "inline-block";
    $("lblRoomCode").textContent = `房间 ${roomId}`;
  }

  function leaveRoom() {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }
    state.roomId = null;
    state.playerId = null;
    state.snapshot = null;
    state.lastHumanViewer = null;
    $("lobbyView").style.display = "block";
    $("waitingView").style.display = "none";
    $("gameView").style.display = "none";
    $("pendingModal").style.display = "none";
    $("privacyMask").style.display = "none";
    $("topbarGameStatus").style.display = "none";
    $("btnLeaveGame").style.display = "none";
  }

  function onSnapshot(snap) {
    const prevViewer = state.lastHumanViewer;
    state.snapshot = snap;
    if (snap.mode === "hotseat" && snap.viewer_id) {
      state.playerId = snap.viewer_id;
      if (state.hotseatPrivacy && prevViewer && prevViewer !== snap.viewer_id && snap.started && snap.state.phase !== "game_over") {
        const nextPl = snap.state.players.find((p) => p.id === snap.viewer_id);
        if (nextPl && !nextPl.is_ai) {
          $("privacyNextName").textContent = `请【${nextPl.name}】接手操作`;
          $("privacyMask").style.display = "flex";
        }
      }
      state.lastHumanViewer = snap.viewer_id;
    }
    render();
  }

  async function sendAction(type, extra = {}) {
    if (!state.roomId) return;
    await api(`/api/rooms/${state.roomId}/action`, "POST", {
      player_id: state.playerId,
      type,
      ...extra,
    });
  }

  // ============ 渲染主入口 ============
  function render() {
    const snap = state.snapshot;
    if (!snap) return;

    if (!snap.started) {
      $("lobbyView").style.display = "none";
      $("gameView").style.display = "none";
      $("waitingView").style.display = "block";
      renderWaiting(snap);
      return;
    }

    $("lobbyView").style.display = "none";
    $("waitingView").style.display = "none";
    $("gameView").style.display = "flex";

    const gs = snap.state;
    const myId = snap.viewer_id || state.playerId;
    const me = gs.players.find((p) => p.id === myId) || gs.players[0];
    const cur = gs.players.find((p) => p.id === gs.current_player_id);

    $("lblTurnPhase").textContent = `第 ${gs.turn_number} 回合 · ${cur ? cur.name : ""} · ${phaseLabel(gs.phase)}`;
    $("cntEventDeck").textContent = gs.event_deck_count;
    $("cntShopDeck").textContent = gs.shop_deck_count;
    $("cntDiscard").textContent = gs.discard_count;

    // 骰子小部件
    if (gs.last_dice) {
      $("diceWidget").style.display = "block";
      $("diceFace").textContent = `🎲 ${gs.last_dice.value}`;
      $("diceInfo").textContent = `${gs.last_dice.player_name} · ${gs.last_dice.reason}`;
    } else {
      $("diceWidget").style.display = "none";
    }

    renderOpponents(gs, me.id);
    renderCenterStage(gs, me);
    renderLogs(gs.logs);
    renderPlayerDock(gs, me);
    renderPendingModal(gs, me);
  }

  function renderWaiting(snap) {
    $("waitRoomCode").textContent = snap.room_id;
    if (state.lanInfo && state.lanInfo.lan_url) {
      $("waitLanTip").innerHTML = `同局域网好友请访问 <strong>${state.lanInfo.lan_url}</strong> 并输入房间号 <strong>${snap.room_id}</strong> 加入（2~4人开局）。`;
    }
    const list = $("waitSeatList");
    list.innerHTML = "";
    snap.seats.forEach((s, idx) => {
      const div = document.createElement("div");
      div.className = "seat-chip";
      div.innerHTML = `
        <span class="badge ${s.is_ai ? "badge-ai" : "badge-turn"}">${s.is_ai ? "AI 机器人" : `席位 ${idx + 1}`}</span>
        <strong>${escapeHtml(s.name)}</strong>
        ${s.id === state.playerId ? '<small style="color:#8c6725;">（你）</small>' : ""}
      `;
      list.appendChild(div);
    });
    $("btnWaitAddAi").disabled = snap.seats.length >= 4;
    $("btnWaitStart").disabled = snap.seats.length < 2;
  }

  function renderOpponents(gs, myId) {
    const row = $("opponentsRow");
    row.innerHTML = "";
    gs.players
      .filter((p) => p.id !== myId)
      .forEach((p) => {
        const isTurn = p.id === gs.current_player_id && gs.phase !== "game_over";
        const card = document.createElement("div");
        card.className = `opponent-card ${isTurn ? "active-turn" : ""} ${!p.alive ? "dead" : ""}`;

        const flagsHtml = renderFlags(p.flags);
        const abHtml = p.abilities
          .map(
            (a) =>
              `<span class="ability-tag" data-zoom-img="${escapeAttr(a.image)}" data-zoom-title="${escapeAttr(a.name)}" data-zoom-desc="${escapeAttr(a.effect)}">✨ ${escapeHtml(a.name)}</span>`
          )
          .join("");

        card.innerHTML = `
          <div class="opp-head">
            <div class="opp-name">
              ${escapeHtml(p.name)}
              ${p.is_ai ? '<span class="badge badge-ai">AI</span>' : ""}
              ${isTurn ? '<span class="badge badge-turn">回合中</span>' : ""}
              ${!p.alive ? '<span class="badge badge-dead">已阵亡</span>' : ""}
            </div>
            <span class="stat-hand">🃏 ${p.hand_count}/5</span>
          </div>
          <div class="stat-row">
            <span class="stat-hp">❤️ ${p.hp}/${p.max_hp}</span>
            <span class="stat-armor">🛡️ ${p.armor}/${p.max_armor}</span>
            <span class="stat-coin">💰 ${p.coins}</span>
          </div>
          <div class="mini-abilities">${abHtml || '<span style="font-size:11px;color:#8a7a66;">无生效能力</span>'}${flagsHtml}</div>
        `;
        row.appendChild(card);
      });

    row.querySelectorAll("[data-zoom-img]").forEach((el) => {
      el.addEventListener("click", () => openCardPreview(el.dataset.zoomTitle, el.dataset.zoomImg, el.dataset.zoomDesc));
    });
  }

  function renderFlags(f) {
    if (!f) return "";
    const tags = [];
    if (f.smoke_prevent > 0) tags.push(`🐉烟雾×${f.smoke_prevent}`);
    if (f.sharp_bonus > 0) tags.push(`🔪磨刀+${f.sharp_bonus}`);
    if (f.debt_due > 0) tags.push(`🏦借贷×${f.debt_due}`);
    if (f.skip_action_next || f.skip_action_this_turn) tags.push(`🚫跳过行动`);
    if (f.stargaze_next) tags.push(`🔭观星`);
    if (f.temp_hp_loss > 0) tags.push(`⏳临命-${f.temp_hp_loss}`);
    if (f.alien_mod) tags.push(`👽外星改造`);
    if (f.kuihua_mod) tags.push(`📕葵花宝典`);
    return tags.map((t) => `<span class="flag-tag">${t}</span>`).join("");
  }

  function renderCenterStage(gs, me) {
    const stage = $("centerStage");
    const isMyTurn = gs.current_player_id === me.id;
    const cur = gs.players.find((p) => p.id === gs.current_player_id);

    if (gs.phase === "game_over") {
      const winner = gs.players.find((p) => p.id === gs.winner_id);
      stage.innerHTML = `
        <div class="center-text" style="padding: 20px 10px;">
          <div class="hero-ornament">🏆 对局结算 🏆</div>
          <h2 style="font-size:28px;margin:8px 0;">${winner ? `${escapeHtml(winner.name)} 获得最终胜利！` : "全员阵亡 · 平局！"}</h2>
          <p class="hero-desc">本局共进行了 ${gs.turn_number} 个回合。</p>
          <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
            <button class="btn btn-primary btn-lg" id="btnRestartGame">🔄 再来一局</button>
            <button class="btn btn-secondary btn-lg" id="btnBackLobby2">🏠 返回大厅</button>
          </div>
        </div>
      `;
      $("btnRestartGame").addEventListener("click", () => api(`/api/rooms/${state.roomId}/restart`, "POST", {}));
      $("btnBackLobby2").addEventListener("click", leaveRoom);
      return;
    }

    if (gs.phase === "shop") {
      const hasRefresh = me.abilities.some((a) => a.id === "ability_shuaxin") && !me.flags.used_refresh_this_turn && me.coins >= 2;
      stage.innerHTML = `
        <div class="stage-header">
          <div class="stage-title">🏪 商店采购（${escapeHtml(cur.name)} 正在挑选商品）</div>
          ${
            isMyTurn
              ? `<div style="display:flex;gap:8px;flex-wrap:wrap;">
                  ${hasRefresh ? '<button class="btn btn-secondary btn-sm" id="btnShopRefresh">🔄 刷新商店 (2金)</button>' : ""}
                  <button class="btn btn-primary btn-sm" id="btnShopClose">✓ 结束采购</button>
                 </div>`
              : `<span class="pill" style="color:#5f4e3c;border-color:#c69a47;">等待 ${escapeHtml(cur.name)} 选购...</span>`
          }
        </div>
        <div class="shop-grid" id="shopGrid"></div>
      `;
      const grid = $("shopGrid");
      gs.shop_items.forEach((entry) => {
        const canBuy = isMyTurn && !entry.sold && me.coins >= entry.effective_price && !gs.pending;
        const el = createCardElement(entry.card, {
          playable: canBuy,
          sold: entry.sold,
          overridePrice: entry.effective_price,
          discounted: entry.effective_price < entry.card.cost,
          onClick: () => {
            if (canBuy) sendAction("shop_buy", { card_uid: entry.card.uid });
          },
        });
        grid.appendChild(el);
      });
      if ($("btnShopRefresh")) $("btnShopRefresh").addEventListener("click", () => sendAction("shop_refresh"));
      if ($("btnShopClose")) $("btnShopClose").addEventListener("click", () => sendAction("shop_close"));
      return;
    }

    // 默认展示当前事件牌
    const ev = gs.current_event;
    if (ev) {
      stage.innerHTML = `
        <div class="stage-header">
          <div class="stage-title">📜 本回合事件</div>
          <button class="btn btn-ghost btn-sm" id="btnZoomEvent">🔍 查看事件原图</button>
        </div>
        <div class="event-banner-card">
          <div class="event-banner-top">
            <span class="event-banner-title">${escapeHtml(ev.name)}</span>
            <span style="font-size:12px;color:#8c6725;font-weight:700;">事件牌</span>
          </div>
          <div class="event-flavor">${escapeHtml(ev.flavor || "")}</div>
          <div class="event-effect">${escapeHtml(ev.effect || "")}</div>
        </div>
      `;
      $("btnZoomEvent").addEventListener("click", () => openCardPreview(ev.name, ev.image, ev.effect));
    } else {
      stage.innerHTML = `<div class="center-text" style="color:#5f4e3c;padding:40px;">等待回合开始...</div>`;
    }
  }

  function renderLogs(logs) {
    const list = $("logList");
    list.innerHTML = "";
    (logs || []).forEach((item) => {
      const div = document.createElement("div");
      div.className = `log-item ${item.kind || "info"}`;
      div.textContent = item.text;
      list.appendChild(div);
    });
    list.scrollTop = list.scrollHeight;
  }

  function renderPlayerDock(gs, me) {
    const dock = $("playerDock");
    const isMyTurn = gs.current_player_id === me.id && gs.phase !== "game_over";
    const f = me.flags || {};
    const handCostSum = (me.hand || []).reduce((s, c) => s + (c.cost || 0), 0);

    // 阶段主按钮
    let actionBtns = "";
    if (isMyTurn && !gs.pending) {
      if (gs.phase === "prepare") {
        const earnAmt = me.abilities.some((a) => a.id === "ability_zili") ? 4 : 2;
        actionBtns = `
          <button class="btn btn-primary" id="btnPrepEarn">💰 赚钱 (+${earnAmt}金)</button>
          <button class="btn btn-secondary" id="btnPrepShop">🏪 打开商店</button>
        `;
      } else if (gs.phase === "action") {
        const earnAmt = me.abilities.some((a) => a.id === "ability_zili") ? 4 : 2;
        const canEarn = f.item_plays_used === 0 && !me.flags.played_any_card_this_turn;
        actionBtns = `
          <button class="btn btn-primary" id="btnActEarn" ${canEarn ? "" : "disabled title='本阶段已出牌，无法赚钱'"}>💰 赚钱 (+${earnAmt}金)</button>
          <button class="btn btn-danger" id="btnEndAction">⏭️ 结束行动</button>
        `;
      }
      // 主动能力快捷按钮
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
      actionBtns = `<span style="font-size:13px;color:#6d5840;font-weight:700;">⏳ 等待 ${cur ? escapeHtml(cur.name) : ""} 操作...</span>`;
    }

    const myFlagsHtml = renderFlags(f);

    dock.innerHTML = `
      <div class="dock-top">
        <div class="dock-stats">
          <span>👤 ${escapeHtml(me.name)}${isMyTurn ? ' <span class="badge badge-turn">你的回合</span>' : ""}</span>
          <span class="stat-hp">❤️ ${me.hp}/${me.max_hp}</span>
          <span class="stat-armor">🛡️ ${me.armor}/${me.max_armor}</span>
          <span class="stat-coin">💰 ${me.coins}</span>
          <span style="font-size:13px;color:#5f4e3c;">出牌：${f.item_plays_used || 0}/${f.item_plays_limit || 1}</span>
          <span style="font-size:13px;color:#5f4e3c;" title="手牌价格总和（凑齐13可触发【13点】）">总价：${handCostSum}</span>
          ${myFlagsHtml}
        </div>
        <div class="dock-actions">${actionBtns}</div>
      </div>
      <div class="dock-body">
        <div class="my-abilities-zone">
          <div class="zone-label">✨ 已生效能力 (${me.abilities.length}/${me.max_abilities})</div>
          <div id="myAbilitiesList"></div>
        </div>
        <div class="hand-zone">
          <div class="zone-label">🃏 我的手牌 (${me.hand.length}/5) — ${isMyTurn && (gs.phase === "action" || gs.phase === "shop") ? "点击亮边卡牌即可打出" : "等待出牌时机"}</div>
          <div class="hand-cards" id="myHandCards"></div>
        </div>
      </div>
    `;

    // 绑定按钮
    if ($("btnPrepEarn")) $("btnPrepEarn").addEventListener("click", () => sendAction("prepare_earn"));
    if ($("btnPrepShop")) $("btnPrepShop").addEventListener("click", () => sendAction("prepare_shop"));
    if ($("btnActEarn")) $("btnActEarn").addEventListener("click", () => sendAction("action_earn"));
    if ($("btnEndAction")) $("btnEndAction").addEventListener("click", () => sendAction("end_action"));
    if ($("btnActHaste")) $("btnActHaste").addEventListener("click", () => sendAction("active_ability", { ability_key: "haste" }));
    if ($("btnActKuihua")) $("btnActKuihua").addEventListener("click", () => sendAction("active_ability", { ability_key: "kuihua" }));
    if ($("btnActReforge")) $("btnActReforge").addEventListener("click", () => sendAction("active_ability", { ability_key: "reforge" }));

    // 能力列表
    const abList = $("myAbilitiesList");
    if (!me.abilities.length) {
      abList.innerHTML = `<div style="font-size:12px;color:#8a7a66;">暂无生效能力牌</div>`;
    } else {
      me.abilities.forEach((a) => {
        const div = document.createElement("div");
        div.className = "my-ability-item";
        div.innerHTML = `<strong>${escapeHtml(a.name)}</strong><span>${escapeHtml(a.effect)}</span>`;
        div.addEventListener("click", () => openCardPreview(a.name, a.image, a.effect));
        abList.appendChild(div);
      });
    }

    // 手牌列表
    const handEl = $("myHandCards");
    if (!me.hand.length) {
      handEl.innerHTML = `<div style="font-size:13px;color:#8a7a66;padding:24px 8px;">暂无手牌，可在准备阶段打开商店购买卡牌。</div>`;
    } else {
      me.hand.forEach((c) => {
        const playable = isCardPlayableInUI(gs, me, c);
        const cardEl = createCardElement(c, {
          playable,
          disabled: !playable,
          onClick: () => {
            if (playable) sendAction("play_card", { card_uid: c.uid });
          },
        });
        handEl.appendChild(cardEl);
      });
    }
  }

  function isCardPlayableInUI(gs, me, c) {
    if (gs.current_player_id !== me.id || gs.pending) return false;
    const f = me.flags || {};
    if ((f.blocked_card_uids || []).includes(c.uid)) return false;
    if (gs.phase === "shop") {
      return c.id === "item_jiedai" || c.id === "item_zhekouquan";
    }
    if (gs.phase !== "action") return false;
    if (c.category === "ability") return me.max_abilities > 0 || f.alien_mod;
    if (["item_buzhun", "item_guanqiantouzi", "item_yuchujingren", "item_jiedai", "item_zhekouquan"].includes(c.id)) {
      return false;
    }
    if (c.id === "item_dianju" && me.hand.length < 5) return false;
    if (["item_mofangzhe", "item_yinshuaji", "item_jiqvshengming"].includes(c.id) && me.hand.length < 2) return false;

    const freeIds = ["item_bengdai", "item_shafang", "item_dubo", "item_neihejiasu"];
    const isFree =
      freeIds.includes(c.id) ||
      (c.id === "item_xiaodao" && f.free_xiaodao_this_turn) ||
      (f.free_card_uids || []).includes(c.uid);
    if (!isFree && f.item_plays_used >= f.item_plays_limit) return false;
    return true;
  }

  function createCardElement(card, opts = {}) {
    const div = document.createElement("div");
    const isAbility = card.category === "ability";
    div.className = `game-card ${isAbility ? "type-ability" : "type-item"} ${state.useRawCardArt ? "raw-mode" : ""} ${opts.playable ? "playable" : ""} ${opts.disabled ? "disabled-card" : ""} ${opts.sold ? "sold-card" : ""}`;

    const displayPrice = opts.overridePrice !== undefined ? opts.overridePrice : card.cost;
    const priceHtml = opts.discounted
      ? `<span class="cost-old">${card.cost}</span>${displayPrice}`
      : `${displayPrice}`;

    if (state.useRawCardArt) {
      div.innerHTML = `
        <img class="raw-card-img" src="${escapeAttr(card.image)}" alt="${escapeAttr(card.name)}" />
        ${opts.discounted ? `<span class="raw-card-overlay-price">折后 ${displayPrice}金</span>` : ""}
        <button class="card-zoom-btn" title="放大查看">🔍</button>
      `;
    } else {
      div.innerHTML = `
        <button class="card-zoom-btn" title="查看原版卡面图">🔍</button>
        <div class="card-title-bar">${escapeHtml(card.name)}</div>
        <div class="card-art-slot">${cardIcon(card)}</div>
        <div class="card-effect-text">${escapeHtml(card.effect)}</div>
        <div class="card-footer">
          <span class="card-type-badge">${isAbility ? "能力" : "道具"}</span>
          <span class="card-cost-circle ${opts.discounted ? "discounted" : ""}">${priceHtml}</span>
        </div>
      `;
    }

    const zoomBtn = div.querySelector(".card-zoom-btn");
    zoomBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openCardPreview(card.name, card.image, card.effect);
    });

    if (opts.onClick) {
      div.addEventListener("click", opts.onClick);
    }
    return div;
  }

  // ============ 挂起交互弹窗 ============
  function renderPendingModal(gs, me) {
    const modal = $("pendingModal");
    const body = $("pendingModalBody");
    const pend = gs.pending;

    if (!pend) {
      modal.style.display = "none";
      state.pendingSignature = null;
      return;
    }

    // 判断是否需要当前视角玩家响应
    const needMe = pend.multi
      ? (pend.waiting_players || []).includes(me.id)
      : pend.player_id === me.id;

    if (!needMe) {
      modal.style.display = "none";
      return;
    }

    const sig = JSON.stringify({ t: pend.title, d: pend.description, v: gs.version, pid: me.id });
    if (state.pendingSignature === sig && modal.style.display === "flex") {
      return;
    }
    state.pendingSignature = sig;
    state.selectedCardUids = [];
    modal.style.display = "flex";

    let eventHeader = "";
    let descText = pend.description || "";
    if (pend.event && pend.event.flavor) {
      eventHeader = `<div class="event-flavor" style="margin-bottom:4px;">${escapeHtml(pend.event.flavor)}</div>`;
      if (descText.trim() === pend.event.flavor.trim()) {
        descText = "请选择你的应对方式：";
      }
    }

    if (pend.type === "choose_option") {
      body.innerHTML = `
        <h3>${escapeHtml(pend.title)}</h3>
        ${eventHeader}
        ${descText ? `<p style="font-size:13.5px;color:#5f4e3c;">${escapeHtml(descText)}</p>` : ""}
        <div class="choice-list" id="pendChoices"></div>
      `;
      const list = $("pendChoices");
      (pend.options || []).forEach((opt) => {
        const btn = document.createElement("button");
        btn.className = "choice-btn";
        btn.disabled = !!opt.disabled;
        btn.textContent = opt.label;
        btn.addEventListener("click", () => {
          sendAction("resolve_pending", { payload: { choice: opt.value } });
        });
        list.appendChild(btn);
      });
    } else if (pend.type === "choose_number") {
      const mn = pend.min || 1;
      const mx = pend.max || 1;
      const def = pend.default || mn;
      body.innerHTML = `
        <h3>${escapeHtml(pend.title)}</h3>
        <p style="font-size:13.5px;color:#5f4e3c;">${escapeHtml(pend.description || "")}</p>
        <div style="display:flex;align-items:center;gap:12px;margin:10px 0;">
          <input type="range" id="pendRange" min="${mn}" max="${mx}" value="${def}" style="flex:1;" />
          <strong id="pendRangeVal" style="font-size:22px;color:#c88d17;min-width:44px;text-align:center;">${def}</strong>
        </div>
        <button class="btn btn-primary btn-lg" id="btnConfirmNum">确认数量</button>
      `;
      $("pendRange").addEventListener("input", (e) => {
        $("pendRangeVal").textContent = e.target.value;
      });
      $("btnConfirmNum").addEventListener("click", () => {
        sendAction("resolve_pending", { payload: { number: parseInt($("pendRange").value, 10) } });
      });
    } else if (pend.type === "choose_cards") {
      const minSel = pend.min_select ?? 1;
      const maxSel = pend.max_select ?? 1;
      body.innerHTML = `
        <h3>${escapeHtml(pend.title)}</h3>
        <p style="font-size:13.5px;color:#5f4e3c;">${escapeHtml(pend.description || "")}（需选 ${minSel}${maxSel > minSel ? "~" + maxSel : ""} 张）</p>
        <div class="card-select-grid" id="pendCardGrid"></div>
        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:8px;">
          ${minSel === 0 ? '<button class="btn btn-ghost" id="btnSkipCards">跳过不选</button>' : ""}
          <button class="btn btn-primary" id="btnConfirmCards" ${minSel > 0 ? "disabled" : ""}>确认选择 (0)</button>
        </div>
      `;
      const grid = $("pendCardGrid");
      const updateBtn = () => {
        const cnt = state.selectedCardUids.length;
        const btn = $("btnConfirmCards");
        btn.textContent = `确认选择 (${cnt})`;
        btn.disabled = cnt < minSel || cnt > maxSel;
      };

      (pend.cards || []).forEach((c) => {
        const wrap = document.createElement("div");
        wrap.className = "selectable-card-wrap";
        wrap.appendChild(createCardElement(c, { playable: true }));
        wrap.addEventListener("click", () => {
          const idx = state.selectedCardUids.indexOf(c.uid);
          if (idx >= 0) {
            state.selectedCardUids.splice(idx, 1);
            wrap.classList.remove("selected");
          } else {
            if (maxSel === 1) {
              state.selectedCardUids = [c.uid];
              grid.querySelectorAll(".selectable-card-wrap").forEach((w) => w.classList.remove("selected"));
              wrap.classList.add("selected");
            } else if (state.selectedCardUids.length < maxSel) {
              state.selectedCardUids.push(c.uid);
              wrap.classList.add("selected");
            }
          }
          updateBtn();
        });
        grid.appendChild(wrap);
      });

      if ($("btnSkipCards")) {
        $("btnSkipCards").addEventListener("click", () => {
          sendAction("resolve_pending", { payload: { card_uids: [] } });
        });
      }
      $("btnConfirmCards").addEventListener("click", () => {
        sendAction("resolve_pending", { payload: { card_uids: state.selectedCardUids.slice() } });
      });
    }
  }

  // ============ 预览 / 图鉴 / 规则 ============
  function openCardPreview(title, imgUrl, desc) {
    $("infoModalTitle").textContent = `原版卡面：${title}`;
    $("infoModalContent").innerHTML = `
      <div class="center-text">
        <img src="${escapeAttr(imgUrl)}" alt="${escapeAttr(title)}" style="max-width:100%;max-height:58vh;border-radius:10px;border:2px solid #c69a47;box-shadow:0 6px 20px rgba(0,0,0,0.3);" />
        <p style="margin-top:12px;font-size:14px;line-height:1.6;white-space:pre-line;">${escapeHtml(desc || "")}</p>
      </div>
    `;
    $("infoModal").style.display = "flex";
  }

  async function openCatalogModal() {
    if (!state.catalog) {
      state.catalog = await api("/api/catalog");
    }
    $("infoModalTitle").textContent = "📚 《不知道》全卡牌图鉴（共 90 张）";
    const content = $("infoModalContent");
    content.innerHTML = `
      <div class="catalog-tabs">
        <button class="btn btn-primary btn-sm" data-cat="items">道具牌 (${state.catalog.items.length})</button>
        <button class="btn btn-ghost btn-sm" data-cat="abilities">能力牌 (${state.catalog.abilities.length})</button>
        <button class="btn btn-ghost btn-sm" data-cat="events">事件牌 (${state.catalog.events.length})</button>
      </div>
      <div class="catalog-grid" id="catalogGrid"></div>
    `;
    const renderCat = (cat) => {
      const grid = $("catalogGrid");
      grid.innerHTML = "";
      if (cat === "events") {
        state.catalog.events.forEach((ev) => {
          const div = document.createElement("div");
          div.className = "catalog-event-card";
          div.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
              <strong>📜 ${escapeHtml(ev.name)}</strong>
              <button class="btn btn-ghost btn-sm">🔍 原图</button>
            </div>
            <div style="font-size:12px;color:#6e5a44;font-style:italic;margin-bottom:6px;">${escapeHtml(ev.flavor)}</div>
            <div style="font-size:12.5px;white-space:pre-line;">${escapeHtml(ev.effect)}</div>
          `;
          div.querySelector("button").addEventListener("click", () => openCardPreview(ev.name, ev.image, ev.effect));
          grid.appendChild(div);
        });
      } else {
        const arr = cat === "items" ? state.catalog.items : state.catalog.abilities;
        arr.forEach((c) => {
          const el = createCardElement(c, { playable: true, onClick: () => openCardPreview(c.name, c.image, c.effect) });
          grid.appendChild(el);
        });
      }
    };

    content.querySelectorAll("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        content.querySelectorAll("[data-cat]").forEach((b) => {
          b.classList.remove("btn-primary");
          b.classList.add("btn-ghost");
        });
        btn.classList.add("btn-primary");
        btn.classList.remove("btn-ghost");
        renderCat(btn.dataset.cat);
      });
    });

    renderCat("items");
    $("infoModal").style.display = "flex";
  }

  function openRulesModal() {
    $("infoModalTitle").textContent = "📖 《不知道》卡牌对战游戏规则说明书";
    $("infoModalContent").innerHTML = `
      <div class="rules-prose">
        <h4>一、游戏目标</h4>
        <p>成为场上唯一存活的玩家，即获得最终胜利。</p>
        <h4>二、初始状态</h4>
        <ul>
          <li>每位玩家初始 <strong>6 点生命</strong>（上限 6）、<strong>0 点护甲</strong>（初始上限 2，特殊效果最高可扩至 4）、<strong>3 枚金币</strong>。</li>
          <li>玩家手牌上限为 <strong>5 张</strong>，超限时必须选择手牌替换弃置。</li>
          <li>每位玩家同时最多生效 <strong>2 张能力牌</strong>（祭坛可提升上限）。</li>
        </ul>
        <h4>三、回合流程</h4>
        <ul>
          <li><strong>1. 起始阶段</strong>：摸取 1 张事件牌并立即触发效果；随后获得 1 枚固定金币收入。</li>
          <li><strong>2. 准备阶段</strong>（二选一）：① <strong>赚钱</strong>（获得 2 金币）；② <strong>打开商店</strong>（展示 3 张商店牌并自由购买）。</li>
          <li><strong>3. 行动阶段</strong>（二选一）：① <strong>赚钱</strong>（获得 2 金币）；② <strong>出牌</strong>（每回合限打 1 张道具牌，能力牌及标注“不计入出牌次数”的牌不占用上限）。</li>
        </ul>
        <h4>四、伤害与护甲</h4>
        <p>每 1 点护甲抵挡 1 点伤害并在抵挡后消耗；标注“失去生命”的效果直接扣除生命值。生命值降至 0 时玩家阵亡退出游戏。若卡牌文字效果与基本规则冲突，以卡牌说明为准。</p>
      </div>
    `;
    $("infoModal").style.display = "flex";
  }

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

  initLobby();
})();
