/* 《不知道》GitHub Pages 静态/MQTT 版入口 (pages_app.js) — 通信与房主调度层，渲染委托给 BZRender */
(() => {
  "use strict";

  const AI_NAMES = ["冷面赌徒·AI", "酒馆老板·AI", "炼金术士·AI", "神秘旅人·AI"];
  const WSS_BROKERS = [
    "wss://broker.emqx.io:8084/mqtt",
    "wss://broker.hivemq.com:8884/mqtt",
  ];

  const state = {
    roomId: null,
    playerId: null,
    mode: "solo",
    gameMode: "ffa",
    revealTeammateHand: true,
    bloodMoon: false,
    isHost: true,
    seats: [],
    engine: null,
    snapshot: null,
    hotseatPrivacy: true,
    lastHumanViewer: null,
    aiTimer: null,
    mqttClient: null,
    clientUid: null,
    guestClients: {},
    joinTimer: null,
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    if (!el) return;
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

  function selectedGameMode() {
    const active = document.querySelector("#gameRuleMode .seg.active");
    return active ? active.dataset.val : "ffa";
  }

  function wantRevealTeammate() {
    const el = $("chkRevealTeammate");
    return el ? !!el.checked : true;
  }

  function wantBloodMoon() {
    const el = $("chkBloodMoon");
    return el ? !!el.checked : false;
  }

  const renderer = window.BZRender.create({
    sendAction: (type, extra) => sendAction(type, extra),
    restartGame: () => {
      if (!state.isHost) return;
      state.engine = new window.BuzhidaoEngine(state.seats, state.gameMode, state.revealTeammateHand, state.bloodMoon);
      broadcastFromHost();
      scheduleAI();
    },
    leaveRoom: () => leaveRoom(),
    canRestart: () => state.isHost,
    getPlayerId: () => state.playerId,
    getSnapshot: () => state.snapshot,
    showToast,
    getCatalog: () => window.CARDS_CATALOG,
  });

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
    onSnapshot(buildSnapshotFor(state.playerId));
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
    if (!state.isHost || !state.engine || state.aiTimer) return;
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
      state.mqttClient.publish(`buzhidao/v1/${state.roomId}/host`, JSON.stringify({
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
      renderer.setConnectionStatus("connected");
      if (!settled) { settled = true; onConnected(client, cid); }
    });
    client.on("reconnect", () => renderer.setConnectionStatus("reconnecting"));
    client.on("offline", () => renderer.setConnectionStatus("offline"));
    client.on("error", () => {
      if (!settled) {
        settled = true;
        try { client.end(true); } catch (e) {}
        if (brokerIdx + 1 < WSS_BROKERS.length) connectMqtt(onConnected, brokerIdx + 1);
        else {
          renderer.setConnectionStatus("offline");
          showToast("⚠️ 无法连接联机中继服务器，请检查网络");
        }
      }
    });
  }

  function createOnlineRoom(hostName) {
    cleanupPeer();
    const code = randCode();
    showToast("⏳ 正在创建跨网房间...");
    renderer.setConnectionStatus("reconnecting", "🟡 连接中");

    connectMqtt((client) => {
      const hostTopic = `buzhidao/v1/${code}/host`;
      client.subscribe(hostTopic, (err) => {
        if (err) { showToast("⚠️ 创建房间订阅失败，请重试"); return; }
        state.roomId = code;
        state.mode = "online";
        state.gameMode = selectedGameMode();
        state.revealTeammateHand = wantRevealTeammate();
        state.bloodMoon = wantBloodMoon();
        state.isHost = true;
        state.playerId = "p1";
        state.seats = [{ id: "p1", name: hostName || "房主", is_ai: false, team: state.gameMode === "2v2" ? "red" : null }];
        state.engine = null;
        enterGameChrome("connected");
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
            if (seat) { seat.team = seat.team === "red" ? "blue" : "red"; broadcastFromHost(); }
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
    renderer.setConnectionStatus("reconnecting", "🟡 连接中");

    connectMqtt((client, cid) => {
      const myTopic = `buzhidao/v1/${code}/guest/${cid}`;
      const hostTopic = `buzhidao/v1/${code}/host`;
      let joined = false;

      client.subscribe(myTopic, (err) => {
        if (err) { showToast("⚠️ 加入订阅失败，请重试"); return; }
        client.publish(hostTopic, JSON.stringify({ kind: "join", client_uid: cid, name: guestName || "挑战者" }));
      });

      state.joinTimer = setTimeout(() => {
        if (!joined) showToast("⚠️ 房间无响应：请确认房间号正确且房主未关闭网页");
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
          enterGameChrome("connected");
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
    const urlParams = new URLSearchParams(window.location.search);
    const inviteRoom = (urlParams.get("room") || "").trim().toUpperCase();
    if (inviteRoom) {
      document.querySelectorAll(".mode-tab").forEach((t) => t.classList.remove("active"));
      document.querySelectorAll(".mode-panel").forEach((p) => p.classList.remove("active"));
      const onTab = document.querySelector('.mode-tab[data-mode="online"]');
      if (onTab) onTab.classList.add("active");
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
      state.bloodMoon = wantBloodMoon();
      state.isHost = true;
      state.playerId = "p1";
      state.seats = [{ id: "p1", name, is_ai: false, team: gmode === "2v2" ? "red" : null }];
      for (let i = 0; i < aiCount; i++) {
        state.seats.push({ id: "p" + (i + 2), name: AI_NAMES[i % AI_NAMES.length], is_ai: true, team: gmode === "2v2" ? ((i + 1) % 2 === 0 ? "red" : "blue") : null });
      }
      state.engine = new window.BuzhidaoEngine(state.seats, gmode, state.revealTeammateHand, state.bloodMoon);
      enterGameChrome("local");
      broadcastFromHost();
      scheduleAI();
    });

    $("btnStartHotseat").addEventListener("click", () => {
      cleanupPeer();
      const names = renderer.getHotseatNames();
      const gmode = selectedGameMode();
      if (names.length < 2) { showToast("热座模式请至少输入 2 名真人玩家"); return; }
      const aiCount = parseInt(document.querySelector("#hotseatAiCount .seg.active").dataset.val, 10);
      state.hotseatPrivacy = $("hotseatPrivacy").checked;
      state.roomId = "HOTSEAT";
      state.mode = "hotseat";
      state.gameMode = gmode;
      state.revealTeammateHand = wantRevealTeammate();
      state.bloodMoon = wantBloodMoon();
      state.isHost = true;
      state.playerId = "p1";
      state.lastHumanViewer = null;
      state.seats = names.slice(0, 4).map((nm, i) => ({ id: "p" + (i + 1), name: nm, is_ai: false, team: gmode === "2v2" ? (i % 2 === 0 ? "red" : "blue") : null }));
      const maxAi = gmode === "2v2" ? Math.max(0, 4 - state.seats.length) : Math.max(0, Math.min(4 - state.seats.length, aiCount));
      for (let i = 0; i < maxAi; i++) {
        const idx = state.seats.length;
        state.seats.push({ id: "p" + (idx + 1), name: AI_NAMES[i % AI_NAMES.length], is_ai: true, team: gmode === "2v2" ? (idx % 2 === 0 ? "red" : "blue") : null });
      }
      state.engine = new window.BuzhidaoEngine(state.seats, gmode, state.revealTeammateHand, state.bloodMoon);
      enterGameChrome("local");
      broadcastFromHost();
      scheduleAI();
    });

    $("btnCreateOnline").addEventListener("click", () => createOnlineRoom($("onlineHostName").value.trim() || "房主"));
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
      state.engine = new window.BuzhidaoEngine(state.seats, state.gameMode, state.revealTeammateHand, state.bloodMoon);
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

    $("btnLeaveGame").addEventListener("click", leaveRoom);
    $("btnHomeTitle").addEventListener("click", () => { if (state.roomId) leaveRoom(); });
    $("btnPrivacyReady").addEventListener("click", () => { $("privacyMask").style.display = "none"; });
  }

  function enterGameChrome(connStatus) {
    $("topbarGameStatus").style.display = "flex";
    $("btnLeaveGame").style.display = "inline-flex";
    $("lblRoomCode").textContent = `房间 ${state.roomId}`;
    renderer.setConnectionStatus(connStatus || "local");
  }

  function leaveRoom() {
    cleanupPeer();
    if (window.BZUI) BZUI.reset();
    renderer.reset();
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

  function render() {
    const snap = state.snapshot;
    if (!snap) return;

    if (!snap.started) {
      const esc = renderer.escapeHtml;
      const escA = renderer.escapeAttr;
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
        const teamBadge = is2v2 ? renderer.teamBadgeHtml(s.team, false) : "";
        const canSwitch = is2v2 && (state.isHost || s.id === state.playerId);
        const switchBtn = canSwitch ? `<button class="btn-switch-team" data-switch-pid="${escA(s.id)}">🔄 换队</button>` : "";
        div.innerHTML = `
          ${teamBadge}
          <span class="badge ${s.is_ai ? "badge-ai" : "badge-turn"}">${s.is_ai ? "AI 机器人" : `席位 ${idx + 1}`}</span>
          <strong>${esc(s.name)}</strong>
          ${s.id === state.playerId ? '<small class="seat-self-tag">（你）</small>' : ""}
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
    renderer.renderGame(snap);
  }

  initLobby();
})();
