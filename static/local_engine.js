(() => {
  const BASIC_ITEM_IDS = new Set(["item_xiaodao", "item_bengdai", "item_hujia"]);
  const BASIC_SHOP_CONFIG = [
    { id: "item_xiaodao", base: 2, step: 1 },
    { id: "item_hujia",   base: 3, step: 1 },
    { id: "item_bengdai", base: 3, step: 2 },
  ];
  const DAMAGE_ITEM_IDS = new Set([
    "item_xiaodao", "item_zhadan", "item_dianju", "item_yishibishou",
    "item_shuangrenjujian", "item_kexuelao", "item_lunpandu",
    "item_wangzhesangzhong", "item_cijian", "item_jujian",
    "item_pindian", "item_caiquan", "item_kuojian", "item_shuangrenjian",
  ]);
  const MAX_DAMAGE_GE2_ITEM_IDS = new Set([
    "item_dianju", "item_yishibishou", "item_shuangrenjujian",
    "item_kexuelao", "item_wangzhesangzhong", "item_cijian",
    "item_jujian", "item_kuojian", "item_shuangrenjian",
  ]);
  const FREE_ACTION_ITEM_IDS = new Set([
    "item_shafang", "item_dubo", "item_neihejiasu",
  ]);
  const SHOP_PHASE_ITEM_IDS = new Set(["item_jiedai", "item_zhekouquan"]);
  const REACTION_ONLY_ITEM_IDS = new Set(["item_buzhun", "item_guanqiantouzi", "item_yuchujingren"]);

  const deepClone = (x) => JSON.parse(JSON.stringify(x));
  const randInt = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function hasArithmeticTriple(costs) {
    if (costs.length < 3) return false;
    const arr = costs.slice().sort((a, b) => a - b);
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const target = arr[j] + (arr[j] - arr[i]);
        for (let k = j + 1; k < arr.length; k++) {
          if (arr[k] === target) return true;
        }
      }
    }
    return false;
  }

  class CardDB {
    constructor(catalog) {
      this.events = catalog.events;
      this.abilities = catalog.abilities;
      this.items = catalog.items;
      this.byId = {};
      [...this.events, ...this.abilities, ...this.items].forEach((c) => {
        if (BASIC_ITEM_IDS.has(c.id) || c.tier === "basic") c.category = "basic";
        this.byId[c.id] = c;
      });
      this._uid = 0;
    }
    makeInstance(cardId) {
      const c = deepClone(this.byId[cardId]);
      this._uid += 1;
      c.uid = "c" + this._uid;
      return c;
    }
    buildItemDeck() {
      const deck = [];
      this.items.forEach((c) => {
        if (BASIC_ITEM_IDS.has(c.id) || c.tier === "basic") return;
        const cnt = c.count || 1;
        for (let i = 0; i < cnt; i++) deck.push(this.makeInstance(c.id));
      });
      return shuffle(deck);
    }
    buildAbilityDeck() {
      const deck = [];
      this.abilities.forEach((c) => {
        const cnt = c.count || 2;
        for (let i = 0; i < cnt; i++) deck.push(this.makeInstance(c.id));
      });
      return shuffle(deck);
    }
    buildShopDeck() {
      return shuffle([...this.buildItemDeck(), ...this.buildAbilityDeck()]);
    }
    buildEventDeck() {
      return shuffle(this.events.map((c) => this.makeInstance(c.id)));
    }
    isBasicCard(c) { return BASIC_ITEM_IDS.has(c.id) || c.category === "basic"; }
    isNonBasicItem(c) { return c.category === "item" && !this.isBasicCard(c); }
    isPlayableNonAbility(c) { return c.category === "item" || c.category === "basic"; }
    isDamageItem(c) { return DAMAGE_ITEM_IDS.has(c.id); }
    isMaxDamageGe2(c) { return MAX_DAMAGE_GE2_ITEM_IDS.has(c.id); }
  }

  const DB = new CardDB(window.CARDS_CATALOG);

  class Player {
    constructor(pid, name, isAi = false, seat = 0, team = null) {
      this.id = pid;
      this.name = name;
      this.is_ai = isAi;
      this.seat = seat;
      this.team = team;
      this.hp = 6;
      this.max_hp = 6;
      this.armor = 0;
      this.max_armor = 2;
      this.coins = 5;
      this.alive = true;
      this.hand = [];
      this.abilities = [];
      this.max_abilities = 2;

      this.alien_mod = false;
      this.kuihua_mod = false;
      this.temp_hp_loss = 0;
      this.temp_armor_loss = 0;
      this.smoke_prevent = 0;
      this.debt_due = 0;
      this.debt_ready_this_turn = 0;
      this.stargaze_next = false;
      this.skip_action_next = false;
      this.sharp_bonus = 0;
      this.lost_hp_since_last_turn = false;
      this.chocolate_tokens = 0;
      this.ghost_silenced_turns = 0;

      this.skip_action_this_turn = false;
      this.action_phases_left = 1;
      this.item_plays_used = 0;
      this.item_plays_limit = 1;
      this.free_xiaodao_remaining = 0;
      this.used_free_bandage_this_turn = false;
      this.used_corpse_whip_this_turn = false;
      this.quanshen_used_this_round = false;
      this.basic_bought_counts = {};
      this.basic_bought_total = 0;
      this.free_card_uids = new Set();
      this.blocked_card_uids = new Set();
      this.played_any_card_this_turn = false;
      this.used_refresh_this_turn = false;
      this.used_haste_this_turn = false;
      this.used_kuihua_this_turn = false;
      this.used_reforge_this_turn = false;
      this.shop_bought_count = 0;
      this.stats = {
        damage_dealt: 0,
        damage_taken: 0,
        coins_earned: 0,
        cards_bought: 0,
        cards_played: 0,
        dice_rolls: 0,
        dice_sum: 0,
        counters_used: 0,
        whipped_count: 0,
        kills: 0,
      };
    }
    hasAbility(id) { return this.abilities.some((a) => a.id === id); }
    handTotalCost() { return this.hand.reduce((s, c) => s + (c.cost || 0), 0); }
    toPublicDict(viewerId = null, revealAll = false) {
      const showHand = revealAll || viewerId === this.id;
      return {
        id: this.id,
        name: this.name,
        is_ai: this.is_ai,
        seat: this.seat,
        team: this.team,
        hp: this.hp,
        max_hp: this.max_hp,
        armor: this.armor,
        max_armor: this.max_armor,
        coins: this.coins,
        alive: this.alive,
        hand_count: this.hand.length,
        hand: showHand ? deepClone(this.hand) : [],
        abilities: deepClone(this.abilities),
        max_abilities: this.max_abilities,
        stats: deepClone(this.stats),
        flags: {
          alien_mod: this.alien_mod,
          kuihua_mod: this.kuihua_mod,
          temp_hp_loss: this.temp_hp_loss,
          temp_armor_loss: this.temp_armor_loss,
          smoke_prevent: this.smoke_prevent,
          debt_due: this.debt_due + this.debt_ready_this_turn,
          stargaze_next: this.stargaze_next,
          skip_action_next: this.skip_action_next,
          skip_action_this_turn: this.skip_action_this_turn,
          sharp_bonus: this.sharp_bonus,
          lost_hp_since_last_turn: this.lost_hp_since_last_turn,
          chocolate_tokens: this.chocolate_tokens,
          ghost_silenced_turns: this.ghost_silenced_turns,
          item_plays_used: this.item_plays_used,
          item_plays_limit: this.item_plays_limit,
          played_any_card_this_turn: this.played_any_card_this_turn,
          free_xiaodao_this_turn: this.free_xiaodao_remaining > 0,
          free_xiaodao_remaining: this.free_xiaodao_remaining,
          used_free_bandage_this_turn: this.used_free_bandage_this_turn,
          used_corpse_whip_this_turn: this.used_corpse_whip_this_turn,
          quanshen_used_this_round: this.quanshen_used_this_round,
          basic_bought_total: this.basic_bought_total,
          free_card_uids: Array.from(this.free_card_uids),
          blocked_card_uids: Array.from(this.blocked_card_uids),
          used_refresh_this_turn: this.used_refresh_this_turn,
          used_haste_this_turn: this.used_haste_this_turn,
          used_kuihua_this_turn: this.used_kuihua_this_turn,
          used_reforge_this_turn: this.used_reforge_this_turn,
          action_phases_left: this.action_phases_left,
        },
      };
    }
  }

  class GameEngine {
    constructor(playersConfig, gameMode = "ffa", revealTeammateHand = true, bloodMoon = false) {
      this.game_mode = (gameMode === "2v2" && playersConfig.length === 4) ? "2v2" : "ffa";
      this.reveal_teammate_hand = this.game_mode === "2v2" ? !!revealTeammateHand : false;
      this.blood_moon_enabled = !!bloodMoon;
      this.blood_moon_turn = 12;
      this._blood_moon_announced = false;
      let ordered = playersConfig.map((p) => ({ ...p }));
      if (this.game_mode === "2v2") {
        const reds = ordered.filter((p) => p.team === "red");
        const blues = ordered.filter((p) => p.team === "blue");
        if (reds.length === 2 && blues.length === 2) {
          ordered = [reds[0], blues[0], reds[1], blues[1]];
        } else {
          ordered.forEach((p, i) => { p.team = i % 2 === 0 ? "red" : "blue"; });
        }
      }
      this.players = ordered.map((p, idx) => new Player(p.id, p.name, !!p.is_ai, idx, this.game_mode === "2v2" ? p.team : null));
      this.playerMap = {};
      this.players.forEach((p) => { this.playerMap[p.id] = p; });
      this.team_revived = { red: false, blue: false };

      this.item_deck = DB.buildItemDeck();
      this.ability_deck = DB.buildAbilityDeck();
      this.event_deck = DB.buildEventDeck();
      this.item_discard = [];
      this.ability_discard = [];
      this.event_discard = [];

      this.turn_number = 0;
      this.current_idx = 0;
      this.phase = "init";
      this.shop_type = "random";
      this.shop_return_phase = "action";
      this.shop_items = [];
      this.current_event = null;
      this.winner_id = null;
      this.winner_team = null;
      this.logs = [];
      this.last_dice = null;
      this._dice_seq = 0;
      this.opened_shop_this_turn = false;
      this.recent_plays = [];
      this._play_seq = 0;
      this._active_play_card = null;
      this.version = 1;

      this.pending = null;
      this._pendingCb = null;
      this._pendingQueue = [];
      this._afterEventPending = false;

      if (this.game_mode === "2v2") {
        const rn = this.players.filter((p) => p.team === "red").map((p) => p.name).join("、");
        const bn = this.players.filter((p) => p.team === "blue").map((p) => p.name).join("、");
        this.log(`⚔️ 2v2 组队模式开始！红队【${rn}】 vs 蓝队【${bn}】（红蓝交错落座）。`);
      }
      this.log("游戏开始！洗混道具牌堆、能力牌堆与事件牌堆，每位玩家初始 6 生命、0 护甲、5 金币。");
      this.startTurn();
    }

    get shop_deck() { return this.item_deck; }
    get discard_pile() { return this.item_discard; }
    allDiscardCards() { return [...this.item_discard, ...this.ability_discard]; }
    discardCard(card) {
      if (!card || DB.isBasicCard(card)) return;
      if (card.category === "ability") this.ability_discard.push(card);
      else this.item_discard.push(card);
    }
    removeFromDiscard(card) {
      let i = this.item_discard.indexOf(card);
      if (i >= 0) { this.item_discard.splice(i, 1); return true; }
      i = this.ability_discard.indexOf(card);
      if (i >= 0) { this.ability_discard.splice(i, 1); return true; }
      return false;
    }

    bump() { this.version += 1; }
    log(text, kind = "info") {
      this.logs.push({ turn: this.turn_number, text, kind });
      if (this.logs.length > 120) this.logs = this.logs.slice(-120);
    }
    get currentPlayer() { return this.players[this.current_idx]; }
    alivePlayers() { return this.players.filter((p) => p.alive); }
    deadPlayers() { return this.players.filter((p) => !p.alive); }
    otherAlivePlayers(pid) { return this.players.filter((p) => p.alive && p.id !== pid); }
    enemyAlivePlayers(pid) {
      const me = this.getPlayer(pid);
      if (this.game_mode === "2v2" && me && me.team) {
        return this.players.filter((p) => p.alive && p.team !== me.team);
      }
      return this.otherAlivePlayers(pid);
    }
    teammateOf(pid) {
      const me = this.getPlayer(pid);
      if (this.game_mode !== "2v2" || !me || !me.team) return null;
      return this.players.find((p) => p.id !== pid && p.team === me.team) || null;
    }
    getPlayer(pid) { return this.playerMap[pid]; }

    checkGameOver() {
      if (this.game_mode === "2v2") {
        const ra = this.players.filter((p) => p.team === "red" && p.alive);
        const ba = this.players.filter((p) => p.team === "blue" && p.alive);
        if (ra.length === 0 || ba.length === 0) {
          this.phase = "game_over";
          this.pending = null;
          this._pendingCb = null;
          this._pendingQueue = [];
          if (ra.length > 0) {
            this.winner_team = "red";
            this.winner_id = ra[0].id;
            this.log("🏆 红队击败敌方全员，获得 2v2 胜利！", "win");
          } else if (ba.length > 0) {
            this.winner_team = "blue";
            this.winner_id = ba[0].id;
            this.log("🏆 蓝队击败敌方全员，获得 2v2 胜利！", "win");
          } else {
            this.winner_team = null;
            this.winner_id = null;
            this.log("💀 双方同归于尽，本局平局！", "win");
          }
          this.bump();
          return true;
        }
        return false;
      }

      const alive = this.alivePlayers();
      if (alive.length <= 1) {
        this.phase = "game_over";
        this.pending = null;
        this._pendingCb = null;
        this._pendingQueue = [];
        if (alive.length === 1) {
          this.winner_id = alive[0].id;
          this.log(`🏆 ${alive[0].name} 成为唯一存活的玩家，获得胜利！`, "win");
        } else {
          this.winner_id = null;
          this.log("💀 所有玩家同时阵亡，本局平局！", "win");
        }
        this.bump();
        return true;
      }
      return false;
    }

    drawItemCard() {
      if (!this.item_deck.length) {
        if (!this.item_discard.length) return null;
        this.item_deck = shuffle(this.item_discard.splice(0));
        this.log("道具牌堆已空，已将道具弃牌堆洗混重组。");
      }
      return this.item_deck.pop();
    }

    drawAbilityCard() {
      if (!this.ability_deck.length) {
        if (!this.ability_discard.length) return null;
        this.ability_deck = shuffle(this.ability_discard.splice(0));
        this.log("能力牌堆已空，已将能力弃牌堆洗混重组。");
      }
      return this.ability_deck.pop();
    }

    drawShopCard() {
      const ic = this.item_deck.length + this.item_discard.length;
      const ac = this.ability_deck.length + this.ability_discard.length;
      if (ic === 0 && ac === 0) return null;
      if (ic === 0) return this.drawAbilityCard();
      if (ac === 0) return this.drawItemCard();
      return Math.random() * (ic + ac) < ic ? this.drawItemCard() : this.drawAbilityCard();
    }

    drawEventCard() {
      if (!this.event_deck.length) {
        if (!this.event_discard.length) return null;
        this.event_deck = shuffle(this.event_discard.splice(0));
        this.log("事件牌堆已空，已将已触发事件牌洗混重组。");
      }
      return this.event_deck.pop();
    }

    pushPending(prompt, cb, front = false) {
      if (this.phase === "game_over") return;
      if (!this.pending) {
        this.pending = prompt;
        this._pendingCb = cb;
      } else if (front) {
        this._pendingQueue.unshift([prompt, cb]);
      } else {
        this._pendingQueue.push([prompt, cb]);
      }
      this.bump();
    }

    resolvePending(playerId, payload) {
      if (!this.pending) return { ok: false, error: "当前没有需要响应的交互" };
      if (this.pending.multi) {
        const waiting = this.pending.waiting_players || [];
        const idx = waiting.indexOf(playerId);
        if (idx < 0) return { ok: false, error: "现在不需要你响应" };
        this.pending.responses[playerId] = payload;
        waiting.splice(idx, 1);
        this.bump();
        if (waiting.length > 0) return { ok: true };
        const cb = this._pendingCb;
        const responses = this.pending.responses;
        this.pending = null;
        this._pendingCb = null;
        if (cb) cb({ responses });
      } else {
        if (this.pending.player_id && this.pending.player_id !== playerId) {
          return { ok: false, error: "现在不是你响应" };
        }
        const cb = this._pendingCb;
        this.pending = null;
        this._pendingCb = null;
        if (cb) cb(payload || {});
      }
      this._pumpPendingQueue();
      this.bump();
      return { ok: true };
    }

    _pumpPendingQueue() {
      if (this.phase === "game_over") return;
      if (!this.pending && this._pendingQueue.length > 0) {
        const [prompt, cb] = this._pendingQueue.shift();
        this.pending = prompt;
        this._pendingCb = cb;
        return;
      }
      if (!this.pending && this._afterEventPending && this.phase === "start") {
        this._afterEventPending = false;
        this._finishStartPhase();
      }
      if (["prepare", "shop", "action"].includes(this.phase) && !this.pending && !this.currentPlayer.alive) {
        this._advanceToNextPlayer();
      }
    }

    gainCoins(pid, amount, reason = "") {
      const p = this.getPlayer(pid);
      if (!p.alive || amount <= 0) return;
      const bonus = p.hasAbility("ability_shunzi") && hasArithmeticTriple(p.hand.map((c) => c.cost || 0)) ? 1 : 0;
      const total = amount + bonus;
      p.coins += total;
      p.stats.coins_earned += total;
      const extra = bonus ? "（含「顺子」+1）" : "";
      const prefix = reason ? `${reason}：` : "";
      this.log(`💰 ${prefix}${p.name} 获得 ${total} 金币${extra}（当前 ${p.coins} 金币）。`, "coin");
    }

    loseCoins(pid, amount, reason = "") {
      const p = this.getPlayer(pid);
      const actual = Math.min(p.coins, Math.max(0, amount));
      p.coins -= actual;
      if (actual > 0) {
        const prefix = reason ? `${reason}：` : "";
        this.log(`💸 ${prefix}${p.name} 失去 ${actual} 金币（剩余 ${p.coins} 金币）。`, "coin");
      }
      return actual;
    }

    healHp(pid, amount, reason = "") {
      const p = this.getPlayer(pid);
      if (!p.alive || amount <= 0) return;
      const before = p.hp;
      p.hp = Math.min(p.max_hp, p.hp + amount);
      const healed = p.hp - before;
      const prefix = reason ? `${reason}：` : "";
      if (healed > 0) this.log(`❤️ ${prefix}${p.name} 恢复 ${healed} 点生命（${p.hp}/${p.max_hp}）。`, "heal");
      else this.log(`❤️ ${prefix}${p.name} 生命值已满（${p.hp}/${p.max_hp}）。`, "heal");
    }

    gainArmor(pid, amount, reason = "") {
      const p = this.getPlayer(pid);
      if (!p.alive || amount <= 0) return;
      const before = p.armor;
      p.armor = Math.min(p.max_armor, p.armor + amount);
      const gained = p.armor - before;
      const prefix = reason ? `${reason}：` : "";
      if (gained > 0) this.log(`🛡️ ${prefix}${p.name} 获得 ${gained} 点护甲（${p.armor}/${p.max_armor}）。`, "armor");
      else this.log(`🛡️ ${prefix}${p.name} 护甲已达上限（${p.armor}/${p.max_armor}）。`, "armor");
    }

    increaseMaxArmor(pid, delta = 1, reason = "") {
      const p = this.getPlayer(pid);
      const before = p.max_armor;
      p.max_armor = Math.min(4, p.max_armor + delta);
      const prefix = reason ? `${reason}：` : "";
      if (p.max_armor > before) this.log(`🛡️ ${prefix}${p.name} 护甲上限提升至 ${p.max_armor}！`, "armor");
      else this.log(`🛡️ ${prefix}${p.name} 护甲上限已达最高 4 点。`, "armor");
    }

    giveCardToHand(pid, card, reason = "") {
      const p = this.getPlayer(pid);
      if (!p.alive || !card) return;
      p.hand.push(card);
      const prefix = reason ? `${reason}：` : "";
      this.log(`🃏 ${prefix}${p.name} 获得手牌【${card.name}】。`);
    }

    _checkHandOverflow(pid, onDone = null) {
      const p = this.getPlayer(pid);
      if (!p.alive || p.hand.length <= 5) { if (onDone) onDone(); return; }
      const overflow = p.hand.length - 5;
      this.pushPending({
        type: "choose_cards",
        player_id: pid,
        title: "回合结束：手牌数量超过上限（5张）",
        description: `你当前有 ${p.hand.length} 张手牌，回合结束最多保留 5 张，请选择 ${overflow} 张牌弃置。`,
        cards: deepClone(p.hand),
        min_select: overflow,
        max_select: overflow,
      }, (res) => {
        const uids = res.card_uids || [];
        let removed = 0;
        for (const uid of uids) {
          if (removed >= overflow) break;
          const idx = p.hand.findIndex((c) => c.uid === uid);
          if (idx >= 0) {
            const disc = p.hand.splice(idx, 1)[0];
            this.discardCard(disc);
            this.log(`🗑️ ${p.name} 回合结束手牌超限，弃置了【${disc.name}】。`);
            removed++;
          }
        }
        while (p.hand.length > 5) {
          const disc = p.hand.pop();
          this.discardCard(disc);
          this.log(`🗑️ ${p.name} 回合结束手牌超限，弃置了【${disc.name}】。`);
        }
        if (onDone) onDone();
      }, true);
    }

    _triggerQuanshenAfterHpLoss(p) {
      if (!p.alive || p.quanshen_used_this_round || p.armor > 0) return;
      if (!p.hasAbility("ability_quanshen")) return;
      const beforeA = p.armor;
      p.armor = Math.min(p.max_armor, p.armor + 2);
      const gained = p.armor - beforeA;
      if (gained > 0) {
        p.temp_armor_loss += gained;
        p.quanshen_used_this_round = true;
        this.log(`🦔 ${p.name} 触发【蜷身】，失去生命后获得 ${gained} 点临时护甲（下回合开始失效）！`, "armor");
      }
    }

    loseHpDirect(pid, amount, reason = "") {
      const p = this.getPlayer(pid);
      if (!p.alive || amount <= 0) return;
      const before = p.hp;
      p.hp = Math.max(0, p.hp - amount);
      const lost = before - p.hp;
      if (lost > 0) { p.lost_hp_since_last_turn = true; p.stats.damage_taken += lost; }
      const prefix = reason ? `${reason}：` : "";
      this.log(`💔 ${prefix}${p.name} 失去 ${amount} 点生命（${p.hp}/${p.max_hp}）。`, "damage");
      if (p.hp <= 0) this._handleDeath(p);
      else if (lost > 0) this._triggerQuanshenAfterHpLoss(p);
    }

    _handleDeath(p) {
      if (!p.alive) return;
      p.alive = false;
      p.hand.forEach((c) => this.discardCard(c));
      p.hand = [];
      if (this.game_mode === "2v2") {
        this.log(`☠️ ${p.name} 生命值归零倒下！（已生效能力牌冻结保留，队友可跳过一整回合将其复活）`, "damage");
      } else {
        p.abilities.forEach((a) => this.discardCard(a));
        p.abilities = [];
        p.ghost_silenced_turns = 0;
        this.log(`☠️ ${p.name} 生命值归零，化为幽灵！（此后轮到回合可掷骰 5-6 攻击存活玩家）`, "damage");
      }
      this.checkGameOver();
    }

    _setLastDice(data) {
      this._dice_seq += 1;
      data.seq = this._dice_seq;
      this.last_dice = data;
    }

    // ---------------- 掷骰管线 ----------------
    requestDice(pid, reason, callback, allowMod = true) {
      const p = this.getPlayer(pid);
      if (!allowMod) {
        const val = randInt(1, 6);
        this._setLastDice({ player_id: pid, player_name: p.name, value: val, reason, secret: true });
        callback(val);
        return;
      }

      const hasBalance = p.hasAbility("ability_pingheng") && p.coins >= 3;
      const hasAdv = p.hasAbility("ability_youshi");
      const loadedCards = p.hand.filter((c) => c.id === "item_guanqiantouzi" && !p.blocked_card_uids.has(c.uid));

      const afterOwnRoll = (val) => {
        p.stats.dice_rolls += 1;
        p.stats.dice_sum += val;
        this._setLastDice({ player_id: pid, player_name: p.name, value: val, reason });
        this.log(`🎲 ${p.name} 为「${reason}」掷出了 ${val} 点！`, "dice");
        const interrupters = this.otherAlivePlayers(pid).filter((op) =>
          op.hand.some((c) => c.id === "item_yuchujingren" && !op.blocked_card_uids.has(c.uid))
        );
        if (!interrupters.length) { callback(val); return; }

        const askNext = (idx, curVal) => {
          if (idx >= interrupters.length) { callback(curVal); return; }
          const op = interrupters[idx];
          if (!op.alive) { askNext(idx + 1, curVal); return; }
          const card = op.hand.find((c) => c.id === "item_yuchujingren" && !op.blocked_card_uids.has(c.uid));
          if (!card) { askNext(idx + 1, curVal); return; }
          this.pushPending({
            type: "choose_option",
            player_id: op.id,
            title: "语出惊人（响应掷骰）",
            description: `${p.name} 为「${reason}」掷出了 ${curVal} 点，是否打出【语出惊人】重掷覆盖对方点数？`,
            options: [
              { value: "use", label: "打出【语出惊人】重掷" },
              { value: "pass", label: "跳过" },
            ],
          }, (res) => {
            if (res.choice === "use") {
              const ci = op.hand.indexOf(card);
              if (ci >= 0) op.hand.splice(ci, 1);
              this.discardCard(card);
              const nv = randInt(1, 6);
              this._setLastDice({ player_id: op.id, player_name: op.name, value: nv, reason: `语出惊人改判(${reason})` });
              this.log(`🗣️ ${op.name} 打出【语出惊人】，重掷出 ${nv} 点覆盖了 ${p.name} 的 ${curVal} 点！`, "dice");
              op.stats.counters_used += 1;
              this._triggerAfterItemPlayed(op, card, null, true);
              askNext(idx + 1, nv);
            } else {
              askNext(idx + 1, curVal);
            }
          }, true);
        };
        askNext(0, val);
      };

      const offerChocolate = (curVal) => {
        if (p.chocolate_tokens <= 0) { afterOwnRoll(curVal); return; }
        const opts = [{ value: "keep", label: `保留点数 (${curVal})` }];
        if (curVal < 6) opts.push({ value: "plus", label: `🍫 消耗巧克力标记：点数 +1（变为 ${curVal + 1}）` });
        if (curVal > 1) opts.push({ value: "minus", label: `🍫 消耗巧克力标记：点数 -1（变为 ${curVal - 1}）` });
        this.pushPending({
          type: "choose_option",
          player_id: pid,
          title: `🍫 巧克力标记微调（当前点数：${curVal}）`,
          description: `你为「${reason}」掷出了 ${curVal} 点，是否消耗 1 枚巧克力标记调整点数？`,
          options: opts,
        }, (res) => {
          if (res.choice === "plus" && p.chocolate_tokens > 0 && curVal < 6) {
            p.chocolate_tokens -= 1;
            this.log(`🍫 ${p.name} 消耗巧克力标记，将点数 ${curVal} 改为 ${curVal + 1}！`, "dice");
            afterOwnRoll(curVal + 1);
          } else if (res.choice === "minus" && p.chocolate_tokens > 0 && curVal > 1) {
            p.chocolate_tokens -= 1;
            this.log(`🍫 ${p.name} 消耗巧克力标记，将点数 ${curVal} 改为 ${curVal - 1}！`, "dice");
            afterOwnRoll(curVal - 1);
          } else {
            afterOwnRoll(curVal);
          }
        }, true);
      };

      const offerLoaded = (rawVal) => {
        if (!loadedCards.length) { offerChocolate(rawVal); return; }
        const opts = [{ value: "keep", label: `保留原点数 (${rawVal})` }];
        for (let d = 1; d <= 6; d++) opts.push({ value: `set_${d}`, label: `用【灌铅骰子】改为 ${d} 点` });
        this.pushPending({
          type: "choose_option",
          player_id: pid,
          title: `灌铅骰子（原点数：${rawVal}）`,
          description: `你为「${reason}」掷出了 ${rawVal} 点，是否打出【灌铅骰子】修改点数？`,
          options: opts,
        }, (res) => {
          const ch = res.choice || "keep";
          if (ch.startsWith("set_")) {
            const tv = parseInt(ch.split("_")[1], 10);
            const lc = loadedCards[0];
            const ci = p.hand.indexOf(lc);
            if (ci >= 0) p.hand.splice(ci, 1);
            this.discardCard(lc);
            this.log(`🎯 ${p.name} 打出【灌铅骰子】，将点数改为 ${tv}！`, "dice");
            this._triggerAfterItemPlayed(p, lc, null, true);
            offerChocolate(tv);
          } else {
            offerChocolate(rawVal);
          }
        }, true);
      };

      if (hasBalance || hasAdv) {
        const r1 = randInt(1, 6);
        const r2 = hasAdv ? randInt(1, 6) : null;
        const opts = [];
        if (hasBalance) opts.push({ value: "balance", label: "【平衡】花费 3 金币，视为掷出 3 点" });
        if (hasAdv) {
          opts.push({ value: `pick_${r1}`, label: `【优势】取第1颗骰子：${r1} 点` });
          opts.push({ value: `pick_${r2}`, label: `【优势】取第2颗骰子：${r2} 点` });
        } else {
          opts.push({ value: `pick_${r1}`, label: `正常掷骰结果：${r1} 点` });
        }
        this.pushPending({
          type: "choose_option",
          player_id: pid,
          title: `掷骰选择（${reason}）`,
          description: "你拥有影响掷骰的能力，请选择最终采用的点数：",
          options: opts,
        }, (res) => {
          const ch = res.choice || "";
          if (ch === "balance" && p.coins >= 3) {
            this.loseCoins(p.id, 3, "平衡定3点");
            this.log(`⚖️ ${p.name} 发动【平衡】花费 3 金币，视为掷出 3 点！`, "dice");
            offerLoaded(3);
          } else if (ch.startsWith("pick_")) {
            offerLoaded(parseInt(ch.split("_")[1], 10));
          } else {
            offerLoaded(r1);
          }
        }, true);
      } else {
        offerLoaded(randInt(1, 6));
      }
    }

    // ---------------- 伤害管线 ----------------
    dealDamage(sourcePid, targetPid, amount, reason = "", ignoreArmor = false, consumeSharp = true, onDone = null) {
      const target = this.getPlayer(targetPid);
      if (!target || !target.alive || amount <= 0) { if (onDone) onDone(); return; }
      let dmg = amount;
      const src = sourcePid ? this.getPlayer(sourcePid) : null;
      if (this.blood_moon_enabled && this.turn_number >= this.blood_moon_turn) {
        dmg += 1;
        reason = reason ? `${reason}(血月+1)` : "血月+1";
      }
      if (src && consumeSharp && src.sharp_bonus > 0) {
        dmg += src.sharp_bonus;
        this.log(`🔪 ${src.name} 触发【磨刀石】，伤害 +${src.sharp_bonus}（共 ${dmg} 点）！`, "damage");
        src.sharp_bonus = 0;
      }
      if (target.smoke_prevent > 0) {
        target.smoke_prevent -= 1;
        this.log(`🐉 ${target.name} 的【令神龙造成烟雾】生效，防止了本次 ${dmg} 点伤害！`, "armor");
        if (onDone) onDone();
        return;
      }

      const continueAfterDodge = () => {
        if (!target.alive) { if (onDone) onDone(); return; }
        if (target.armor > 0 && !ignoreArmor && src && src.alive && src.id !== target.id && src.hasAbility("ability_pojia") && src.hand.length > 0) {
          this.pushPending({
            type: "choose_cards",
            player_id: src.id,
            title: "发动【破甲】？",
            description: `对 ${target.name} 的 ${dmg} 点伤害将被护甲阻挡。你可以弃置 1 张手牌使其无视护甲（不选则正常结算）。`,
            cards: deepClone(src.hand),
            min_select: 0,
            max_select: 1,
          }, (res) => {
            const uids = res.card_uids || [];
            if (uids.length > 0) {
              const idx = src.hand.findIndex((c) => c.uid === uids[0]);
              if (idx >= 0) {
                const disc = src.hand.splice(idx, 1)[0];
                this.discardCard(disc);
                this.log(`💥 ${src.name} 发动【破甲】弃置【${disc.name}】，本次 ${dmg} 点伤害无视护甲！`, "damage");
                this._applyFinalDamage(target, dmg, true, reason, src);
                if (onDone) onDone();
                return;
              }
            }
            this._applyFinalDamage(target, dmg, false, reason, src);
            if (onDone) onDone();
          }, true);
          return;
        }
        this._applyFinalDamage(target, dmg, ignoreArmor, reason, src);
        if (onDone) onDone();
      };

      if (target.hasAbility("ability_fangun")) {
        this.requestDice(target.id, "翻滚闪避", (val) => {
          if (val === 1) {
            this.log(`🤸 ${target.name} 发动【翻滚】掷出 1 点，完美闪避了 ${dmg} 点伤害！`, "armor");
            if (onDone) onDone();
          } else {
            this.log(`🤸 ${target.name} 发动【翻滚】掷出 ${val} 点，未能闪避。`);
            continueAfterDodge();
          }
        });
      } else {
        continueAfterDodge();
      }
    }

    _applyFinalDamage(target, dmg, ignoreArmor, reason, source = null) {
      const prefix = reason ? `${reason}：` : "";
      let blocked = 0;
      if (!ignoreArmor && target.armor > 0) {
        blocked = Math.min(target.armor, dmg);
        target.armor -= blocked;
      }
      const rem = dmg - blocked;
      let actualLost = 0;
      if (rem > 0) {
        const beforeHp = target.hp;
        target.hp = Math.max(0, target.hp - rem);
        actualLost = beforeHp - target.hp;
        if (actualLost > 0) { target.lost_hp_since_last_turn = true; target.stats.damage_taken += actualLost; }
      }
      if (source && source.id !== target.id) source.stats.damage_dealt += dmg;
      if (blocked > 0 && rem > 0) {
        this.log(`⚔️ ${prefix}${target.name} 护甲抵挡 ${blocked} 点，受到 ${rem} 点伤害（HP ${target.hp}/${target.max_hp}，甲 ${target.armor}）。`, "damage");
      } else if (blocked > 0) {
        this.log(`🛡️ ${prefix}${target.name} 的护甲完全抵挡了 ${blocked} 点伤害（剩余护甲 ${target.armor}）。`, "armor");
      } else {
        this.log(`⚔️ ${prefix}${target.name} 受到 ${rem} 点伤害（HP ${target.hp}/${target.max_hp}）。`, "damage");
      }
      if (target.hp <= 0) {
        if (source && source.id !== target.id) source.stats.kills += 1;
        this._handleDeath(target);
      } else if (actualLost > 0) this._triggerQuanshenAfterHpLoss(target);
    }

    // ---------------- 回合流程 ----------------
    _advanceToNextPlayer() {
      if (this.checkGameOver()) return;
      this.current_idx = (this.current_idx + 1) % this.players.length;
      this.startTurn();
    }

    _runGhostTurn(p) {
      this.turn_number += 1;
      this.phase = "ghost";
      this.current_event = null;
      this.shop_items = [];
      this.last_dice = null;
      if (p.ghost_silenced_turns > 0) {
        p.ghost_silenced_turns -= 1;
        this.log(`🪦 幽灵【${p.name}】正处于鞭尸压制中，跳过本次幽灵掷骰（剩余 ${p.ghost_silenced_turns} 回合）。`, "turn");
        this._advanceToNextPlayer();
        return;
      }
      this.log(`━━━━ 第 ${this.turn_number} 回合：👻 ${p.name} 的幽灵回合 ━━━━`, "turn");
      this.pushPending({
        type: "choose_option",
        player_id: p.id,
        title: `👻 ${p.name} 的幽灵回合`,
        description: "你已阵亡化为幽灵。掷一次骰子，若点数为 5 或 6 可对任意一名存活玩家造成 1 点伤害：",
        options: [
          { value: "roll", label: "🎲 掷骰尝试袭击（5-6 造成 1 伤）" },
          { value: "skip", label: "跳过" },
        ],
      }, (res) => {
        if (res.choice === "skip") { this._advanceToNextPlayer(); return; }
        const val = randInt(1, 6);
        this._setLastDice({ player_id: p.id, player_name: `👻${p.name}`, value: val, reason: "幽灵袭击" });
        if (val >= 5) {
          this.log(`👻 ${p.name} 掷出了 ${val} 点！可以对一名存活玩家造成 1 点伤害！`, "dice");
          const alive = this.alivePlayers();
          if (!alive.length) { this._advanceToNextPlayer(); return; }
          if (alive.length === 1) {
            this.dealDamage(null, alive[0].id, 1, `幽灵(${p.name})袭击`, false, false, () => this._advanceToNextPlayer());
            return;
          }
          this.pushPending({
            type: "choose_option",
            target_pick: true,
            preview_damage: 1,
            player_id: p.id,
            title: `👻 幽灵袭击（掷出 ${val} 点）`,
            description: "选择一名存活玩家，对其造成 1 点伤害：",
            options: alive.map((t) => ({ value: t.id, label: `${t.name}（❤️${t.hp}/${t.max_hp} 🛡️${t.armor}）` })),
          }, (res2) => {
            const tp = res2.choice ? this.getPlayer(res2.choice) : null;
            if (tp && tp.alive) this.dealDamage(null, tp.id, 1, `幽灵(${p.name})袭击`, false, false, () => this._advanceToNextPlayer());
            else this._advanceToNextPlayer();
          }, true);
        } else {
          this.log(`👻 ${p.name} 掷出了 ${val} 点（需 5 或 6），未能袭击任何玩家。`, "dice");
          this._advanceToNextPlayer();
        }
      });
    }

    startTurn() {
      if (this.checkGameOver()) return;
      if (this.game_mode === "2v2") {
        while (!this.players[this.current_idx].alive) {
          this.current_idx = (this.current_idx + 1) % this.players.length;
        }
      } else if (!this.players[this.current_idx].alive) {
        this._runGhostTurn(this.players[this.current_idx]);
        return;
      }

      this.turn_number += 1;
      const p = this.currentPlayer;
      this.phase = "start";
      this.opened_shop_this_turn = false;
      this.current_event = null;
      this.shop_items = [];
      this.last_dice = null;

      p.skip_action_this_turn = p.skip_action_next;
      p.skip_action_next = false;
      p.action_phases_left = 1;
      p.item_plays_used = 0;
      p.item_plays_limit = 1;
      p.free_xiaodao_remaining = 0;
      p.used_free_bandage_this_turn = false;
      p.used_corpse_whip_this_turn = false;
      p.quanshen_used_this_round = false;
      p.basic_bought_counts = {};
      p.basic_bought_total = 0;
      p.free_card_uids.clear();
      p.blocked_card_uids.clear();
      p.played_any_card_this_turn = false;
      p.used_refresh_this_turn = false;
      p.used_haste_this_turn = false;
      p.used_kuihua_this_turn = false;
      p.used_reforge_this_turn = false;
      p.shop_bought_count = 0;

      if (p.debt_due > 0) { p.debt_ready_this_turn += p.debt_due; p.debt_due = 0; }
      if (p.smoke_prevent > 0) p.smoke_prevent = 0;

      const tTag = p.team === "red" ? "🔴红队 " : (p.team === "blue" ? "🔵蓝队 " : "");
      this.log(`━━━━ 第 ${this.turn_number} 回合：${tTag}${p.name} 的回合 ━━━━`, "turn");
      if (this.blood_moon_enabled && this.turn_number >= this.blood_moon_turn && !this._blood_moon_announced) {
        this._blood_moon_announced = true;
        this.log("🩸 血月降临！从第 12 回合起，所有造成的伤害额外 +1！", "damage");
      }

      if (p.temp_armor_loss > 0) {
        const lostA = Math.min(p.armor, p.temp_armor_loss);
        p.armor -= lostA;
        p.temp_armor_loss = 0;
        if (lostA > 0) this.log(`🛡️ ${p.name} 的临时护甲失效，失去 ${lostA} 点护甲。`);
      }
      if (p.temp_hp_loss > 0) {
        const amt = p.temp_hp_loss;
        p.temp_hp_loss = 0;
        this.loseHpDirect(p.id, amt, "临时生命到期");
        if (this.phase === "game_over") return;
        if (!p.alive) { this.endTurn(); return; }
      }

      const continueNormalStart = () => {
        if (p.skip_action_this_turn) this.log(`🚫 ${p.name} 受【乐不思蜀】影响，本回合将跳过行动阶段！`);

        const proceedEventDraw = () => {
          if (this.phase === "game_over") return;
          if (!p.alive) { this.endTurn(); return; }
          this._afterEventPending = true;
          if (p.stargaze_next) {
            p.stargaze_next = false;
            const drawn = [this.drawEventCard(), this.drawEventCard(), this.drawEventCard()].filter(Boolean);
            if (drawn.length > 1) {
              this.pushPending({
                type: "choose_option",
                player_id: p.id,
                title: "🔭 观星：选择本回合的事件牌",
                description: "你从事件牌堆摸出 3 张牌，选择其中 1 张触发：",
                options: drawn.map((e) => ({ value: e.uid, label: `【${e.name}】${e.effect}` })),
              }, (res) => {
                const chosen = drawn.find((e) => e.uid === res.choice) || drawn[0];
                drawn.forEach((e) => { if (e.uid !== chosen.uid) this.event_discard.push(e); });
                this._triggerEvent(p, chosen);
                this._pumpPendingQueue();
              });
              return;
            } else if (drawn.length === 1) {
              this._triggerEvent(p, drawn[0]);
              this._pumpPendingQueue();
              return;
            }
          }
          const ev = this.drawEventCard();
          if (ev) this._triggerEvent(p, ev);
          this._pumpPendingQueue();
        };

        if (p.hasAbility("ability_dongzuoruchao")) {
          this.requestDice(p.id, "动作如潮", (val) => {
            if (val === 6) {
              p.action_phases_left = 2;
              this.log(`⚡ ${p.name} 触发【动作如潮】掷出 6 点，本回合可进行两次行动阶段！`, "dice");
            } else {
              this.log(`⚡ ${p.name} 触发【动作如潮】掷出 ${val} 点，未获得额外行动阶段。`);
            }
            proceedEventDraw();
          });
        } else {
          proceedEventDraw();
        }
      };

      const mate = this.teammateOf(p.id);
      if (this.game_mode === "2v2" && mate && !mate.alive && p.team && !this.team_revived[p.team]) {
        this.pushPending({
          type: "choose_option",
          player_id: p.id,
          title: `✨ 2v2 队友复活：${mate.name}`,
          description: `你的队友【${mate.name}】已阵亡。是否跳过自身一整个回合将其以 2 生命、5 金币、保留原能力牌复活？（每队整局限 1 次）`,
          options: [
            { value: "revive", label: `✨ 跳过本回合，立即复活【${mate.name}】` },
            { value: "normal", label: "暂不复活，正常进行本回合" },
          ],
        }, (res) => {
          if (res.choice === "revive") {
            this.team_revived[p.team] = true;
            mate.alive = true;
            mate.hp = Math.min(2, mate.max_hp);
            mate.armor = 0;
            mate.coins = 5;
            mate.hand = [];
            mate.temp_hp_loss = 0;
            mate.temp_armor_loss = 0;
            mate.smoke_prevent = 0;
            mate.debt_due = 0;
            mate.debt_ready_this_turn = 0;
            mate.skip_action_next = false;
            mate.skip_action_this_turn = false;
            mate.sharp_bonus = 0;
            mate.lost_hp_since_last_turn = false;
            this.log(`✨ ${p.name} 跳过自身一整个回合，成功复活了队友【${mate.name}】！（2 生命、5 金币、保留原能力牌）`, "heal");
            this.endTurn();
          } else {
            continueNormalStart();
          }
        });
        return;
      }

      continueNormalStart();
    }

    _finishStartPhase() {
      if (this.checkGameOver()) return;
      const p = this.currentPlayer;
      if (!p.alive) { this.endTurn(); return; }
      if (p.hasAbility("ability_zili")) {
        this.log(`💼 ${p.name} 拥有【自立】，失去起始阶段固定收入。`);
      } else {
        this.gainCoins(p.id, 1, "起始阶段固定收入");
      }
      if (this.phase !== "shop") this.phase = "prepare";
      this.bump();
    }

    // ---------------- 30 张事件牌 ----------------
    _triggerEvent(p, ev) {
      this.current_event = ev;
      this.event_discard.push(ev);
      this.log(`📜 触发事件【${ev.name}】：${ev.effect}`, "event");
      const eid = ev.id;

      if (eid === "event_tianjianghengcai") { this.alivePlayers().forEach((pl) => this.gainCoins(pl.id, 1, "天降横财")); return; }
      if (eid === "event_yiwaizhicai") { this.gainCoins(p.id, 2, "意外之财"); return; }
      if (eid === "event_shikongmofa") { this.dealDamage(null, p.id, 1, "失控魔法"); return; }
      if (eid === "event_gushenzhushi") { this.alivePlayers().forEach((pl) => this.dealDamage(null, pl.id, 1, "古神注视")); return; }
      if (eid === "event_taoyuanjieyi") { this.alivePlayers().forEach((pl) => this.healHp(pl.id, 1, "桃园结义")); return; }
      if (eid === "event_xiangpiaopiao") { this.healHp(p.id, 1, "香飘飘热饮"); return; }
      if (eid === "event_fendian") {
        this.pushPending({
          type: "choose_option",
          player_id: p.id,
          title: "🏪 分店：选择要逛的商店",
          description: ev.flavor || "",
          event: ev,
          options: [
            { value: "random", label: "🏪 打开随机商店（3 道具 + 1 能力）" },
            { value: "basic", label: "🧰 打开基础商店（小刀 / 护甲 / 绷带）" },
          ],
        }, (res) => {
          if (res.choice === "basic") this._openBasicShop(p, "prepare", true);
          else this._openShop(p, "prepare", true);
        });
        return;
      }

      if (eid === "event_chubuqudefangjian") {
        const secretVal = randInt(1, 6);
        const isOdd = secretVal % 2 === 1;
        this.pushPending({
          type: "choose_option",
          multi: true,
          waiting_players: this.alivePlayers().map((pl) => pl.id),
          responses: {},
          title: "🚪 出不去的房间：猜测暗骰单双",
          description: "桌上掷出了一颗暗骰（不受任何效果影响），猜对获得 2 金币，猜错失去 2 金币！",
          event: ev,
          options: [
            { value: "odd", label: "猜单数（1, 3, 5）" },
            { value: "even", label: "猜双数（2, 4, 6）" },
          ],
        }, (res) => {
          const responses = res.responses || {};
          this._setLastDice({ player_id: p.id, player_name: "暗骰", value: secretVal, reason: "出不去的房间" });
          this.log(`🎲 暗骰揭晓：${secretVal} 点（${isOdd ? "单数" : "双数"}）！`, "dice");
          this.alivePlayers().forEach((pl) => {
            const g = (responses[pl.id] || {}).choice || "odd";
            if ((g === "odd" && isOdd) || (g === "even" && !isOdd)) this.gainCoins(pl.id, 2, "出不去的房间猜对");
            else this.loseCoins(pl.id, 2, "出不去的房间猜错");
          });
        });
        return;
      }

      if (eid === "event_paimaihui") {
        const alive = this.alivePlayers();
        const goods = alive.map(() => this.drawShopCard()).filter(Boolean);
        if (!goods.length) return;
        const maxCoins = Math.max(...alive.map((pl) => pl.coins));
        const startPl = alive.find((pl) => pl.coins === maxCoins);
        const startSeat = this.players.indexOf(startPl);
        const order = [];
        for (let off = 0; off < this.players.length; off++) {
          const pl = this.players[(startSeat + off) % this.players.length];
          if (pl.alive) order.push(pl.id);
        }
        const auctionStep = (idx) => {
          if (idx >= order.length || !goods.length) {
            goods.forEach((g) => this.discardCard(g));
            return;
          }
          const bidder = this.getPlayer(order[idx]);
          if (!bidder.alive) { auctionStep(idx + 1); return; }
          const opts = [{ value: "pass", label: "不购买，跳过" }];
          goods.forEach((c) => {
            opts.push({
              value: c.uid,
              label: `购买【${c.name}】（${c.cost} 金币）- ${c.effect}`,
              disabled: bidder.coins < c.cost,
            });
          });
          this.pushPending({
            type: "choose_option",
            player_id: bidder.id,
            title: `🔨 拍卖会（${bidder.name} 选购，当前 ${bidder.coins} 金币）`,
            description: "由金币最多者起顺时针选购 1 件展品：",
            event: ev,
            options: opts,
          }, (res) => {
            const ch = res.choice || "pass";
            if (ch !== "pass") {
              const ci = goods.findIndex((c) => c.uid === ch);
              if (ci >= 0 && bidder.coins >= goods[ci].cost) {
                const chosen = goods.splice(ci, 1)[0];
                bidder.coins -= chosen.cost;
                this.log(`🔨 拍卖会：${bidder.name} 花费 ${chosen.cost} 金币拍下【${chosen.name}】！`);
                this.giveCardToHand(bidder.id, chosen, "拍卖会");
              }
            }
            auctionStep(idx + 1);
          });
        };
        auctionStep(0);
        return;
      }

      this._triggerChoiceEvent(p, ev);
    }

    _triggerChoiceEvent(p, ev) {
      const eid = ev.id;
      const dmgCards = p.hand.filter((c) => DB.isDamageItem(c));
      const ge2Cards = p.hand.filter((c) => DB.isMaxDamageGe2(c));
      const ge3Cards = p.hand.filter((c) => (c.cost || 0) >= 3);
      const discLe4 = this.allDiscardCards().filter((c) => (c.cost || 0) <= 4);

      const ask = (options, handler) => {
        this.pushPending({
          type: "choose_option",
          player_id: p.id,
          title: `📜 事件：${ev.name}`,
          description: ev.flavor || "",
          event: ev,
          options,
        }, (res) => handler(res.choice || ""));
      };

      if (eid === "event_linshigong") {
        ask([
          { value: "1", label: "(1) 打工：本回合跳过行动阶段，获得 4 金币" },
          { value: "2", label: "(2) 安能摧眉折腰事权贵？" },
        ], (ch) => {
          if (ch === "1") { p.skip_action_this_turn = true; this.gainCoins(p.id, 4, "临时工打工"); }
          else this.log(`${p.name} 傲然拒绝了打工。`);
        });
      } else if (eid === "event_bingjing") {
        ask([
          { value: "1", label: "(1) 教训一下：弃置1张伤害道具牌，获得 4 金币", disabled: !dmgCards.length },
          { value: "2", label: "(2) 不跟傻子计较，转头离去" },
        ], (ch) => {
          if (ch === "1" && dmgCards.length) this._askDiscardCards(p, dmgCards, 1, 1, "弃置 1 张能造成伤害的道具牌", () => this.gainCoins(p.id, 4, "教训冰精"));
          else this.log(`${p.name} 转头离去。`);
        });
      } else if (eid === "event_lajihuishou") {
        ask([
          { value: "1", label: "(1) 随便淘点垃圾：弃置1张手牌并掷骰", disabled: !p.hand.length },
          { value: "2", label: "(2) 让老板找好货：花费2金币并掷骰", disabled: p.coins < 2 },
          { value: "3", label: "(3) 离开废品厂" },
        ], (ch) => {
          if (ch === "1" && p.hand.length) {
            this._askDiscardCards(p, p.hand, 1, 1, "弃置 1 张手牌来淘垃圾", () => {
              this.requestDice(p.id, "垃圾回收(淘垃圾)", (v) => {
                if (v === 1) this.gainCoins(p.id, 1, "垃圾回收-纸板");
                else if (v <= 4) this.gainCoins(p.id, 4, "垃圾回收-有用零件");
                else { this.gainCoins(p.id, 2, "垃圾回收-大货"); this._askPickFromDiscard(p, this.allDiscardCards(), "从弃牌堆选 1 张牌加入手牌"); }
              });
            });
          } else if (ch === "2" && p.coins >= 2) {
            this.loseCoins(p.id, 2, "垃圾回收找老板");
            this.requestDice(p.id, "垃圾回收(老板找货)", (v) => {
              if (v <= 2) this.log("垃圾回收：老板给了些完全没用的东西。");
              else if (v <= 5) this.gainCoins(p.id, 4, "垃圾回收-实诚老板");
              else this.increaseMaxArmor(p.id, 1, "垃圾回收-好装备");
            });
          }
        });
      } else if (eid === "event_waixingren") {
        ask([
          { value: "1", label: "(1) 接受改造：弃置所有能力牌，能力上限-1，能力牌可当任意手牌道具打出" },
          { value: "2", label: "(2) 逃跑" },
        ], (ch) => {
          if (ch === "1") {
            p.abilities.forEach((a) => this.discardCard(a));
            p.abilities = [];
            p.max_abilities = Math.max(0, p.max_abilities - 1);
            p.alien_mod = true;
            this.log(`👽 ${p.name} 接受外星人改造！能力上限降至 ${p.max_abilities}！`, "event");
          } else this.log(`${p.name} 逃离了手术台。`);
        });
      } else if (eid === "event_qiguaishangren") {
        ask([
          { value: "1", label: "(1) 购买神秘商品：花费 1 金币并掷骰", disabled: p.coins < 1 },
          { value: "2", label: "(2) 不做理会" },
        ], (ch) => {
          if (ch === "1" && p.coins >= 1) {
            this.loseCoins(p.id, 1, "奇怪商人");
            this.requestDice(p.id, "奇怪商人", (v) => {
              if (v <= 2) this.log("奇怪商人：买到一堆无用的垃圾。");
              else if (v <= 4) this.gainCoins(p.id, 3, "奇怪商人-珠宝");
              else if (p.hand.length && this.allDiscardCards().length) {
                this._askDiscardCards(p, p.hand, 0, 1, "神秘大奖：可弃置 1 张手牌换取弃牌堆 1 张牌", (d) => {
                  if (d.length) this._askPickFromDiscard(p, this.allDiscardCards(), "神秘大奖：从弃牌堆选 1 张牌加入手牌");
                });
              }
            });
          } else this.log(`${p.name} 未理会奇怪商人。`);
        });
      } else if (eid === "event_anquanbaoxiang") {
        ask([
          { value: "1", label: "(1) 打开宝箱：失去 1 生命，摸 1 张商店牌" },
          { value: "2", label: "(2) 谨慎离开：获得 1 金币" },
        ], (ch) => {
          if (ch === "1") {
            this.loseHpDirect(p.id, 1, "安全宝箱");
            if (p.alive) { const c = this.drawShopCard(); if (c) this.giveCardToHand(p.id, c, "安全宝箱"); }
          } else this.gainCoins(p.id, 1, "谨慎离开宝箱");
        });
      } else if (eid === "event_qiaokeli") {
        ask([
          { value: "1", label: "(1) 吃了：甜甜的，获得 1 枚巧克力标记（下次掷骰可 ±1）" },
          { value: "2", label: "(2) 扔了喂狗：无事发生" },
        ], (ch) => {
          if (ch === "1") { p.chocolate_tokens += 1; this.log(`🍫 ${p.name} 吃了金币巧克力，获得 1 枚巧克力标记！`, "event"); }
          else this.log(`🐶 ${p.name} 把巧克力扔了喂狗。`);
        });
      } else if (eid === "event_yingjiyiliaozhan") {
        ask([
          { value: "1", label: "(1) 接受治疗：花费 3 金币，恢复 1 生命", disabled: p.coins < 3 },
          { value: "2", label: "(2) 高级治疗：花费 6 金币，恢复 2 生命", disabled: p.coins < 6 },
          { value: "3", label: "(3) 还是算了" },
        ], (ch) => {
          if (ch === "1" && p.coins >= 3) { this.loseCoins(p.id, 3, "应急医疗站"); this.healHp(p.id, 1, "接受治疗"); }
          else if (ch === "2" && p.coins >= 6) { this.loseCoins(p.id, 6, "应急医疗站"); this.healHp(p.id, 2, "高级治疗"); }
          else this.log(`${p.name} 离开了医疗站。`);
        });
      } else if (eid === "event_canpofazhen") {
        ask([
          { value: "1", label: "(1) 启动法阵并掷骰（1-2回血 / 3-4摸牌 / 5-6受伤）" },
          { value: "2", label: "(2) 离开" },
        ], (ch) => {
          if (ch === "1") {
            this.requestDice(p.id, "残破法阵", (v) => {
              if (v <= 2) this.healHp(p.id, 1, "残破法阵");
              else if (v <= 4) { const c = this.drawShopCard(); if (c) this.giveCardToHand(p.id, c, "残破法阵"); }
              else this.dealDamage(null, p.id, 1, "残破法阵反噬");
            });
          } else this.log(`${p.name} 离开了残破法阵。`);
        });
      } else if (eid === "event_shenxiangcanguan") {
        ask([
          { value: "1", label: "(1) 吃成品：花费 3 金币，恢复 1 生命", disabled: p.coins < 3 },
          { value: "2", label: "(2) 吃实验品（免费）：掷骰决定后果" },
        ], (ch) => {
          if (ch === "1" && p.coins >= 3) { this.loseCoins(p.id, 3, "深巷餐馆"); this.healHp(p.id, 1, "吃成品"); }
          else {
            this.requestDice(p.id, "深巷餐馆实验品", (v) => {
              if (v <= 2) this.increaseMaxArmor(p.id, 1, "深巷餐馆实验品");
              else if (v <= 4) this.dealDamage(null, p.id, 1, "深巷餐馆实验品拉肚子");
              else this.healHp(p.id, 1, "深巷餐馆实验品意外美味");
            });
          }
        });
      } else if (eid === "event_shenshe") {
        ask([
          { value: "1", label: "(1) 健康长寿：花 3 金币恢复 1 生命", disabled: p.coins < 3 },
          { value: "2", label: "(2) 生意兴隆：花 3 金币摸 1 张商店牌", disabled: p.coins < 3 },
          { value: "3", label: "(3) 交通安全：花 2 金币获得 1 护甲", disabled: p.coins < 2 },
          { value: "4", label: "(4) 不迷信，转身离开" },
        ], (ch) => {
          if (ch === "1" && p.coins >= 3) { this.loseCoins(p.id, 3, "神社祈愿"); this.healHp(p.id, 1, "健康长寿祈愿"); }
          else if (ch === "2" && p.coins >= 3) { this.loseCoins(p.id, 3, "神社祈愿"); const c = this.drawShopCard(); if (c) this.giveCardToHand(p.id, c, "生意兴隆祈愿"); }
          else if (ch === "3" && p.coins >= 2) { this.loseCoins(p.id, 2, "神社祈愿"); this.gainArmor(p.id, 1, "交通安全祈愿"); }
          else this.log(`${p.name} 转身向山里走去。`);
        });
      } else if (eid === "event_jitan") {
        ask([
          { value: "1", label: "(1) 献出生命：生命上限-1，能力上限+1", disabled: p.max_hp <= 1 },
          { value: "2", label: "(2) 献上财富：花 4 金币从弃牌堆选1张价格≤4的牌", disabled: p.coins < 4 || !discLe4.length },
          { value: "3", label: "(3) 献出宝物：弃置1张价格≥3的手牌，获得 5 金币", disabled: !ge3Cards.length },
          { value: "4", label: "(4) 不求收获，无需付出" },
        ], (ch) => {
          if (ch === "1" && p.max_hp > 1) {
            p.max_hp -= 1;
            if (p.hp > p.max_hp) p.hp = p.max_hp;
            p.max_abilities += 1;
            this.log(`⛪ ${p.name} 献出生命，生命上限降至 ${p.max_hp}，能力上限升至 ${p.max_abilities}！`, "event");
          } else if (ch === "2" && p.coins >= 4 && discLe4.length) {
            this.loseCoins(p.id, 4, "祭坛献上财富");
            this._askPickFromDiscard(p, discLe4, "从弃牌堆选择 1 张价格 ≤ 4 的牌");
          } else if (ch === "3" && ge3Cards.length) {
            this._askDiscardCards(p, ge3Cards, 1, 1, "弃置 1 张价格 ≥ 3 的手牌", () => this.gainCoins(p.id, 5, "祭坛献出宝物"));
          } else this.log(`${p.name} 离开了祭坛。`);
        });
      } else if (eid === "event_kuihuabaodian") {
        ask([
          { value: "1", label: "(1) 练！：弃1张伤害道具牌并失1生命，此后每回合可花2金币出牌上限+1", disabled: !dmgCards.length },
          { value: "2", label: "(2) 传宗接代，抛弃此书" },
        ], (ch) => {
          if (ch === "1" && dmgCards.length) {
            this._askDiscardCards(p, dmgCards, 1, 1, "弃置 1 张伤害道具牌以练功", () => {
              this.loseHpDirect(p.id, 1, "修炼葵花宝典");
              if (p.alive) { p.kuihua_mod = true; this.log(`📕 ${p.name} 练成《葵花宝典》！`, "event"); }
            });
          } else this.log(`${p.name} 抛弃了《葵花宝典》。`);
        });
      } else if (eid === "event_cangbaotu") {
        ask([
          { value: "1", label: "(1) 拿走宝藏：摸商店牌直到价格 ≤ 4" },
          { value: "2", label: "(2) 复原并卖掉藏宝图：获得 3 金币" },
        ], (ch) => {
          if (ch === "1") {
            for (let t = 0; t < 30; t++) {
              const c = this.drawShopCard();
              if (!c) break;
              if ((c.cost || 0) <= 4) { this.giveCardToHand(p.id, c, "藏宝图宝藏"); break; }
              this.discardCard(c);
              this.log(`🗺️ 藏宝图摸到【${c.name}】（${c.cost}金 > 4），弃置重摸。`);
            }
          } else this.gainCoins(p.id, 3, "卖掉藏宝图");
        });
      } else if (eid === "event_jietouxiaofan") {
        ask([
          { value: "1", label: "(1) 买一些：花 3 金币摸 1 张商店牌", disabled: p.coins < 3 },
          { value: "2", label: "(2) 抢劫：弃 1 张伤害道具牌，摸 2 张商店牌", disabled: !dmgCards.length },
          { value: "3", label: "(3) 告诉警察叔叔：获得 2 金币" },
        ], (ch) => {
          if (ch === "1" && p.coins >= 3) { this.loseCoins(p.id, 3, "街头小贩买货"); const c = this.drawShopCard(); if (c) this.giveCardToHand(p.id, c, "街头小贩"); }
          else if (ch === "2" && dmgCards.length) {
            this._askDiscardCards(p, dmgCards, 1, 1, "弃置 1 张伤害道具牌抢劫小贩", () => {
              for (let i = 0; i < 2; i++) { const c = this.drawShopCard(); if (c) this.giveCardToHand(p.id, c, "抢劫小贩"); }
            });
          } else this.gainCoins(p.id, 2, "告诉警察叔叔");
        });
      } else if (eid === "event_xunlianrenou") {
        ask([
          { value: "1", label: "(1) 击打：弃1张最大伤害≥2的道具牌，得3金币并摸1张牌", disabled: !ge2Cards.length },
          { value: "2", label: "(2) 无视" },
        ], (ch) => {
          if (ch === "1" && ge2Cards.length) {
            this._askDiscardCards(p, ge2Cards, 1, 1, "弃置 1 张最大伤害 ≥ 2 的道具牌", () => {
              this.gainCoins(p.id, 3, "击破训练人偶");
              const c = this.drawShopCard();
              if (c) this.giveCardToHand(p.id, c, "训练人偶宝藏");
            });
          } else this.log(`${p.name} 无视了训练人偶。`);
        });
      } else if (eid === "event_xuyuanjing") {
        ask([
          { value: "1", label: "(1) 许愿：花 3 金币摸 1 张商店牌", disabled: p.coins < 3 },
          { value: "2", label: "(2) 捞钱：获得 3 金币" },
          { value: "3", label: "(3) 扔东西进去：弃 2 张手牌，摸 3 张商店牌", disabled: p.hand.length < 2 },
        ], (ch) => {
          if (ch === "1" && p.coins >= 3) { this.loseCoins(p.id, 3, "许愿井"); const c = this.drawShopCard(); if (c) this.giveCardToHand(p.id, c, "许愿井"); }
          else if (ch === "2") this.gainCoins(p.id, 3, "许愿井捞钱");
          else if (ch === "3" && p.hand.length >= 2) {
            this._askDiscardCards(p, p.hand, 2, 2, "选择 2 张手牌扔进许愿井", () => {
              for (let i = 0; i < 3; i++) { const c = this.drawShopCard(); if (c) this.giveCardToHand(p.id, c, "许愿井回礼"); }
            });
          }
        });
      } else if (eid === "event_duma") {
        ask([
          { value: "1", label: "(1) 押白马（至少2金）：1-4 赢半注（向下取整，至少+1），5-6 输掉", disabled: p.coins < 2 },
          { value: "2", label: "(2) 押黑马：1-2 赢全注，3-4 退本金，5-6 输掉", disabled: p.coins < 1 },
          { value: "3", label: "(3) 遵纪守法，拒绝赌博" },
        ], (ch) => {
          if (ch === "1" && p.coins >= 2) {
            this.pushPending({
              type: "choose_number",
              player_id: p.id,
              title: "🐎 赌马：押注白马",
              description: `请选择押注金币数量（2 ~ ${p.coins}）：`,
              min: 2,
              max: p.coins,
              default: Math.min(2, p.coins),
            }, (res) => {
              const bet = Math.max(2, Math.min(p.coins, parseInt(res.number || 2, 10)));
              p.coins -= bet;
              this.log(`🐎 ${p.name} 押注 ${bet} 金币在【白马】上！`);
              this.requestDice(p.id, "赌马(白马)", (v) => {
                if (v <= 4) { p.coins += bet; this.gainCoins(p.id, Math.max(1, Math.floor(bet / 2)), "押白马获胜(返本+盈利)"); }
                else this.log(`🐎 白马落败，${p.name} 失去了 ${bet} 金币。`);
              });
            }, true);
          } else if (ch === "2" && p.coins >= 1) {
            this.pushPending({
              type: "choose_number",
              player_id: p.id,
              title: "🐎 赌马：押注黑马",
              description: `请选择押注金币数量（1 ~ ${p.coins}）：`,
              min: 1,
              max: p.coins,
              default: Math.min(2, p.coins),
            }, (res) => {
              const bet = Math.max(1, Math.min(p.coins, parseInt(res.number || 1, 10)));
              p.coins -= bet;
              this.log(`🐎 ${p.name} 押注 ${bet} 金币在【黑马】上！`);
              this.requestDice(p.id, "赌马(黑马)", (v) => {
                if (v <= 2) { p.coins += bet; this.gainCoins(p.id, bet, "押黑马大胜(返本+盈利)"); }
                else if (v <= 4) { p.coins += bet; this.log(`🐎 赛场平局，退回 ${p.name} 所押的 ${bet} 金币。`); }
                else this.log(`🐎 黑马落败，${p.name} 失去了 ${bet} 金币。`);
              });
            }, true);
          } else this.log(`${p.name} 遵纪守法，拒绝了赌博。`);
        });
      } else if (eid === "event_yeshengmogu") {
        ask([
          { value: "1", label: "(1) 吃掉：掷骰 1-4 回 1 血，5-6 受 1 伤" },
          { value: "2", label: "(2) 卖掉：获得 2 金币" },
        ], (ch) => {
          if (ch === "1") {
            this.requestDice(p.id, "吃野生蘑菇", (v) => {
              if (v <= 4) this.healHp(p.id, 1, "野生蘑菇美味");
              else this.dealDamage(null, p.id, 1, "野生蘑菇中毒");
            });
          } else this.gainCoins(p.id, 2, "卖掉野生蘑菇");
        });
      } else if (eid === "event_xianjingxiang") {
        ask([
          { value: "1", label: "(1) 打开：失去 1 生命，摸 2 张商店牌" },
          { value: "2", label: "(2) 扔到路边" },
        ], (ch) => {
          if (ch === "1") {
            this.loseHpDirect(p.id, 1, "陷阱箱");
            if (p.alive) { for (let i = 0; i < 2; i++) { const c = this.drawShopCard(); if (c) this.giveCardToHand(p.id, c, "陷阱箱"); } }
          } else this.log(`${p.name} 把陷阱箱扔到了路边。`);
        });
      } else if (eid === "event_jihuan") {
        ask([
          { value: "1", label: "(1) 换几张：弃置任意张手牌，摸牌直到总价超过所弃牌", disabled: !p.hand.length },
          { value: "2", label: "(2) 败家玩意，不玩" },
        ], (ch) => {
          if (ch === "1" && p.hand.length) {
            this._askDiscardCards(p, p.hand, 1, p.hand.length, "选择要集换弃置的手牌", (disc) => {
              if (!disc.length) return;
              const targetVal = disc.reduce((s, c) => s + (c.cost || 0), 0);
              let gained = 0;
              const drawn = [];
              while (gained <= targetVal && drawn.length < 12) {
                const c = this.drawShopCard();
                if (!c) break;
                drawn.push(c);
                gained += c.cost || 0;
              }
              drawn.forEach((c) => this.giveCardToHand(p.id, c, "集换"));
            });
          } else this.log(`${p.name} 拒绝了集换。`);
        });
      }
    }

    _askDiscardCards(p, eligible, minSel, maxSel, desc, cb) {
      this.pushPending({
        type: "choose_cards",
        player_id: p.id,
        title: "选择弃置手牌",
        description: desc,
        cards: deepClone(eligible),
        min_select: minSel,
        max_select: maxSel,
      }, (res) => {
        const uids = res.card_uids || [];
        const discarded = [];
        uids.forEach((uid) => {
          const idx = p.hand.findIndex((c) => c.uid === uid);
          if (idx >= 0) {
            const d = p.hand.splice(idx, 1)[0];
            this.discardCard(d);
            discarded.push(d);
            this.log(`🗑️ ${p.name} 弃置了【${d.name}】。`);
          }
        });
        cb(discarded);
      }, true);
    }

    _askPickFromDiscard(p, pool, title) {
      if (!pool.length) { this.log("弃牌堆中没有可选卡牌。"); return; }
      const opts = pool.slice(-20).reverse().map((c) => ({
        value: c.uid,
        label: `【${c.name}】（${c.cost}金 · ${c.category === "ability" ? "能力" : "道具"}）${c.effect}`,
      }));
      this.pushPending({
        type: "choose_option",
        player_id: p.id,
        title,
        description: "请从弃牌堆中选择 1 张牌加入手牌：",
        options: opts,
      }, (res) => {
        for (const pile of [this.item_discard, this.ability_discard]) {
          const idx = pile.findIndex((c) => c.uid === res.choice);
          if (idx >= 0) { this.giveCardToHand(p.id, pile.splice(idx, 1)[0], "回收"); return; }
        }
      }, true);
    }

    // ---------------- 商店与准备阶段 ----------------
    _openShop(p, returnPhase = "action", isBranch = false) {
      this.phase = "shop";
      this.shop_type = "random";
      this.opened_shop_this_turn = true;
      this.shop_return_phase = returnPhase;
      p.shop_bought_count = 0;
      const itemCnt = p.hasAbility("ability_gouwuche") ? 4 : 3;
      this.shop_items = [];
      for (let i = 0; i < itemCnt; i++) {
        const c = this.drawItemCard();
        if (c) this.shop_items.push({ card: c, discount_half: false, sold: false });
      }
      const ab = this.drawAbilityCard();
      if (ab) this.shop_items.push({ card: ab, discount_half: false, sold: false });
      this.log(`🏪 ${p.name} 打开了随机商店${isBranch ? "（分店）" : ""}，展示 ${itemCnt} 张道具 + 1 张能力。`, "shop");
      this.bump();
    }

    _refreshBasicShopItems(p) {
      this.shop_items = BASIC_SHOP_CONFIG.map((cfg) => {
        const c = DB.makeInstance(cfg.id);
        const boughtN = p.basic_bought_counts[cfg.id] || 0;
        c.cost = cfg.base + boughtN * cfg.step;
        return {
          card: c,
          discount_half: false,
          sold: p.basic_bought_total >= 3,
          basic_id: cfg.id,
          base_price: cfg.base,
          step_price: cfg.step,
          bought_this_turn: boughtN,
        };
      });
    }

    _openBasicShop(p, returnPhase = "action", isBranch = false) {
      this.phase = "shop";
      this.shop_type = "basic";
      this.opened_shop_this_turn = true;
      this.shop_return_phase = returnPhase;
      p.basic_bought_total = 0;
      this._refreshBasicShopItems(p);
      this.log(`🧰 ${p.name} 打开了基础商店${isBranch ? "（分店）" : ""}（每次最多买 3 张，同名本回合递增加价）。`, "shop");
      this.bump();
    }

    getShopItemPrice(p, entry) {
      if (this.shop_type === "basic") return entry.card.cost || 0;
      let base = entry.card.cost || 0;
      if (entry.discount_half) base = Math.ceil(base / 2);
      if (p.hasAbility("ability_huiyuanka") && p.shop_bought_count === 1) base = Math.max(0, base - 2);
      return base;
    }

    actionPrepareEarn(pid) {
      if (this.phase !== "prepare" || this.currentPlayer.id !== pid || this.pending) return { ok: false, error: "当前无法赚钱" };
      const p = this.currentPlayer;
      this.gainCoins(p.id, p.hasAbility("ability_zili") ? 4 : 2, "准备阶段赚钱");
      this._enterActionPhase();
      this.bump();
      return { ok: true };
    }

    actionPrepareShop(pid) {
      if (this.phase !== "prepare" || this.currentPlayer.id !== pid || this.pending) return { ok: false, error: "当前无法打开随机商店" };
      this._openShop(this.currentPlayer, "action");
      return { ok: true };
    }

    actionPrepareBasicShop(pid) {
      if (this.phase !== "prepare" || this.currentPlayer.id !== pid || this.pending) return { ok: false, error: "当前无法打开基础商店" };
      this._openBasicShop(this.currentPlayer, "action");
      return { ok: true };
    }

    actionShopBuy(pid, cardUid) {
      if (this.phase !== "shop" || this.currentPlayer.id !== pid || this.pending) return { ok: false, error: "当前无法购买" };
      const p = this.currentPlayer;
      if (this.shop_type === "basic") {
        if (p.basic_bought_total >= 3) return { ok: false, error: "本次基础商店已达购买上限（最多 3 张）" };
        const entry = this.shop_items.find((e) => e.card.uid === cardUid || e.basic_id === cardUid);
        if (!entry) return { ok: false, error: "基础商品不存在" };
        const price = this.getShopItemPrice(p, entry);
        if (p.coins < price) return { ok: false, error: `金币不足（需要 ${price} 金币）` };
        p.coins -= price;
        const cid = entry.basic_id;
        p.basic_bought_counts[cid] = (p.basic_bought_counts[cid] || 0) + 1;
        p.basic_bought_total += 1;
        p.stats.cards_bought += 1;
        const bought = DB.makeInstance(cid);
        this.log(`🧰 ${p.name} 在基础商店花费 ${price} 金币购买了【${bought.name}】（${p.basic_bought_total}/3）！`, "shop");
        this.giveCardToHand(p.id, bought, "基础商店");
        this._refreshBasicShopItems(p);
        this.bump();
        return { ok: true };
      }

      const entry = this.shop_items.find((e) => e.card.uid === cardUid && !e.sold);
      if (!entry) return { ok: false, error: "商品不存在或已售罄" };
      const price = this.getShopItemPrice(p, entry);
      if (p.coins < price) return { ok: false, error: `金币不足（需要 ${price} 金币）` };
      p.coins -= price;
      entry.sold = true;
      p.shop_bought_count += 1;
      p.stats.cards_bought += 1;
      this.log(`🛍️ ${p.name} 花费 ${price} 金币购买了【${entry.card.name}】！`, "shop");
      this.giveCardToHand(p.id, entry.card, "随机商店");
      this.bump();
      return { ok: true };
    }

    actionShopRefresh(pid) {
      if (this.phase !== "shop" || this.shop_type !== "random" || this.currentPlayer.id !== pid || this.pending) return { ok: false, error: "当前无法刷新" };
      const p = this.currentPlayer;
      if (!p.hasAbility("ability_shuaxin") || p.used_refresh_this_turn || p.coins < 2) return { ok: false, error: "无法发动刷新" };
      p.coins -= 2;
      p.used_refresh_this_turn = true;
      this.shop_items.forEach((e) => { if (!e.sold) this.discardCard(e.card); });
      const itemCnt = p.hasAbility("ability_gouwuche") ? 4 : 3;
      this.shop_items = [];
      for (let i = 0; i < itemCnt; i++) {
        const c = this.drawItemCard();
        if (c) this.shop_items.push({ card: c, discount_half: false, sold: false });
      }
      const ab = this.drawAbilityCard();
      if (ab) this.shop_items.push({ card: ab, discount_half: false, sold: false });
      this.log(`🔄 ${p.name} 发动【刷新】花费 2 金币重抽随机商店！`, "shop");
      this.bump();
      return { ok: true };
    }

    actionShopClose(pid) {
      if (this.phase !== "shop" || this.currentPlayer.id !== pid || this.pending) return { ok: false, error: "当前无法离开商店" };
      if (this.shop_type === "random") {
        this.shop_items.forEach((e) => { if (!e.sold) this.discardCard(e.card); });
      }
      this.shop_items = [];
      if (this.shop_return_phase === "prepare") this.phase = "prepare";
      else this._enterActionPhase();
      this.bump();
      return { ok: true };
    }

    _enterActionPhase() {
      if (this.checkGameOver()) return;
      const p = this.currentPlayer;
      if (p.skip_action_this_turn) { this.log(`⏭️ ${p.name} 跳过本回合行动阶段。`); this.endTurn(); return; }
      this.phase = "action";
      this.bump();
    }

    actionEarn(pid) {
      if (this.phase !== "action" || this.currentPlayer.id !== pid || this.pending) return { ok: false, error: "当前无法赚钱" };
      const p = this.currentPlayer;
      if (p.item_plays_used > 0 || p.played_any_card_this_turn) return { ok: false, error: "本行动阶段已出牌，无法再赚钱" };
      this.gainCoins(p.id, p.hasAbility("ability_zili") ? 4 : 2, "行动阶段赚钱");
      this._finishOneActionPhase();
      return { ok: true };
    }

    actionEndAction(pid) {
      if (this.phase !== "action" || this.currentPlayer.id !== pid || this.pending) return { ok: false, error: "当前无法结束行动" };
      this._finishOneActionPhase();
      return { ok: true };
    }

    _finishOneActionPhase() {
      if (this.checkGameOver()) return;
      const p = this.currentPlayer;
      p.action_phases_left -= 1;
      if (p.action_phases_left > 0 && p.alive) {
        p.item_plays_used = 0;
        p.item_plays_limit = 1;
        this.log(`⚡ 【动作如潮】${p.name} 进入本回合第二次行动阶段！`, "turn");
        this.bump();
        return;
      }
      this.endTurn();
    }

    actionCorpseWhip(pid, targetPid) {
      if (this.game_mode !== "ffa") return { ok: false, error: "鞭尸仅在大乱斗模式可用" };
      if (this.phase !== "action" || this.currentPlayer.id !== pid || this.pending) return { ok: false, error: "仅可在行动阶段鞭尸" };
      const p = this.currentPlayer;
      if (p.used_corpse_whip_this_turn) return { ok: false, error: "本回合已进行过鞭尸" };
      const target = this.getPlayer(targetPid);
      if (!target || target.alive) return { ok: false, error: "只能对已阵亡的玩家鞭尸" };
      const dmgCards = p.hand.filter((c) => DB.isDamageItem(c));
      if (!dmgCards.length) return { ok: false, error: "手牌中没有带伤害的牌用于鞭尸" };
      this._askDiscardCards(p, dmgCards, 1, 1, `【鞭尸】选择 1 张带伤害的牌弃置，压制幽灵【${target.name}】2 回合（不计入出牌次数）`, (d) => {
        if (d.length) {
          p.used_corpse_whip_this_turn = true;
          target.ghost_silenced_turns = 2;
          target.stats.whipped_count += 1;
          this.log(`🪦 ${p.name} 弃置【${d[0].name}】对【${target.name}】进行了鞭尸！${target.name} 接下来 2 个幽灵回合无法攻击！`, "play");
        }
      });
      return { ok: true };
    }

    endTurn() {
      if (this.checkGameOver()) return;
      const p = this.currentPlayer;
      const finishAfterDiscard = () => {
        if (this.checkGameOver()) return;
        if (p.alive) {
          if (!p.played_any_card_this_turn && p.hasAbility("ability_guijia")) this.gainArmor(p.id, 1, "龟甲");
          if (p.debt_ready_this_turn > 0) {
            const debts = p.debt_ready_this_turn;
            p.debt_ready_this_turn = 0;
            for (let i = 0; i < debts; i++) {
              if (p.coins >= 4) this.loseCoins(p.id, 4, "偿还借贷");
              else {
                this.log(`🏦 ${p.name} 金币不足 4，无力偿还【借贷】，受到 1 点伤害！`, "damage");
                this.dealDamage(null, p.id, 1, "借贷违约");
                if (!p.alive || this.phase === "game_over") return;
              }
            }
          }
          p.lost_hp_since_last_turn = false;
        }
        if (this.checkGameOver()) return;
        this._advanceToNextPlayer();
      };

      if (p.alive && p.hand.length > 5) {
        this._checkHandOverflow(p.id, finishAfterDiscard);
        return;
      }
      finishAfterDiscard();
    }

    actionUseActiveAbility(pid, key) {
      if (this.currentPlayer.id !== pid || this.pending || this.phase === "game_over") return { ok: false, error: "当前无法发动" };
      const p = this.currentPlayer;
      if (key === "haste" && p.hasAbility("ability_jiasushu") && !p.used_haste_this_turn && p.coins >= 3) {
        p.coins -= 3; p.used_haste_this_turn = true; p.item_plays_limit += 1;
        this.log(`⚡ ${p.name} 发动【加速术】花费 3 金币，本回合出牌上限 +1！`);
        this.bump(); return { ok: true };
      }
      if (key === "kuihua" && p.kuihua_mod && !p.used_kuihua_this_turn && p.coins >= 2) {
        p.coins -= 2; p.used_kuihua_this_turn = true; p.item_plays_limit += 1;
        this.log(`📕 ${p.name} 运转【葵花宝典】花费 2 金币，本回合出牌上限 +1！`);
        this.bump(); return { ok: true };
      }
      if (key === "reforge" && p.hasAbility("ability_chongzhu") && !p.used_reforge_this_turn && p.hand.length > 0) {
        this._askDiscardCards(p, p.hand, 1, 1, "【重铸】选择 1 张手牌弃置并重摸 1 张商店牌", (d) => {
          if (d.length) {
            p.used_reforge_this_turn = true;
            const c = this.drawShopCard();
            if (c) this.giveCardToHand(p.id, c, "重铸");
          }
        });
        return { ok: true };
      }
      return { ok: false, error: "条件不满足" };
    }

    // ---------------- 出牌管线 ----------------
    _isCardFreeNow(p, card, effective = null) {
      const eff = effective || card;
      if (eff.category === "ability") return true;
      if (this.phase === "shop") return true;
      if (FREE_ACTION_ITEM_IDS.has(eff.id)) return true;
      if (eff.id === "item_bengdai" && !p.used_free_bandage_this_turn) return true;
      if (eff.id === "item_xiaodao" && p.free_xiaodao_remaining > 0) return true;
      if (p.free_card_uids.has(card.uid)) return true;
      return false;
    }

    canPlayCard(p, card) {
      if (p.blocked_card_uids.has(card.uid)) return [false, "此牌本回合被【不准】禁止打出"];
      const cid = card.id;
      if (this.phase === "shop") {
        if (cid === "item_jiedai") return [true, ""];
        if (cid === "item_zhekouquan") return this.shop_type === "random" ? [true, ""] : [false, "折扣券仅可在随机商店使用"];
        return [false, "商店阶段仅可打出借贷或折扣券"];
      }
      if (this.phase !== "action") return [false, "仅可在行动阶段出牌"];
      if (card.category === "ability") {
        const canEq = p.max_abilities > 0 && !p.hasAbility(cid);
        if (!canEq && !p.alien_mod) return [false, p.hasAbility(cid) ? "不能同时生效两张同名能力牌" : "能力上限为 0"];
        return [true, ""];
      }
      if (REACTION_ONLY_ITEM_IDS.has(cid) || SHOP_PHASE_ITEM_IDS.has(cid)) return [false, "当前时机不可打出"];
      if (cid === "item_dianju") {
        const nonBasic = p.hand.filter((c) => c.uid !== card.uid && DB.isNonBasicItem(c));
        if (nonBasic.length < 3) return [false, "【电锯】需要至少 3 张其他非基础道具牌用于弃置"];
      }
      if (["item_mofangzhe", "item_yinshuaji", "item_jiqvshengming"].includes(cid) && p.hand.length < 2) return [false, "需要至少 1 张其他手牌"];
      const isFree = this._isCardFreeNow(p, card);
      if (!isFree && p.item_plays_used >= p.item_plays_limit) return [false, "本阶段出牌次数已用尽"];
      return [true, ""];
    }

    actionPlayCard(pid, cardUid, asItemUid = null) {
      if (this.currentPlayer.id !== pid || this.pending || (this.phase !== "action" && this.phase !== "shop")) {
        return { ok: false, error: "当前无法出牌" };
      }
      const p = this.currentPlayer;
      const card = p.hand.find((c) => c.uid === cardUid);
      if (!card) return { ok: false, error: "手牌不存在" };
      let mimic = asItemUid ? p.hand.find((c) => c.uid === asItemUid && c.uid !== cardUid) : null;
      const [ok, err] = this.canPlayCard(p, card);
      if (!ok) return { ok: false, error: err };

      if (card.id === "item_mofangzhe" && !mimic) {
        const others = p.hand.filter((c) => c.uid !== card.uid && !REACTION_ONLY_ITEM_IDS.has(c.id) && !SHOP_PHASE_ITEM_IDS.has(c.id));
        if (!others.length) return { ok: false, error: "没有可模仿的手牌" };
        this.pushPending({
          type: "choose_cards",
          player_id: pid,
          title: "🎭 模仿者：选择要模仿的手牌",
          description: "选择 1 张其他手牌，将【模仿者】视为该牌打出：",
          cards: deepClone(others),
          min_select: 1,
          max_select: 1,
        }, (res) => {
          const uids = res.card_uids || [];
          if (uids.length) this.actionPlayCard(pid, cardUid, uids[0]);
        });
        return { ok: true };
      }

      if (p.alien_mod && card.category === "ability" && !mimic) {
        const items = p.hand.filter((c) => DB.isPlayableNonAbility(c) && !REACTION_ONLY_ITEM_IDS.has(c.id) && !SHOP_PHASE_ITEM_IDS.has(c.id));
        if (items.length) {
          const opts = [];
          if (p.max_abilities > 0 && !p.hasAbility(card.id)) opts.push({ value: "equip", label: `正常装备能力牌【${card.name}】` });
          items.forEach((it) => opts.push({ value: it.uid, label: `👽 外星人改造：视为【${it.name}】打出` }));
          this.pushPending({
            type: "choose_option",
            player_id: pid,
            title: "👽 外星人改造出牌选择",
            description: `选择如何打出【${card.name}】：`,
            options: opts,
          }, (res) => {
            const ch = res.choice || "equip";
            if (ch === "equip") this._commitPlayCard(p, card, null);
            else this._commitPlayCard(p, card, p.hand.find((c) => c.uid === ch) || null);
          });
          return { ok: true };
        }
      }

      this._commitPlayCard(p, card, mimic);
      return { ok: true };
    }

    _commitPlayCard(p, card, mimic) {
      const doubleEffect = p.hasAbility("ability_13dian") && p.handTotalCost() === 13;
      const eff = mimic || card;
      const effIsNonAbility = DB.isPlayableNonAbility(eff);
      let usedPlaySlot = false, usedFreeBandage = false, usedFreeXiaodao = false;
      const prevPlayedAny = p.played_any_card_this_turn;

      if (effIsNonAbility && this.phase !== "shop") {
        if (FREE_ACTION_ITEM_IDS.has(eff.id) || p.free_card_uids.has(card.uid)) {
          /* free */
        } else if (eff.id === "item_bengdai" && !p.used_free_bandage_this_turn) {
          p.used_free_bandage_this_turn = true;
          usedFreeBandage = true;
        } else if (eff.id === "item_xiaodao" && p.free_xiaodao_remaining > 0) {
          p.free_xiaodao_remaining -= 1;
          usedFreeXiaodao = true;
        } else {
          p.item_plays_used += 1;
          usedPlaySlot = true;
        }
      }

      const ci = p.hand.indexOf(card);
      if (ci >= 0) p.hand.splice(ci, 1);
      p.played_any_card_this_turn = true;
      p.stats.cards_played += 1;
      this._active_play_card = eff;
      this._play_seq += 1;
      this.recent_plays.push({
        seq: this._play_seq,
        turn: this.turn_number,
        player_id: p.id,
        player_name: p.name,
        target_id: null,
        target_name: null,
        card: {
          id: eff.id,
          uid: card.uid || eff.uid || "",
          name: eff.name,
          image: eff.image || "",
          category: eff.category || "item",
          cost: eff.cost || 0,
          effect: eff.effect || "",
        },
      });
      if (this.recent_plays.length > 5) this.recent_plays = this.recent_plays.slice(-5);

      this.log(mimic ? `🃏 ${p.name} 打出【${card.name}】（视为【${mimic.name}】）！` : `🃏 ${p.name} 打出【${card.name}】！`, "play");
      if (doubleEffect) this.log(`✨ ${p.name} 手牌总价值恰好为 13，触发【13点】——此牌生效两次！`, "event");

      const counters = this.enemyAlivePlayers(p.id).filter((op) =>
        op.hand.some((c) => c.id === "item_buzhun" && !op.blocked_card_uids.has(c.uid))
      );

      const resolveNotCountered = () => {
        if (!effIsNonAbility) {
          this._equipAbility(p, card);
          this._offerMemoryReturn(p, card);
        } else {
          this.discardCard(card);
          this._resolveItemEffect(p, card, eff, doubleEffect ? 2 : 1);
          this._triggerAfterItemPlayed(p, card, eff, false);
        }
        if (["prepare", "shop", "action"].includes(this.phase) && !this.pending && !this.currentPlayer.alive) {
          this._advanceToNextPlayer();
        }
      };

      if (!counters.length) { resolveNotCountered(); this.bump(); return; }

      const askCounter = (idx) => {
        if (idx >= counters.length) { resolveNotCountered(); return; }
        const op = counters[idx];
        if (!op.alive) { askCounter(idx + 1); return; }
        const bz = op.hand.find((c) => c.id === "item_buzhun" && !op.blocked_card_uids.has(c.uid));
        if (!bz) { askCounter(idx + 1); return; }
        this.pushPending({
          type: "choose_option",
          player_id: op.id,
          title: "🚫 打出【不准】反制？",
          description: `${p.name} 打出了【${eff.name}】（${eff.effect}），是否打出【不准】取消并退回手牌？`,
          options: [
            { value: "counter", label: "打出【不准】反制！" },
            { value: "pass", label: "放行" },
          ],
        }, (res) => {
          if (res.choice === "counter") {
            const bi = op.hand.indexOf(bz);
            if (bi >= 0) op.hand.splice(bi, 1);
            this.discardCard(bz);
            if (usedPlaySlot) p.item_plays_used = Math.max(0, p.item_plays_used - 1);
            if (usedFreeBandage) p.used_free_bandage_this_turn = false;
            if (usedFreeXiaodao) p.free_xiaodao_remaining += 1;
            p.played_any_card_this_turn = prevPlayedAny;
            p.hand.push(card);
            p.blocked_card_uids.add(card.uid);
            op.stats.counters_used += 1;
            this.log(`🚫 ${op.name} 打出【不准】！取消了 ${p.name} 的【${card.name}】并将其退回手牌（不计入出牌次数，本回合无法再次打出）。`, "play");
            this._triggerAfterItemPlayed(op, bz, null, true);
          } else {
            askCounter(idx + 1);
          }
        }, true);
      };
      askCounter(0);
      this.bump();
    }

    _equipAbility(p, card) {
      if (p.hasAbility(card.id)) { this.discardCard(card); return; }
      if (p.max_abilities <= 0) { this.discardCard(card); return; }
      if (p.abilities.length < p.max_abilities) {
        p.abilities.push(card);
        this.log(`🌟 ${p.name} 装备了能力牌【${card.name}】！`, "play");
      } else {
        this.pushPending({
          type: "choose_option",
          player_id: p.id,
          title: "能力牌已达上限",
          description: `你已装备 ${p.abilities.length}/${p.max_abilities} 张能力牌，请选择要替换掉的旧能力牌：`,
          options: p.abilities.map((a) => ({ value: a.uid, label: `替换【${a.name}】(${a.effect})` })),
        }, (res) => {
          const idx = p.abilities.findIndex((a) => a.uid === res.choice);
          if (idx >= 0) {
            const old = p.abilities.splice(idx, 1)[0];
            this.discardCard(old);
            p.abilities.push(card);
            this.log(`🌟 ${p.name} 用【${card.name}】替换了旧能力【${old.name}】！`, "play");
          } else this.discardCard(card);
        });
      }
    }

    _triggerAfterItemPlayed(p, realCard, effective, fromReaction) {
      const eff = effective || realCard;
      if (p.alive && p.hasAbility("ability_fanli")) this.gainCoins(p.id, 1, "返利");
      this.enemyAlivePlayers(p.id).forEach((op) => {
        if (op.hasAbility("ability_peng") && op.hand.some((c) => c.id === eff.id)) {
          const copy = DB.makeInstance(eff.id);
          this.log(`🀄 ${op.name} 触发【碰！】，获得一张【${eff.name}】！`, "event");
          this.giveCardToHand(op.id, copy, "碰！");
        }
      });
      if (!fromReaction) this._offerMemoryReturn(p, realCard);
    }

    _offerMemoryReturn(p, card) {
      if (!p.alive || !p.hasAbility("ability_huiyi")) return;
      const cost = (card.cost || 0) + 2;
      const isBasic = DB.isBasicCard(card);
      const inDisc = this.item_discard.includes(card) || this.ability_discard.includes(card);
      if (p.coins < cost || (!isBasic && !inDisc)) return;
      this.pushPending({
        type: "choose_option",
        player_id: p.id,
        title: "💭 发动【回忆】？",
        description: `是否花费 ${cost} 金币将刚打出的【${card.name}】返回手牌？`,
        options: [
          { value: "yes", label: `花费 ${cost} 金币收回【${card.name}】` },
          { value: "no", label: "不用了" },
        ],
      }, (res) => {
        if (res.choice === "yes" && p.coins >= cost) {
          if (isBasic) {
            p.coins -= cost;
            this.log(`💭 ${p.name} 发动【回忆】花费 ${cost} 金币，将【${card.name}】收回手牌！`, "play");
            this.giveCardToHand(p.id, DB.makeInstance(card.id), "回忆");
          } else if (this.removeFromDiscard(card)) {
            p.coins -= cost;
            this.log(`💭 ${p.name} 发动【回忆】花费 ${cost} 金币，将【${card.name}】收回手牌！`, "play");
            this.giveCardToHand(p.id, card, "回忆");
          }
        }
      });
    }

    _resolveItemEffect(p, realCard, card, times = 1) {
      const runTimes = (rem, mult = 1) => {
        if (rem <= 0 || !p.alive || this.phase === "game_over") return;
        this._executeSingleItem(p, card, mult, () => runTimes(rem - 1, mult));
      };
      if (DB.isDamageItem(card) && p.hasAbility("ability_juwuqidashi")) {
        this.pushPending({
          type: "choose_option",
          player_id: p.id,
          title: "🪓 发动【巨武器大师】？",
          description: `你打出了伤害牌【${card.name}】。掷骰 4-6 伤害翻倍，1-3 此牌无效：`,
          options: [
            { value: "roll", label: "掷骰赌翻倍（4-6翻倍 / 1-3无效）" },
            { value: "normal", label: "稳定打出（不掷骰）" },
          ],
        }, (res) => {
          if (res.choice === "roll") {
            this.requestDice(p.id, "巨武器大师", (v) => {
              if (v >= 4) { this.log(`🪓 【巨武器大师】掷出 ${v} 点，伤害翻倍！`, "damage"); runTimes(times, 2); }
              else this.log(`🪓 【巨武器大师】掷出 ${v} 点，此牌无效！`, "dice");
            });
          } else runTimes(times, 1);
        }, true);
      } else {
        runTimes(times, 1);
      }
    }

    _recordPlayTarget(actorId, targetId) {
      if (!targetId || !this.recent_plays.length) return;
      const tp = this.playerMap[targetId];
      if (!tp) return;
      for (let i = this.recent_plays.length - 1; i >= 0; i--) {
        const item = this.recent_plays[i];
        if (item.player_id === actorId && item.turn === this.turn_number) {
          if (!item.target_name) {
            item.target_id = tp.id;
            item.target_name = tp.name;
          } else if (!item.target_name.includes(tp.name)) {
            item.target_name = `${item.target_name}、${tp.name}`;
          }
          break;
        }
      }
    }

    _askSingleTarget(p, title, cb) {
      const targets = this.enemyAlivePlayers(p.id);
      if (!targets.length) { cb(null); return; }
      if (targets.length === 1) { this._recordPlayTarget(p.id, targets[0].id); cb(targets[0].id); return; }
      this.pushPending({
        type: "choose_option",
        target_pick: true,
        preview_card_id: this._active_play_card ? this._active_play_card.id : null,
        player_id: p.id,
        title,
        description: "请选择 1 名目标玩家：",
        options: targets.map((t) => ({ value: t.id, label: `${t.name}（❤️${t.hp}/${t.max_hp} 🛡️${t.armor} 💰${t.coins}）` })),
      }, (res) => { this._recordPlayTarget(p.id, res.choice); cb(res.choice); }, true);
    }

    _askMultiTargets(p, candidates, count, title, cb) {
      const chosen = [];
      const pickNext = () => {
        if (chosen.length >= count) { cb(chosen); return; }
        const rem = candidates.filter((c) => !chosen.includes(c.id));
        if (!rem.length) { cb(chosen); return; }
        this.pushPending({
          type: "choose_option",
          target_pick: true,
          preview_card_id: this._active_play_card ? this._active_play_card.id : null,
          player_id: p.id,
          title: `${title}（第 ${chosen.length + 1}/${count} 个）`,
          description: "请选择目标玩家：",
          options: rem.map((t) => ({ value: t.id, label: `${t.name}（❤️${t.hp}/${t.max_hp} 🛡️${t.armor}）` })),
        }, (res) => { this._recordPlayTarget(p.id, res.choice); chosen.push(res.choice); pickNext(); }, true);
      };
      pickNext();
    }

    _hitList(srcPid, tids, dmg, reason, done) {
      const step = (i) => {
        if (i >= tids.length || this.phase === "game_over") { done(); return; }
        this.dealDamage(srcPid, tids[i], dmg, reason, false, i === 0, () => step(i + 1));
      };
      step(0);
    }

    _executeSingleItem(p, card, mult, done) {
      const cid = card.id;
      if (cid === "item_xiaodao") this._askSingleTarget(p, "小刀：选择攻击目标", (t) => t ? this.dealDamage(p.id, t, 1 * mult, "小刀", false, true, done) : done());
      else if (cid === "item_bengdai") { this.healHp(p.id, 1, "绷带"); done(); }
      else if (cid === "item_hujia") { this.gainArmor(p.id, 1, "护甲"); done(); }
      else if (cid === "item_yuandun") { this.gainArmor(p.id, 2, "圆盾"); done(); }
      else if (cid === "item_linshishengming") { this.healHp(p.id, 2, "临时生命"); p.temp_hp_loss += 2; done(); }
      else if (cid === "item_yanwu") { p.smoke_prevent += 1; this.log(`🐉 ${p.name} 召唤烟雾，下个回合开始前可防止 1 次伤害！`, "armor"); done(); }
      else if (cid === "item_shafang") { const b = p.armor; this.gainArmor(p.id, 1, "沙防掩义手"); if (p.armor > b) p.temp_armor_loss += 1; done(); }
      else if (cid === "item_jiedai") { this.gainCoins(p.id, 3, "借贷"); p.debt_due += 1; this.log(`🏦 ${p.name} 下个回合结束时需偿还 4 金币。`); done(); }
      else if (cid === "item_zhekouquan") {
        const avail = this.shop_items.filter((e) => !e.sold);
        if (!avail.length) { done(); return; }
        this.pushPending({
          type: "choose_option",
          player_id: p.id,
          title: "🏷️ 折扣券：选择一件商品半价",
          description: "使该商品价格减半（向上取整）：",
          options: avail.map((e) => ({ value: e.card.uid, label: `【${e.card.name}】原价 ${e.card.cost} → ${Math.ceil(e.card.cost / 2)}` })),
        }, (res) => {
          avail.forEach((e) => { if (e.card.uid === res.choice) e.discount_half = true; });
          this.log(`🏷️ ${p.name} 使用了【折扣券】！`, "shop");
          done();
        }, true);
      } else if (cid === "item_longduan") {
        this.otherAlivePlayers(p.id).forEach((op) => {
          const paid = this.loseCoins(op.id, 2, "垄断上交");
          if (paid > 0) this.gainCoins(p.id, paid, "垄断收取");
        });
        done();
      } else if (cid === "item_zhadan") {
        this._hitList(p.id, this.alivePlayers().map((pl) => pl.id), 1 * mult, "炸弹", done);
      } else if (cid === "item_dianju") {
        const eligible = p.hand.filter((c) => DB.isNonBasicItem(c));
        if (eligible.length < 3) { this.log(`🪚 ${p.name} 非基础道具不足 3 张，【电锯】未能发动。`); done(); return; }
        this._askDiscardCards(p, eligible, 3, eligible.length, "【电锯】选择至少 3 张非基础道具牌弃置（弃 3 打 3，每多弃 1 张 +1 伤）", (disc) => {
          if (disc.length < 3) { done(); return; }
          const total = disc.length * mult;
          this.log(`🪚 ${p.name} 弃置 ${disc.length} 张道具牌启动【电锯】，即将造成 ${total} 点伤害！`, "damage");
          this._askSingleTarget(p, `电锯：选择目标造成 ${total} 点伤害`, (t) => t ? this.dealDamage(p.id, t, total, "电锯", false, true, done) : done());
        });
      } else if (cid === "item_guanxing") { p.stargaze_next = true; this.log(`🔭 ${p.name} 启动【观星】，下次摸事件牌将 3 选 1！`); done(); }
      else if (cid === "item_dubo") { this.requestDice(p.id, "读博", (v) => { this.gainCoins(p.id, v, "读博"); done(); }); }
      else if (cid === "item_modaoshi") { p.sharp_bonus += 1; this.log(`🔪 ${p.name} 使用【磨刀石】，下一次造成伤害 +1！`); done(); }
      else if (cid === "item_neihejiasu") { p.item_plays_limit += 1; this.log(`⚡ ${p.name} 使用【内核加速】，本回合出牌上限 +1！`); done(); }
      else if (cid === "item_yishibishou") {
        const bd = p.lost_hp_since_last_turn ? 2 : 1;
        this._askSingleTarget(p, `仪式匕首：选择目标（造成 ${bd * mult} 伤）`, (t) => t ? this.dealDamage(p.id, t, bd * mult, "仪式匕首", false, true, done) : done());
      } else if (cid === "item_wangzhesangzhong") {
        this._askSingleTarget(p, "亡者丧钟：选择攻击目标", (t) => {
          if (!t) { done(); return; }
          const tp = this.getPlayer(t);
          this.dealDamage(p.id, t, (tp.hp < tp.max_hp ? 2 : 1) * mult, "亡者丧钟", false, true, done);
        });
      } else if (cid === "item_cijian") {
        this._askSingleTarget(p, "刺剑：选择目标造成 2 次 1 点伤害", (t) => {
          if (!t) { done(); return; }
          this.dealDamage(p.id, t, 1 * mult, "刺剑(第1击)", false, true, () => this.dealDamage(p.id, t, 1 * mult, "刺剑(第2击)", false, true, done));
        });
      } else if (cid === "item_kuojian") {
        const others = this.enemyAlivePlayers(p.id);
        if (others.length <= 2) this._hitList(p.id, others.map((o) => o.id), 1 * mult, "阔剑", done);
        else this._askMultiTargets(p, others, 2, "阔剑：选择 2 名目标", (tids) => this._hitList(p.id, tids, 1 * mult, "阔剑", done));
      } else if (cid === "item_jujian") {
        this.requestDice(p.id, "巨剑", (v) => {
          const others = this.enemyAlivePlayers(p.id);
          const actual = Math.min(Math.ceil(v / 2), others.length);
          this.log(`🗡️ 【巨剑】掷出 ${v} 点，可对 ${actual} 名目标造成 ${1 * mult} 点伤害！`);
          if (actual >= others.length) this._hitList(p.id, others.map((o) => o.id), 1 * mult, "巨剑", done);
          else this._askMultiTargets(p, others, actual, `巨剑：选择 ${actual} 名目标`, (tids) => this._hitList(p.id, tids, 1 * mult, "巨剑", done));
        });
      } else if (cid === "item_shuangrenjian") {
        this.requestDice(p.id, "双刃剑", (v) => {
          if (v === 1) this.dealDamage(p.id, p.id, 1, "双刃剑反伤", false, false, () => this._askSingleTarget(p, "双刃剑：选择目标", (t) => t ? this.dealDamage(p.id, t, 1 * mult, "双刃剑", false, true, done) : done()));
          else this._askSingleTarget(p, "双刃剑：选择目标", (t) => t ? this.dealDamage(p.id, t, (v === 6 ? 2 : 1) * mult, "双刃剑", false, true, done) : done());
        });
      } else if (cid === "item_shuangrenjujian") {
        this.requestDice(p.id, "双刃巨剑", (v) => {
          const others = this.otherAlivePlayers(p.id).map((o) => o.id);
          if (v === 1) this.dealDamage(p.id, p.id, 1, "双刃巨剑反伤", false, false, done);
          else this.dealDamage(p.id, p.id, 1, "双刃巨剑反伤", false, false, () => this._hitList(p.id, others, (v >= 5 ? 2 : 1) * mult, "双刃巨剑", done));
        });
      } else if (cid === "item_kexuelao") {
        const maxD = Math.min(3, Math.floor(p.coins / 3));
        if (maxD <= 0) { this.log(`🧪 ${p.name} 金币不足 3，【科学佬】未能造成伤害。`); done(); return; }
        const opts = [];
        for (let k = 1; k <= maxD; k++) opts.push({ value: String(k), label: `花费 ${k * 3} 金币，造成 ${k * mult} 点伤害` });
        this.pushPending({
          type: "choose_option",
          player_id: p.id,
          title: "🧪 科学佬：选择投入金币",
          description: "每 3 金币造成 1 点伤害，至多 3 点：",
          options: opts,
        }, (res) => {
          const k = parseInt(res.choice || "1", 10);
          this.loseCoins(p.id, k * 3, "科学佬");
          this._askSingleTarget(p, `科学佬：选择目标造成 ${k * mult} 伤`, (t) => t ? this.dealDamage(p.id, t, k * mult, "科学佬", false, true, done) : done());
        }, true);
      } else if (cid === "item_lunpandu") {
        const alive = this.alivePlayers();
        const rollNext = (i) => {
          if (i >= alive.length || this.phase === "game_over") { done(); return; }
          const pl = alive[i];
          if (!pl.alive) { rollNext(i + 1); return; }
          this.requestDice(pl.id, "轮盘赌", (v) => {
            if (v <= 2) this.dealDamage(p.id, pl.id, 1 * mult, "轮盘赌中弹", false, false, () => rollNext(i + 1));
            else rollNext(i + 1);
          });
        };
        rollNext(0);
      } else if (cid === "item_lebusishu") {
        this._askSingleTarget(p, "乐不思蜀：选择目标玩家", (t) => {
          if (!t) { done(); return; }
          const tp = this.getPlayer(t);
          this.requestDice(tp.id, "乐不思蜀判定", (v) => {
            if (v !== 1) { tp.skip_action_next = true; this.log(`🚫 ${tp.name} 掷出 ${v} 点，下回合跳过行动阶段！`); }
            else this.log(`🎉 ${tp.name} 掷出 1 点，挣脱了【乐不思蜀】！`);
            done();
          });
        });
      } else if (cid === "item_pindian") {
        this._askSingleTarget(p, "拼点：选择拼点对象", (t) => {
          if (!t) { done(); return; }
          const tp = this.getPlayer(t);
          this.requestDice(p.id, "拼点(发起)", (v1) => {
            this.requestDice(tp.id, "拼点(防守)", (v2) => {
              if (v1 > v2) this.dealDamage(p.id, tp.id, 1 * mult, `拼点(${v1} vs ${v2})`, false, true, done);
              else if (v2 > v1) this.dealDamage(tp.id, p.id, 1, `拼点反噬(${v1} vs ${v2})`, false, true, done);
              else { this.log(`🤝 拼点平局（${v1} vs ${v2}），无事发生。`); done(); }
            });
          });
        });
      } else if (cid === "item_caiquan") {
        this._askSingleTarget(p, "猜拳：选择猜拳对象", (t) => {
          if (!t) { done(); return; }
          const tp = this.getPlayer(t);
          this.pushPending({
            type: "choose_option",
            multi: true,
            waiting_players: [p.id, tp.id],
            responses: {},
            title: `✊ 猜拳对决：${p.name} vs ${tp.name}`,
            description: `${tp.name} 胜则获 2 金币，负则受 1 点伤害！请选择出拳：`,
            options: [
              { value: "rock", label: "✊ 石头" },
              { value: "scissors", label: "✌️ 剪刀" },
              { value: "paper", label: "✋ 布" },
            ],
          }, (res) => {
            const resp = res.responses || {};
            const c1 = (resp[p.id] || {}).choice || "rock";
            const c2 = (resp[tp.id] || {}).choice || "rock";
            const names = { rock: "✊石头", scissors: "✌️剪刀", paper: "✋布" };
            this.log(`✊ 猜拳揭晓：${p.name} 出 ${names[c1]}，${tp.name} 出 ${names[c2]}！`);
            if (c1 === c2) { this.log("🤝 猜拳平局！"); done(); }
            else if ((c1 === "rock" && c2 === "scissors") || (c1 === "scissors" && c2 === "paper") || (c1 === "paper" && c2 === "rock")) {
              this.dealDamage(p.id, tp.id, 1 * mult, "猜拳落败", false, true, done);
            } else { this.gainCoins(tp.id, 2, "猜拳获胜"); done(); }
          }, true);
        });
      } else if (cid === "item_jiqvshengming") {
        if (!p.hand.length) { done(); return; }
        this._askDiscardCards(p, p.hand, 1, 1, "【汲取生命】弃置 1 张手牌恢复 1 生命", () => { this.healHp(p.id, 1, "汲取生命"); done(); });
      } else if (cid === "item_zhiliaocanjuan") {
        this.requestDice(p.id, "治疗残卷", (v) => {
          if (v <= 2) {
            if (p.hand.length) this._askDiscardCards(p, p.hand, 1, 1, "治疗残卷(1-2)：弃置 1 张手牌恢复 1 生命", () => { this.healHp(p.id, 1, "治疗残卷"); done(); });
            else { this.log("治疗残卷：无手牌可弃，无效。"); done(); }
          } else if (v <= 4) { this.healHp(p.id, 1, "治疗残卷"); done(); }
          else {
            if (p.hand.length) this._askDiscardCards(p, p.hand, 1, 1, "治疗残卷(5-6)：弃置 1 张手牌恢复 2 生命", () => { this.healHp(p.id, 2, "治疗残卷"); done(); });
            else { this.log("治疗残卷：无手牌可弃，无效。"); done(); }
          }
        });
      } else if (cid === "item_jiaohuan") {
        const aliveWithHand = this.alivePlayers().filter((pl) => pl.hand.length > 0);
        if (aliveWithHand.length < 2) { this.log("🔄 【交换】有效玩家不足，无事发生。"); done(); return; }
        const perOpts = {};
        aliveWithHand.forEach((pl) => {
          perOpts[pl.id] = pl.hand.map((c) => ({ value: c.uid, label: `【${c.name}】（${c.cost}金）` }));
        });
        this.pushPending({
          type: "choose_option",
          multi: true,
          waiting_players: aliveWithHand.map((pl) => pl.id),
          responses: {},
          title: "🔄 交换：选择 1 张手牌交给下一顺位",
          description: "所有玩家同时选择 1 张手牌传给下一顺位玩家：",
          per_player_options: perOpts,
          options: [],
        }, (res) => {
          const resp = res.responses || {};
          const order = this.alivePlayers();
          const giving = {};
          order.forEach((pl) => {
            if (pl.hand.length) {
              const uid = (resp[pl.id] || {}).choice;
              const idx = pl.hand.findIndex((c) => c.uid === uid);
              giving[pl.id] = pl.hand.splice(idx >= 0 ? idx : 0, 1)[0];
            }
          });
          order.forEach((pl, i) => {
            if (giving[pl.id]) {
              const nxt = order[(i + 1) % order.length];
              nxt.hand.push(giving[pl.id]);
              this.log(`🔄 ${pl.name} 将 1 张手牌交给了 ${nxt.name}。`);
            }
          });
          done();
        }, true);
      } else if (cid === "item_xipai") {
        const discarded = p.hand.splice(0);
        const maxCost = Math.max(card.cost || 0, ...discarded.map((c) => c.cost || 0));
        discarded.forEach((c) => this.discardCard(c));
        const drawCnt = discarded.length + 1;
        let kept = 0;
        for (let i = 0; i < drawCnt; i++) {
          const nc = this.drawShopCard();
          if (!nc) break;
          if ((nc.cost || 0) > maxCost) { this.discardCard(nc); this.log(`🔀 【洗牌】摸到【${nc.name}】（${nc.cost}金 > 上限${maxCost}），自动弃置。`); }
          else { p.hand.push(nc); kept++; }
        }
        this.log(`🔀 ${p.name} 【洗牌】重摸 ${drawCnt} 张，保留了 ${kept} 张！`);
        done();
      } else if (cid === "item_yinshuaji") {
        if (!p.hand.length) { done(); return; }
        this.pushPending({
          type: "choose_cards",
          player_id: p.id,
          title: "🖨️ 印刷机：选择 1 张手牌复制",
          description: "从弃牌堆或商店牌堆获取 1 张同名牌，若没有则获得等量价格的金币：",
          cards: deepClone(p.hand),
          min_select: 1,
          max_select: 1,
        }, (res) => {
          const uid = (res.card_uids || [])[0];
          const tc = p.hand.find((c) => c.uid === uid);
          if (!tc) { done(); return; }
          let found = null;
          if (DB.isBasicCard(tc)) {
            found = DB.makeInstance(tc.id);
          } else {
            for (const pool of [this.item_discard, this.ability_discard, this.item_deck, this.ability_deck]) {
              const idx = pool.findIndex((c) => c.id === tc.id);
              if (idx >= 0) { found = pool.splice(idx, 1)[0]; break; }
            }
          }
          if (found) this.giveCardToHand(p.id, found, "印刷机复制");
          else this.gainCoins(p.id, tc.cost || 0, "印刷机折现");
          done();
        }, true);
      } else if (cid === "item_suxingniantu") {
        const poolMap = {};
        for (const pool of [this.item_discard, this.ability_discard, this.item_deck, this.ability_deck]) {
          pool.forEach((c) => { if ((c.cost || 0) <= 4 && !poolMap[c.id]) poolMap[c.id] = [pool, c]; });
        }
        const keys = Object.keys(poolMap);
        if (!keys.length) { this.log("【塑性粘土】牌堆中没有价格 ≤ 4 的牌。"); done(); return; }
        const opts = keys.map((k) => {
          const c = poolMap[k][1];
          return { value: k, label: `【${c.name}】（${c.cost}金 · ${c.category === "ability" ? "能力" : "道具"}）${c.effect}` };
        });
        this.pushPending({
          type: "choose_option",
          player_id: p.id,
          title: "🏺 塑性粘土：选择 1 张价格 ≤ 4 的牌",
          description: "从弃牌堆或商店牌堆中任选 1 张价格不大于 4 的牌加入手牌：",
          options: opts,
        }, (res) => {
          const entry = poolMap[res.choice];
          if (entry) {
            const list = entry[0];
            const idx = list.indexOf(entry[1]);
            if (idx >= 0) this.giveCardToHand(p.id, list.splice(idx, 1)[0], "塑性粘土");
          }
          done();
        }, true);
      } else if (cid === "item_huanshi") {
        this.pushPending({
          type: "choose_option",
          player_id: p.id,
          title: "⏱️ 幻世 [The World！]",
          description: "选择一项时间暂停效果：",
          options: [
            { value: "knives", label: "本回合最多 3 张【小刀】不计入出牌次数" },
            { value: "two_cards", label: "选择 2 张手牌使其本回合不计入出牌次数", disabled: !p.hand.length },
          ],
        }, (res) => {
          if (res.choice === "knives") {
            p.free_xiaodao_remaining = 3;
            this.log(`⏱️ 【幻世】${p.name} 本回合最多 3 张【小刀】不计入出牌次数！`, "play");
            done();
          } else if (p.hand.length) {
            this.pushPending({
              type: "choose_cards",
              player_id: p.id,
              title: "⏱️ 幻世：选择至多 2 张手牌",
              description: "选中的手牌本回合打出时不计入出牌次数：",
              cards: deepClone(p.hand),
              min_select: 1,
              max_select: Math.min(2, p.hand.length),
            }, (res2) => {
              (res2.card_uids || []).forEach((u) => p.free_card_uids.add(u));
              done();
            }, true);
          } else done();
        }, true);
      } else if (cid === "item_quxiao") {
        const opts = [];
        this.alivePlayers().forEach((pl) => {
          if (!pl.abilities.length) return;
          const isEnemy = pl.id !== p.id && (this.game_mode !== "2v2" || pl.team !== p.team);
          const suicong = pl.abilities.filter((a) => a.id === "ability_suicong");
          const cands = (isEnemy && suicong.length) ? suicong : pl.abilities;
          cands.forEach((a) => opts.push({ value: `${pl.id}:${a.uid}`, label: `${pl.name} 的【${a.name}】(${a.effect})` }));
        });
        if (!opts.length) { this.log("❌ 【取消】场上没有任何已生效的能力牌。"); done(); return; }
        this.pushPending({
          type: "choose_option",
          player_id: p.id,
          title: "❌ 取消：移除一张生效能力牌",
          description: "选择要置入弃牌堆的能力牌（若目标拥有【随从】则必须优先选择）：",
          options: opts,
        }, (res) => {
          const [tpid, auid] = (res.choice || "").split(":");
          const tp = this.getPlayer(tpid);
          if (tp) {
            const idx = tp.abilities.findIndex((a) => a.uid === auid);
            if (idx >= 0) {
              const rem = tp.abilities.splice(idx, 1)[0];
              this.discardCard(rem);
              p.stats.counters_used += 1;
              this.log(`❌ ${p.name} 使用【取消】，移除了 ${tp.name} 的能力牌【${rem.name}】！`, "play");
            }
          }
          done();
        }, true);
      } else {
        done();
      }
    }

    toStateDict(viewerId = null, revealAll = false) {
      const p = this.currentPlayer;
      const shopView = this.shop_items.map((e) => ({
        card: deepClone(e.card),
        discount_half: e.discount_half,
        sold: e.sold,
        effective_price: this.getShopItemPrice(p, e),
      }));
      let pendView = null;
      if (this.pending) {
        pendView = deepClone(this.pending);
        if (pendView.per_player_options) {
          if (viewerId && pendView.per_player_options[viewerId]) {
            pendView.options = pendView.per_player_options[viewerId];
          }
          delete pendView.per_player_options;
        }
      }
      const viewerTeam = (viewerId && this.playerMap[viewerId]) ? this.playerMap[viewerId].team : null;
      const playersView = this.players.map((pl) => {
        const canSee = revealAll || viewerId === pl.id || (
          this.game_mode === "2v2" && this.reveal_teammate_hand && viewerTeam && pl.team === viewerTeam
        );
        return pl.toPublicDict(viewerId, canSee);
      });
      return {
        version: this.version,
        game_mode: this.game_mode,
        reveal_teammate_hand: this.reveal_teammate_hand,
        blood_moon_enabled: this.blood_moon_enabled,
        blood_moon_active: this.blood_moon_enabled && this.turn_number >= this.blood_moon_turn,
        blood_moon_turn: this.blood_moon_turn,
        turn_number: this.turn_number,
        current_player_id: p.id,
        phase: this.phase,
        opened_shop_this_turn: this.opened_shop_this_turn,
        shop_type: this.shop_type,
        winner_id: this.winner_id,
        winner_team: this.winner_team,
        team_revived: deepClone(this.team_revived),
        item_deck_count: this.item_deck.length,
        ability_deck_count: this.ability_deck.length,
        shop_deck_count: this.item_deck.length + this.ability_deck.length,
        event_deck_count: this.event_deck.length,
        discard_count: this.item_discard.length + this.ability_discard.length,
        basic_bought_total: p.basic_bought_total,
        basic_bought_limit: 3,
        current_event: deepClone(this.current_event),
        shop_items: shopView,
        recent_plays: deepClone(this.recent_plays),
        last_dice: deepClone(this.last_dice),
        pending: pendView,
        players: playersView,
        logs: this.logs.slice(-50),
      };
    }
  }

  // ---------------- 智能 AI (V2) ----------------
  class SmartAI {
    stepOnce(eng) {
      if (eng.phase === "game_over") return false;
      if (eng.pending) {
        const pend = eng.pending;
        if (pend.multi) {
          for (const pid of (pend.waiting_players || []).slice()) {
            const pl = eng.getPlayer(pid);
            if (pl.is_ai) { eng.resolvePending(pid, this._decidePending(eng, pl, pend)); return true; }
          }
          return false;
        } else {
          const pl = pend.player_id ? eng.getPlayer(pend.player_id) : null;
          if (pl && pl.is_ai) { eng.resolvePending(pl.id, this._decidePending(eng, pl, pend)); return true; }
          return false;
        }
      }
      const p = eng.currentPlayer;
      if (!p.is_ai || !p.alive) return false;
      if (eng.phase === "prepare") {
        const needBasic = (p.hp <= 3 && p.coins >= 3) || (p.armor === 0 && p.hand.length <= 2 && p.coins >= 3 && p.coins <= 5);
        if (needBasic && p.hand.length < 5 && Math.random() < 0.45) { eng.actionPrepareBasicShop(p.id); return true; }
        if (p.coins >= 4 && p.hand.length < 5) eng.actionPrepareShop(p.id);
        else if (p.coins >= 2 && p.hand.length < 3) eng.actionPrepareBasicShop(p.id);
        else eng.actionPrepareEarn(p.id);
        return true;
      }
      if (eng.phase === "shop") {
        if (eng.shop_type === "random") {
          for (const c of p.hand.slice()) {
            if (c.id === "item_zhekouquan" && eng.shop_items.some((e) => !e.sold && e.card.cost >= 4)) {
              if (eng.canPlayCard(p, c)[0]) { eng.actionPlayCard(p.id, c.uid); return true; }
            }
          }
        }
        if (eng.shop_type === "basic") {
          if (p.basic_bought_total >= 3 || p.hand.length >= 5) { eng.actionShopClose(p.id); return true; }
          let best = null, bestScore = -1;
          eng.shop_items.forEach((e) => {
            if (e.sold) return;
            const price = eng.getShopItemPrice(p, e);
            if (p.coins < price) return;
            let sc = 3.2 - price * 0.22;
            if (e.card.id === "item_bengdai") sc += p.hp <= 4 ? 2.8 : -0.5;
            if (e.card.id === "item_hujia") sc += p.armor < p.max_armor ? 2.0 : -0.5;
            if (e.card.id === "item_xiaodao") sc += 2.0;
            if (sc > bestScore) { bestScore = sc; best = e; }
          });
          if (best && bestScore >= 2.1) eng.actionShopBuy(p.id, best.card.uid);
          else eng.actionShopClose(p.id);
          return true;
        }
        let best = null, bestScore = -1;
        eng.shop_items.forEach((e) => {
          if (e.sold) return;
          if (e.card.category === "ability" && p.hasAbility(e.card.id)) return;
          const price = eng.getShopItemPrice(p, e);
          if (p.coins < price || p.hand.length >= 6) return;
          let sc = 3.2 - price * 0.2;
          if (e.card.category === "ability" && p.abilities.length < p.max_abilities) sc += 2.3;
          if (["item_hujia", "item_yuandun"].includes(e.card.id) && p.armor < p.max_armor) sc += 1.8;
          if (DB.isDamageItem(e.card)) sc += 2.0;
          if (sc > bestScore) { bestScore = sc; best = e; }
        });
        if (best && bestScore >= 1.5) eng.actionShopBuy(p.id, best.card.uid);
        else eng.actionShopClose(p.id);
        return true;
      }
      if (eng.phase === "action") {
        if (p.abilities.length < p.max_abilities) {
          for (const c of p.hand.slice()) {
            if (c.category === "ability" && !p.hasAbility(c.id) && eng.canPlayCard(p, c)[0]) { eng.actionPlayCard(p.id, c.uid); return true; }
          }
        }
        for (const c of p.hand.slice()) {
          if (DB.isPlayableNonAbility(c) && eng._isCardFreeNow(p, c)) {
            if (c.id === "item_bengdai" && p.hp >= p.max_hp) continue;
            if (c.id === "item_shafang" && p.armor >= p.max_armor) continue;
            if (c.id === "item_neihejiasu") continue;
            if (eng.canPlayCard(p, c)[0]) { eng.actionPlayCard(p.id, c.uid); return true; }
          }
        }
        if (eng.game_mode === "ffa" && !p.used_corpse_whip_this_turn) {
          const ghosts = eng.deadPlayers().filter((g) => g.ghost_silenced_turns === 0);
          const knives = p.hand.filter((c) => c.id === "item_xiaodao");
          if (ghosts.length && knives.length >= 2 && p.hp <= 4) {
            if (eng.actionCorpseWhip(p.id, ghosts[0].id).ok) return true;
          }
        }
        let bestCard = null, bestVal = 0;
        for (const c of p.hand.slice()) {
          if (!DB.isPlayableNonAbility(c) || !eng.canPlayCard(p, c)[0]) continue;
          let val = 1.5;
          if (c.id === "item_bengdai") val = p.hp < p.max_hp ? 3.8 : 0;
          else if (["item_hujia", "item_yuandun"].includes(c.id)) val = p.armor < p.max_armor ? 4.0 : 0;
          else if (c.id === "item_linshishengming") val = p.hp <= 2 ? 3.5 : 0;
          else if (c.id === "item_jiqvshengming") val = (p.hp <= 3 && p.hand.length >= 3) ? 3.0 : 0;
          else if (c.id === "item_zhiliaocanjuan") val = p.hp <= 4 ? 3.2 : 0;
          else if (c.id === "item_kexuelao") val = p.coins >= 3 ? 4.2 : 0;
          else if (c.id === "item_quxiao") val = eng.enemyAlivePlayers(p.id).some((o) => o.abilities.length > 0) ? 4.0 : 0;
          else if (c.id === "item_dianju") val = 6.0;
          else if (DB.isDamageItem(c)) val = 5.0 + (c.cost || 0) * 0.2;
          else if (["item_longduan", "item_lebusishu", "item_modaoshi", "item_yanwu", "item_guanxing"].includes(c.id)) val = 3.5;
          if (val > bestVal) { bestVal = val; bestCard = c; }
        }
        if (bestCard) { eng.actionPlayCard(p.id, bestCard.uid); return true; }
        if (p.item_plays_used === 0 && !p.played_any_card_this_turn) eng.actionEarn(p.id);
        else eng.actionEndAction(p.id);
        return true;
      }
      return false;
    }

    _decidePending(eng, p, pend) {
      if (pend.type === "choose_number") {
        const mn = pend.min || 1, mx = pend.max || 1;
        return { number: Math.min(mx, Math.max(mn, Math.min(2, mx))) };
      }
      if (pend.type === "choose_cards") {
        const cards = pend.cards || [];
        const minSel = pend.min_select ?? 0;
        const title = pend.title || "";
        if (title.includes("破甲")) {
          if (cards.length >= 3) {
            const c = cards.slice().sort((a, b) => (a.cost || 0) - (b.cost || 0))[0];
            return { card_uids: [c.uid] };
          }
          return { card_uids: [] };
        }
        if (title.includes("电锯")) {
          const sorted = cards.slice().sort((a, b) => (a.cost || 0) - (b.cost || 0));
          return { card_uids: sorted.slice(0, Math.max(minSel, 3)).map((c) => c.uid) };
        }
        const sorted = cards.slice().sort((a, b) => (a.cost || 0) - (b.cost || 0));
        const cnt = Math.min(sorted.length, Math.max(minSel, minSel > 0 ? 1 : 0));
        return { card_uids: sorted.slice(0, cnt).map((c) => c.uid) };
      }
      const opts = (pend.per_player_options && pend.per_player_options[p.id]) || pend.options || [];
      const enabled = opts.filter((o) => !o.disabled);
      if (!enabled.length) return { choice: opts[0] ? opts[0].value : "" };
      const title = pend.title || "";
      if (title.includes("队友复活")) return { choice: "revive" };
      if (title.includes("幽灵回合")) return { choice: "roll" };
      if (title.includes("不准")) return { choice: Math.random() < 0.7 ? "counter" : "pass" };
      if (title.includes("语出惊人")) return { choice: Math.random() < 0.35 ? "use" : "pass" };
      if (title.includes("灌铅骰子") || title.includes("巧克力标记")) return { choice: "keep" };
      if (title.includes("巨武器大师")) return { choice: Math.random() < 0.45 ? "roll" : "normal" };
      if (title.includes("取消") && title.includes("能力")) {
        const enemies = new Set(eng.enemyAlivePlayers(p.id).map((x) => x.id));
        const eOpt = enabled.find((o) => enemies.has(String(o.value).split(":")[0]));
        if (eOpt) return { choice: eOpt.value };
      }
      if ((title.includes("选择") && title.includes("目标")) || title.includes("幽灵袭击")) {
        const cands = eng.alivePlayers().filter((x) => x.id !== p.id);
        const scored = enabled
          .map((o) => { const tp = cands.find((x) => x.id === o.value); return tp ? [tp.hp + tp.armor, o.value] : null; })
          .filter(Boolean)
          .sort((a, b) => a[0] - b[0]);
        if (scored.length) return { choice: scored[0][1] };
      }
      if (title.includes("猜拳") || title.includes("单双")) return { choice: enabled[Math.floor(Math.random() * enabled.length)].value };
      if ((title.includes("医疗站") || title.includes("神社")) && p.hp >= p.max_hp) return { choice: enabled[enabled.length - 1].value };
      if ((title.includes("安全宝箱") || title.includes("陷阱箱") || title.includes("葵花宝典")) && p.hp <= 2) return { choice: enabled[enabled.length - 1].value };
      return { choice: enabled[0].value };
    }
  }

  window.BuzhidaoEngine = GameEngine;
  window.BuzhidaoAI = new SmartAI();
})();
