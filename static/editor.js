(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const BASIC_IDS = new Set(["item_xiaodao", "item_bengdai", "item_hujia"]);
  const FREE_IDS = new Set(["item_bengdai", "item_shafang", "item_dubo", "item_neihejiasu"]);
  const REACTION_IDS = new Set(["item_buzhun", "item_guanqiantouzi", "item_yuchujingren", "item_jiedai", "item_zhekouquan"]);

  const ROLE_THEMES = {
    basic:    { label: "基础",     tag: "基础",     accent: "#6e6559", accentDark: "#453e35", accentSoft: "#eae3d5", badgeText: "基础" },
    attack:   { label: "攻击",     tag: "攻击 · 道具", accent: "#a8342b", accentDark: "#6d1b15", accentSoft: "#f4deda", badgeText: "道具 · 攻击" },
    defense:  { label: "防御",     tag: "防御 · 道具", accent: "#2c6699", accentDark: "#194063", accentSoft: "#dce9f5", badgeText: "道具 · 防御" },
    heal:     { label: "回复",     tag: "回复 · 道具", accent: "#2c7d4f", accentDark: "#1a5232", accentSoft: "#dbf0e3", badgeText: "道具 · 回复" },
    economy:  { label: "经济功能", tag: "功能 · 道具", accent: "#b7811f", accentDark: "#7a520b", accentSoft: "#f6ebd0", badgeText: "道具 · 功能" },
    reaction: { label: "响应反制", tag: "响应 · 道具", accent: "#5b4299", accentDark: "#392569", accentSoft: "#e6dff5", badgeText: "道具 · 响应" },
    ability:  { label: "能力",     tag: "能力",     accent: "#723f9e", accentDark: "#452066", accentSoft: "#ede0f7", badgeText: "能力" },
    event:    { label: "事件",     tag: "事件",     accent: "#8f5b28", accentDark: "#583412", accentSoft: "#f4e6d2", badgeText: "事件" },
    back:     { label: "牌背",     tag: "牌背",     accent: "#9c7228", accentDark: "#5d4010", accentSoft: "#efe2c6", badgeText: "牌背" },
  };

  const EMBLEMS = [
    { id: "auto",      icon: "✦", label: "智能" },
    { id: "none",      icon: "□", label: "留白" },
    { id: "sword",     icon: "⚔", label: "刀剑" },
    { id: "dagger",    icon: "🗡", label: "匕首" },
    { id: "chainsaw",  icon: "⚙", label: "重刃" },
    { id: "shield",    icon: "🛡", label: "护盾" },
    { id: "bandage",   icon: "✚", label: "治疗" },
    { id: "heart",     icon: "♥", label: "生命" },
    { id: "coin",      icon: "◎", label: "金币" },
    { id: "dice",      icon: "⚄", label: "骰子" },
    { id: "hourglass", icon: "⧖", label: "沙漏" },
    { id: "ban",       icon: "⊘", label: "禁令" },
    { id: "bomb",      icon: "✹", label: "炸弹" },
    { id: "scale",     icon: "⚖", label: "天平" },
    { id: "star",      icon: "✧", label: "星阵" },
    { id: "crown",     icon: "♛", label: "王冠" },
  ];

  const FONT_STACKS = {
    serif: '"Songti SC", "STSong", "Noto Serif SC", "SimSun", Georgia, serif',
    kai:   '"Kaiti SC", "STKaiti", "KaiTi", "FangSong", serif',
    sans:  '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  };

  const DEFAULT_BACKS = [
    {
      id: "back_shop",
      category: "back",
      saveFolder: "items",
      name: "商店",
      backSub: "SHOP DECK · 不知道",
      file: "牌背.png",
      emblem: "scale",
      roleTheme: "economy",
      orientation: "vertical",
      effect: "",
      flavor: "",
    },
    {
      id: "back_ability",
      category: "back",
      saveFolder: "abilities",
      name: "能力",
      backSub: "ABILITY DECK · 不知道",
      file: "牌背.png",
      emblem: "star",
      roleTheme: "ability",
      orientation: "vertical",
      effect: "",
      flavor: "",
    },
    {
      id: "back_basic",
      category: "back",
      saveFolder: "backs",
      name: "基础",
      backSub: "BASIC DECK · 不知道",
      file: "基础牌背.png",
      emblem: "sword",
      roleTheme: "basic",
      orientation: "vertical",
      effect: "",
      flavor: "",
    },
    {
      id: "back_event",
      category: "back",
      saveFolder: "events",
      name: "事件",
      backSub: "EVENT DECK · 不知道",
      file: "ChatGPT Image 2026年8月10日 16_09_39.png",
      emblem: "hourglass",
      roleTheme: "event",
      orientation: "horizontal",
      effect: "",
      flavor: "",
    },
  ];

  // ============ 全局状态 ============
  const state = {
    onlineMode: false,
    cards: [],
    originals: new Map(), // id -> deep snapshot
    dirtyIds: new Set(),
    artImages: new Map(), // id -> HTMLImageElement
    activeId: null,
    filterCat: "all",
    search: "",
    zoom: "fit", // "fit" | number
    showGuides: false,
    compareRaw: false,
    globalStyle: {
      template: "v2_deluxe",
      fontFamily: "serif",
      titleSize: 46,
      bodySize: 31,
      artRatio: 0.37,
      autoHighlight: true,
    },
    applyStyleAll: false,
    dragState: null,
    paperPatternCanvas: null,
  };

  // ============ 工具函数 ============
  function showToast(msg) {
    const el = $("edToast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove("show"), 2600);
  }

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function detectRole(card) {
    if (card.roleTheme && card.roleTheme !== "auto" && ROLE_THEMES[card.roleTheme]) {
      return card.roleTheme;
    }
    if (card.category === "basic" || BASIC_IDS.has(card.id)) return "basic";
    if (card.category === "ability") return "ability";
    if (card.category === "event") return "event";
    if (card.category === "back") return card.roleTheme || "back";
    const text = `${card.name || ""} ${card.effect || ""}`;
    if (REACTION_IDS.has(card.id) || /不准|取消|乐不思蜀|语出惊人|灌铅骰子/.test(text)) return "reaction";
    if (/造成.*伤害|炸弹|电锯|小刀|剑|匕首|丧钟|科学佬|拼点|猜拳|轮盘赌/.test(text)) return "attack";
    if (/护甲|盾|烟雾|防止.*伤害/.test(text)) return "defense";
    if (/恢复.*生命|绷带|治疗|临时生命/.test(text)) return "heal";
    return "economy";
  }

  function detectEmblem(card) {
    if (card.emblem && card.emblem !== "auto") return card.emblem;
    if (card.category === "ability") return "star";
    if (card.category === "event") return "scroll";
    const text = `${card.name || ""} ${card.effect || ""}`;
    if (/电锯|锯/.test(text)) return "chainsaw";
    if (/匕首|小刀|磨刀/.test(text)) return "dagger";
    if (/剑|斩|伤害/.test(text) && !/骰|赌|猜拳|炸弹/.test(text)) return "sword";
    if (/护甲|盾|烟雾|沙防|蜷身|龟甲/.test(text)) return "shield";
    if (/绷带|治疗/.test(text)) return "bandage";
    if (/生命|恢复/.test(text)) return "heart";
    if (/炸弹/.test(text)) return "bomb";
    if (/不准|取消|乐不思蜀/.test(text)) return "ban";
    if (/骰|赌|拼点|猜拳|读博|轮盘/.test(text)) return "dice";
    if (/幻世|观星|加速|动作/.test(text)) return "hourglass";
    if (/平衡/.test(text)) return "scale";
    if (/垄断|会员|王|皇/.test(text)) return "crown";
    if (/金币|借贷|折扣|印刷|返利|自立/.test(text)) return "coin";
    return "star";
  }

  function inferDefaultBadges(card) {
    const eff = card.effect || "";
    const costNum = parseFloat(card.cost);
    return {
      free: FREE_IDS.has(card.id) || /不计入出牌/.test(eff),
      reaction: REACTION_IDS.has(card.id) || /可打出|掷骰后|掷骰时|打开商店后/.test(eff),
      dice: /掷.*骰|骰子|点数/.test(eff),
      foil: !isNaN(costNum) && costNum >= 6,
    };
  }

  function normalizeCard(raw, sourceBucket) {
    const c = deepClone(raw);
    if (!c.category) {
      if (sourceBucket === "events") c.category = "event";
      else if (sourceBucket === "abilities") c.category = "ability";
      else if (BASIC_IDS.has(c.id)) c.category = "basic";
      else c.category = "item";
    } else if (c.category === "item" && BASIC_IDS.has(c.id)) {
      c.category = "basic";
    }
    c._sourceBucket = sourceBucket; // items | abilities | events | backs
    c.roleTheme = c.roleTheme || "auto";
    c.emblem = c.emblem || "auto";
    c.flavor = c.flavor || "";
    c.effect = c.effect || "";
    c.file = c.file || `${c.name || "card"}.png`;
    c.count = c.count ?? 1;
    c.cost = c.cost !== undefined ? String(c.cost) : "";
    const defB = inferDefaultBadges(c);
    c.badges = Object.assign(defB, c.badges || {});
    c.art = Object.assign({ scale: 1, x: 0, y: 0, filter: "parchment" }, c.art || {});
    c.style = Object.assign({}, c.style || {});
    return c;
  }

  function getActiveCard() {
    return state.cards.find((c) => c.id === state.activeId) || state.cards[0] || null;
  }

  function getCardStyle(card) {
    if (state.applyStyleAll) return state.globalStyle;
    return {
      template: card.style.template || state.globalStyle.template,
      fontFamily: card.style.fontFamily || state.globalStyle.fontFamily,
      titleSize: card.style.titleSize ?? state.globalStyle.titleSize,
      bodySize: card.style.bodySize ?? state.globalStyle.bodySize,
      artRatio: card.style.artRatio ?? state.globalStyle.artRatio,
      autoHighlight: card.style.autoHighlight ?? state.globalStyle.autoHighlight,
    };
  }

  function markDirty(card) {
    if (!card) return;
    state.dirtyIds.add(card.id);
    renderCardList();
  }

  // ============ 羊皮纸肌理缓存 ============
  function getPaperNoiseCanvas() {
    if (state.paperPatternCanvas) return state.paperPatternCanvas;
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext("2d");
    const img = ctx.createImageData(256, 256);
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < img.data.length; i += 4) {
      const v = rand() > 0.5 ? 160 : 90;
      img.data[i] = v;
      img.data[i + 1] = v - 18;
      img.data[i + 2] = v - 42;
      img.data[i + 3] = Math.floor(rand() * 15);
    }
    ctx.putImageData(img, 0, 0);
    state.paperPatternCanvas = c;
    return c;
  }

  // ============ 精致矢量绘图工具 ============
  function roundedRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  // 欧式内凹圆角边框（呼应原版羊皮纸金框，并更精致）
  function drawOrnateFrame(ctx, x, y, w, h, strokeColor, lineWidth = 2.5, notch = 16) {
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(x + notch, y);
    ctx.lineTo(x + w - notch, y);
    ctx.arcTo(x + w - notch, y + notch, x + w, y + notch, notch);
    ctx.lineTo(x + w, y + h - notch);
    ctx.arcTo(x + w - notch, y + h - notch, x + w - notch, y + h, notch);
    ctx.lineTo(x + notch, y + h);
    ctx.arcTo(x + notch, y + h - notch, x, y + h - notch, notch);
    ctx.lineTo(x, y + notch);
    ctx.arcTo(x + notch, y + notch, x + notch, y, notch);
    ctx.closePath();
    ctx.stroke();

    // 四角小圆点雕饰
    ctx.fillStyle = strokeColor;
    const d = Math.max(4, notch * 0.42);
    const pts = [
      [x + d, y + d],
      [x + w - d, y + d],
      [x + d, y + h - d],
      [x + w - d, y + h - d],
    ];
    pts.forEach(([px, py]) => {
      ctx.beginPath();
      ctx.arc(px, py, lineWidth * 1.15, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  function drawDiamondDivider(ctx, x1, x2, y, color) {
    const mid = (x1 + x2) / 2;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(mid - 14, y);
    ctx.moveTo(mid + 14, y);
    ctx.lineTo(x2, y);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(mid, y - 6);
    ctx.lineTo(mid + 8, y);
    ctx.lineTo(mid, y + 6);
    ctx.lineTo(mid - 8, y);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 绘制背景奥术星阵水印（能力牌 / 牌背）
  function drawArcaneWatermark(ctx, cx, cy, radius, color, alpha = 0.12) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.84, 0, Math.PI * 2);
    ctx.setLineDash([6, 6]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 八芒星
    for (let s = 0; s < 2; s++) {
      ctx.save();
      ctx.rotate((s * Math.PI) / 4);
      const r = radius * 0.78;
      ctx.strokeRect(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4);
      ctx.restore();
    }
    // 中心放射线
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * radius * 0.84, Math.sin(a) * radius * 0.84);
      ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ============ 16 种手绘感 Canvas 矢量纹章 ============
  function drawVectorEmblem(ctx, emblemId, cx, cy, size, mainColor, darkColor) {
    if (emblemId === "none") return;
    ctx.save();
    ctx.translate(cx, cy);
    const s = size / 100;
    ctx.scale(s, s);
    ctx.strokeStyle = darkColor;
    ctx.fillStyle = mainColor;
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 淡色底座光环
    ctx.save();
    ctx.globalAlpha = 0.14;
    ctx.beginPath();
    ctx.arc(0, 0, 86, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 74, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    switch (emblemId) {
      case "sword": {
        // 交叉双剑 / 大剑
        ctx.save();
        ctx.rotate(-Math.PI / 4);
        ctx.beginPath();
        ctx.moveTo(0, -68);
        ctx.lineTo(13, -44);
        ctx.lineTo(10, 26);
        ctx.lineTo(-10, 26);
        ctx.lineTo(-13, -44);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // 剑脊
        ctx.beginPath();
        ctx.moveTo(0, -56);
        ctx.lineTo(0, 22);
        ctx.strokeStyle = "#fff4dc";
        ctx.lineWidth = 2.4;
        ctx.stroke();
        // 护手与柄
        ctx.strokeStyle = darkColor;
        ctx.lineWidth = 4.5;
        ctx.beginPath();
        ctx.moveTo(-28, 26);
        ctx.lineTo(28, 26);
        ctx.moveTo(0, 26);
        ctx.lineTo(0, 62);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 66, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        break;
      }
      case "dagger": {
        ctx.save();
        ctx.rotate(Math.PI / 5);
        ctx.beginPath();
        ctx.moveTo(0, -62);
        ctx.quadraticCurveTo(18, -18, 8, 22);
        ctx.lineTo(-8, 22);
        ctx.quadraticCurveTo(-16, -20, 0, -62);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-22, 22);
        ctx.quadraticCurveTo(0, 30, 22, 22);
        ctx.moveTo(0, 26);
        ctx.lineTo(0, 58);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 62, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        break;
      }
      case "chainsaw": {
        // 锯齿重刃
        ctx.save();
        ctx.rotate(-Math.PI / 7);
        ctx.beginPath();
        ctx.roundRect(-64, -18, 92, 36, 16);
        ctx.fill();
        ctx.stroke();
        // 锯齿
        for (let x = -52; x <= 14; x += 14) {
          ctx.beginPath();
          ctx.moveTo(x, -18);
          ctx.lineTo(x + 5, -28);
          ctx.lineTo(x + 10, -18);
          ctx.moveTo(x, 18);
          ctx.lineTo(x + 5, 28);
          ctx.lineTo(x + 10, 18);
          ctx.stroke();
        }
        // 机身把手
        ctx.fillStyle = darkColor;
        ctx.beginPath();
        ctx.roundRect(16, -26, 44, 52, 8);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        break;
      }
      case "shield": {
        ctx.beginPath();
        ctx.moveTo(0, -64);
        ctx.lineTo(52, -46);
        ctx.quadraticCurveTo(50, 26, 0, 68);
        ctx.quadraticCurveTo(-50, 26, -52, -46);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // 内盾纹
        ctx.strokeStyle = "#fdf4e2";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, -48);
        ctx.lineTo(0, 48);
        ctx.moveTo(-34, -14);
        ctx.lineTo(34, -14);
        ctx.stroke();
        break;
      }
      case "bandage": {
        // 医疗十字 + 绷带卷
        ctx.beginPath();
        ctx.roundRect(-20, -56, 40, 112, 8);
        ctx.roundRect(-56, -20, 112, 40, 8);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "#fff7e6";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-10, -40); ctx.lineTo(10, -40);
        ctx.moveTo(-10, 40); ctx.lineTo(10, 40);
        ctx.stroke();
        break;
      }
      case "heart": {
        ctx.beginPath();
        ctx.moveTo(0, 58);
        ctx.bezierCurveTo(-68, 12, -70, -56, -28, -56);
        ctx.bezierCurveTo(-8, -56, 0, -34, 0, -26);
        ctx.bezierCurveTo(0, -34, 8, -56, 28, -56);
        ctx.bezierCurveTo(70, -56, 68, 12, 0, 58);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }
      case "coin": {
        ctx.beginPath();
        ctx.arc(0, 0, 56, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "#fff4d6";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeRect(-14, -14, 28, 28);
        break;
      }
      case "dice": {
        ctx.save();
        ctx.rotate(-0.18);
        ctx.beginPath();
        ctx.roundRect(-48, -48, 96, 96, 16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff8e8";
        const dots = [[-24, -24], [24, -24], [0, 0], [-24, 24], [24, 24]];
        dots.forEach(([dx, dy]) => {
          ctx.beginPath();
          ctx.arc(dx, dy, 8.5, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
        break;
      }
      case "hourglass": {
        ctx.beginPath();
        ctx.moveTo(-42, -58); ctx.lineTo(42, -58);
        ctx.moveTo(-42, 58); ctx.lineTo(42, 58);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-34, -56);
        ctx.lineTo(34, -56);
        ctx.lineTo(6, 0);
        ctx.lineTo(34, 56);
        ctx.lineTo(-34, 56);
        ctx.lineTo(-6, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      }
      case "ban": {
        ctx.lineWidth = 10;
        ctx.strokeStyle = mainColor;
        ctx.beginPath();
        ctx.arc(0, 0, 52, 0, Math.PI * 2);
        ctx.moveTo(-36, -36);
        ctx.lineTo(36, 36);
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = darkColor;
        ctx.beginPath();
        ctx.arc(0, 0, 60, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case "bomb": {
        ctx.beginPath();
        ctx.arc(-4, 14, 46, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(14, -28);
        ctx.quadraticCurveTo(32, -56, 54, -46);
        ctx.stroke();
        // 火花
        ctx.strokeStyle = "#e08e26";
        ctx.lineWidth = 4;
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(54 + Math.cos(a) * 6, -46 + Math.sin(a) * 6);
          ctx.lineTo(54 + Math.cos(a) * 18, -46 + Math.sin(a) * 18);
          ctx.stroke();
        }
        break;
      }
      case "scale": {
        ctx.beginPath();
        ctx.moveTo(0, -56); ctx.lineTo(0, 54);
        ctx.moveTo(-32, 54); ctx.lineTo(32, 54);
        ctx.moveTo(-54, -34); ctx.lineTo(54, -34);
        ctx.stroke();
        // 两个秤盘
        [-48, 48].forEach((px) => {
          ctx.beginPath();
          ctx.moveTo(px, -34); ctx.lineTo(px - 20, 12);
          ctx.moveTo(px, -34); ctx.lineTo(px + 20, 12);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(px, 12, 22, 0, Math.PI);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        });
        break;
      }
      case "crown": {
        ctx.beginPath();
        ctx.moveTo(-54, 34);
        ctx.lineTo(-62, -26);
        ctx.lineTo(-24, 2);
        ctx.lineTo(0, -48);
        ctx.lineTo(24, 2);
        ctx.lineTo(62, -26);
        ctx.lineTo(54, 34);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillRect(-54, 38, 108, 14);
        ctx.strokeRect(-54, 38, 108, 14);
        break;
      }
      case "scroll": {
        ctx.beginPath();
        ctx.roundRect(-44, -50, 88, 100, 10);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "#fff5e0";
        ctx.lineWidth = 3.5;
        [-22, 0, 22].forEach((yy) => {
          ctx.beginPath();
          ctx.moveTo(-26, yy);
          ctx.lineTo(26, yy);
          ctx.stroke();
        });
        break;
      }
      case "star":
      default: {
        // 四角星芒 + 光环
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = i % 2 === 0 ? 64 : 22;
          const a = (i * Math.PI) / 4 - Math.PI / 2;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fillStyle = "#fff7e3";
        ctx.fill();
        break;
      }
    }
    ctx.restore();
  }

  // ============ 富文本解析 & 自动换行渲染引擎 ============
  function tokenizeRichText(text, autoHighlight) {
    // 返回段落数组，每段是 token 数组：{ text, bold, colorType }
    const paragraphs = String(text || "").split(/\r?\n/);
    return paragraphs.map((para) => {
      const tokens = [];
      // 先拆 **加粗**
      const boldParts = para.split(/(\*\*[^*]+\*\*)/g);
      boldParts.forEach((part) => {
        if (!part) return;
        let isBold = false;
        let raw = part;
        if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
          isBold = true;
          raw = part.slice(2, -2);
        }
        if (!autoHighlight) {
          tokens.push({ text: raw, bold: isBold, kind: "normal" });
          return;
        }
        // 自动高亮：编号 (1) / 骰子区间 1-3 / 书名号引号卡名 / 数值+关键词
        const regex = /(\(\d+\)|[1-6]\s*[-–~]\s*[1-6]|【[^】]+】|“[^”]+”|不计入出牌次数|无视护甲|跳过行动阶段|跳过[^，。；\s]+|[+-]?\d+\s*(?:点)?(?:伤害|生命|护甲|金币|张|次|回合)?)/g;
        let lastIdx = 0;
        let m;
        while ((m = regex.exec(raw)) !== null) {
          if (m.index > lastIdx) {
            tokens.push({ text: raw.slice(lastIdx, m.index), bold: isBold, kind: "normal" });
          }
          const seg = m[0];
          let kind = "accent";
          if (/^\(\d+\)$/.test(seg)) kind = "option";
          else if (/^[1-6]\s*[-–~]\s*[1-6]$/.test(seg)) kind = "dice";
          else if (/伤害|失去|弃置/.test(seg)) kind = "danger";
          else if (/恢复|生命|治疗/.test(seg)) kind = "heal";
          else if (/护甲/.test(seg)) kind = "armor";
          else if (/金币/.test(seg)) kind = "coin";
          else if (/^【|^“/.test(seg)) kind = "cardname";
          tokens.push({ text: seg, bold: true, kind });
          lastIdx = regex.lastIndex;
        }
        if (lastIdx < raw.length) {
          tokens.push({ text: raw.slice(lastIdx), bold: isBold, kind: "normal" });
        }
      });
      return tokens;
    });
  }

  function layoutRichLines(ctx, paragraphs, maxWidth, fontSize, fontStack) {
    const lines = [];
    paragraphs.forEach((tokens, pIdx) => {
      if (!tokens.length) {
        lines.push([]);
        return;
      }
      let currentLine = [];
      let currentW = 0;

      tokens.forEach((tok) => {
        ctx.font = `${tok.bold ? "700" : "500"} ${fontSize}px ${fontStack}`;
        const chars = Array.from(tok.text);
        let buf = "";

        const flushBuf = () => {
          if (!buf) return;
          currentLine.push({ text: buf, bold: tok.bold, kind: tok.kind, width: ctx.measureText(buf).width });
          buf = "";
        };

        chars.forEach((ch) => {
          const cw = ctx.measureText(ch).width;
          if (currentW + cw > maxWidth && (currentLine.length > 0 || buf.length > 0)) {
            flushBuf();
            lines.push(currentLine);
            currentLine = [];
            currentW = 0;
          }
          buf += ch;
          currentW += cw;
        });
        flushBuf();
      });
      if (currentLine.length > 0) lines.push(currentLine);
      if (pIdx < paragraphs.length - 1) {
        lines.push({ spacer: true });
      }
    });
    return lines;
  }

  function drawRichTextBox(ctx, text, box, opts) {
    const {
      baseFontSize,
      minFontSize = 18,
      fontStack,
      autoHighlight,
      textColor,
      palette,
      lineHeightRatio = 1.44,
      align = "left",
      verticalCenter = false,
    } = opts;

    const paragraphs = tokenizeRichText(text, autoHighlight);
    let fontSize = baseFontSize;
    let lines = [];
    let totalH = 0;

    while (fontSize >= minFontSize) {
      lines = layoutRichLines(ctx, paragraphs, box.w, fontSize, fontStack);
      const lineH = fontSize * lineHeightRatio;
      totalH = lines.reduce((acc, ln) => acc + (ln.spacer ? lineH * 0.35 : lineH), 0);
      if (totalH <= box.h) break;
      fontSize -= 1.5;
    }

    const lineH = fontSize * lineHeightRatio;
    let y = verticalCenter ? box.y + Math.max(0, (box.h - totalH) / 2) + fontSize * 0.9 : box.y + fontSize * 0.9;

    const colorMap = {
      normal: textColor,
      accent: palette.accentDark,
      option: palette.accent,
      dice: "#8e4910",
      danger: "#a6241d",
      heal: "#1f7443",
      armor: "#21598a",
      coin: "#996508",
      cardname: palette.accentDark,
    };

    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x - 4, box.y - 4, box.w + 8, box.h + 8);
    ctx.clip();

    lines.forEach((ln) => {
      if (ln.spacer) {
        y += lineH * 0.35;
        return;
      }
      const lineWidth = ln.reduce((s, seg) => s + seg.width, 0);
      let x = align === "center" ? box.x + (box.w - lineWidth) / 2 : box.x;

      ln.forEach((seg) => {
        ctx.font = `${seg.bold ? "700" : "500"} ${fontSize}px ${fontStack}`;
        ctx.fillStyle = colorMap[seg.kind] || textColor;
        ctx.fillText(seg.text, x, y);
        x += seg.width;
      });
      y += lineH;
    });
    ctx.restore();
    return { usedHeight: totalH, finalFontSize: fontSize };
  }

  // ============ 核心卡面渲染引擎 ============
  function renderCardToCanvas(canvas, card, options = {}) {
    const style = getCardStyle(card);
    const includeBleed = !!options.includeBleed;
    const showGuides = !!options.showGuides;
    const isHorizontal = card.category === "event" || (card.category === "back" && card.orientation === "horizontal");

    const baseW = isHorizontal ? 1050 : 750;
    const baseH = isHorizontal ? 750 : 1050;
    const bleed = includeBleed ? 36 : 0; // 3mm @ 300DPI

    canvas.width = baseW + bleed * 2;
    canvas.height = baseH + bleed * 2;

    const ctx = canvas.getContext("2d");
    ctx.save();

    const roleKey = detectRole(card);
    const palette = ROLE_THEMES[roleKey] || ROLE_THEMES.economy;
    const isDark = style.template === "obsidian_gold";
    const isClassic = style.template === "classic_clean";
    const fontStack = FONT_STACKS[style.fontFamily] || FONT_STACKS.serif;

    // 1. 全画布底色（含出血区自然延展）
    if (isDark) {
      const g = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
      g.addColorStop(0, "#241d17");
      g.addColorStop(0.5, "#19130f");
      g.addColorStop(1, "#110d0a");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
      if (card.category === "ability" && !isClassic) {
        g.addColorStop(0, "#fbf5fe");
        g.addColorStop(0.5, "#f5ebf9");
        g.addColorStop(1, "#eadbf2");
      } else {
        g.addColorStop(0, "#fbf4e3");
        g.addColorStop(0.55, "#f4e7cb");
        g.addColorStop(1, "#ead8b3");
      }
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // 羊皮纸噪点纹理
      const pat = ctx.createPattern(getPaperNoiseCanvas(), "repeat");
      if (pat) {
        ctx.fillStyle = pat;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      // 柔和边缘暗角
      const rad = ctx.createRadialGradient(
        canvas.width / 2,
        canvas.height / 2,
        Math.min(baseW, baseH) * 0.25,
        canvas.width / 2,
        canvas.height / 2,
        Math.max(baseW, baseH) * 0.78
      );
      rad.addColorStop(0, "rgba(255,252,244,0)");
      rad.addColorStop(1, "rgba(130,96,42,0.16)");
      ctx.fillStyle = rad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    // 坐标系平移到正式卡牌净尺寸内 (0,0 -> baseW,baseH)
    ctx.translate(bleed, bleed);

    const frameGold = isDark ? "#dfb560" : (card.badges?.foil ? "#c9952a" : "#b89045");
    const frameSub = isDark ? "rgba(223,181,96,0.45)" : (isClassic ? "#c7a35c" : palette.accent);
    const inkMain = isDark ? "#f4ead5" : "#221912";
    const inkSoft = isDark ? "#c7b698" : "#5e4d3a";

    // 外层主金框
    drawOrnateFrame(ctx, 18, 18, baseW - 36, baseH - 36, frameGold, card.badges?.foil ? 4.5 : 3, 18);
    if (card.badges?.foil && !isClassic) {
      drawOrnateFrame(ctx, 27, 27, baseW - 54, baseH - 54, "#f0cf7b", 1.8, 14);
    }

    if (card.category === "back") {
      renderCardBack(ctx, card, baseW, baseH, palette, fontStack, isDark, frameGold);
    } else if (card.category === "event") {
      renderEventCard(ctx, card, baseW, baseH, palette, fontStack, style, isDark, isClassic, frameGold, inkMain, inkSoft);
    } else {
      renderVerticalCard(ctx, card, baseW, baseH, palette, fontStack, style, isDark, isClassic, frameGold, frameSub, inkMain, inkSoft);
    }

    ctx.restore();

    // 印刷安全区 / 裁切十字线（仅预览勾选或导出勾选时绘制）
    if (showGuides) {
      drawPrintGuides(ctx, canvas.width, canvas.height, bleed);
    }
  }

  function renderVerticalCard(ctx, card, W, H, palette, fontStack, style, isDark, isClassic, frameGold, frameSub, inkMain, inkSoft) {
    const pad = 34;
    const innerW = W - pad * 2;

    // 能力牌背景奥术法阵
    if (card.category === "ability" && !isClassic) {
      drawArcaneWatermark(ctx, W / 2, H * 0.52, 260, palette.accent, isDark ? 0.16 : 0.08);
    }

    // 1. 顶部标题栏
    const headerH = 92;
    const headerY = pad;
    if (!isClassic) {
      ctx.save();
      const hg = ctx.createLinearGradient(pad, headerY, pad + innerW, headerY + headerH);
      if (isDark) {
        hg.addColorStop(0, "rgba(214,169,84,0.16)");
        hg.addColorStop(0.5, "rgba(214,169,84,0.06)");
        hg.addColorStop(1, "rgba(214,169,84,0.16)");
      } else {
        hg.addColorStop(0, palette.accentSoft);
        hg.addColorStop(0.5, "#fffcf5");
        hg.addColorStop(1, palette.accentSoft);
      }
      roundedRectPath(ctx, pad, headerY, innerW, headerH, 8);
      ctx.fillStyle = hg;
      ctx.fill();
      // 左侧功能色条
      ctx.fillStyle = palette.accent;
      ctx.fillRect(pad + 6, headerY + 12, 8, headerH - 24);
      ctx.restore();
    }
    drawOrnateFrame(ctx, pad, headerY, innerW, headerH, frameGold, 2.2, 12);

    // 标题文字（自适应防超宽）
    const activeBadges = [];
    if (!isClassic) {
      if (card.badges?.free) activeBadges.push({ text: "⚡", bg: "#2e7d4f", title: "免费" });
      if (card.badges?.reaction) activeBadges.push({ text: "⏱", bg: "#5b4299", title: "响应" });
      if (card.badges?.dice) activeBadges.push({ text: "🎲", bg: "#a66314", title: "掷骰" });
    }
    const badgesW = activeBadges.length * 46;
    const titleMaxW = innerW - 44 - badgesW;
    let titleSize = style.titleSize;
    ctx.save();
    while (titleSize > 26) {
      ctx.font = `900 ${titleSize}px ${fontStack}`;
      if (ctx.measureText(card.name || "未命名").width <= titleMaxW) break;
      titleSize -= 2;
    }
    ctx.fillStyle = isDark ? "#f5d792" : inkMain;
    ctx.textAlign = activeBadges.length ? "left" : "center";
    ctx.textBaseline = "middle";
    const titleX = activeBadges.length ? pad + 28 : W / 2;
    ctx.fillText(card.name || "未命名", titleX, headerY + headerH / 2 + 2);
    ctx.restore();

    // 右上角特性微徽章
    if (activeBadges.length) {
      let bx = pad + innerW - 18;
      activeBadges.reverse().forEach((b) => {
        bx -= 38;
        ctx.save();
        ctx.fillStyle = b.bg;
        ctx.beginPath();
        ctx.arc(bx + 16, headerY + headerH / 2, 18, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#f4dfad";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.font = "700 20px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(b.text, bx + 16, headerY + headerH / 2 + 1);
        ctx.restore();
        bx -= 8;
      });
    }

    // 2. 中央插画区
    const artY = headerY + headerH + 16;
    const artH = Math.round(H * style.artRatio);
    const artBox = { x: pad, y: artY, w: innerW, h: artH };
    card._lastArtBox = artBox; // 供鼠标拖拽检测

    ctx.save();
    roundedRectPath(ctx, artBox.x, artBox.y, artBox.w, artBox.h, 8);
    ctx.fillStyle = isDark ? "#140f0b" : "#fcf8ee";
    ctx.fill();
    ctx.clip();

    const uploadedImg = state.artImages.get(card.id);
    if (uploadedImg && uploadedImg.complete && uploadedImg.naturalWidth > 0) {
      drawUploadedArt(ctx, uploadedImg, artBox, card.art || {}, isDark);
    } else {
      // 插画框内淡雅网格/径向光晕
      if (!isClassic) {
        const ag = ctx.createRadialGradient(
          artBox.x + artBox.w / 2,
          artBox.y + artBox.h / 2,
          20,
          artBox.x + artBox.w / 2,
          artBox.y + artBox.h / 2,
          artBox.w * 0.65
        );
        ag.addColorStop(0, isDark ? "rgba(214,169,84,0.12)" : palette.accentSoft);
        ag.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = ag;
        ctx.fillRect(artBox.x, artBox.y, artBox.w, artBox.h);
      }
      const embId = detectEmblem(card);
      drawVectorEmblem(
        ctx,
        embId,
        artBox.x + artBox.w / 2,
        artBox.y + artBox.h / 2,
        Math.min(artBox.w, artBox.h) * 0.56,
        isDark ? "#d9ae58" : palette.accent,
        isDark ? "#6b4c14" : palette.accentDark
      );
    }
    ctx.restore();
    drawOrnateFrame(ctx, artBox.x, artBox.y, artBox.w, artBox.h, isClassic ? frameGold : frameSub, 2.2, 10);

    // 3. 下半部效果区 + 底栏
    const bodyY = artY + artH + 16;
    const bodyH = H - bodyY - pad;
    const footerH = 98;

    ctx.save();
    roundedRectPath(ctx, pad, bodyY, innerW, bodyH, 8);
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.03)" : "rgba(255,252,244,0.68)";
    ctx.fill();
    ctx.restore();
    drawOrnateFrame(ctx, pad, bodyY, innerW, bodyH, frameGold, 2.2, 12);

    const hasFlavor = Boolean(card.flavor && card.flavor.trim());
    const flavorH = hasFlavor ? 68 : 0;
    const textBox = {
      x: pad + 32,
      y: bodyY + 24,
      w: innerW - 64,
      h: bodyH - footerH - flavorH - 30,
    };

    drawRichTextBox(ctx, card.effect || "", textBox, {
      baseFontSize: style.bodySize,
      minFontSize: 20,
      fontStack,
      autoHighlight: style.autoHighlight && !isClassic,
      textColor: inkMain,
      palette,
      lineHeightRatio: 1.46,
      verticalCenter: true,
    });

    // 风味台词
    if (hasFlavor) {
      const fY = bodyY + bodyH - footerH - flavorH + 4;
      drawDiamondDivider(ctx, pad + 56, pad + innerW - 56, fY, isDark ? "rgba(214,169,84,0.35)" : "rgba(160,124,62,0.45)");
      drawRichTextBox(ctx, `“${card.flavor.trim()}”`, {
        x: pad + 36,
        y: fY + 10,
        w: innerW - 72,
        h: flavorH - 12,
      }, {
        baseFontSize: 21,
        minFontSize: 16,
        fontStack: FONT_STACKS.kai,
        autoHighlight: false,
        textColor: inkSoft,
        palette,
        lineHeightRatio: 1.32,
        align: "center",
        verticalCenter: true,
      });
    }

    // 4. 底部左角标 & 右价格圆章
    const footMidY = bodyY + bodyH - 52;

    // 左下角类型牌
    const tagText = isClassic
      ? (card.category === "ability" ? "能力" : card.category === "basic" ? "基础" : "道具")
      : palette.badgeText;
    ctx.save();
    ctx.font = `800 26px ${fontStack}`;
    const tagW = Math.max(122, ctx.measureText(tagText).width + 44);
    const tagH = 54;
    const tagX = pad + 22;
    const tagY = footMidY - tagH / 2;
    roundedRectPath(ctx, tagX, tagY, tagW, tagH, 8);
    if (isClassic) {
      ctx.fillStyle = isDark ? "#231b13" : "#f7ebd0";
      ctx.fill();
      ctx.strokeStyle = frameGold;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = inkMain;
    } else {
      ctx.fillStyle = palette.accent;
      ctx.fill();
      ctx.strokeStyle = "#f2d694";
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.fillStyle = "#fffaf0";
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(tagText, tagX + tagW / 2, footMidY + 1);
    ctx.restore();

    // 右下角价格圆章
    const costStr = String(card.cost ?? "").trim();
    if (costStr !== "") {
      const cx = pad + innerW - 56;
      const cy = footMidY;
      const r = 38;
      ctx.save();
      const cg = ctx.createRadialGradient(cx - 10, cy - 12, 4, cx, cy, r);
      if (isClassic) {
        cg.addColorStop(0, "#fffdf6");
        cg.addColorStop(1, "#ecdcb8");
      } else {
        cg.addColorStop(0, "#fff2be");
        cg.addColorStop(0.55, "#e6b84c");
        cg.addColorStop(1, "#a67115");
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.strokeStyle = isClassic ? frameGold : "#7a4e08";
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, r - 6, 0, Math.PI * 2);
      ctx.strokeStyle = isClassic ? "rgba(184,144,69,0.5)" : "rgba(255,248,220,0.7)";
      ctx.lineWidth = 1.6;
      ctx.stroke();

      let cSize = costStr.length >= 4 ? 22 : costStr.length === 3 ? 26 : 36;
      ctx.font = `900 ${cSize}px Georgia, "Songti SC", serif`;
      ctx.fillStyle = isClassic ? inkMain : "#382103";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(costStr, cx, cy + 2);
      ctx.restore();
    }
  }

  function renderEventCard(ctx, card, W, H, palette, fontStack, style, isDark, isClassic, frameGold, inkMain, inkSoft) {
    const pad = 34;
    const innerW = W - pad * 2;

    // 顶部栏：左上角标题卷轴 + 右上角「事件」标签
    const topH = 88;
    const titleW = Math.min(440, Math.max(250, (card.name || "").length * 46 + 90));
    ctx.save();
    roundedRectPath(ctx, pad, pad, titleW, topH, 8);
    ctx.fillStyle = isDark ? "rgba(214,169,84,0.14)" : (isClassic ? "#fbf3df" : palette.accentSoft);
    ctx.fill();
    ctx.restore();
    drawOrnateFrame(ctx, pad, pad, titleW, topH, frameGold, 2.5, 12);

    ctx.save();
    let tSize = Math.min(style.titleSize, 46);
    while (tSize > 26) {
      ctx.font = `900 ${tSize}px ${fontStack}`;
      if (ctx.measureText(card.name || "事件").width <= titleW - 44) break;
      tSize -= 2;
    }
    ctx.fillStyle = isDark ? "#f5d792" : inkMain;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(card.name || "事件", pad + titleW / 2, pad + topH / 2 + 2);

    // 右上角事件徽章
    const tagW = 160;
    const tagH = 48;
    const tagX = pad + innerW - tagW;
    const tagY = pad + (topH - tagH) / 2;
    roundedRectPath(ctx, tagX, tagY, tagW, tagH, 24);
    ctx.fillStyle = isClassic ? "rgba(184,144,69,0.18)" : palette.accent;
    ctx.fill();
    ctx.strokeStyle = frameGold;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = isClassic ? inkSoft : "#fff9ee";
    ctx.font = `800 22px ${fontStack}`;
    ctx.fillText("📜 命运事件", tagX + tagW / 2, tagY + tagH / 2 + 1);
    ctx.restore();

    // 上半部：风味剧情框（若有上传图片则左图右文！）
    const flavorY = pad + topH + 18;
    const flavorH = 250;
    const uploadedImg = state.artImages.get(card.id);
    const hasArt = uploadedImg && uploadedImg.complete && uploadedImg.naturalWidth > 0;

    ctx.save();
    roundedRectPath(ctx, pad, flavorY, innerW, flavorH, 8);
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.03)" : "rgba(255,252,243,0.7)";
    ctx.fill();
    ctx.restore();
    drawOrnateFrame(ctx, pad, flavorY, innerW, flavorH, frameGold, 2.2, 12);

    let flavorTextX = pad + 44;
    let flavorTextW = innerW - 88;
    if (hasArt) {
      const artBox = { x: pad + 18, y: flavorY + 18, w: 300, h: flavorH - 36 };
      card._lastArtBox = artBox;
      ctx.save();
      roundedRectPath(ctx, artBox.x, artBox.y, artBox.w, artBox.h, 6);
      ctx.clip();
      drawUploadedArt(ctx, uploadedImg, artBox, card.art || {}, isDark);
      ctx.restore();
      drawOrnateFrame(ctx, artBox.x, artBox.y, artBox.w, artBox.h, frameGold, 1.8, 8);
      flavorTextX = artBox.x + artBox.w + 30;
      flavorTextW = pad + innerW - flavorTextX - 32;
    } else {
      card._lastArtBox = { x: pad, y: flavorY, w: innerW, h: flavorH };
      // 大号装饰引号
      ctx.save();
      ctx.font = '900 72px Georgia, serif';
      ctx.fillStyle = isDark ? "rgba(214,169,84,0.22)" : "rgba(184,144,69,0.28)";
      ctx.fillText("“", pad + 16, flavorY + 68);
      ctx.restore();
    }

    drawRichTextBox(ctx, card.flavor || "（在此填写事件剧情描述...）", {
      x: flavorTextX,
      y: flavorY + 22,
      w: flavorTextW,
      h: flavorH - 44,
    }, {
      baseFontSize: Math.max(24, style.bodySize - 2),
      minFontSize: 18,
      fontStack: FONT_STACKS.kai,
      autoHighlight: false,
      textColor: inkSoft,
      palette,
      lineHeightRatio: 1.5,
      verticalCenter: true,
    });

    // 下半部：选项与效果区
    const effY = flavorY + flavorH + 18;
    const effH = H - effY - pad;
    ctx.save();
    roundedRectPath(ctx, pad, effY, innerW, effH, 8);
    ctx.fillStyle = isDark ? "rgba(255,255,255,0.04)" : "rgba(255,253,246,0.85)";
    ctx.fill();
    ctx.restore();
    drawOrnateFrame(ctx, pad, effY, innerW, effH, frameGold, 2.2, 12);

    drawRichTextBox(ctx, card.effect || "", {
      x: pad + 34,
      y: effY + 20,
      w: innerW - 68,
      h: effH - 40,
    }, {
      baseFontSize: Math.min(28, style.bodySize),
      minFontSize: 17,
      fontStack,
      autoHighlight: style.autoHighlight && !isClassic,
      textColor: inkMain,
      palette,
      lineHeightRatio: 1.44,
      verticalCenter: true,
    });
  }

  function renderCardBack(ctx, card, W, H, palette, fontStack, isDark, frameGold) {
    const cx = W / 2;
    const cy = H / 2;

    // 多层对称几何花纹
    drawOrnateFrame(ctx, 42, 42, W - 84, H - 84, palette.accent, 2.2, 22);
    drawArcaneWatermark(ctx, cx, cy, Math.min(W, H) * 0.36, isDark ? "#dfb560" : palette.accent, isDark ? 0.28 : 0.16);

    // 若传了自定义背景图
    const uploadedImg = state.artImages.get(card.id);
    if (uploadedImg && uploadedImg.complete && uploadedImg.naturalWidth > 0) {
      const box = { x: 46, y: 46, w: W - 92, h: H - 92 };
      card._lastArtBox = box;
      ctx.save();
      roundedRectPath(ctx, box.x, box.y, box.w, box.h, 12);
      ctx.clip();
      ctx.globalAlpha = 0.35;
      drawUploadedArt(ctx, uploadedImg, box, card.art || {}, isDark);
      ctx.restore();
    } else {
      card._lastArtBox = { x: 46, y: 46, w: W - 92, h: H - 92 };
    }

    // 中央纹章
    const embId = detectEmblem(card);
    drawVectorEmblem(
      ctx,
      embId,
      cx,
      cy - 92,
      140,
      isDark ? "#dfb560" : palette.accent,
      isDark ? "#725016" : palette.accentDark
    );

    // 标题横带
    drawDiamondDivider(ctx, cx - 200, cx + 200, cy + 28, frameGold);
    ctx.save();
    ctx.font = `900 84px ${fontStack}`;
    ctx.fillStyle = isDark ? "#f4d489" : palette.accentDark;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(card.name || "商店", cx, cy + 106);

    drawDiamondDivider(ctx, cx - 200, cx + 200, cy + 178, frameGold);

    if (card.backSub) {
      ctx.font = '700 20px Georgia, serif';
      ctx.fillStyle = isDark ? "#b9a176" : "#80663d";
      ctx.fillText(card.backSub, cx, cy + 216);
    }
    ctx.restore();
  }

  function drawUploadedArt(ctx, img, box, artCfg, isDark) {
    const scale = artCfg.scale ?? 1;
    const ox = artCfg.x ?? 0;
    const oy = artCfg.y ?? 0;
    const filter = artCfg.filter || "none";

    // Cover 模式基础尺寸
    const ratio = Math.max(box.w / img.naturalWidth, box.h / img.naturalHeight);
    const drawW = img.naturalWidth * ratio * scale;
    const drawH = img.naturalHeight * ratio * scale;
    const dx = box.x + (box.w - drawW) / 2 + ox;
    const dy = box.y + (box.h - drawH) / 2 + oy;

    ctx.save();
    if (filter === "etching") {
      ctx.filter = "sepia(88%) contrast(125%) brightness(96%)";
    } else if (filter === "mono") {
      ctx.filter = "grayscale(100%) contrast(145%) brightness(102%)";
    } else if (filter === "parchment") {
      ctx.filter = "sepia(32%) saturate(85%) contrast(106%)";
      if (!isDark) ctx.globalCompositeOperation = "multiply";
    }
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
  }

  function drawPrintGuides(ctx, cw, ch, bleed) {
    ctx.save();
    const trim = bleed || 0;
    const safe = trim + 24;
    // 裁切线（如果开出血）
    if (bleed > 0) {
      ctx.strokeStyle = "rgba(220, 45, 45, 0.85)";
      ctx.lineWidth = 1.5;
      const len = 24;
      const corners = [
        [trim, trim],
        [cw - trim, trim],
        [trim, ch - trim],
        [cw - trim, ch - trim],
      ];
      corners.forEach(([x, y]) => {
        ctx.beginPath();
        ctx.moveTo(x < cw / 2 ? 0 : cw - len, y);
        ctx.lineTo(x < cw / 2 ? len : cw, y);
        ctx.moveTo(x, y < ch / 2 ? 0 : ch - len);
        ctx.lineTo(x, y < ch / 2 ? len : ch);
        ctx.stroke();
      });
    }
    // 印刷安全区虚线框
    ctx.strokeStyle = "rgba(56, 162, 235, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(safe, safe, cw - safe * 2, ch - safe * 2);
    ctx.restore();
  }

  // ============ UI 渲染与联动 ============
  function renderCardList() {
    const list = $("cardList");
    const q = state.search.trim().toLowerCase();

    const filtered = state.cards.filter((c) => {
      if (state.filterCat !== "all" && c.category !== state.filterCat) return false;
      if (q) {
        const hay = `${c.name} ${c.effect} ${c.flavor} ${c.file}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    $("lblCardCount").textContent = `${filtered.length} / ${state.cards.length} 张`;
    list.innerHTML = "";

    filtered.forEach((c) => {
      const roleKey = detectRole(c);
      const role = ROLE_THEMES[roleKey] || ROLE_THEMES.economy;
      const item = document.createElement("div");
      item.className = `ed-card-item ${c.id === state.activeId ? "active" : ""}`;
      item.style.setProperty("--role-color", role.accent);

      const subParts = [role.label];
      if (c.category !== "event" && c.category !== "back") subParts.push(`×${c.count}`);
      if (state.artImages.has(c.id)) subParts.push("🖼已配图");

      item.innerHTML = `
        <div class="ed-card-item-main">
          <div class="ed-card-item-name">${escapeHtml(c.name || "未命名")}</div>
          <div class="ed-card-item-sub">${escapeHtml(subParts.join(" · "))}</div>
        </div>
        <div class="ed-card-item-meta">
          ${state.dirtyIds.has(c.id) ? '<span class="ed-dirty-dot" title="有未保存修改"></span>' : ""}
          ${c.category !== "event" && c.category !== "back" && c.cost !== "" ? `<span class="ed-mini-cost">${escapeHtml(c.cost)}</span>` : ""}
        </div>
      `;
      item.addEventListener("click", () => selectCard(c.id));
      list.appendChild(item);
    });
  }

  function renderEmblemGrid(activeEmblem) {
    const grid = $("emblemGrid");
    grid.innerHTML = "";
    EMBLEMS.forEach((emb) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `ed-emblem-btn ${activeEmblem === emb.id ? "active" : ""}`;
      btn.innerHTML = `<strong>${emb.icon}</strong><span>${emb.label}</span>`;
      btn.addEventListener("click", () => {
        const card = getActiveCard();
        if (!card) return;
        card.emblem = emb.id;
        markDirty(card);
        renderEmblemGrid(card.emblem);
        redrawActive();
      });
      grid.appendChild(btn);
    });
  }

  function syncInspectorFromCard(card) {
    if (!card) return;
    const isEvent = card.category === "event";
    const isBack = card.category === "back";

    $("fName").value = card.name || "";
    $("fCategory").value = card.category || "item";
    $("fRoleTheme").value = card.roleTheme || "auto";
    $("fCost").value = card.cost ?? "";
    $("fCount").value = card.count ?? 1;
    $("fEffect").value = card.effect || "";
    $("fFlavor").value = card.flavor || "";
    $("fFile").value = card.file || "";
    $("fBackSub").value = card.backSub || "";

    $("bFree").checked = !!card.badges?.free;
    $("bReaction").checked = !!card.badges?.reaction;
    $("bDice").checked = !!card.badges?.dice;
    $("bFoil").checked = !!card.badges?.foil;

    $("wrapCostCount").style.display = (isEvent || isBack) ? "none" : "grid";
    $("wrapBadges").style.display = (isEvent || isBack) ? "none" : "block";
    $("wrapEffect").style.display = isBack ? "none" : "block";
    $("wrapFlavor").style.display = isBack ? "none" : "block";
    $("wrapBackSubtitle").style.display = isBack ? "block" : "none";
    $("lblFlavor").textContent = isEvent ? "事件剧情描述（上方引言框）" : "风味吐槽台词（底部斜体，可选）";

    // 视觉 tab
    const art = card.art || { scale: 1, x: 0, y: 0, filter: "parchment" };
    $("fArtFilter").value = art.filter || "parchment";
    $("sArtScale").value = art.scale ?? 1;
    $("vArtScale").textContent = `${Math.round((art.scale ?? 1) * 100)}%`;
    $("sArtX").value = art.x ?? 0;
    $("vArtX").textContent = String(art.x ?? 0);
    $("sArtY").value = art.y ?? 0;
    $("vArtY").textContent = String(art.y ?? 0);

    const st = getCardStyle(card);
    $("selTemplateStyle").value = st.template;
    $("fFontFamily").value = st.fontFamily;
    $("sTitleSize").value = st.titleSize;
    $("vTitleSize").textContent = String(st.titleSize);
    $("sBodySize").value = st.bodySize;
    $("vBodySize").textContent = String(st.bodySize);
    $("sArtRatio").value = st.artRatio;
    $("vArtRatio").textContent = `${Math.round(st.artRatio * 100)}%`;
    $("chkAutoHighlight").checked = !!st.autoHighlight;

    renderEmblemGrid(card.emblem || "auto");
    updateCompareImage(card);
  }

  function updateCompareImage(card) {
    const frame = $("compareFrame");
    const img = $("compareRawImg");
    const empty = $("compareEmpty");
    if (!state.compareRaw || !card) {
      frame.style.display = "none";
      return;
    }
    frame.style.display = "flex";
    const src = resolveRawImageUrl(card);
    if (!src) {
      img.style.display = "none";
      empty.style.display = "block";
      return;
    }
    img.style.display = "block";
    empty.style.display = "none";
    img.onerror = () => {
      img.style.display = "none";
      empty.style.display = "block";
    };
    img.src = src;
  }

  function resolveRawImageUrl(card) {
    if (card.image) {
      if (state.onlineMode) {
        return card.image.startsWith("/") ? card.image : `/${card.image}`;
      }
      return card.image.replace(/^\/?static\//, "");
    }
    if (!card.file) return "";
    const folder = card.category === "ability" ? "abilities" : card.category === "event" ? "events" : "items";
    return state.onlineMode ? `/static/cards/${folder}/${card.file}` : `cards/${folder}/${card.file}`;
  }

  function applyCanvasZoom() {
    const canvas = $("cardCanvas");
    const vp = $("canvasViewport");
    if (!canvas.width || !canvas.height) return;

    let displayScale = 0.5;
    if (state.zoom === "fit") {
      const availW = Math.max(240, vp.clientWidth - (state.compareRaw ? 380 : 80));
      const availH = Math.max(280, vp.clientHeight - 74);
      displayScale = Math.min(availW / canvas.width, availH / canvas.height, 0.72);
      $("lblZoom").textContent = "适应";
    } else {
      displayScale = state.zoom;
      $("lblZoom").textContent = `${Math.round(displayScale * 100)}%`;
    }
    canvas.style.width = `${Math.round(canvas.width * displayScale)}px`;
    canvas.style.height = `${Math.round(canvas.height * displayScale)}px`;
  }

  function redrawActive() {
    const card = getActiveCard();
    if (!card) return;
    const canvas = $("cardCanvas");
    renderCardToCanvas(canvas, card, {
      includeBleed: state.showGuides,
      showGuides: state.showGuides,
    });
    applyCanvasZoom();

    const isHoriz = card.category === "event" || (card.category === "back" && card.orientation === "horizontal");
    const mm = isHoriz ? "88 × 63 mm" : "63 × 88 mm";
    $("lblCanvasSpec").textContent = `尺寸：${canvas.width} × ${canvas.height} px（${mm} · 300 DPI${state.showGuides ? " · 含 3mm 出血" : ""}）`;
    $("lblActiveFile").textContent = `文件：${card.file || "未命名.png"}`;
  }

  function selectCard(id) {
    state.activeId = id;
    const card = getActiveCard();
    renderCardList();
    syncInspectorFromCard(card);
    redrawActive();
  }

  // ============ 上传插画 ============
  function loadArtFile(file) {
    const card = getActiveCard();
    if (!card || !file || !file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        state.artImages.set(card.id, img);
        card.art = { scale: 1, x: 0, y: 0, filter: $("fArtFilter").value || "parchment" };
        markDirty(card);
        syncInspectorFromCard(card);
        redrawActive();
        showToast(`已载入插画：${file.name}`);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  // ============ 导出与本地项目写回 ============
  function renderExportDataUrl(card, includeBleed) {
    const off = document.createElement("canvas");
    renderCardToCanvas(off, card, {
      includeBleed,
      showGuides: includeBleed,
    });
    return off.toDataURL("image/png");
  }

  function downloadDataUrl(dataUrl, filename) {
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = filename.endsWith(".png") ? filename : `${filename}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function saveSinglePngToServer(card) {
    if (!state.onlineMode) {
      showToast("当前为离线模式，已改为直接下载高清 PNG");
      downloadDataUrl(renderExportDataUrl(card, $("chkExportBleed").checked), card.file || `${card.name}.png`);
      return false;
    }
    const dataUrl = renderExportDataUrl(card, $("chkExportBleed").checked);
    const res = await fetch("/api/editor/save_card_image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category: card.saveFolder || card.category,
        filename: card.file || `${card.name}.png`,
        data_url: dataUrl,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showToast(`保存失败：${data.error || "未知错误"}`);
      return false;
    }
    card.image = data.path;
    return true;
  }

  function buildCleanCatalogPayload() {
    const items = [];
    const abilities = [];
    const events = [];

    state.cards.forEach((c) => {
      if (c.category === "back") return;
      const base = {
        id: c.id,
        file: c.file,
        name: c.name,
        effect: c.effect,
      };
      if (c.flavor && c.flavor.trim()) base.flavor = c.flavor.trim();
      if (c.category === "event") {
        events.push(base);
      } else if (c.category === "ability") {
        abilities.push({
          ...base,
          type: "ability",
          cost: isNaN(Number(c.cost)) ? c.cost : Number(c.cost),
          count: Number(c.count) || 1,
        });
      } else {
        // basic 与 item 均保存在 items.json（保留 isBasic 标记方便后续 V2 引擎读取）
        const itemObj = {
          ...base,
          type: "item",
          cost: isNaN(Number(c.cost)) ? c.cost : Number(c.cost),
          count: Number(c.count) || 1,
        };
        if (c.category === "basic") itemObj.tier = "basic";
        items.push(itemObj);
      }
    });
    return { items, abilities, events };
  }

  async function saveCatalogToServer() {
    const payload = buildCleanCatalogPayload();
    if (!state.onlineMode) {
      downloadJsonBackup(payload);
      showToast("离线模式：已导出 JSON 备份文件");
      return false;
    }
    const res = await fetch("/api/editor/save_catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      showToast(`保存数据失败：${data.error || "未知错误"}`);
      return false;
    }
    state.dirtyIds.clear();
    state.cards.forEach((c) => state.originals.set(c.id, deepClone(c)));
    renderCardList();
    showToast(`✅ 已写回项目 JSON（道具 ${data.counts.items} / 能力 ${data.counts.abilities} / 事件 ${data.counts.events}）`);
    return true;
  }

  function downloadJsonBackup(payload) {
    const blob = new Blob([JSON.stringify(payload || buildCleanCatalogPayload(), null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "buzhidao_cards_backup.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function batchRenderCategoryToServer() {
    if (!state.onlineMode) {
      showToast("批量覆盖项目文件需要通过 python server.py 启动本地服务");
      return;
    }
    const targetCards = state.cards.filter((c) => {
      if (state.filterCat === "all") return c.category !== "back";
      return c.category === state.filterCat;
    });
    if (!targetCards.length) return;
    if (!confirm(`确定按当前样式批量渲染 ${targetCards.length} 张卡面并覆盖保存到项目 static/cards/ 吗？`)) return;

    const wrap = $("batchProgressWrap");
    const fill = $("batchProgressFill");
    const text = $("batchProgressText");
    wrap.style.display = "block";

    let okCount = 0;
    for (let i = 0; i < targetCards.length; i++) {
      const c = targetCards[i];
      text.textContent = `正在渲染 (${i + 1}/${targetCards.length})：${c.name}`;
      fill.style.width = `${Math.round(((i + 1) / targetCards.length) * 100)}%`;
      const ok = await saveSinglePngToServer(c);
      if (ok) okCount++;
      await new Promise((r) => setTimeout(r, 15));
    }
    text.textContent = `完成！成功写入 ${okCount} / ${targetCards.length} 张高清卡面 PNG`;
    showToast(`⚡ 批量导出完成（${okCount} 张）`);
  }

  // ============ A4 打印拼版器 ============
  function buildPrintSheets() {
    const scope = $("selPrintScope").value;
    const useCount = $("chkPrintUseCount").checked;
    const cropMarks = $("chkPrintCropMarks").checked;
    const container = $("printSheetsContainer");
    const mount = $("printMount");

    let list = [];
    if (scope === "current") {
      const cur = getActiveCard();
      if (cur) list = [cur];
    } else if (scope === "category") {
      list = state.cards.filter((c) => (state.filterCat === "all" ? c.category !== "back" : c.category === state.filterCat));
    } else if (scope === "all_vertical") {
      list = state.cards.filter((c) => ["basic", "item", "ability"].includes(c.category));
    } else if (scope === "all_events") {
      list = state.cards.filter((c) => c.category === "event");
    }

    if (!list.length) {
      container.innerHTML = '<div class="ed-print-placeholder">当前范围内没有卡牌可拼版</div>';
      return;
    }

    const isLandscapeCards = list[0].category === "event" || (list[0].category === "back" && list[0].orientation === "horizontal");
    const perPage = isLandscapeCards ? 8 : 9;

    // 预渲染每张唯一卡牌的 DataURL
    const imgCache = new Map();
    const expanded = [];
    list.forEach((c) => {
      if (!imgCache.has(c.id)) {
        imgCache.set(c.id, renderExportDataUrl(c, false));
      }
      const repeat = useCount ? Math.max(1, Number(c.count) || 1) : 1;
      for (let i = 0; i < repeat; i++) expanded.push(c.id);
    });

    container.innerHTML = "";
    mount.innerHTML = "";

    const totalPages = Math.ceil(expanded.length / perPage);
    for (let p = 0; p < totalPages; p++) {
      const slice = expanded.slice(p * perPage, (p + 1) * perPage);
      const sheetHtml = `
        <div class="a4-sheet-preview ${isLandscapeCards ? "landscape-cards" : ""}">
          ${slice.map((id) => `<div class="a4-card-slot ${cropMarks ? "crop-marks" : ""}"><img src="${imgCache.get(id)}" alt="" /></div>`).join("")}
        </div>
      `;
      const prevWrap = document.createElement("div");
      prevWrap.innerHTML = sheetHtml;
      const sheetEl = prevWrap.firstElementChild;
      // 预览按 0.56 缩放适应弹窗
      sheetEl.style.zoom = "0.56";
      container.appendChild(sheetEl);

      const printWrap = document.createElement("div");
      printWrap.innerHTML = sheetHtml;
      mount.appendChild(printWrap.firstElementChild);
    }

    showToast(`已生成 ${totalPages} 页 A4 拼版（共 ${expanded.length} 张牌）`);
  }

  // ============ 绑定事件 ============
  function bindEvents() {
    // 分类筛选 & 搜索
    $("catTabs").querySelectorAll(".ed-cat-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("catTabs").querySelectorAll(".ed-cat-tab").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.filterCat = btn.dataset.cat;
        renderCardList();
      });
    });
    $("inputSearch").addEventListener("input", (e) => {
      state.search = e.target.value;
      renderCardList();
    });

    // 右侧 Inspector Tab
    document.querySelectorAll(".ed-ins-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".ed-ins-tab").forEach((b) => b.classList.remove("active"));
        document.querySelectorAll(".ed-tab-pane").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        $(`pane-${btn.dataset.tab}`).classList.add("active");
      });
    });

    // 内容表单双向同步
    const bindField = (elId, updater) => {
      $(elId).addEventListener("input", () => {
        const card = getActiveCard();
        if (!card) return;
        updater(card, $(elId));
        markDirty(card);
        redrawActive();
      });
    };

    bindField("fName", (c, el) => { c.name = el.value; });
    bindField("fCost", (c, el) => { c.cost = el.value; });
    bindField("fCount", (c, el) => { c.count = Math.max(1, parseInt(el.value, 10) || 1); });
    bindField("fEffect", (c, el) => { c.effect = el.value; });
    bindField("fFlavor", (c, el) => { c.flavor = el.value; });
    bindField("fFile", (c, el) => { c.file = el.value; });
    bindField("fBackSub", (c, el) => { c.backSub = el.value; });

    $("fCategory").addEventListener("change", (e) => {
      const card = getActiveCard();
      if (!card) return;
      card.category = e.target.value;
      markDirty(card);
      syncInspectorFromCard(card);
      redrawActive();
    });
    $("fRoleTheme").addEventListener("change", (e) => {
      const card = getActiveCard();
      if (!card) return;
      card.roleTheme = e.target.value;
      markDirty(card);
      redrawActive();
    });

    [["bFree", "free"], ["bReaction", "reaction"], ["bDice", "dice"], ["bFoil", "foil"]].forEach(([id, key]) => {
      $(id).addEventListener("change", (e) => {
        const card = getActiveCard();
        if (!card) return;
        card.badges = card.badges || {};
        card.badges[key] = e.target.checked;
        markDirty(card);
        redrawActive();
      });
    });

    // 样式控制
    const applyStyleChange = (key, val) => {
      const card = getActiveCard();
      state.globalStyle[key] = val;
      if (card) {
        card.style = card.style || {};
        card.style[key] = val;
      }
      redrawActive();
    };
    $("selTemplateStyle").addEventListener("change", (e) => applyStyleChange("template", e.target.value));
    $("fFontFamily").addEventListener("change", (e) => applyStyleChange("fontFamily", e.target.value));
    $("sTitleSize").addEventListener("input", (e) => {
      $("vTitleSize").textContent = e.target.value;
      applyStyleChange("titleSize", Number(e.target.value));
    });
    $("sBodySize").addEventListener("input", (e) => {
      $("vBodySize").textContent = e.target.value;
      applyStyleChange("bodySize", Number(e.target.value));
    });
    $("sArtRatio").addEventListener("input", (e) => {
      $("vArtRatio").textContent = `${Math.round(Number(e.target.value) * 100)}%`;
      applyStyleChange("artRatio", Number(e.target.value));
    });
    $("chkAutoHighlight").addEventListener("change", (e) => applyStyleChange("autoHighlight", e.target.checked));
    $("chkApplyStyleAll").addEventListener("change", (e) => {
      state.applyStyleAll = e.target.checked;
      redrawActive();
    });

    // 插画控制
    $("fArtFilter").addEventListener("change", (e) => {
      const card = getActiveCard();
      if (!card) return;
      card.art.filter = e.target.value;
      redrawActive();
    });
    $("sArtScale").addEventListener("input", (e) => {
      const card = getActiveCard();
      if (!card) return;
      card.art.scale = Number(e.target.value);
      $("vArtScale").textContent = `${Math.round(card.art.scale * 100)}%`;
      redrawActive();
    });
    $("sArtX").addEventListener("input", (e) => {
      const card = getActiveCard();
      if (!card) return;
      card.art.x = Number(e.target.value);
      $("vArtX").textContent = String(card.art.x);
      redrawActive();
    });
    $("sArtY").addEventListener("input", (e) => {
      const card = getActiveCard();
      if (!card) return;
      card.art.y = Number(e.target.value);
      $("vArtY").textContent = String(card.art.y);
      redrawActive();
    });

    // 上传区 & 拖拽图片到画布
    const dropZone = $("artDropZone");
    dropZone.addEventListener("click", () => $("inputArtFile").click());
    $("inputArtFile").addEventListener("change", (e) => {
      if (e.target.files[0]) loadArtFile(e.target.files[0]);
      e.target.value = "";
    });
    [dropZone, $("canvasFrame")].forEach((zone) => {
      zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("drag-over"); });
      zone.addEventListener("dragleave", () => zone.classList.remove("drag-over"));
      zone.addEventListener("drop", (e) => {
        e.preventDefault();
        zone.classList.remove("drag-over");
        if (e.dataTransfer.files[0]) loadArtFile(e.dataTransfer.files[0]);
      });
    });

    $("btnClearArt").addEventListener("click", () => {
      const card = getActiveCard();
      if (!card) return;
      state.artImages.delete(card.id);
      renderCardList();
      redrawActive();
      showToast("已清空自定义插画");
    });
    $("btnResetArtPos").addEventListener("click", () => {
      const card = getActiveCard();
      if (!card) return;
      card.art.scale = 1;
      card.art.x = 0;
      card.art.y = 0;
      syncInspectorFromCard(card);
      redrawActive();
    });

    // 画布鼠标拖拽平移插画 + 滚轮缩放插画
    const canvas = $("cardCanvas");
    canvas.addEventListener("mousedown", (e) => {
      const card = getActiveCard();
      if (!card || !state.artImages.has(card.id)) return;
      state.dragState = {
        startX: e.clientX,
        startY: e.clientY,
        origX: card.art.x || 0,
        origY: card.art.y || 0,
      };
    });
    window.addEventListener("mousemove", (e) => {
      if (!state.dragState) return;
      const card = getActiveCard();
      if (!card) return;
      const rect = canvas.getBoundingClientRect();
      const ratio = canvas.width / Math.max(1, rect.width);
      card.art.x = Math.round(state.dragState.origX + (e.clientX - state.dragState.startX) * ratio);
      card.art.y = Math.round(state.dragState.origY + (e.clientY - state.dragState.startY) * ratio);
      $("sArtX").value = card.art.x;
      $("vArtX").textContent = String(card.art.x);
      $("sArtY").value = card.art.y;
      $("vArtY").textContent = String(card.art.y);
      redrawActive();
    });
    window.addEventListener("mouseup", () => { state.dragState = null; });
    canvas.addEventListener("wheel", (e) => {
      const card = getActiveCard();
      if (!card || !state.artImages.has(card.id)) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.06 : -0.06;
      card.art.scale = Math.max(0.4, Math.min(2.6, Number(((card.art.scale || 1) + delta).toFixed(2))));
      $("sArtScale").value = card.art.scale;
      $("vArtScale").textContent = `${Math.round(card.art.scale * 100)}%`;
      redrawActive();
    }, { passive: false });

    // 顶部视图控制
    $("chkShowGuides").addEventListener("change", (e) => {
      state.showGuides = e.target.checked;
      redrawActive();
    });
    $("chkCompareRaw").addEventListener("change", (e) => {
      state.compareRaw = e.target.checked;
      updateCompareImage(getActiveCard());
      applyCanvasZoom();
    });
    $("btnZoomFit").addEventListener("click", () => { state.zoom = "fit"; applyCanvasZoom(); });
    $("btnZoomIn").addEventListener("click", () => {
      const cur = state.zoom === "fit" ? 0.55 : state.zoom;
      state.zoom = Math.min(1.2, Number((cur + 0.1).toFixed(2)));
      applyCanvasZoom();
    });
    $("btnZoomOut").addEventListener("click", () => {
      const cur = state.zoom === "fit" ? 0.55 : state.zoom;
      state.zoom = Math.max(0.25, Number((cur - 0.1).toFixed(2)));
      applyCanvasZoom();
    });
    window.addEventListener("resize", applyCanvasZoom);

    // 新建 / 复制 / 还原 / 删除
    $("btnNewCard").addEventListener("click", () => {
      const cat = state.filterCat === "all" || state.filterCat === "back" ? "item" : state.filterCat;
      const uid = `custom_${Date.now().toString(36)}`;
      const fresh = normalizeCard({
        id: uid,
        name: "新卡牌",
        category: cat,
        cost: cat === "event" ? "" : "3",
        count: 2,
        effect: "在此编写卡牌效果，例如：造成 2 点伤害。",
        flavor: "",
        file: `新卡牌_${uid.slice(-4)}.png`,
      }, cat === "ability" ? "abilities" : cat === "event" ? "events" : "items");
      state.cards.unshift(fresh);
      state.originals.set(fresh.id, deepClone(fresh));
      markDirty(fresh);
      selectCard(fresh.id);
      showToast("已新建一张卡牌");
    });

    $("btnDuplicateCard").addEventListener("click", () => {
      const cur = getActiveCard();
      if (!cur) return;
      const copy = deepClone(cur);
      copy.id = `${cur.id}_copy_${Date.now().toString(36).slice(-4)}`;
      copy.name = `${cur.name} (副本)`;
      copy.file = `${copy.name}.png`;
      const idx = state.cards.findIndex((c) => c.id === cur.id);
      state.cards.splice(idx + 1, 0, copy);
      if (state.artImages.has(cur.id)) state.artImages.set(copy.id, state.artImages.get(cur.id));
      markDirty(copy);
      selectCard(copy.id);
      showToast("已复制当前卡牌");
    });

    $("btnResetCard").addEventListener("click", () => {
      const cur = getActiveCard();
      if (!cur) return;
      const orig = state.originals.get(cur.id);
      if (!orig) return;
      const idx = state.cards.findIndex((c) => c.id === cur.id);
      state.cards[idx] = deepClone(orig);
      state.dirtyIds.delete(cur.id);
      selectCard(cur.id);
      showToast("已还原此牌的未保存修改");
    });

    $("btnDeleteCard").addEventListener("click", () => {
      const cur = getActiveCard();
      if (!cur || state.cards.length <= 1) return;
      if (!confirm(`确定删除卡牌【${cur.name}】吗？`)) return;
      const idx = state.cards.findIndex((c) => c.id === cur.id);
      state.cards.splice(idx, 1);
      state.dirtyIds.delete(cur.id);
      const next = state.cards[Math.min(idx, state.cards.length - 1)];
      selectCard(next.id);
      showToast("已删除卡牌");
    });

    // 导出与保存
    const doExportPng = () => {
      const cur = getActiveCard();
      if (!cur) return;
      const url = renderExportDataUrl(cur, $("chkExportBleed").checked);
      downloadDataUrl(url, cur.file || `${cur.name}.png`);
      showToast(`⬇️ 已导出高清 PNG：${cur.file || cur.name + ".png"}`);
    };
    $("btnExportPng").addEventListener("click", doExportPng);
    $("btnExportPng2").addEventListener("click", doExportPng);

    $("btnSaveCurrentPngServer").addEventListener("click", async () => {
      const cur = getActiveCard();
      if (!cur) return;
      const ok = await saveSinglePngToServer(cur);
      if (ok) showToast(`🖼️ 已覆盖保存卡图：${cur.file}`);
    });

    $("btnSaveAllServer").addEventListener("click", async () => {
      const cur = getActiveCard();
      if (cur && state.onlineMode) {
        await saveSinglePngToServer(cur);
      }
      await saveCatalogToServer();
    });
    $("btnSaveCatalogOnly").addEventListener("click", saveCatalogToServer);
    $("btnBatchRenderServer").addEventListener("click", batchRenderCategoryToServer);
    $("btnDownloadJson").addEventListener("click", () => {
      downloadJsonBackup();
      showToast("📥 已导出全套 JSON 备份");
    });
    $("inputImportJson").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const parsed = JSON.parse(ev.target.result);
          hydrateFromCatalog(parsed);
          showToast(`📤 已导入 ${state.cards.length - DEFAULT_BACKS.length} 张卡牌`);
        } catch (err) {
          showToast("JSON 解析失败，请检查文件格式");
        }
      };
      reader.readAsText(file, "utf-8");
      e.target.value = "";
    });

    // 打印拼版弹窗
    $("btnOpenPrintModal").addEventListener("click", () => {
      $("printModal").style.display = "flex";
    });
    $("btnClosePrintModal").addEventListener("click", () => {
      $("printModal").style.display = "none";
    });
    $("printModal").addEventListener("click", (e) => {
      if (e.target === $("printModal")) $("printModal").style.display = "none";
    });
    $("btnBuildPrintSheets").addEventListener("click", buildPrintSheets);
    $("btnDoPrint").addEventListener("click", () => {
      if (!$("printMount").children.length) buildPrintSheets();
      window.print();
    });
  }

  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function hydrateFromCatalog(cat) {
    const cards = [];
    (cat.items || []).forEach((c) => cards.push(normalizeCard(c, "items")));
    (cat.abilities || []).forEach((c) => cards.push(normalizeCard(c, "abilities")));
    (cat.events || []).forEach((c) => cards.push(normalizeCard(c, "events")));
    DEFAULT_BACKS.forEach((b) => cards.push(normalizeCard(b, "backs")));

    state.cards = cards;
    state.originals.clear();
    cards.forEach((c) => state.originals.set(c.id, deepClone(c)));
    state.dirtyIds.clear();

    if (cards.length) {
      selectCard(cards[0].id);
    }
  }

  async function runAutoRenderAll() {
    if (!state.onlineMode) return;
    let okCount = 0;
    for (let i = 0; i < state.cards.length; i++) {
      const c = state.cards[i];
      const ok = await saveSinglePngToServer(c);
      if (ok) okCount++;
    }
    document.title = `BATCH_DONE:${okCount}/${state.cards.length}`;
    document.body.setAttribute("data-batch-done", `${okCount}/${state.cards.length}`);
  }

  // ============ 初始化入口 ============
  async function init() {
    bindEvents();
    try {
      if (location.protocol.startsWith("http")) {
        const res = await fetch("/api/catalog", { cache: "no-store" });
        if (res.ok) {
          const cat = await res.json();
          state.onlineMode = true;
          $("serverStatusBadge").textContent = "🟢 已连接本地服务 · 支持一键写回项目与批量生图";
          hydrateFromCatalog(cat);
          const params = new URLSearchParams(location.search);
          if (params.get("autorun") === "render_all") {
            await runAutoRenderAll();
          }
          return;
        }
      }
    } catch (_) {
      // 走离线兜底
    }

    state.onlineMode = false;
    $("serverStatusBadge").textContent = "🟡 离线模式 · 支持导出高清 PNG、JSON 与 A4 打印";
    if (window.CARDS_CATALOG) {
      hydrateFromCatalog(window.CARDS_CATALOG);
    } else {
      hydrateFromCatalog({ items: [], abilities: [], events: [] });
    }
  }

  init();
})();
