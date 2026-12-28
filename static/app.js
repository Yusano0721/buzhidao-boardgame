/* 《不知道》服务端版入口 (app.js) — 通信与房间调度层，渲染委托给 BZRender */
(() => {
  "use strict";

  const state = {
    roomId: null,
    playerId: null,
    mode: "solo",
    snapshot: null,
    eventSource: null,
    catalog: null,
    hotseatPrivacy: true,
    lastHumanViewer: null,
    lanInfo: null,
  };

  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $("toast");
    if (!el) return;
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
    if (!res.ok && data.error) showToast("⚠️ " + data.error);
    return data;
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
    restartGame: () => api(`/api/rooms/${state.roomId}/restart`, "POST", {}),
    leaveRoom: () => leaveRoom(),
    canRestart: () => true,
    getPlayerId: () => state.playerId,
    getSnapshot: () => state.snapshot,
    showToast,
    getCatalog: async () => {
      if (!state.catalog) state.catalog = await api("/api/catalog");
      return state.catalog;
    },
  });

  function initLobby() {
    $("btnStartSolo").addEventListener("click", async () => {
      const name = $("soloName").value.trim() || "冒险者";
      const gameMode = selectedGameMode();
      const aiCount = gameMode === "2v2" ? 3 : parseInt(document.querySelector("#soloAiCount .seg.active").dataset.val, 10);
      const res = await api("/api/rooms", "POST", {
        mode: "solo",
        name,
        ai_count: aiCount,
        game_mode: gameMode,
        reveal_teammate_hand: wantRevealTeammate(),
        blood_moon: wantBloodMoon(),
      });
      if (res.ok) enterRoom(res.room_id, res.player_id, "solo");
    });

    $("btnStartHotseat").addEventListener("click", async () => {
      const names = renderer.getHotseatNames();
      const gameMode = selectedGameMode();
      if (names.length < 2) {
        showToast("热座模式请至少输入 2 名真人玩家");
        return;
      }
      const aiCount = parseInt(document.querySelector("#hotseatAiCount .seg.active").dataset.val, 10);
      state.hotseatPrivacy = $("hotseatPrivacy").checked;
      const res = await api("/api/rooms", "POST", {
        mode: "hotseat",
        hotseat_names: names.slice(0, 4),
        ai_count: gameMode === "2v2" ? Math.max(0, 4 - names.length) : aiCount,
        game_mode: gameMode,
        reveal_teammate_hand: wantRevealTeammate(),
        blood_moon: wantBloodMoon(),
      });
      if (res.ok) enterRoom(res.room_id, res.player_id, "hotseat");
    });

    $("btnCreateOnline").addEventListener("click", async () => {
      const name = $("onlineHostName").value.trim() || "房主";
      const res = await api("/api/rooms", "POST", {
        mode: "online",
        name,
        game_mode: selectedGameMode(),
        reveal_teammate_hand: wantRevealTeammate(),
        blood_moon: wantBloodMoon(),
      });
      if (res.ok) enterRoom(res.room_id, res.player_id, "online");
    });

    $("btnJoinOnline").addEventListener("click", async () => {
      const name = $("onlineJoinName").value.trim() || "挑战者";
      const code = $("onlineJoinCode").value.trim().toUpperCase();
      if (!code) { showToast("请输入 4 位房间号"); return; }
      const res = await api(`/api/rooms/${code}/join`, "POST", { name });
      if (res.ok) enterRoom(res.room_id, res.player_id, "online");
    });

    $("btnWaitAddAi").addEventListener("click", () => api(`/api/rooms/${state.roomId}/add_ai`, "POST", {}));
    $("btnWaitStart").addEventListener("click", () => api(`/api/rooms/${state.roomId}/start`, "POST", {}));
    $("btnLeaveGame").addEventListener("click", leaveRoom);
    $("btnHomeTitle").addEventListener("click", () => { if (state.roomId) leaveRoom(); });
    $("btnPrivacyReady").addEventListener("click", () => { $("privacyMask").style.display = "none"; });

    const isLocalHost = ["127.0.0.1", "localhost"].includes(window.location.hostname);
    if (!isLocalHost) {
      const pubUrl = window.location.origin;
      state.lanInfo = { lan_url: pubUrl };
      $("lanBanner").innerHTML = `公网联机地址：<strong>${pubUrl}</strong>（把网址和 4 位房间号发给好友即可联机）`;
    } else {
      api("/api/local_info").then((info) => {
        state.lanInfo = info;
        if (info && info.lan_url) {
          $("lanBanner").innerHTML = `本地联机地址：<strong>${info.lan_url}</strong>（部署到云端后自动显示公网网址）`;
        }
      });
    }
  }

  function enterRoom(roomId, playerId, mode) {
    state.roomId = roomId;
    state.playerId = playerId;
    state.mode = mode;
    state.lastHumanViewer = null;

    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
    }

    const q = mode === "hotseat" ? "" : `?player_id=${encodeURIComponent(playerId)}`;
    const es = new EventSource(`/api/rooms/${roomId}/events${q}`);
    state.eventSource = es;

    renderer.setConnectionStatus(mode === "online" ? "connected" : "local");
    es.onopen = () => renderer.setConnectionStatus(mode === "online" ? "connected" : "local");
    es.onmessage = (ev) => {
      try { onSnapshot(JSON.parse(ev.data)); } catch (e) { console.error("SSE parse error", e); }
    };
    es.onerror = () => {
      renderer.setConnectionStatus("reconnecting", "🟡 重连中");
    };

    $("topbarGameStatus").style.display = "flex";
    $("btnLeaveGame").style.display = "inline-flex";
    $("lblRoomCode").textContent = `房间 ${roomId}`;
  }

  function leaveRoom() {
    if (window.BZUI) BZUI.reset();
    renderer.reset();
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
    renderer.renderGame(snap);
  }

  function renderWaiting(snap) {
    const esc = renderer.escapeHtml;
    const escA = renderer.escapeAttr;
    $("waitRoomCode").textContent = snap.room_id;
    if (state.lanInfo && state.lanInfo.lan_url) {
      $("waitLanTip").innerHTML = `同局域网好友请访问 <strong>${state.lanInfo.lan_url}</strong> 并输入房间号 <strong>${snap.room_id}</strong> 加入（2~4人开局）。`;
    }
    const list = $("waitSeatList");
    list.innerHTML = "";
    const is2v2 = snap.game_mode === "2v2";
    const redCnt = snap.seats.filter((s) => s.team === "red").length;
    const blueCnt = snap.seats.filter((s) => s.team === "blue").length;
    snap.seats.forEach((s, idx) => {
      const div = document.createElement("div");
      div.className = "seat-chip";
      const teamBadge = is2v2 ? renderer.teamBadgeHtml(s.team, false) : "";
      const switchBtn = is2v2 ? `<button class="btn-switch-team" data-switch-pid="${escA(s.id)}">🔄 换队</button>` : "";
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
      btn.addEventListener("click", () => api(`/api/rooms/${state.roomId}/switch_team`, "POST", { player_id: btn.dataset.switchPid }));
    });
    $("btnWaitAddAi").disabled = snap.seats.length >= 4;
    $("btnWaitStart").disabled = is2v2 ? (snap.seats.length !== 4 || redCnt !== 2 || blueCnt !== 2) : snap.seats.length < 2;
  }

  initLobby();
})();
