(() => {
  const AI_NAMES = ["冷面赌徒·AI", "酒馆老板·AI", "炼金术士·AI", "神秘旅人·AI"];

  const state = {
    roomId: null,
    playerId: null,
    mode: "solo",       // solo | hotseat | online
    gameMode: "ffa",    // ffa | 2v2
    revealTeammateHand: true,
    isHost: true,
    seats: [],
    engine: null,
    snapshot: null,
    useRawCardArt: false,
    hotseatPrivacy: true,
    lastHumanViewer: null,
    selectedCardUids: [],
    pendingSignature: null,
    aiTimer: null,
    // MQTT over WSS 联机状态（免打洞，100% 穿透代理/校园网/手机流量）
    mqttClient: null,
    clientUid: null,
    guestClients: {},   // 房主保存的 {playerId: clientUid}
    joinTimer: null,
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2800);
  }

  function randCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let s = "";
    for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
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
    return { start: "起始阶段", prepare: "准备阶段", shop: "商店采购", action: "行动阶段", ghost: "幽灵回合", game_over: "游戏结束" }[phase] || phase;
  }

  function selectedGameMode() {
    const active = document.querySelector("#gameRuleMode .seg.active");
    return active ? active.dataset.val : "ffa";
  }

  function wantRevealTeammate() {
    const el = $("chkRevealTeammate");
    return el ? !!el.checked : true;
  }

  const BASIC_IDS = new Set(["item_xiaodao", "item_bengdai", "item_hujia"]);
  const DAMAGE_IDS = new Set([
    "item_xiaodao", "item_zhadan", "item_dianju", "item_yishibishou",
    "item_shuangrenjujian", "item_kexuelao", "item_lunpandu",
    "item_wangzhesangzhong", "item_cijian", "item_jujian",
    "item_pindian", "item_caiquan", "item_kuojian", "item_shuangrenjian",
  ]);
  function detectCardRole(card) {
    if (card.category === "basic" || BASIC_IDS.has(card.id)) return "basic";
    if (card.category === "ability") return "ability";
    const t = `${card.name || ""} ${card.effect || ""}`;
    if (/不准|取消|乐不思蜀|语出惊人|灌铅/.test(t)) return "reaction";
    if (DAMAGE_IDS.has(card.id)) return "attack";
    if (/护甲|盾|烟雾|沙防/.test(t)) return "defense";
    if (/恢复|生命|治疗/.test(t)) return "heal";
    return "economy";
  }

  // ============ 房主权威逻辑 & AI 调度 ============
  function inferHotseatViewer() {
    const eng = state.engine;
    if (!eng) return "p1";
    if (eng.pending) {
      const pend = eng.pending;
      if (pend.multi) {
        for (const pid of pend.waiting_players || []) {
          if (!eng.getPlayer(pid).is_ai) return pid;
        }
      } else if (pend.player_id && !eng.getPlayer(pend.player_id).is_ai) {
        return pend.player_id;
      }
    }
    if (!eng.currentPlayer.is_ai) return eng.currentPlayer.id;
    const firstHuman = eng.players.find((pl) => !pl.is_ai && pl.alive);
    return firstHuman ? firstHuman.id : eng.players[0].id;
  }

  function buildSnapshotFor(viewerId) {
    const effViewer = state.mode === "hotseat" && state.engine ? inferHotseatViewer() : viewerId;
    return {
      room_id: state.roomId,
      mode: state.mode,
      game_mode: state.gameMode,
      started: !!state.engine,
      seats: state.seats.map((s) => ({ id: s.id, name: s.name, is_ai: s.is_ai, team: s.team })),
      viewer_id: effViewer,
      state: state.engine ? state.engine.toStateDict(effViewer) : null,
    };
  }

  function broadcastFromHost() {
    // 1. 更新房主自己
    onSnapshot(buildSnapshotFor(state.playerId));
    // 2. 通过 WSS 推送给所有已加入的客机（每人只收到自己的视角手牌）
    if (state.mqttClient && state.mqttClient.connected && state.roomId) {
      Object.entries(state.guestClients).forEach(([pid, cid]) => {
        try {
          const topic = `buzhidao/v1/${state.roomId}/guest/${cid}`;
          state.mqttClient.publish(topic, JSON.stringify({ kind: "snapshot", snapshot: buildSnapshotFor(pid) }));
        } catch (e) {}
      });
    }
  }

  function scheduleAI() {
    if (!state.isHost || !state.engine) return;
    if (state.aiTimer) return;
    const tick = () => {
      state.aiTimer = null;
      if (!state.engine || state.engine.phase === "game_over") return;
      const acted = window.BuzhidaoAI.stepOnce(state.engine);
      if (acted) {
        broadcastFromHost();
        state.aiTimer = setTimeout(tick, 520);
      }
    };
    state.aiTimer = setTimeout(tick, 450);
  }

  function executeHostAction(pid, type, extra = {}) {
    if (!state.engine) return { ok: false, error: "游戏尚未开始" };
    const eng = state.engine;
    const actor = state.mode === "hotseat" ? inferHotseatViewer() : pid;
    let res = { ok: false, error: "未知操作" };

    if (type === "prepare_earn") res = eng.actionPrepareEarn(actor);
    else if (type === "prepare_shop") res = eng.actionPrepareShop(actor);
    else if (type === "prepare_basic_shop") res = eng.actionPrepareBasicShop(actor);
    else if (type === "shop_buy") res = eng.actionShopBuy(actor, extra.card_uid);
    else if (type === "shop_refresh") res = eng.actionShopRefresh(actor);
    else if (type === "shop_close") res = eng.actionShopClose(actor);
    else if (type === "play_card") res = eng.actionPlayCard(actor, extra.card_uid, extra.as_item_uid || null);
    else if (type === "corpse_whip") res = eng.actionCorpseWhip(actor, extra.target_pid);
    else if (type === "action_earn") res = eng.actionEarn(actor);
    else if (type === "end_action") res = eng.actionEndAction(actor);
    else if (type === "active_ability") res = eng.actionUseActiveAbility(actor, extra.ability_key);
    else if (type === "resolve_pending") res = eng.resolvePending(actor, extra.payload || {});

    if (res.ok) {
      broadcastFromHost();
      scheduleAI();
    }
    return res;
  }

  function sendAction(type, extra = {}) {
    if (state.isHost) {
      const res = executeHostAction(state.playerId, type, extra);
      if (!res.ok && res.error) showToast("⚠️ " + res.error);
    } else if (state.mqttClient && state.mqttClient.connected && state.roomId) {
      const topic = `buzhidao/v1/${state.roomId}/host`;
      state.mqttClient.publish(topic, JSON.stringify({
        kind: "action",
        client_uid: state.clientUid,
        player_id: state.playerId,
        type,
        extra,
      }));
    } else {
      showToast("⚠️ 网络连接中，请稍后再试");
    }
  }

  // ============ MQTT over WSS 跨网联机 ============
  const WSS_BROKERS = [
    "wss://broker.emqx.io:8084/mqtt",
    "wss://broker.hivemq.com:8884/mqtt",
  ];

  function cleanupPeer() {
    if (state.aiTimer) { clearTimeout(state.aiTimer); state.aiTimer = null; }
    if (state.joinTimer) { clearTimeout(state.joinTimer); state.joinTimer = null; }
    state.guestClients = {};
    if (state.mqttClient) {
      try { state.mqttClient.end(true); } catch (e) {}
      state.mqttClient = null;
    }
  }

  function connectMqtt(onConnected, brokerIdx = 0) {
    if (typeof window.mqtt === "undefined") {
      showToast("⚠️ 联机组件未加载完成，请刷新页面重试");
      return;
    }
    const url = WSS_BROKERS[brokerIdx % WSS_BROKERS.length];
    const cid = "bzd_" + Math.random().toString(36).slice(2, 10);
    state.clientUid = cid;
    let settled = false;

    const client = window.mqtt.connect(url, {
      clientId: cid,
      clean: true,
      connectTimeout: 6000,
      reconnectPeriod: 2000,
    });
    state.mqttClient = client;

    client.on("connect", () => {
      if (!settled) {
        settled = true;
        onConnected(client, cid);
      }
    });

    client.on("error", () => {
      if (!settled) {
        settled = true;
        try { client.end(true); } catch (e) {}
        if (brokerIdx + 1 < WSS_BROKERS.length) {
          connectMqtt(onConnected, brokerIdx + 1);
        } else {
          showToast("⚠️ 无法连接联机中继服务器，请检查网络");
        }
      }
    });
  }

  function createOnlineRoom(hostName) {
    cleanupPeer();
    const code = randCode();
    showToast("⏳ 正在创建跨网房间...");

    connectMqtt((client) => {
      const hostTopic = `buzhidao/v1/${code}/host`;
      client.subscribe(hostTopic, (err) => {
        if (err) { showToast("⚠️ 创建房间订阅失败，请重试"); return; }
        state.roomId = code;
        state.mode = "online";
        state.gameMode = selectedGameMode();
        state.revealTeammateHand = wantRevealTeammate();
        state.isHost = true;
        state.playerId = "p1";
        state.seats = [{ id: "p1", name: hostName || "房主", is_ai: false, team: state.gameMode === "2v2" ? "red" : null }];
        state.engine = null;
        enterGameChrome();
        broadcastFromHost();
        showToast(`✅ 房间 ${code} 创建成功！`);
      });

      client.on("message", (_topic, payloadBuf) => {
        let msg = null;
        try { msg = JSON.parse(payloadBuf.toString()); } catch (e) { return; }
        if (!msg || typeof msg !== "object") return;
        const replyTopic = msg.client_uid ? `buzhidao/v1/${code}/guest/${msg.client_uid}` : null;

        if (msg.kind === "join" && replyTopic) {
          if (state.engine) {
            client.publish(replyTopic, JSON.stringify({ kind: "error", error: "游戏已经开始，无法加入" }));
            return;
          }
          if (state.seats.length >= 4) {
            client.publish(replyTopic, JSON.stringify({ kind: "error", error: "房间已满（最多 4 人）" }));
            return;
          }
          // 防止同一客户端重复加入
          const existingPid = Object.keys(state.guestClients).find((k) => state.guestClients[k] === msg.client_uid);
          if (existingPid) {
            client.publish(replyTopic, JSON.stringify({ kind: "joined", player_id: existingPid, room_id: code }));
            broadcastFromHost();
            return;
          }
          const newPid = "p" + (state.seats.length + 1);
          const team = state.gameMode === "2v2" ? (state.seats.length % 2 === 0 ? "red" : "blue") : null;
          state.seats.push({ id: newPid, name: (msg.name || "挑战者").slice(0, 12), is_ai: false, team });
          state.guestClients[newPid] = msg.client_uid;
          client.publish(replyTopic, JSON.stringify({ kind: "joined", player_id: newPid, room_id: code }));
          broadcastFromHost();
        } else if (msg.kind === "switch_team") {
          if (!state.engine && state.gameMode === "2v2") {
            const seat = state.seats.find((s) => s.id === msg.player_id);
            if (seat) {
              seat.team = seat.team === "red" ? "blue" : "red";
              broadcastFromHost();
            }
          }
        } else if (msg.kind === "action") {
          const res = executeHostAction(msg.player_id, msg.type, msg.extra || {});
          if (!res.ok && res.error && replyTopic) {
            client.publish(replyTopic, JSON.stringify({ kind: "error", error: res.error }));
          }
        }
      });
    });
  }

  function joinOnlineRoom(code, guestName) {
    cleanupPeer();
    showToast(`⏳ 正在连接房间 ${code}...`);

    connectMqtt((client, cid) => {
      const myTopic = `buzhidao/v1/${code}/guest/${cid}`;
      const hostTopic = `buzhidao/v1/${code}/host`;
      let joined = false;

      client.subscribe(myTopic, (err) => {
        if (err) { showToast("⚠️ 加入订阅失败，请重试"); return; }
        client.publish(hostTopic, JSON.stringify({
          kind: "join",
          client_uid: cid,
          name: guestName || "挑战者",
        }));
      });

      state.joinTimer = setTimeout(() => {
        if (!joined) {
          showToast("⚠️ 房间无响应：请确认房间号正确且房主未关闭网页");
        }
      }, 6000);

      client.on("message", (_topic, payloadBuf) => {
        let msg = null;
        try { msg = JSON.parse(payloadBuf.toString()); } catch (e) { return; }
        if (!msg || typeof msg !== "object") return;
        if (msg.kind === "joined") {
          joined = true;
          if (state.joinTimer) { clearTimeout(state.joinTimer); state.joinTimer = null; }
          state.roomId = msg.room_id;
          state.playerId = msg.player_id;
          state.mode = "online";
          state.isHost = false;
          enterGameChrome();
          showToast(`✅ 成功加入房间 ${msg.room_id}！`);
        } else if (msg.kind === "snapshot") {
          onSnapshot(msg.snapshot);
        } else if (msg.kind === "error") {
          if (state.joinTimer) { clearTimeout(state.joinTimer); state.joinTimer = null; }
          showToast("⚠️ " + msg.error);
        }
      });
    });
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
          if (grp.id === "gameRuleMode" && $("rowRevealTeammate")) {
            $("rowRevealTeammate").style.display = btn.dataset.val === "2v2" ? "block" : "none";
          }
        });
      });
    });

    if ($("btnToggleSfx") && window.BZSFX) {
      const syncSfxBtn = () => {
        $("btnToggleSfx").textContent = window.BZSFX.isMuted() ? "🔇 音效：关" : "🔊 音效：开";
      };
      syncSfxBtn();
      $("btnToggleSfx").addEventListener("click", () => {
        window.BZSFX.toggle();
        syncSfxBtn();
      });
    }

    // 若网址带 ?room=XXXX，自动切到联机标签并填入房间号
    const urlParams = new URLSearchParams(window.location.search);
    const inviteRoom = (urlParams.get("room") || "").trim().toUpperCase();
    if (inviteRoom) {
      document.querySelectorAll(".mode-tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".mode-panel").forEach((p) => p.classList.remove("active"));
      document.querySelector('.mode-tab[data-mode="online"]').classList.add("active");
      $("panel-online").classList.add("active");
      $("onlineJoinCode").value = inviteRoom;
    }

    $("btnStartSolo").addEventListener("click", () => {
      cleanupPeer();
      const name = $("soloName").value.trim() || "冒险者";
      const gmode = selectedGameMode();
      const aiCount = gmode === "2v2" ? 3 : parseInt(document.querySelector("#soloAiCount .seg.active").dataset.val, 10);
      state.roomId = "SOLO";
      state.mode = "solo";
      state.gameMode = gmode;
      state.revealTeammateHand = wantRevealTeammate();
      state.isHost = true;
      state.playerId = "p1";
      state.seats = [{ id: "p1", name, is_ai: false, team: gmode === "2v2" ? "red" : null }];
      for (let i = 0; i < aiCount; i++) {
        state.seats.push({ id: "p" + (i + 2), name: AI_NAMES[i % AI_NAMES.length], is_ai: true, team: gmode === "2v2" ? ((i + 1) % 2 === 0 ? "red" : "blue") : null });
      }
      state.engine = new window.BuzhidaoEngine(state.seats, gmode, state.revealTeammateHand);
      enterGameChrome();
      broadcastFromHost();
      scheduleAI();
    });

    $("btnStartHotseat").addEventListener("click", () => {
      cleanupPeer();
      const raw = $("hotseatNames").value.trim();
      const names = raw.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
      const gmode = selectedGameMode();
      if (names.length < 2) { showToast("热座模式请至少输入 2 名真人玩家"); return; }
      const aiCount = parseInt(document.querySelector("#hotseatAiCount .seg.active").dataset.val, 10);
      state.hotseatPrivacy = $("hotseatPrivacy").checked;
      state.roomId = "HOTSEAT";
      state.mode = "hotseat";
      state.gameMode = gmode;
      state.revealTeammateHand = wantRevealTeammate();
      state.isHost = true;
      state.playerId = "p1";
      state.lastHumanViewer = null;
      state.seats = names.slice(0, 4).map((nm, i) => ({ id: "p" + (i + 1), name: nm, is_ai: false, team: gmode === "2v2" ? (i % 2 === 0 ? "red" : "blue") : null }));
      const maxAi = gmode === "2v2" ? Math.max(0, 4 - state.seats.length) : Math.max(0, Math.min(4 - state.seats.length, aiCount));
      for (let i = 0; i < maxAi; i++) {
        const idx = state.seats.length;
        state.seats.push({ id: "p" + (idx + 1), name: AI_NAMES[i % AI_NAMES.length], is_ai: true, team: gmode === "2v2" ? (idx % 2 === 0 ? "red" : "blue") : null });
      }
      state.engine = new window.BuzhidaoEngine(state.seats, gmode, state.revealTeammateHand);
      enterGameChrome();
      broadcastFromHost();
      scheduleAI();
    });

    $("btnCreateOnline").addEventListener("click", () => {
      createOnlineRoom($("onlineHostName").value.trim() || "房主");
    });

    $("btnJoinOnline").addEventListener("click", () => {
      const code = $("onlineJoinCode").value.trim().toUpperCase();
      if (!code) { showToast("请输入 4 位房间号"); return; }
      joinOnlineRoom(code, $("onlineJoinName").value.trim() || "挑战者");
    });

    $("btnWaitAddAi").addEventListener("click", () => {
      if (!state.isHost || state.seats.length >= 4 || state.engine) return;
      const aiIdx = state.seats.filter((s) => s.is_ai).length;
      const idx = state.seats.length;
      const team = state.gameMode === "2v2" ? (idx % 2 === 0 ? "red" : "blue") : null;
      state.seats.push({ id: "p" + (idx + 1), name: AI_NAMES[aiIdx % AI_NAMES.length], is_ai: true, team });
      broadcastFromHost();
    });

    $("btnWaitStart").addEventListener("click", () => {
      if (!state.isHost) return;
      if (state.gameMode === "2v2") {
        if (state.seats.length !== 4) { showToast("2v2 模式需要满 4 人（可添加 AI 补位）"); return; }
        const rc = state.seats.filter((s) => s.team === "red").length;
        const bc = state.seats.filter((s) => s.team === "blue").length;
        if (rc !== 2 || bc !== 2) { showToast(`请先调整队伍为红 2 蓝 2（当前红 ${rc} / 蓝 ${bc}）`); return; }
      }
      if (state.seats.length < 2) return;
      state.engine = new window.BuzhidaoEngine(state.seats, state.gameMode, state.revealTeammateHand);
      broadcastFromHost();
      scheduleAI();
    });

    $("btnCopyInvite").addEventListener("click", () => {
      const url = `${window.location.origin}${window.location.pathname}?room=${state.roomId}`;
      navigator.clipboard?.writeText(url).then(
        () => showToast("✅ 邀请链接已复制，发给朋友点开就能进房！"),
        () => showToast("请复制地址栏网址并告知房间号：" + state.roomId)
      );
    });

    $("btnToggleCardStyle").addEventListener("click", () => {
      state.useRawCardArt = !state.useRawCardArt;
      $("btnToggleCardStyle").textContent = state.useRawCardArt ? "🖼️ 卡面：原版 PNG" : "🎨 卡面：高清羊皮纸";
      render();
    });

    $("btnLeaveGame").addEventListener("click", leaveRoom);
    $("btnHomeTitle").addEventListener("click", () => { if (state.roomId) leaveRoom(); });
    $("btnPrivacyReady").addEventListener("click", () => { $("privacyMask").style.display = "none"; });
    $("btnOpenCatalog").addEventListener("click", openCatalogModal);
    $("btnOpenRules").addEventListener("click", openRulesModal);
    $("btnCloseInfoModal").addEventListener("click", () => { $("infoModal").style.display = "none"; });
    $("infoModal").addEventListener("click", (e) => { if (e.target === $("infoModal")) $("infoModal").style.display = "none"; });
  }

  function enterGameChrome() {
    $("topbarGameStatus").style.display = "flex";
    $("btnLeaveGame").style.display = "inline-block";
    $("lblRoomCode").textContent = `房间 ${state.roomId}`;
  }

  function leaveRoom() {
    cleanupPeer();
    if (window.BZUI) BZUI.reset();
    state.roomId = null;
    state.playerId = null;
    state.engine = null;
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

  // ============ 渲染逻辑 ============
  function render() {
    const snap = state.snapshot;
    if (!snap) return;

    if (!snap.started) {
      $("lobbyView").style.display = "none";
      $("gameView").style.display = "none";
      $("waitingView").style.display = "block";
      $("waitRoomCode").textContent = snap.room_id;
      $("waitHostActions").style.display = state.isHost ? "flex" : "none";
      $("waitGuestTip").style.display = state.isHost ? "none" : "block";
      const list = $("waitSeatList");
      list.innerHTML = "";
      const is2v2 = snap.game_mode === "2v2";
      const redCnt = snap.seats.filter((s) => s.team === "red").length;
      const blueCnt = snap.seats.filter((s) => s.team === "blue").length;
      snap.seats.forEach((s, idx) => {
        const div = document.createElement("div");
        div.className = "seat-chip";
        const teamBadge = is2v2
          ? `<span class="badge ${s.team === "blue" ? "badge-team-blue" : "badge-team-red"}">${s.team === "blue" ? "蓝队" : "红队"}</span>`
          : "";
        const canSwitch = is2v2 && (state.isHost || s.id === state.playerId);
        const switchBtn = canSwitch ? `<button class="btn-switch-team" data-switch-pid="${escapeAttr(s.id)}">🔄 换队</button>` : "";
        div.innerHTML = `
          ${teamBadge}
          <span class="badge ${s.is_ai ? "badge-ai" : "badge-turn"}">${s.is_ai ? "AI 机器人" : `席位 ${idx + 1}`}</span>
          <strong>${escapeHtml(s.name)}</strong>
          ${s.id === state.playerId ? '<small style="color:#8c6725;">（你）</small>' : ""}
          ${switchBtn}
        `;
        list.appendChild(div);
      });
      list.querySelectorAll("[data-switch-pid]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const targetPid = btn.dataset.switchPid;
          if (state.isHost) {
            const seat = state.seats.find((s) => s.id === targetPid);
            if (seat) { seat.team = seat.team === "red" ? "blue" : "red"; broadcastFromHost(); }
          } else if (state.mqttClient && state.mqttClient.connected && state.roomId) {
            state.mqttClient.publish(`buzhidao/v1/${state.roomId}/host`, JSON.stringify({ kind: "switch_team", player_id: targetPid }));
          }
        });
      });
      $("btnWaitAddAi").disabled = snap.seats.length >= 4;
      $("btnWaitStart").disabled = is2v2 ? (snap.seats.length !== 4 || redCnt !== 2 || blueCnt !== 2) : snap.seats.length < 2;
      return;
    }

    $("lobbyView").style.display = "none";
    $("waitingView").style.display = "none";
    $("gameView").style.display = "flex";

    const gs = snap.state;
    const myId = snap.viewer_id || state.playerId;
    const me = gs.players.find((p) => p.id === myId) || gs.players[0];
    const cur = gs.players.find((p) => p.id === gs.current_player_id);

    const modeBadge = gs.game_mode === "2v2" ? "【2v2】" : "【大乱斗】";
    $("lblTurnPhase").textContent = `${modeBadge} 第 ${gs.turn_number} 回合 · ${cur ? cur.name : ""} · ${phaseLabel(gs.phase)}`;
    $("cntEventDeck").textContent = gs.event_deck_count;
    if ($("cntItemDeck")) $("cntItemDeck").textContent = gs.item_deck_count ?? gs.shop_deck_count;
    if ($("cntAbilityDeck")) $("cntAbilityDeck").textContent = gs.ability_deck_count ?? 0;
    if ($("cntShopDeck")) $("cntShopDeck").textContent = gs.shop_deck_count;
    $("cntDiscard").textContent = gs.discard_count;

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
    if (window.BZUI) BZUI.enhance(gs, me);
  }

  function renderOpponents(gs, myId) {
    const row = $("opponentsRow");
    row.innerHTML = "";
    const me = gs.players.find((p) => p.id === myId);
    const canWhipBase =
      gs.game_mode !== "2v2" &&
      gs.current_player_id === myId &&
      gs.phase === "action" &&
      !gs.pending &&
      me &&
      me.alive &&
      !(me.flags && me.flags.used_corpse_whip_this_turn) &&
      (me.hand || []).some((c) => DAMAGE_IDS.has(c.id));

    gs.players.filter((p) => p.id !== myId).forEach((p) => {
      const isTurn = p.id === gs.current_player_id && gs.phase !== "game_over";
      const teamCls = p.team ? `team-${p.team}` : "";
      const card = document.createElement("div");
      card.className = `opponent-card ${teamCls} ${isTurn ? "active-turn" : ""} ${!p.alive ? "dead" : ""}`;
      const abHtml = p.abilities.map((a) => `<span class="ability-tag" data-zoom-img="${escapeAttr(a.image)}" data-zoom-title="${escapeAttr(a.name)}" data-zoom-desc="${escapeAttr(a.effect)}">✨ ${escapeHtml(a.name)}</span>`).join("");
      const teamBadge = p.team
        ? `<span class="badge ${p.team === "blue" ? "badge-team-blue" : "badge-team-red"}">${p.team === "blue" ? "蓝队" : "红队"}${me && me.team === p.team ? "·队友" : ""}</span>`
        : "";
      let deadRow = "";
      if (!p.alive && gs.game_mode !== "2v2") {
        const sil = (p.flags && p.flags.ghost_silenced_turns) || 0;
        const ghostInfo = sil > 0 ? `🪦 鞭尸压制中（剩 ${sil} 回合）` : "👻 幽灵活跃（5-6 袭击）";
        deadRow = `<div class="whip-row"><span>${ghostInfo}</span>${canWhipBase ? `<button class="btn-whip" data-whip-pid="${escapeAttr(p.id)}">🗡️ 鞭尸</button>` : ""}</div>`;
      } else if (!p.alive && gs.game_mode === "2v2") {
        deadRow = `<div class="whip-row"><span>✨ 能力牌已冻结，队友可跳回合复活（每队限1次）</span></div>`;
      }
      let mateHandRow = "";
      if (gs.game_mode === "2v2" && me && p.team === me.team && p.hand && p.hand.length > 0) {
        const chips = p.hand
          .map((c) => `<span class="mate-card-chip" data-zoom-img="${escapeAttr(c.image)}" data-zoom-title="${escapeAttr(c.name)}" data-zoom-desc="${escapeAttr(c.effect)}">${cardIcon(c)} ${escapeHtml(c.name)}(${c.cost})</span>`)
          .join("");
        mateHandRow = `<div class="mate-hand-row"><span class="mate-hand-label">👁️ 队友手牌：</span>${chips}</div>`;
      }
      card.innerHTML = `
        <div class="opp-head">
          <div class="opp-name">
            ${BZUI.avatar(p)}${escapeHtml(p.name)}
            ${teamBadge}
            ${p.is_ai ? '<span class="badge badge-ai">AI</span>' : ""}
            ${isTurn ? '<span class="badge badge-turn">回合中</span>' : ""}
            ${!p.alive ? '<span class="badge badge-dead">已阵亡</span>' : ""}
          </div>
          <span class="stat-hand">🃏 ${p.hand_count}</span>
        </div>
        ${BZUI.oppStats(p)}
        <div class="mini-abilities">${abHtml || '<span style="font-size:11px;color:#8a7a66;">无生效能力</span>'}${renderFlags(p.flags)}</div>
        ${mateHandRow}
        ${deadRow}
      `;
      row.appendChild(card);
    });
    row.querySelectorAll("[data-zoom-img]").forEach((el) => {
      el.addEventListener("click", () => openCardPreview(el.dataset.zoomTitle, el.dataset.zoomImg, el.dataset.zoomDesc));
    });
    row.querySelectorAll("[data-whip-pid]").forEach((btn) => {
      btn.addEventListener("click", () => sendAction("corpse_whip", { target_pid: btn.dataset.whipPid }));
    });
  }

  function renderFlags(f) {
    if (!f) return "";
    const tags = [];
    if (f.smoke_prevent > 0) tags.push(`🐉烟雾×${f.smoke_prevent}`);
    if (f.sharp_bonus > 0) tags.push(`🔪磨刀+${f.sharp_bonus}`);
    if (f.debt_due > 0) tags.push(`🏦借贷×${f.debt_due}`);
    if (f.chocolate_tokens > 0) tags.push(`🍫巧克力×${f.chocolate_tokens}`);
    if (f.free_xiaodao_remaining > 0) tags.push(`⏱️免费小刀×${f.free_xiaodao_remaining}`);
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
      let winText = "全员阵亡 · 平局！";
      if (gs.game_mode === "2v2" && gs.winner_team) {
        const teamName = gs.winner_team === "red" ? "🔴 红队" : "🔵 蓝队";
        const mates = gs.players.filter((p) => p.team === gs.winner_team).map((p) => p.name).join(" & ");
        winText = `${teamName}（${escapeHtml(mates)}）获得 2v2 胜利！`;
      } else if (winner) {
        winText = `${escapeHtml(winner.name)} 获得最终胜利！`;
      }
      stage.innerHTML = `
        <div class="center-text" style="padding: 20px 10px;">
          <div class="hero-ornament">🏆 对局结算 🏆</div>
          <h2 style="font-size:28px;margin:8px 0;">${winText}</h2>
          <p class="hero-desc">本局共进行了 ${gs.turn_number} 个回合。</p>
          <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
            ${state.isHost ? '<button class="btn btn-primary btn-lg" id="btnRestartGame">🔄 再来一局</button>' : ""}
            <button class="btn btn-secondary btn-lg" id="btnBackLobby2">🏠 返回大厅</button>
          </div>
        </div>
      `;
      if ($("btnRestartGame")) {
        $("btnRestartGame").addEventListener("click", () => {
          state.engine = new window.BuzhidaoEngine(state.seats, state.gameMode, state.revealTeammateHand);
          broadcastFromHost();
          scheduleAI();
        });
      }
      $("btnBackLobby2").addEventListener("click", leaveRoom);
      return;
    }

    if (gs.phase === "shop") {
      const isBasicShop = gs.shop_type === "basic";
      const hasRefresh = !isBasicShop && me.abilities.some((a) => a.id === "ability_shuaxin") && !me.flags.used_refresh_this_turn && me.coins >= 2;
      const shopTitle = isBasicShop
        ? `🧰 基础商店（${escapeHtml(cur.name)} · 已购 ${gs.basic_bought_total || 0}/${gs.basic_bought_limit || 3}，同名本回合递增加价）`
        : `🏪 随机商店（${escapeHtml(cur.name)} 正在挑选 · 3道具+1能力）`;
      stage.innerHTML = `
        <div class="stage-header">
          <div class="stage-title">${shopTitle}</div>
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
        const wrap = document.createElement("div");
        wrap.className = "shop-card-wrap";
        wrap.appendChild(createCardElement(entry.card, {
          playable: canBuy,
          sold: entry.sold,
          overridePrice: entry.effective_price,
          discounted: !isBasicShop && entry.effective_price < entry.card.cost,
          onClick: () => { if (canBuy) sendAction("shop_buy", { card_uid: entry.card.uid }); },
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
      if ($("btnShopRefresh")) $("btnShopRefresh").addEventListener("click", () => sendAction("shop_refresh"));
      if ($("btnShopClose")) $("btnShopClose").addEventListener("click", () => sendAction("shop_close"));
      return;
    }

    if (gs.phase === "ghost") {
      stage.innerHTML = `
        <div class="center-text" style="padding: 32px 14px;">
          <div class="hero-ornament">👻 大乱斗幽灵回合</div>
          <h3 style="margin:8px 0;">${escapeHtml(cur ? cur.name : "")} 正在尝试幽灵袭击</h3>
          <p class="hero-desc">掷出 5 或 6 点可对任意一名存活玩家造成 1 点伤害。</p>
        </div>
      `;
      return;
    }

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

    let actionBtns = "";
    if (isMyTurn && !gs.pending) {
      if (gs.phase === "prepare") {
        const earnAmt = me.abilities.some((a) => a.id === "ability_zili") ? 4 : 2;
        actionBtns = `
          <button class="btn btn-primary" id="btnPrepEarn">💰 赚钱 (+${earnAmt}金)</button>
          <button class="btn btn-secondary" id="btnPrepShop">🏪 随机商店 (3+1)</button>
          <button class="btn btn-secondary" id="btnPrepBasicShop">🧰 基础商店 (限3张)</button>
        `;
      } else if (gs.phase === "action") {
        const earnAmt = me.abilities.some((a) => a.id === "ability_zili") ? 4 : 2;
        const canEarn = f.item_plays_used === 0 && !f.played_any_card_this_turn;
        actionBtns = `
          <button class="btn btn-primary" id="btnActEarn" ${canEarn ? "" : "disabled title='本阶段已出牌，无法赚钱'"}>💰 赚钱 (+${earnAmt}金)</button>
          <button class="btn btn-danger" id="btnEndAction">⏭️ 结束行动</button>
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
      actionBtns = `<span style="font-size:13px;color:#6d5840;font-weight:700;">⏳ 等待 ${cur ? escapeHtml(cur.name) : ""} 操作...</span>`;
    }

    dock.innerHTML = `
      <div class="dock-top">
        <div class="dock-stats">
          ${BZUI.myStats(me, f, handCostSum, isMyTurn)}
          ${renderFlags(f)}
        </div>
        <div class="dock-actions">${actionBtns}</div>
      </div>
      <div class="dock-body">
        <div class="my-abilities-zone">
          <div class="zone-label">✨ 已生效能力 (${me.abilities.length}/${me.max_abilities})</div>
          <div id="myAbilitiesList"></div>
        </div>
        <div class="hand-zone">
          <div class="zone-label">🃏 我的手牌 (${me.hand.length} · 回合末上限 5 张) — ${isMyTurn && (gs.phase === "action" || gs.phase === "shop") ? "点击亮边卡牌即可打出" : "等待出牌时机"}</div>
          <div class="hand-cards" id="myHandCards"></div>
        </div>
      </div>
    `;

    if ($("btnPrepEarn")) $("btnPrepEarn").addEventListener("click", () => sendAction("prepare_earn"));
    if ($("btnPrepShop")) $("btnPrepShop").addEventListener("click", () => sendAction("prepare_shop"));
    if ($("btnPrepBasicShop")) $("btnPrepBasicShop").addEventListener("click", () => sendAction("prepare_basic_shop"));
    if ($("btnActEarn")) $("btnActEarn").addEventListener("click", () => sendAction("action_earn"));
    if ($("btnEndAction")) $("btnEndAction").addEventListener("click", () => sendAction("end_action"));
    if ($("btnActHaste")) $("btnActHaste").addEventListener("click", () => sendAction("active_ability", { ability_key: "haste" }));
    if ($("btnActKuihua")) $("btnActKuihua").addEventListener("click", () => sendAction("active_ability", { ability_key: "kuihua" }));
    if ($("btnActReforge")) $("btnActReforge").addEventListener("click", () => sendAction("active_ability", { ability_key: "reforge" }));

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

    const handEl = $("myHandCards");
    if (!me.hand.length) {
      handEl.innerHTML = `<div style="font-size:13px;color:#8a7a66;padding:24px 8px;">暂无手牌，可在准备阶段打开商店购买卡牌。</div>`;
    } else {
      me.hand.forEach((c) => {
        const playable = isCardPlayableInUI(gs, me, c);
        handEl.appendChild(createCardElement(c, {
          playable,
          disabled: !playable,
          onClick: () => { if (playable) sendAction("play_card", { card_uid: c.uid }); },
        }));
      });
    }
  }

  function isCardPlayableInUI(gs, me, c) {
    if (gs.current_player_id !== me.id || gs.pending) return false;
    const f = me.flags || {};
    if ((f.blocked_card_uids || []).includes(c.uid)) return false;
    if (gs.phase === "shop") {
      if (c.id === "item_jiedai") return true;
      if (c.id === "item_zhekouquan") return gs.shop_type !== "basic";
      return false;
    }
    if (gs.phase !== "action") return false;
    if (c.category === "ability") {
      const hasDup = (me.abilities || []).some((a) => a.id === c.id);
      return ((me.max_abilities > 0 && !hasDup) || f.alien_mod);
    }
    if (["item_buzhun", "item_guanqiantouzi", "item_yuchujingren", "item_jiedai", "item_zhekouquan"].includes(c.id)) return false;
    if (c.id === "item_dianju") {
      const otherNonBasic = (me.hand || []).filter((x) => x.uid !== c.uid && x.category === "item" && !BASIC_IDS.has(x.id));
      if (otherNonBasic.length < 3) return false;
    }
    if (["item_mofangzhe", "item_yinshuaji", "item_jiqvshengming"].includes(c.id) && me.hand.length < 2) return false;
    const isFree = ["item_shafang", "item_dubo", "item_neihejiasu"].includes(c.id) ||
      (c.id === "item_bengdai" && !f.used_free_bandage_this_turn) ||
      (c.id === "item_xiaodao" && (f.free_xiaodao_remaining || 0) > 0) ||
      (f.free_card_uids || []).includes(c.uid);
    if (!isFree && f.item_plays_used >= f.item_plays_limit) return false;
    return true;
  }

  function createCardElement(card, opts = {}) {
    const div = document.createElement("div");
    const isAbility = card.category === "ability";
    const isBasic = card.category === "basic" || BASIC_IDS.has(card.id);
    const role = detectCardRole(card);
    div.className = `game-card ${isAbility ? "type-ability" : isBasic ? "type-basic" : "type-item"} role-${role} ${state.useRawCardArt ? "raw-mode" : ""} ${opts.playable ? "playable" : ""} ${opts.disabled ? "disabled-card" : ""} ${opts.sold ? "sold-card" : ""}`;
    const displayPrice = opts.overridePrice !== undefined ? opts.overridePrice : card.cost;
    const priceHtml = opts.discounted ? `<span class="cost-old">${card.cost}</span>${displayPrice}` : `${displayPrice}`;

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
          <span class="card-type-badge">${isAbility ? "能力" : isBasic ? "基础" : "道具"}</span>
          <span class="card-cost-circle ${opts.discounted ? "discounted" : ""}">${priceHtml}</span>
        </div>
      `;
    }
    div.querySelector(".card-zoom-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      openCardPreview(card.name, card.image, card.effect);
    });
    if (opts.onClick) div.addEventListener("click", opts.onClick);
    return div;
  }

  function renderPendingModal(gs, me) {
    const modal = $("pendingModal");
    const body = $("pendingModalBody");
    const pend = gs.pending;
    if (!pend) { modal.style.display = "none"; state.pendingSignature = null; return; }
    const needMe = pend.multi ? (pend.waiting_players || []).includes(me.id) : pend.player_id === me.id;
    if (!needMe) { modal.style.display = "none"; return; }

    const sig = JSON.stringify({ t: pend.title, d: pend.description, v: gs.version, pid: me.id });
    if (state.pendingSignature === sig && modal.style.display === "flex") return;
    state.pendingSignature = sig;
    state.selectedCardUids = [];
    modal.style.display = "flex";

    let eventHeader = "";
    let descText = pend.description || "";
    if (pend.event && pend.event.flavor) {
      eventHeader = `<div class="event-flavor" style="margin-bottom:4px;">${escapeHtml(pend.event.flavor)}</div>`;
      if (descText.trim() === pend.event.flavor.trim()) descText = "请选择你的应对方式：";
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
        btn.addEventListener("click", () => sendAction("resolve_pending", { payload: { choice: opt.value } }));
        list.appendChild(btn);
      });
    } else if (pend.type === "choose_number") {
      const mn = pend.min || 1, mx = pend.max || 1, def = pend.default || mn;
      body.innerHTML = `
        <h3>${escapeHtml(pend.title)}</h3>
        <p style="font-size:13.5px;color:#5f4e3c;">${escapeHtml(descText)}</p>
        <div style="display:flex;align-items:center;gap:12px;margin:10px 0;">
          <input type="range" id="pendRange" min="${mn}" max="${mx}" value="${def}" style="flex:1;" />
          <strong id="pendRangeVal" style="font-size:22px;color:#c88d17;min-width:44px;text-align:center;">${def}</strong>
        </div>
        <button class="btn btn-primary btn-lg" id="btnConfirmNum">确认数量</button>
      `;
      $("pendRange").addEventListener("input", (e) => { $("pendRangeVal").textContent = e.target.value; });
      $("btnConfirmNum").addEventListener("click", () => sendAction("resolve_pending", { payload: { number: parseInt($("pendRange").value, 10) } }));
    } else if (pend.type === "choose_cards") {
      const minSel = pend.min_select ?? 1, maxSel = pend.max_select ?? 1;
      body.innerHTML = `
        <h3>${escapeHtml(pend.title)}</h3>
        <p style="font-size:13.5px;color:#5f4e3c;">${escapeHtml(descText)}（需选 ${minSel}${maxSel > minSel ? "~" + maxSel : ""} 张）</p>
        <div class="card-select-grid" id="pendCardGrid"></div>
        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:8px;">
          ${minSel === 0 ? '<button class="btn btn-ghost" id="btnSkipCards">跳过不选</button>' : ""}
          <button class="btn btn-primary" id="btnConfirmCards" ${minSel > 0 ? "disabled" : ""}>确认选择 (0)</button>
        </div>
      `;
      const grid = $("pendCardGrid");
      const updateBtn = () => {
        const cnt = state.selectedCardUids.length;
        $("btnConfirmCards").textContent = `确认选择 (${cnt})`;
        $("btnConfirmCards").disabled = cnt < minSel || cnt > maxSel;
      };
      (pend.cards || []).forEach((c) => {
        const wrap = document.createElement("div");
        wrap.className = "selectable-card-wrap";
        wrap.appendChild(createCardElement(c, { playable: true }));
        wrap.addEventListener("click", () => {
          const idx = state.selectedCardUids.indexOf(c.uid);
          if (idx >= 0) { state.selectedCardUids.splice(idx, 1); wrap.classList.remove("selected"); }
          else if (maxSel === 1) {
            state.selectedCardUids = [c.uid];
            grid.querySelectorAll(".selectable-card-wrap").forEach((w) => w.classList.remove("selected"));
            wrap.classList.add("selected");
          } else if (state.selectedCardUids.length < maxSel) {
            state.selectedCardUids.push(c.uid);
            wrap.classList.add("selected");
          }
          updateBtn();
        });
        grid.appendChild(wrap);
      });
      if ($("btnSkipCards")) $("btnSkipCards").addEventListener("click", () => sendAction("resolve_pending", { payload: { card_uids: [] } }));
      $("btnConfirmCards").addEventListener("click", () => sendAction("resolve_pending", { payload: { card_uids: state.selectedCardUids.slice() } }));
    }
  }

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

  function openCatalogModal() {
    const cat = window.CARDS_CATALOG;
    $("infoModalTitle").textContent = "📚 《不知道》全卡牌图鉴（共 90 张）";
    const content = $("infoModalContent");
    content.innerHTML = `
      <div class="catalog-tabs">
        <button class="btn btn-primary btn-sm" data-cat="items">道具牌 (${cat.items.length})</button>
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
        (k === "items" ? cat.items : cat.abilities).forEach((c) => {
          grid.appendChild(createCardElement(c, { playable: true, onClick: () => openCardPreview(c.name, c.image, c.effect) }));
        });
      }
    };
    content.querySelectorAll("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        content.querySelectorAll("[data-cat]").forEach((b) => { b.classList.remove("btn-primary"); b.classList.add("btn-ghost"); });
        btn.classList.add("btn-primary"); btn.classList.remove("btn-ghost");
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
          <li><strong>🛡️ 2v2 组队模式（4人）</strong>：红蓝两队交错落座，击倒敌方全员获胜。每队整局限 <strong>1 次复活</strong>：存活队友可在回合最开始选择跳过自身一整个回合，以 <strong>2 生命、5 金币、保留原生效能力牌</strong> 复活队友。</li>
        </ul>
        <h4>二、初始状态与上限</h4>
        <ul>
          <li>每位玩家初始 <strong>6 点生命</strong>（上限 6）、<strong>0 点护甲</strong>（初始上限 2，最高 4）、<strong>5 枚金币</strong>。</li>
          <li>手牌上限改为 <strong>回合结束时结算</strong>（最多保留 5 张，回合内可暂时超过）。</li>
          <li>同时最多生效 <strong>2 张能力牌</strong>（【祭坛】可扩至 3 张），同名能力牌不可重复装备。</li>
        </ul>
        <h4>三、回合流程与双商店</h4>
        <ul>
          <li><strong>1. 起始阶段</strong>：摸取 1 张事件牌并结算；随后获得 1 金币固定收入（【自立】除外）。</li>
          <li><strong>2. 准备阶段（三选一）</strong>：① <strong>赚钱</strong>（+2金）；② <strong>随机商店</strong>（固定展示 <strong>3 道具 + 1 能力</strong>，能力牌每种 2 张）；③ <strong>基础商店</strong>（购买小刀/护甲/绷带，每次限买 3 张，同名牌本回合每买 1 张递增涨价：小刀/护甲 +1 金，绷带 +2 金；基础牌用完回货架不进弃牌堆）。</li>
          <li><strong>3. 行动阶段（二选一）</strong>：① <strong>赚钱</strong>（+2金）；② <strong>出牌</strong>（每回合限打 1 张非能力牌；能力牌、每回合第一张绷带及标注“不计入出牌次数”的牌不占上限）。</li>
        </ul>
        <h4>四、伤害与护甲</h4>
        <p>每 1 点护甲抵挡 1 点伤害并在抵挡后消耗；标注“失去生命”的效果直接扣除生命值。若卡牌文字效果与基本规则冲突，以卡牌说明为准。</p>
      </div>
    `;
    $("infoModal").style.display = "flex";
  }

  function escapeHtml(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function escapeAttr(s) { return escapeHtml(s).replace(/'/g, "&#39;"); }

  initLobby();
})();
