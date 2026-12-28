import math
import random
from copy import deepcopy
from typing import Any, Callable, Dict, List, Optional, Tuple

from .cards import (
    BASIC_ITEM_IDS,
    BASIC_SHOP_CONFIG,
    DB,
    DAMAGE_ITEM_IDS,
    FREE_ACTION_ITEM_IDS,
    MAX_DAMAGE_GE2_ITEM_IDS,
    REACTION_ONLY_ITEM_IDS,
    SHOP_PHASE_ITEM_IDS,
)


def has_arithmetic_triple(costs: List[int]) -> bool:
    """判断至少3张手牌中是否存在任意3张价格成等差数列"""
    n = len(costs)
    if n < 3:
        return False
    arr = sorted(costs)
    for i in range(n):
        for j in range(i + 1, n):
            diff = arr[j] - arr[i]
            target = arr[j] + diff
            for k in range(j + 1, n):
                if arr[k] == target:
                    return True
    return False


class Player:
    def __init__(self, pid: str, name: str, is_ai: bool = False, seat: int = 0, team: Optional[str] = None):
        self.id = pid
        self.name = name
        self.is_ai = is_ai
        self.seat = seat
        self.team = team  # None (大乱斗) / "red" / "blue" (2v2)

        self.hp = 6
        self.max_hp = 6
        self.armor = 0
        self.max_armor = 2
        self.coins = 5
        self.alive = True

        self.hand: List[Dict[str, Any]] = []
        self.abilities: List[Dict[str, Any]] = []
        self.max_abilities = 2

        # 永久特殊效果
        self.alien_mod = False       # 外星人：手牌中能力牌可视为任意手牌中的基础/道具牌打出
        self.kuihua_mod = False      # 葵花宝典：每回合一次花2金币出牌上限+1

        # 延时/状态效果
        self.temp_hp_loss = 0        # 临时生命：下回合开始失去生命
        self.temp_armor_loss = 0     # 沙防掩义手/蜷身：下回合开始失去护甲
        self.smoke_prevent = 0       # 令神龙造成烟雾：下个你的回合开始前防止1次伤害
        self.debt_due = 0            # 借贷：下个你的回合结束时失去4金币（每份4）
        self.debt_ready_this_turn = 0  # 本回合结束需偿还的借贷份数
        self.stargaze_next = False   # 观星：下次摸事件牌改为3选1
        self.skip_action_next = False  # 乐不思蜀：下回合跳过行动阶段
        self.sharp_bonus = 0         # 磨刀石：下次造成伤害+1
        self.lost_hp_since_last_turn = False  # 上次自己回合结束后是否失去过生命（仪式匕首）
        self.chocolate_tokens = 0    # 巧克力彩蛋：下次掷骰后可令点数 +1 或 -1
        self.ghost_silenced_turns = 0  # 大乱斗被鞭尸后跳过幽灵回合数

        # 回合内计数
        self.skip_action_this_turn = False
        self.action_phases_left = 1
        self.item_plays_used = 0
        self.item_plays_limit = 1
        self.free_xiaodao_remaining = 0
        self.used_free_bandage_this_turn = False
        self.used_corpse_whip_this_turn = False
        self.quanshen_used_this_round = False
        self.basic_bought_counts: Dict[str, int] = {}
        self.basic_bought_total = 0
        self.free_card_uids: set = set()
        self.blocked_card_uids: set = set()
        self.played_any_card_this_turn = False
        self.used_refresh_this_turn = False
        self.used_haste_this_turn = False
        self.used_kuihua_this_turn = False
        self.used_reforge_this_turn = False
        self.shop_bought_count = 0

        # 全程战绩统计（用于结算页战绩板与搞怪称号）
        self.stats: Dict[str, int] = {
            "damage_dealt": 0,
            "damage_taken": 0,
            "coins_earned": 0,
            "cards_bought": 0,
            "cards_played": 0,
            "dice_rolls": 0,
            "dice_sum": 0,
            "counters_used": 0,
            "whipped_count": 0,
            "kills": 0,
        }

    def has_ability(self, ability_id: str) -> bool:
        return any(a["id"] == ability_id for a in self.abilities)

    def hand_total_cost(self) -> int:
        return sum(c.get("cost", 0) for c in self.hand)

    def to_public_dict(self, viewer_id: Optional[str] = None, reveal_all: bool = False) -> Dict[str, Any]:
        show_hand = reveal_all or (viewer_id == self.id)
        return {
            "id": self.id,
            "name": self.name,
            "is_ai": self.is_ai,
            "seat": self.seat,
            "team": self.team,
            "hp": self.hp,
            "max_hp": self.max_hp,
            "armor": self.armor,
            "max_armor": self.max_armor,
            "coins": self.coins,
            "alive": self.alive,
            "hand_count": len(self.hand),
            "hand": deepcopy(self.hand) if show_hand else [],
            "abilities": deepcopy(self.abilities),
            "max_abilities": self.max_abilities,
            "stats": deepcopy(self.stats),
            "flags": {
                "alien_mod": self.alien_mod,
                "kuihua_mod": self.kuihua_mod,
                "temp_hp_loss": self.temp_hp_loss,
                "temp_armor_loss": self.temp_armor_loss,
                "smoke_prevent": self.smoke_prevent,
                "debt_due": self.debt_due + self.debt_ready_this_turn,
                "stargaze_next": self.stargaze_next,
                "skip_action_next": self.skip_action_next,
                "skip_action_this_turn": self.skip_action_this_turn,
                "sharp_bonus": self.sharp_bonus,
                "lost_hp_since_last_turn": self.lost_hp_since_last_turn,
                "chocolate_tokens": self.chocolate_tokens,
                "ghost_silenced_turns": self.ghost_silenced_turns,
                "item_plays_used": self.item_plays_used,
                "item_plays_limit": self.item_plays_limit,
                "played_any_card_this_turn": self.played_any_card_this_turn,
                "free_xiaodao_this_turn": self.free_xiaodao_remaining > 0,
                "free_xiaodao_remaining": self.free_xiaodao_remaining,
                "used_free_bandage_this_turn": self.used_free_bandage_this_turn,
                "used_corpse_whip_this_turn": self.used_corpse_whip_this_turn,
                "quanshen_used_this_round": self.quanshen_used_this_round,
                "basic_bought_total": self.basic_bought_total,
                "free_card_uids": list(self.free_card_uids),
                "blocked_card_uids": list(self.blocked_card_uids),
                "used_refresh_this_turn": self.used_refresh_this_turn,
                "used_haste_this_turn": self.used_haste_this_turn,
                "used_kuihua_this_turn": self.used_kuihua_this_turn,
                "used_reforge_this_turn": self.used_reforge_this_turn,
                "action_phases_left": self.action_phases_left,
            },
        }


class GameEngine:
    def __init__(self, players_config: List[Dict[str, Any]], game_mode: str = "ffa", reveal_teammate_hand: bool = True, blood_moon: bool = False):
        self.game_mode = "2v2" if (game_mode == "2v2" and len(players_config) == 4) else "ffa"
        self.reveal_teammate_hand = bool(reveal_teammate_hand) if self.game_mode == "2v2" else False
        self.blood_moon_enabled = bool(blood_moon)
        self.blood_moon_turn = 12
        self._blood_moon_announced = False

        ordered_cfg = list(players_config)
        if self.game_mode == "2v2":
            # 强制按 红1 -> 蓝1 -> 红2 -> 蓝2 交错落座
            reds = [p for p in ordered_cfg if p.get("team") == "red"]
            blues = [p for p in ordered_cfg if p.get("team") == "blue"]
            if len(reds) == 2 and len(blues) == 2:
                ordered_cfg = [reds[0], blues[0], reds[1], blues[1]]
            else:
                for idx, p in enumerate(ordered_cfg):
                    p = dict(p)
                    p["team"] = "red" if idx % 2 == 0 else "blue"
                    ordered_cfg[idx] = p

        self.players: List[Player] = [
            Player(
                pid=p["id"],
                name=p["name"],
                is_ai=p.get("is_ai", False),
                seat=idx,
                team=p.get("team") if self.game_mode == "2v2" else None,
            )
            for idx, p in enumerate(ordered_cfg)
        ]
        self.player_map: Dict[str, Player] = {p.id: p for p in self.players}
        self.team_revived: Dict[str, bool] = {"red": False, "blue": False}

        # V2 双牌堆：非基础道具堆（121张） + 能力堆（40张）
        self.item_deck: List[Dict[str, Any]] = DB.build_item_deck()
        self.ability_deck: List[Dict[str, Any]] = DB.build_ability_deck()
        self.event_deck: List[Dict[str, Any]] = DB.build_event_deck()
        self.item_discard: List[Dict[str, Any]] = []
        self.ability_discard: List[Dict[str, Any]] = []
        self.event_discard: List[Dict[str, Any]] = []

        self.turn_number = 0
        self.current_idx = 0
        self.phase = "init"  # start, prepare, shop, action, ghost, game_over
        self.shop_type = "random"  # "random" (3道具+1能力) | "basic" (基础商店)
        self.shop_return_phase = "action"  # 离开商店后进入的阶段（正常准备进 action，分店事件进 prepare）
        self.shop_items: List[Dict[str, Any]] = []
        self.current_event: Optional[Dict[str, Any]] = None

        self.winner_id: Optional[str] = None
        self.winner_team: Optional[str] = None
        self.logs: List[Dict[str, Any]] = []
        self.last_dice: Optional[Dict[str, Any]] = None
        self._dice_seq: int = 0
        self.opened_shop_this_turn: bool = False
        self.recent_plays: List[Dict[str, Any]] = []
        self._play_seq: int = 0
        self._active_play_card: Optional[Dict[str, Any]] = None
        self.version = 1

        # 挂起交互
        self.pending: Optional[Dict[str, Any]] = None
        self._pending_callback: Optional[Callable[[Dict[str, Any]], None]] = None
        self._pending_queue: List[Tuple[Dict[str, Any], Callable[[Dict[str, Any]], None]]] = []
        self._after_event_pending = False

        if self.game_mode == "2v2":
            red_names = "、".join(p.name for p in self.players if p.team == "red")
            blue_names = "、".join(p.name for p in self.players if p.team == "blue")
            self.log(f"⚔️ 2v2 组队模式开始！红队【{red_names}】 vs 蓝队【{blue_names}】（红蓝交错落座）。")
        self.log("游戏开始！洗混道具牌堆、能力牌堆与事件牌堆，每位玩家初始 6 生命、0 护甲、5 金币。")
        self.start_turn()

    # ---------------------- 兼容与牌堆工具 ----------------------
    @property
    def shop_deck(self) -> List[Dict[str, Any]]:
        return self.item_deck

    @property
    def discard_pile(self) -> List[Dict[str, Any]]:
        return self.item_discard

    def all_discard_cards(self) -> List[Dict[str, Any]]:
        return self.item_discard + self.ability_discard

    def discard_card(self, card: Dict[str, Any]):
        """基础牌直接返回基础商店货架（不进入公共弃牌堆）；其余按类型归入对应弃牌堆"""
        if not card:
            return
        if DB.is_basic_card(card):
            return
        if card.get("category") == "ability":
            self.ability_discard.append(card)
        else:
            self.item_discard.append(card)

    def remove_from_discard(self, card: Dict[str, Any]) -> bool:
        if card in self.item_discard:
            self.item_discard.remove(card)
            return True
        if card in self.ability_discard:
            self.ability_discard.remove(card)
            return True
        return False

    def bump(self):
        self.version += 1

    def log(self, text: str, kind: str = "info"):
        self.logs.append({"turn": self.turn_number, "text": text, "kind": kind})
        if len(self.logs) > 120:
            self.logs = self.logs[-120:]

    @property
    def current_player(self) -> Player:
        return self.players[self.current_idx]

    def alive_players(self) -> List[Player]:
        return [p for p in self.players if p.alive]

    def dead_players(self) -> List[Player]:
        return [p for p in self.players if not p.alive]

    def other_alive_players(self, pid: str) -> List[Player]:
        return [p for p in self.players if p.alive and p.id != pid]

    def enemy_alive_players(self, pid: str) -> List[Player]:
        me = self.get_player(pid)
        if self.game_mode == "2v2" and me.team:
            return [p for p in self.players if p.alive and p.team != me.team]
        return self.other_alive_players(pid)

    def teammate_of(self, pid: str) -> Optional[Player]:
        me = self.get_player(pid)
        if self.game_mode != "2v2" or not me.team:
            return None
        for p in self.players:
            if p.id != pid and p.team == me.team:
                return p
        return None

    def get_player(self, pid: str) -> Player:
        return self.player_map[pid]

    def check_game_over(self) -> bool:
        if self.game_mode == "2v2":
            red_alive = [p for p in self.players if p.team == "red" and p.alive]
            blue_alive = [p for p in self.players if p.team == "blue" and p.alive]
            if len(red_alive) == 0 or len(blue_alive) == 0:
                self.phase = "game_over"
                self.pending = None
                self._pending_callback = None
                self._pending_queue.clear()
                if len(red_alive) > 0:
                    self.winner_team = "red"
                    self.winner_id = red_alive[0].id
                    names = "、".join(p.name for p in self.players if p.team == "red")
                    self.log(f"🏆 红队（{names}）击败敌方全员，获得 2v2 胜利！", "win")
                elif len(blue_alive) > 0:
                    self.winner_team = "blue"
                    self.winner_id = blue_alive[0].id
                    names = "、".join(p.name for p in self.players if p.team == "blue")
                    self.log(f"🏆 蓝队（{names}）击败敌方全员，获得 2v2 胜利！", "win")
                else:
                    self.winner_team = None
                    self.winner_id = None
                    self.log("💀 双方同归于尽，本局平局！", "win")
                self.bump()
                return True
            return False

        alive = self.alive_players()
        if len(alive) <= 1:
            self.phase = "game_over"
            self.pending = None
            self._pending_callback = None
            self._pending_queue.clear()
            if len(alive) == 1:
                self.winner_id = alive[0].id
                self.log(f"🏆 {alive[0].name} 成为唯一存活的玩家，获得胜利！", "win")
            else:
                self.winner_id = None
                self.log("💀 所有玩家同时阵亡，本局平局！", "win")
            self.bump()
            return True
        return False

    def draw_item_card(self) -> Optional[Dict[str, Any]]:
        if not self.item_deck:
            if not self.item_discard:
                return None
            self.item_deck = self.item_discard[:]
            self.item_discard.clear()
            random.shuffle(self.item_deck)
            self.log("道具牌堆已空，已将道具弃牌堆洗混重组。")
        return self.item_deck.pop()

    def draw_ability_card(self) -> Optional[Dict[str, Any]]:
        if not self.ability_deck:
            if not self.ability_discard:
                return None
            self.ability_deck = self.ability_discard[:]
            self.ability_discard.clear()
            random.shuffle(self.ability_deck)
            self.log("能力牌堆已空，已将能力弃牌堆洗混重组。")
        return self.ability_deck.pop()

    def draw_shop_card(self) -> Optional[Dict[str, Any]]:
        """通用商店摸牌（用于事件、重铸、洗牌等）：按两堆剩余张数加权从道具堆或能力堆抽 1 张"""
        i_cnt = len(self.item_deck) + len(self.item_discard)
        a_cnt = len(self.ability_deck) + len(self.ability_discard)
        if i_cnt == 0 and a_cnt == 0:
            return None
        if i_cnt == 0:
            return self.draw_ability_card()
        if a_cnt == 0:
            return self.draw_item_card()
        if random.randrange(i_cnt + a_cnt) < i_cnt:
            return self.draw_item_card()
        return self.draw_ability_card()

    def draw_event_card(self) -> Optional[Dict[str, Any]]:
        if not self.event_deck:
            if not self.event_discard:
                return None
            self.event_deck = self.event_discard[:]
            self.event_discard.clear()
            random.shuffle(self.event_deck)
            self.log("事件牌堆已空，已将已触发事件牌洗混重组。")
        return self.event_deck.pop()

    # ---------------------- 挂起交互队列 ----------------------
    def push_pending(self, prompt: Dict[str, Any], callback: Callable[[Dict[str, Any]], None], front: bool = False):
        if self.phase == "game_over":
            return
        if self.pending is None:
            self.pending = prompt
            self._pending_callback = callback
        else:
            if front:
                self._pending_queue.insert(0, (prompt, callback))
            else:
                self._pending_queue.append((prompt, callback))
        self.bump()

    def resolve_pending(self, player_id: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        if self.pending is None:
            return {"ok": False, "error": "当前没有需要响应的交互"}

        # 支持多人同时响应（如出不去的房间、交换、猜拳）
        if self.pending.get("multi"):
            waiting = self.pending.get("waiting_players", [])
            if player_id not in waiting:
                return {"ok": False, "error": "现在不需要你响应"}
            self.pending["responses"][player_id] = payload
            waiting.remove(player_id)
            self.bump()
            if waiting:
                return {"ok": True}
            # 全部响应完成
            cb = self._pending_callback
            responses = self.pending["responses"]
            self.pending = None
            self._pending_callback = None
            if cb:
                cb({"responses": responses})
        else:
            expected_pid = self.pending.get("player_id")
            if expected_pid and expected_pid != player_id:
                return {"ok": False, "error": "现在不是你响应"}
            cb = self._pending_callback
            self.pending = None
            self._pending_callback = None
            if cb:
                cb(payload)

        self._pump_pending_queue()
        self.bump()
        return {"ok": True}

    def _pump_pending_queue(self):
        if self.phase == "game_over":
            return
        if self.pending is None and self._pending_queue:
            prompt, cb = self._pending_queue.pop(0)
            self.pending = prompt
            self._pending_callback = cb
            return
        if self.pending is None and self._after_event_pending and self.phase == "start":
            self._after_event_pending = False
            self._finish_start_phase()
        if self.phase in ("prepare", "shop", "action") and self.pending is None and not self.current_player.alive:
            self._advance_to_next_player()

    # ---------------------- 资源变更管线 ----------------------
    def gain_coins(self, pid: str, amount: int, reason: str = ""):
        p = self.get_player(pid)
        if not p.alive or amount <= 0:
            return
        bonus = 0
        if p.has_ability("ability_shunzi") and has_arithmetic_triple([c.get("cost", 0) for c in p.hand]):
            bonus = 1
        total = amount + bonus
        p.coins += total
        p.stats["coins_earned"] += total
        extra = "（含「顺子」+1）" if bonus else ""
        prefix = f"{reason}：" if reason else ""
        self.log(f"💰 {prefix}{p.name} 获得 {total} 金币{extra}（当前 {p.coins} 金币）。", "coin")

    def lose_coins(self, pid: str, amount: int, reason: str = "") -> int:
        p = self.get_player(pid)
        actual = min(p.coins, max(0, amount))
        p.coins -= actual
        if actual > 0:
            prefix = f"{reason}：" if reason else ""
            self.log(f"💸 {prefix}{p.name} 失去 {actual} 金币（剩余 {p.coins} 金币）。", "coin")
        return actual

    def heal_hp(self, pid: str, amount: int, reason: str = ""):
        p = self.get_player(pid)
        if not p.alive or amount <= 0:
            return
        before = p.hp
        p.hp = min(p.max_hp, p.hp + amount)
        healed = p.hp - before
        prefix = f"{reason}：" if reason else ""
        if healed > 0:
            self.log(f"❤️ {prefix}{p.name} 恢复 {healed} 点生命（{p.hp}/{p.max_hp}）。", "heal")
        else:
            self.log(f"❤️ {prefix}{p.name} 生命值已满（{p.hp}/{p.max_hp}）。", "heal")

    def gain_armor(self, pid: str, amount: int, reason: str = ""):
        p = self.get_player(pid)
        if not p.alive or amount <= 0:
            return
        before = p.armor
        p.armor = min(p.max_armor, p.armor + amount)
        gained = p.armor - before
        prefix = f"{reason}：" if reason else ""
        if gained > 0:
            self.log(f"🛡️ {prefix}{p.name} 获得 {gained} 点护甲（{p.armor}/{p.max_armor}）。", "armor")
        else:
            self.log(f"🛡️ {prefix}{p.name} 护甲已达上限（{p.armor}/{p.max_armor}）。", "armor")

    def increase_max_armor(self, pid: str, delta: int = 1, reason: str = ""):
        p = self.get_player(pid)
        before = p.max_armor
        p.max_armor = min(4, p.max_armor + delta)
        prefix = f"{reason}：" if reason else ""
        if p.max_armor > before:
            self.log(f"🛡️ {prefix}{p.name} 护甲上限提升至 {p.max_armor}！", "armor")
        else:
            self.log(f"🛡️ {prefix}{p.name} 护甲上限已达最高 4 点。", "armor")

    def give_card_to_hand(self, pid: str, card: Dict[str, Any], reason: str = ""):
        p = self.get_player(pid)
        if not p.alive or not card:
            return
        p.hand.append(card)
        prefix = f"{reason}：" if reason else ""
        self.log(f"🃏 {prefix}{p.name} 获得手牌【{card['name']}】。")

    def _check_hand_overflow(self, pid: str, on_done: Optional[Callable[[], None]] = None):
        p = self.get_player(pid)
        if not p.alive or len(p.hand) <= 5:
            if on_done:
                on_done()
            return
        overflow = len(p.hand) - 5

        def on_discard(res: Dict[str, Any]):
            uids = res.get("card_uids", [])
            removed = 0
            for uid in uids:
                if removed >= overflow:
                    break
                for idx, c in enumerate(p.hand):
                    if c["uid"] == uid:
                        disc = p.hand.pop(idx)
                        self.discard_card(disc)
                        self.log(f"🗑️ {p.name} 回合结束手牌超限，弃置了【{disc['name']}】。")
                        removed += 1
                        break
            # 兜底：若选的不够则自动弃置末尾
            while len(p.hand) > 5:
                disc = p.hand.pop()
                self.discard_card(disc)
                self.log(f"🗑️ {p.name} 回合结束手牌超限，弃置了【{disc['name']}】。")
            if on_done:
                on_done()

        self.push_pending(
            {
                "type": "choose_cards",
                "player_id": pid,
                "title": "回合结束：手牌数量超过上限（5张）",
                "description": f"你当前有 {len(p.hand)} 张手牌，回合结束最多保留 5 张，请选择 {overflow} 张牌弃置。",
                "cards": deepcopy(p.hand),
                "min_select": overflow,
                "max_select": overflow,
            },
            on_discard,
            front=True,
        )

    def _trigger_quanshen_after_hp_loss(self, p: Player):
        """V2 蜷身：每轮限 1 次（且当前无护甲时），失去至少 1 点生命后获得 2 护甲，下回合开始失去 2 护甲"""
        if not p.alive or p.quanshen_used_this_round or p.armor > 0:
            return
        if not p.has_ability("ability_quanshen"):
            return
        before_a = p.armor
        p.armor = min(p.max_armor, p.armor + 2)
        gained = p.armor - before_a
        if gained > 0:
            p.temp_armor_loss += gained
            p.quanshen_used_this_round = True
            self.log(f"🦔 {p.name} 触发【蜷身】，失去生命后获得 {gained} 点临时护甲（下回合开始失效）！", "armor")

    def lose_hp_direct(self, pid: str, amount: int, reason: str = ""):
        """直接失去生命（不走护甲/烟雾/翻滚）"""
        p = self.get_player(pid)
        if not p.alive or amount <= 0:
            return
        before = p.hp
        p.hp = max(0, p.hp - amount)
        lost = before - p.hp
        if lost > 0:
            p.lost_hp_since_last_turn = True
            p.stats["damage_taken"] += lost
        prefix = f"{reason}：" if reason else ""
        self.log(f"💔 {prefix}{p.name} 失去 {amount} 点生命（{p.hp}/{p.max_hp}）。", "damage")
        if p.hp <= 0:
            self._handle_death(p)
        elif lost > 0:
            self._trigger_quanshen_after_hp_loss(p)

    def _handle_death(self, p: Player):
        if not p.alive:
            return
        p.alive = False
        for c in p.hand:
            self.discard_card(c)
        p.hand.clear()
        if self.game_mode == "2v2":
            # 2v2 模式阵亡时能力牌冻结保留在身上，不进弃牌堆，供队友复活时继承
            self.log(f"☠️ {p.name} 生命值归零倒下！（已生效能力牌冻结保留，队友可跳过一整回合将其复活）", "damage")
        else:
            for a in p.abilities:
                self.discard_card(a)
            p.abilities.clear()
            p.ghost_silenced_turns = 0
            self.log(f"☠️ {p.name} 生命值归零，化为幽灵！（此后轮到回合可掷骰 5-6 攻击存活玩家）", "damage")
        self.check_game_over()

    # ---------------------- 掷骰管线 ----------------------
    def _set_last_dice(self, data: Dict[str, Any]):
        self._dice_seq += 1
        data["seq"] = self._dice_seq
        self.last_dice = data

    def request_dice(
        self,
        pid: str,
        reason: str,
        callback: Callable[[int], None],
        allow_mod: bool = True,
    ):
        p = self.get_player(pid)
        if not allow_mod:
            val = random.randint(1, 6)
            self._set_last_dice({"player_id": pid, "player_name": p.name, "value": val, "reason": reason, "secret": True})
            callback(val)
            return

        has_balance = p.has_ability("ability_pingheng") and p.coins >= 3
        has_adv = p.has_ability("ability_youshi")
        loaded_cards = [c for c in p.hand if c["id"] == "item_guanqiantouzi" and c["uid"] not in p.blocked_card_uids]

        def after_own_roll(val: int):
            p.stats["dice_rolls"] += 1
            p.stats["dice_sum"] += val
            self._set_last_dice({"player_id": pid, "player_name": p.name, "value": val, "reason": reason})
            self.log(f"🎲 {p.name} 为「{reason}」掷出了 {val} 点！", "dice")
            # 检查其他玩家是否持有「语出惊人」（2v2 允许队友使用以帮队友改烂骰子）
            interrupters = [
                op for op in self.other_alive_players(pid)
                if any(c["id"] == "item_yuchujingren" and c["uid"] not in op.blocked_card_uids for c in op.hand)
            ]
            if not interrupters:
                callback(val)
                return

            def ask_next(idx: int, current_val: int):
                if idx >= len(interrupters):
                    callback(current_val)
                    return
                op = interrupters[idx]
                if not op.alive:
                    ask_next(idx + 1, current_val)
                    return
                card = next((c for c in op.hand if c["id"] == "item_yuchujingren" and c["uid"] not in op.blocked_card_uids), None)
                if not card:
                    ask_next(idx + 1, current_val)
                    return

                def on_resp(res: Dict[str, Any]):
                    if res.get("choice") == "use":
                        op.hand.remove(card)
                        self.discard_card(card)
                        new_val = random.randint(1, 6)
                        self._set_last_dice({
                            "player_id": op.id,
                            "player_name": op.name,
                            "value": new_val,
                            "reason": f"语出惊人改判({reason})",
                        })
                        self.log(f"🗣️ {op.name} 打出【语出惊人】，重掷出 {new_val} 点覆盖了 {p.name} 的 {current_val} 点！", "dice")
                        op.stats["counters_used"] += 1
                        self._trigger_after_item_played(op, card, from_reaction=True)
                        ask_next(idx + 1, new_val)
                    else:
                        ask_next(idx + 1, current_val)

                self.push_pending(
                    {
                        "type": "choose_option",
                        "player_id": op.id,
                        "title": "语出惊人（响应掷骰）",
                        "description": f"{p.name} 为「{reason}」掷出了 {current_val} 点，是否打出【语出惊人】重掷覆盖对方点数？",
                        "options": [
                            {"value": "use", "label": "打出【语出惊人】重掷"},
                            {"value": "pass", "label": "跳过"},
                        ],
                    },
                    on_resp,
                    front=True,
                )

            ask_next(0, val)

        def offer_chocolate_or_finish(cur_val: int):
            if p.chocolate_tokens > 0:
                opts = [{"value": "keep", "label": f"保留点数 ({cur_val})"}]
                if cur_val < 6:
                    opts.append({"value": "plus", "label": f"🍫 消耗巧克力标记：点数 +1（变为 {cur_val + 1}）"})
                if cur_val > 1:
                    opts.append({"value": "minus", "label": f"🍫 消耗巧克力标记：点数 -1（变为 {cur_val - 1}）"})

                def on_choc(res: Dict[str, Any]):
                    ch = res.get("choice", "keep")
                    if ch == "plus" and p.chocolate_tokens > 0 and cur_val < 6:
                        p.chocolate_tokens -= 1
                        self.log(f"🍫 {p.name} 消耗巧克力标记，将点数 {cur_val} 改为 {cur_val + 1}！", "dice")
                        after_own_roll(cur_val + 1)
                    elif ch == "minus" and p.chocolate_tokens > 0 and cur_val > 1:
                        p.chocolate_tokens -= 1
                        self.log(f"🍫 {p.name} 消耗巧克力标记，将点数 {cur_val} 改为 {cur_val - 1}！", "dice")
                        after_own_roll(cur_val - 1)
                    else:
                        after_own_roll(cur_val)

                self.push_pending(
                    {
                        "type": "choose_option",
                        "player_id": pid,
                        "title": f"🍫 巧克力标记微调（当前点数：{cur_val}）",
                        "description": f"你为「{reason}」掷出了 {cur_val} 点，是否消耗 1 枚巧克力标记调整点数？",
                        "options": opts,
                    },
                    on_choc,
                    front=True,
                )
            else:
                after_own_roll(cur_val)

        def offer_loaded_or_finish(raw_val: int):
            if loaded_cards:
                def on_loaded(res: Dict[str, Any]):
                    ch = res.get("choice", "keep")
                    if ch.startswith("set_"):
                        target_val = int(ch.split("_")[1])
                        lc = loaded_cards[0]
                        if lc in p.hand:
                            p.hand.remove(lc)
                            self.discard_card(lc)
                        self.log(f"🎯 {p.name} 打出【灌铅骰子】，将点数改为 {target_val}！", "dice")
                        self._trigger_after_item_played(p, lc, from_reaction=True)
                        offer_chocolate_or_finish(target_val)
                    else:
                        offer_chocolate_or_finish(raw_val)

                opts = [{"value": "keep", "label": f"保留原点数 ({raw_val})"}]
                for d in range(1, 7):
                    opts.append({"value": f"set_{d}", "label": f"用【灌铅骰子】改为 {d} 点"})
                self.push_pending(
                    {
                        "type": "choose_option",
                        "player_id": pid,
                        "title": f"灌铅骰子（原点数：{raw_val}）",
                        "description": f"你为「{reason}」掷出了 {raw_val} 点，是否打出【灌铅骰子】修改点数？",
                        "options": opts,
                    },
                    on_loaded,
                    front=True,
                )
            else:
                offer_chocolate_or_finish(raw_val)

        if has_balance or has_adv:
            r1 = random.randint(1, 6)
            r2 = random.randint(1, 6) if has_adv else None
            opts = []
            if has_balance:
                opts.append({"value": "balance", "label": "【平衡】花费 3 金币，视为掷出 3 点"})
            if has_adv:
                opts.append({"value": f"pick_{r1}", "label": f"【优势】取第1颗骰子：{r1} 点"})
                opts.append({"value": f"pick_{r2}", "label": f"【优势】取第2颗骰子：{r2} 点"})
            else:
                opts.append({"value": f"pick_{r1}", "label": f"正常掷骰结果：{r1} 点"})

            def on_mod(res: Dict[str, Any]):
                ch = res.get("choice", "")
                if ch == "balance" and p.coins >= 3:
                    self.lose_coins(p.id, 3, reason="平衡定3点")
                    self.log(f"⚖️ {p.name} 发动【平衡】花费 3 金币，视为掷出 3 点！", "dice")
                    offer_loaded_or_finish(3)
                elif ch.startswith("pick_"):
                    offer_loaded_or_finish(int(ch.split("_")[1]))
                else:
                    offer_loaded_or_finish(r1)

            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": pid,
                    "title": f"掷骰选择（{reason}）",
                    "description": "你拥有影响掷骰的能力，请选择最终采用的点数：",
                    "options": opts,
                },
                on_mod,
                front=True,
            )
        else:
            raw_val = random.randint(1, 6)
            offer_loaded_or_finish(raw_val)

    # ---------------------- 伤害管线 ----------------------
    def deal_damage(
        self,
        source_pid: Optional[str],
        target_pid: str,
        amount: int,
        reason: str = "",
        ignore_armor: bool = False,
        consume_sharp: bool = True,
        on_done: Optional[Callable[[], None]] = None,
    ):
        target = self.get_player(target_pid)
        if not target.alive or amount <= 0:
            if on_done:
                on_done()
            return

        dmg = amount
        src = self.get_player(source_pid) if source_pid else None
        if self.blood_moon_enabled and self.turn_number >= self.blood_moon_turn:
            dmg += 1
            reason = f"{reason}(血月+1)" if reason else "血月+1"
        if src and consume_sharp and src.sharp_bonus > 0:
            dmg += src.sharp_bonus
            self.log(f"🔪 {src.name} 触发【磨刀石】，伤害 +{src.sharp_bonus}（共 {dmg} 点）！", "damage")
            src.sharp_bonus = 0

        # 1. 令神龙造成烟雾：防止1次伤害
        if target.smoke_prevent > 0:
            target.smoke_prevent -= 1
            self.log(f"🐉 {target.name} 的【令神龙造成烟雾】生效，防止了本次 {dmg} 点伤害！", "armor")
            if on_done:
                on_done()
            return

        def continue_after_dodge():
            if not target.alive:
                if on_done:
                    on_done()
                return

            # 3. 护甲抵挡 & 破甲能力检查（注：V2 蜷身改为失去至少1点生命后触发）
            if target.armor > 0 and not ignore_armor:
                if src and src.alive and src.id != target.id and src.has_ability("ability_pojia") and len(src.hand) > 0:
                    def on_pojia(res: Dict[str, Any]):
                        uids = res.get("card_uids", [])
                        if uids:
                            uid = uids[0]
                            for idx, c in enumerate(src.hand):
                                if c["uid"] == uid:
                                    disc = src.hand.pop(idx)
                                    self.discard_card(disc)
                                    self.log(f"💥 {src.name} 发动【破甲】弃置【{disc['name']}】，本次 {dmg} 点伤害无视护甲！", "damage")
                                    self._apply_final_damage(target, dmg, ignore_armor=True, reason=reason, source=src)
                                    if on_done:
                                        on_done()
                                    return
                        self._apply_final_damage(target, dmg, ignore_armor=False, reason=reason, source=src)
                        if on_done:
                            on_done()

                    self.push_pending(
                        {
                            "type": "choose_cards",
                            "player_id": src.id,
                            "title": "发动【破甲】？",
                            "description": f"对 {target.name} 的 {dmg} 点伤害将被护甲阻挡。你可以弃置 1 张手牌使其无视护甲（不选则正常结算）。",
                            "cards": deepcopy(src.hand),
                            "min_select": 0,
                            "max_select": 1,
                        },
                        on_pojia,
                        front=True,
                    )
                    return

            self._apply_final_damage(target, dmg, ignore_armor=ignore_armor, reason=reason, source=src)
            if on_done:
                on_done()

        # 2. 翻滚：受到伤害时掷骰，1点防止伤害
        if target.has_ability("ability_fangun"):
            def on_roll(val: int):
                if val == 1:
                    self.log(f"🤸 {target.name} 发动【翻滚】掷出 1 点，完美闪避了 {dmg} 点伤害！", "armor")
                    if on_done:
                        on_done()
                else:
                    self.log(f"🤸 {target.name} 发动【翻滚】掷出 {val} 点，未能闪避。")
                    continue_after_dodge()

            self.request_dice(target.id, "翻滚闪避", on_roll)
        else:
            continue_after_dodge()

    def _apply_final_damage(self, target: Player, dmg: int, ignore_armor: bool, reason: str, source: Optional[Player] = None):
        prefix = f"{reason}：" if reason else ""
        blocked = 0
        if not ignore_armor and target.armor > 0:
            blocked = min(target.armor, dmg)
            target.armor -= blocked
        rem = dmg - blocked
        if rem > 0:
            before_hp = target.hp
            target.hp = max(0, target.hp - rem)
            actual_lost = before_hp - target.hp
            if actual_lost > 0:
                target.lost_hp_since_last_turn = True
                target.stats["damage_taken"] += actual_lost
        else:
            actual_lost = 0
        if source and source.id != target.id:
            source.stats["damage_dealt"] += dmg
        if blocked > 0 and rem > 0:
            self.log(f"⚔️ {prefix}{target.name} 护甲抵挡 {blocked} 点，受到 {rem} 点伤害（HP {target.hp}/{target.max_hp}，甲 {target.armor}）。", "damage")
        elif blocked > 0:
            self.log(f"🛡️ {prefix}{target.name} 的护甲完全抵挡了 {blocked} 点伤害（剩余护甲 {target.armor}）。", "armor")
        else:
            self.log(f"⚔️ {prefix}{target.name} 受到 {rem} 点伤害（HP {target.hp}/{target.max_hp}）。", "damage")
        if target.hp <= 0:
            if source and source.id != target.id:
                source.stats["kills"] += 1
            self._handle_death(target)
        elif actual_lost > 0:
            self._trigger_quanshen_after_hp_loss(target)

    # ---------------------- 回合流程 ----------------------
    def _advance_to_next_player(self):
        if self.check_game_over():
            return
        self.current_idx = (self.current_idx + 1) % len(self.players)
        self.start_turn()

    def _run_ghost_turn(self, p: Player):
        """大乱斗幽灵回合：未受鞭尸压制时掷骰，5-6 对一名存活玩家造成 1 点普通伤害"""
        self.turn_number += 1
        self.phase = "ghost"
        self.current_event = None
        self.shop_items = []
        self.last_dice = None

        if p.ghost_silenced_turns > 0:
            p.ghost_silenced_turns -= 1
            self.log(f"🪦 幽灵【{p.name}】正处于鞭尸压制中，跳过本次幽灵掷骰（剩余 {p.ghost_silenced_turns} 回合）。", "turn")
            self._advance_to_next_player()
            return

        self.log(f"━━━━ 第 {self.turn_number} 回合：👻 {p.name} 的幽灵回合 ━━━━", "turn")

        def on_ghost_roll(res: Dict[str, Any]):
            if res.get("choice") == "skip":
                self.log(f"👻 {p.name} 放弃了本次幽灵掷骰。")
                self._advance_to_next_player()
                return
            val = random.randint(1, 6)
            self._set_last_dice({"player_id": p.id, "player_name": f"👻{p.name}", "value": val, "reason": "幽灵袭击"})
            if val >= 5:
                self.log(f"👻 {p.name} 掷出了 {val} 点！可以对一名存活玩家造成 1 点伤害！", "dice")
                alive = self.alive_players()
                if not alive:
                    self._advance_to_next_player()
                    return
                if len(alive) == 1:
                    self.deal_damage(None, alive[0].id, 1, reason=f"幽灵({p.name})袭击", on_done=self._advance_to_next_player)
                    return

                def on_pick(res2: Dict[str, Any]):
                    tid = res2.get("choice")
                    if tid and self.get_player(tid).alive:
                        self.deal_damage(None, tid, 1, reason=f"幽灵({p.name})袭击", on_done=self._advance_to_next_player)
                    else:
                        self._advance_to_next_player()

                self.push_pending(
                    {
                        "type": "choose_option",
                        "target_pick": True,
                        "preview_damage": 1,
                        "player_id": p.id,
                        "title": f"👻 幽灵袭击（掷出 {val} 点）",
                        "description": "选择一名存活玩家，对其造成 1 点伤害：",
                        "options": [
                            {"value": t.id, "label": f"{t.name}（❤️{t.hp}/{t.max_hp} 🛡️{t.armor}）"}
                            for t in alive
                        ],
                    },
                    on_pick,
                    front=True,
                )
            else:
                self.log(f"👻 {p.name} 掷出了 {val} 点（需 5 或 6），未能袭击任何玩家。", "dice")
                self._advance_to_next_player()

        self.push_pending(
            {
                "type": "choose_option",
                "player_id": p.id,
                "title": f"👻 {p.name} 的幽灵回合",
                "description": "你已阵亡化为幽灵。掷一次骰子，若点数为 5 或 6 可对任意一名存活玩家造成 1 点伤害：",
                "options": [
                    {"value": "roll", "label": "🎲 掷骰尝试袭击（5-6 造成 1 伤）"},
                    {"value": "skip", "label": "跳过"},
                ],
            },
            on_ghost_roll,
        )

    def start_turn(self):
        if self.check_game_over():
            return

        # 2v2 跳过阵亡玩家；大乱斗阵亡玩家走幽灵回合
        if self.game_mode == "2v2":
            while not self.players[self.current_idx].alive:
                self.current_idx = (self.current_idx + 1) % len(self.players)
        else:
            if not self.players[self.current_idx].alive:
                self._run_ghost_turn(self.players[self.current_idx])
                return

        self.turn_number += 1
        p = self.current_player
        self.phase = "start"
        self.opened_shop_this_turn = False
        self.current_event = None
        self.shop_items = []
        self.last_dice = None

        # 重置本回合状态
        p.skip_action_this_turn = p.skip_action_next
        p.skip_action_next = False
        p.action_phases_left = 1
        p.item_plays_used = 0
        p.item_plays_limit = 1
        p.free_xiaodao_remaining = 0
        p.used_free_bandage_this_turn = False
        p.used_corpse_whip_this_turn = False
        p.quanshen_used_this_round = False
        p.basic_bought_counts = {}
        p.basic_bought_total = 0
        p.free_card_uids.clear()
        p.blocked_card_uids.clear()
        p.played_any_card_this_turn = False
        p.used_refresh_this_turn = False
        p.used_haste_this_turn = False
        p.used_kuihua_this_turn = False
        p.used_reforge_this_turn = False
        p.shop_bought_count = 0

        # 借贷转入本回合末到期
        if p.debt_due > 0:
            p.debt_ready_this_turn += p.debt_due
            p.debt_due = 0

        # 烟雾到期
        if p.smoke_prevent > 0:
            p.smoke_prevent = 0

        team_tag = "🔴红队 " if p.team == "red" else ("🔵蓝队 " if p.team == "blue" else "")
        self.log(f"━━━━ 第 {self.turn_number} 回合：{team_tag}{p.name} 的回合 ━━━━", "turn")
        if self.blood_moon_enabled and self.turn_number >= self.blood_moon_turn and not self._blood_moon_announced:
            self._blood_moon_announced = True
            self.log("🩸 血月降临！从第 12 回合起，所有造成的伤害额外 +1！", "damage")

        # 回合开始延时效果：临时护甲/临时生命
        if p.temp_armor_loss > 0:
            lost_a = min(p.armor, p.temp_armor_loss)
            p.armor -= lost_a
            p.temp_armor_loss = 0
            if lost_a > 0:
                self.log(f"🛡️ {p.name} 的临时护甲失效，失去 {lost_a} 点护甲。")

        if p.temp_hp_loss > 0:
            amt = p.temp_hp_loss
            p.temp_hp_loss = 0
            self.lose_hp_direct(p.id, amt, reason="临时生命到期")
            if self.phase == "game_over":
                return
            if not p.alive:
                self.end_turn()
                return

        def continue_normal_start():
            if p.skip_action_this_turn:
                self.log(f"🚫 {p.name} 受【乐不思蜀】影响，本回合将跳过行动阶段！")

            def proceed_event_draw():
                if self.phase == "game_over":
                    return
                if not p.alive:
                    self.end_turn()
                    return
                self._after_event_pending = True
                if p.stargaze_next:
                    p.stargaze_next = False
                    drawn = []
                    for _ in range(3):
                        ev = self.draw_event_card()
                        if ev:
                            drawn.append(ev)
                    if len(drawn) > 1:
                        def on_star(res: Dict[str, Any]):
                            chosen_id = res.get("choice")
                            chosen = next((e for e in drawn if e["uid"] == chosen_id), drawn[0])
                            for e in drawn:
                                if e["uid"] != chosen["uid"]:
                                    self.event_discard.append(e)
                            self._trigger_event(p, chosen)
                            self._pump_pending_queue()

                        self.push_pending(
                            {
                                "type": "choose_option",
                                "player_id": p.id,
                                "title": "🔭 观星：选择本回合的事件牌",
                                "description": "你从事件牌堆摸出 3 张牌，选择其中 1 张触发：",
                                "options": [
                                    {"value": e["uid"], "label": f"【{e['name']}】{e['effect']}"}
                                    for e in drawn
                                ],
                            },
                            on_star,
                        )
                        return
                    elif drawn:
                        self._trigger_event(p, drawn[0])
                        self._pump_pending_queue()
                        return

                ev = self.draw_event_card()
                if ev:
                    self._trigger_event(p, ev)
                self._pump_pending_queue()

            if p.has_ability("ability_dongzuoruchao"):
                def on_surge(val: int):
                    if val == 6:
                        p.action_phases_left = 2
                        self.log(f"⚡ {p.name} 触发【动作如潮】掷出 6 点，本回合可进行两次行动阶段！", "dice")
                    else:
                        self.log(f"⚡ {p.name} 触发【动作如潮】掷出 {val} 点，未获得额外行动阶段。")
                    proceed_event_draw()

                self.request_dice(p.id, "动作如潮", on_surge)
            else:
                proceed_event_draw()

        # 2v2 队友复活机会（回合最开头、摸事件牌前询问；每队整局限 1 次）
        mate = self.teammate_of(p.id)
        if self.game_mode == "2v2" and mate and (not mate.alive) and p.team and (not self.team_revived.get(p.team, False)):
            def on_revive_choice(res: Dict[str, Any]):
                if res.get("choice") == "revive":
                    self.team_revived[p.team] = True
                    mate.alive = True
                    mate.hp = min(2, mate.max_hp)
                    mate.armor = 0
                    mate.coins = 5
                    mate.hand.clear()
                    mate.temp_hp_loss = 0
                    mate.temp_armor_loss = 0
                    mate.smoke_prevent = 0
                    mate.debt_due = 0
                    mate.debt_ready_this_turn = 0
                    mate.skip_action_next = False
                    mate.skip_action_this_turn = False
                    mate.sharp_bonus = 0
                    mate.lost_hp_since_last_turn = False
                    ab_names = "、".join(a["name"] for a in mate.abilities) or "无"
                    self.log(
                        f"✨ {p.name} 跳过自身一整个回合，成功复活了队友【{mate.name}】！（2 生命、5 金币、保留能力：{ab_names}）",
                        "heal",
                    )
                    self.end_turn()
                else:
                    continue_normal_start()

            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": p.id,
                    "title": f"✨ 2v2 队友复活：{mate.name}",
                    "description": f"你的队友【{mate.name}】已阵亡。是否跳过自身一整个回合将其以 2 生命、5 金币、保留原能力牌复活？（每队整局限 1 次）",
                    "options": [
                        {"value": "revive", "label": f"✨ 跳过本回合，立即复活【{mate.name}】"},
                        {"value": "normal", "label": "暂不复活，正常进行本回合"},
                    ],
                },
                on_revive_choice,
            )
            return

        continue_normal_start()

    def _finish_start_phase(self):
        if self.check_game_over():
            return
        p = self.current_player
        if not p.alive:
            self.end_turn()
            return
        # 起始阶段（2）获得1枚金币（自立：失去固定收入）
        if p.has_ability("ability_zili"):
            self.log(f"💼 {p.name} 拥有【自立】，失去起始阶段固定收入。")
        else:
            self.gain_coins(p.id, 1, reason="起始阶段固定收入")

        # 如果事件已经打开了分店商店，保持 shop 阶段
        if self.phase != "shop":
            self.phase = "prepare"
        self.bump()

    # ---------------------- 30 张事件牌完整实现 ----------------------
    def _trigger_event(self, p: Player, ev: Dict[str, Any]):
        self.current_event = ev
        self.event_discard.append(ev)
        self.log(f"📜 触发事件【{ev['name']}】：{ev['effect']}", "event")
        eid = ev["id"]

        # 无选项即时事件
        if eid == "event_tianjianghengcai":
            for pl in self.alive_players():
                self.gain_coins(pl.id, 1, reason="天降横财")
            return
        if eid == "event_yiwaizhicai":
            self.gain_coins(p.id, 2, reason="意外之财")
            return
        if eid == "event_shikongmofa":
            self.deal_damage(None, p.id, 1, reason="失控魔法")
            return
        if eid == "event_gushenzhushi":
            for pl in self.alive_players():
                self.deal_damage(None, pl.id, 1, reason="古神注视")
            return
        if eid == "event_taoyuanjieyi":
            for pl in self.alive_players():
                self.heal_hp(pl.id, 1, reason="桃园结义")
            return
        if eid == "event_xiangpiaopiao":
            self.heal_hp(p.id, 1, reason="香飘飘热饮")
            return
        if eid == "event_fendian":
            def on_branch(res: Dict[str, Any]):
                ch = res.get("choice", "random")
                if ch == "basic":
                    self._open_basic_shop(p, return_phase="prepare", is_branch=True)
                else:
                    self._open_shop(p, return_phase="prepare", is_branch=True)

            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": p.id,
                    "title": "🏪 分店：选择要逛的商店",
                    "description": ev.get("flavor", ""),
                    "event": ev,
                    "options": [
                        {"value": "random", "label": "🏪 打开随机商店（3 道具 + 1 能力）"},
                        {"value": "basic", "label": "🧰 打开基础商店（小刀 / 护甲 / 绷带）"},
                    ],
                },
                on_branch,
            )
            return
        if eid == "event_chubuqudefangjian":
            secret_val = random.randint(1, 6)
            is_odd = (secret_val % 2 == 1)

            def on_guess(res: Dict[str, Any]):
                responses = res.get("responses", {})
                parity = "单数" if is_odd else "双数"
                self._set_last_dice({"player_id": p.id, "player_name": "暗骰", "value": secret_val, "reason": "出不去的房间"})
                self.log(f"🎲 暗骰揭晓：{secret_val} 点（{parity}）！", "dice")
                for pl in self.alive_players():
                    guess = responses.get(pl.id, {}).get("choice", "odd")
                    if (guess == "odd" and is_odd) or (guess == "even" and not is_odd):
                        self.gain_coins(pl.id, 2, reason="出不去的房间猜对")
                    else:
                        self.lose_coins(pl.id, 2, reason="出不去的房间猜错")

            self.push_pending(
                {
                    "type": "choose_option",
                    "multi": True,
                    "waiting_players": [pl.id for pl in self.alive_players()],
                    "responses": {},
                    "title": "🚪 出不去的房间：猜测暗骰单双",
                    "description": "桌上掷出了一颗暗骰（不受任何效果影响），猜对获得 2 金币，猜错失去 2 金币！",
                    "event": ev,
                    "options": [
                        {"value": "odd", "label": "猜单数（1, 3, 5）"},
                        {"value": "even", "label": "猜双数（2, 4, 6）"},
                    ],
                },
                on_guess,
            )
            return
        if eid == "event_paimaihui":
            alive = self.alive_players()
            goods = []
            for _ in range(len(alive)):
                c = self.draw_shop_card()
                if c:
                    goods.append(c)
            if not goods:
                return
            # 按金币最多者开始，顺时针排序
            max_coins = max(pl.coins for pl in alive)
            start_pl = next(pl for pl in alive if pl.coins == max_coins)
            start_seat = self.players.index(start_pl)
            order = []
            for offset in range(len(self.players)):
                pl = self.players[(start_seat + offset) % len(self.players)]
                if pl.alive:
                    order.append(pl.id)

            def auction_step(idx: int):
                if idx >= len(order) or not goods:
                    for left in goods:
                        self.discard_card(left)
                    return
                bidder = self.get_player(order[idx])
                if not bidder.alive:
                    auction_step(idx + 1)
                    return
                opts = [{"value": "pass", "label": "不购买，跳过"}]
                for c in goods:
                    can_buy = bidder.coins >= c["cost"]
                    opts.append({
                        "value": c["uid"],
                        "label": f"购买【{c['name']}】（{c['cost']} 金币）- {c['effect']}",
                        "disabled": not can_buy,
                    })

                def on_bid(res: Dict[str, Any]):
                    ch = res.get("choice", "pass")
                    if ch != "pass":
                        chosen = next((c for c in goods if c["uid"] == ch), None)
                        if chosen and bidder.coins >= chosen["cost"]:
                            bidder.coins -= chosen["cost"]
                            goods.remove(chosen)
                            self.log(f"🔨 拍卖会：{bidder.name} 花费 {chosen['cost']} 金币拍下【{chosen['name']}】！")
                            self.give_card_to_hand(bidder.id, chosen, reason="拍卖会")
                    auction_step(idx + 1)

                self.push_pending(
                    {
                        "type": "choose_option",
                        "player_id": bidder.id,
                        "title": f"🔨 拍卖会（{bidder.name} 选购，当前 {bidder.coins} 金币）",
                        "description": "由金币最多者起顺时针选购 1 件展品：",
                        "event": ev,
                        "options": opts,
                    },
                    on_bid,
                )

            auction_step(0)
            return

        # 其余带选项的个人事件
        self._trigger_choice_event(p, ev)

    def _trigger_choice_event(self, p: Player, ev: Dict[str, Any]):
        eid = ev["id"]
        damage_cards = [c for c in p.hand if DB.is_damage_item(c)]
        ge2_cards = [c for c in p.hand if DB.is_max_damage_ge2(c)]
        ge3_cost_cards = [c for c in p.hand if c.get("cost", 0) >= 3]
        all_disc = self.all_discard_cards()
        discard_le4 = [c for c in all_disc if c.get("cost", 0) <= 4]

        def ask_event_choice(options: List[Dict[str, Any]], handler: Callable[[str], None]):
            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": p.id,
                    "title": f"📜 事件：{ev['name']}",
                    "description": ev.get("flavor", ""),
                    "event": ev,
                    "options": options,
                },
                lambda res: handler(res.get("choice", "")),
            )

        if eid == "event_linshigong":
            def handle(ch):
                if ch == "1":
                    p.skip_action_this_turn = True
                    self.gain_coins(p.id, 4, reason="临时工打工")
                else:
                    self.log(f"{p.name} 傲然拒绝了打工。")
            ask_event_choice([
                {"value": "1", "label": "(1) 打工：本回合跳过行动阶段，获得 4 金币"},
                {"value": "2", "label": "(2) 安能摧眉折腰事权贵？"},
            ], handle)

        elif eid == "event_bingjing":
            def handle(ch):
                if ch == "1" and damage_cards:
                    self._ask_discard_cards(p, damage_cards, 1, 1, "弃置 1 张能造成伤害的道具牌", lambda _: self.gain_coins(p.id, 4, reason="教训冰精"))
                else:
                    self.log(f"{p.name} 转头离去。")
            ask_event_choice([
                {"value": "1", "label": "(1) 教训一下：弃置1张伤害道具牌，获得 4 金币", "disabled": len(damage_cards) == 0},
                {"value": "2", "label": "(2) 不跟傻子计较，转头离去"},
            ], handle)

        elif eid == "event_lajihuishou":
            def handle(ch):
                if ch == "1" and len(p.hand) > 0:
                    def after_disc(_):
                        def on_roll(v):
                            if v == 1:
                                self.gain_coins(p.id, 1, reason="垃圾回收-纸板")
                            elif 2 <= v <= 4:
                                self.gain_coins(p.id, 4, reason="垃圾回收-有用零件")
                            else:
                                self.gain_coins(p.id, 2, reason="垃圾回收-大货")
                                self._ask_pick_from_discard(p, self.all_discard_cards(), "从弃牌堆选 1 张牌加入手牌")
                        self.request_dice(p.id, "垃圾回收(淘垃圾)", on_roll)
                    self._ask_discard_cards(p, p.hand, 1, 1, "弃置 1 张手牌来淘垃圾", after_disc)
                elif ch == "2" and p.coins >= 2:
                    self.lose_coins(p.id, 2, reason="垃圾回收找老板")
                    def on_roll(v):
                        if v <= 2:
                            self.log("垃圾回收：老板给了些完全没用的东西。")
                        elif v <= 5:
                            self.gain_coins(p.id, 4, reason="垃圾回收-实诚老板")
                        else:
                            self.increase_max_armor(p.id, 1, reason="垃圾回收-好装备")
                    self.request_dice(p.id, "垃圾回收(老板找货)", on_roll)
            ask_event_choice([
                {"value": "1", "label": "(1) 随便淘点垃圾：弃置1张手牌并掷骰", "disabled": len(p.hand) == 0},
                {"value": "2", "label": "(2) 让老板找好货：花费2金币并掷骰", "disabled": p.coins < 2},
                {"value": "3", "label": "(3) 离开废品厂"},
            ], handle)

        elif eid == "event_waixingren":
            def handle(ch):
                if ch == "1":
                    for a in p.abilities:
                        self.discard_card(a)
                    p.abilities.clear()
                    p.max_abilities = max(0, p.max_abilities - 1)
                    p.alien_mod = True
                    self.log(f"👽 {p.name} 接受外星人改造！能力上限降至 {p.max_abilities}，此后手牌中的能力牌可视为任意手牌基础/道具牌打出！", "event")
                else:
                    self.log(f"{p.name} 逃离了手术台。")
            ask_event_choice([
                {"value": "1", "label": "(1) 接受改造：弃置所有能力牌，能力上限-1，能力牌可当任意手牌道具打出"},
                {"value": "2", "label": "(2) 逃跑"},
            ], handle)

        elif eid == "event_qiguaishangren":
            def handle(ch):
                if ch == "1" and p.coins >= 1:
                    self.lose_coins(p.id, 1, reason="奇怪商人")
                    def on_roll(v):
                        if v <= 2:
                            self.log("奇怪商人：买到一堆无用的垃圾。")
                        elif v <= 4:
                            self.gain_coins(p.id, 3, reason="奇怪商人-珠宝")
                        else:
                            pool_now = self.all_discard_cards()
                            if p.hand and pool_now:
                                def after_disc(disc_list):
                                    if disc_list:
                                        self._ask_pick_from_discard(p, self.all_discard_cards(), "神秘大奖：从弃牌堆选 1 张牌加入手牌")
                                self._ask_discard_cards(p, p.hand, 0, 1, "神秘大奖：可弃置 1 张手牌换取弃牌堆 1 张牌", after_disc)
                            else:
                                self.log("奇怪商人：抽中神秘大奖，但手牌或弃牌堆为空。")
                    self.request_dice(p.id, "奇怪商人", on_roll)
                else:
                    self.log(f"{p.name} 未理会奇怪商人。")
            ask_event_choice([
                {"value": "1", "label": "(1) 购买神秘商品：花费 1 金币并掷骰", "disabled": p.coins < 1},
                {"value": "2", "label": "(2) 不做理会"},
            ], handle)

        elif eid == "event_anquanbaoxiang":
            def handle(ch):
                if ch == "1":
                    self.lose_hp_direct(p.id, 1, reason="安全宝箱")
                    if p.alive:
                        c = self.draw_shop_card()
                        if c:
                            self.give_card_to_hand(p.id, c, reason="安全宝箱")
                else:
                    self.gain_coins(p.id, 1, reason="谨慎离开宝箱")
            ask_event_choice([
                {"value": "1", "label": "(1) 打开宝箱：失去 1 生命，摸 1 张商店牌"},
                {"value": "2", "label": "(2) 谨慎离开：获得 1 金币"},
            ], handle)

        elif eid == "event_qiaokeli":
            def handle(ch):
                if ch == "1":
                    p.chocolate_tokens += 1
                    self.log(f"🍫 {p.name} 吃了金币巧克力，获得 1 枚巧克力标记（下次掷骰后可令点数 +1 或 -1）！", "event")
                else:
                    self.log(f"🐶 {p.name} 把巧克力扔了喂狗（狗狗很开心？）。")
            ask_event_choice([
                {"value": "1", "label": "(1) 吃了：甜甜的，获得 1 枚巧克力标记（下次掷骰可 ±1）"},
                {"value": "2", "label": "(2) 扔了喂狗：无事发生"},
            ], handle)

        elif eid == "event_yingjiyiliaozhan":
            def handle(ch):
                if ch == "1" and p.coins >= 3:
                    self.lose_coins(p.id, 3, reason="应急医疗站")
                    self.heal_hp(p.id, 1, reason="接受治疗")
                elif ch == "2" and p.coins >= 6:
                    self.lose_coins(p.id, 6, reason="应急医疗站")
                    self.heal_hp(p.id, 2, reason="高级治疗")
                else:
                    self.log(f"{p.name} 离开了医疗站。")
            ask_event_choice([
                {"value": "1", "label": "(1) 接受治疗：花费 3 金币，恢复 1 生命", "disabled": p.coins < 3},
                {"value": "2", "label": "(2) 高级治疗：花费 6 金币，恢复 2 生命", "disabled": p.coins < 6},
                {"value": "3", "label": "(3) 还是算了"},
            ], handle)

        elif eid == "event_canpofazhen":
            def handle(ch):
                if ch == "1":
                    def on_roll(v):
                        if v <= 2:
                            self.heal_hp(p.id, 1, reason="残破法阵")
                        elif v <= 4:
                            c = self.draw_shop_card()
                            if c:
                                self.give_card_to_hand(p.id, c, reason="残破法阵")
                        else:
                            self.deal_damage(None, p.id, 1, reason="残破法阵反噬")
                    self.request_dice(p.id, "残破法阵", on_roll)
                else:
                    self.log(f"{p.name} 离开了残破法阵。")
            ask_event_choice([
                {"value": "1", "label": "(1) 启动法阵并掷骰（1-2回血 / 3-4摸牌 / 5-6受伤）"},
                {"value": "2", "label": "(2) 离开"},
            ], handle)

        elif eid == "event_shenxiangcanguan":
            def handle(ch):
                if ch == "1" and p.coins >= 3:
                    self.lose_coins(p.id, 3, reason="深巷餐馆")
                    self.heal_hp(p.id, 1, reason="吃成品")
                else:
                    def on_roll(v):
                        if v <= 2:
                            self.increase_max_armor(p.id, 1, reason="深巷餐馆实验品")
                        elif v <= 4:
                            self.deal_damage(None, p.id, 1, reason="深巷餐馆实验品拉肚子")
                        else:
                            self.heal_hp(p.id, 1, reason="深巷餐馆实验品意外美味")
                    self.request_dice(p.id, "深巷餐馆实验品", on_roll)
            ask_event_choice([
                {"value": "1", "label": "(1) 吃成品：花费 3 金币，恢复 1 生命", "disabled": p.coins < 3},
                {"value": "2", "label": "(2) 吃实验品（免费）：掷骰决定后果"},
            ], handle)

        elif eid == "event_shenshe":
            def handle(ch):
                if ch == "1" and p.coins >= 3:
                    self.lose_coins(p.id, 3, reason="神社祈愿")
                    self.heal_hp(p.id, 1, reason="健康长寿祈愿")
                elif ch == "2" and p.coins >= 3:
                    self.lose_coins(p.id, 3, reason="神社祈愿")
                    c = self.draw_shop_card()
                    if c:
                        self.give_card_to_hand(p.id, c, reason="生意兴隆祈愿")
                elif ch == "3" and p.coins >= 2:
                    self.lose_coins(p.id, 2, reason="神社祈愿")
                    self.gain_armor(p.id, 1, reason="交通安全祈愿")
                else:
                    self.log(f"{p.name} 转身向山里走去。")
            ask_event_choice([
                {"value": "1", "label": "(1) 健康长寿：花 3 金币恢复 1 生命", "disabled": p.coins < 3},
                {"value": "2", "label": "(2) 生意兴隆：花 3 金币摸 1 张商店牌", "disabled": p.coins < 3},
                {"value": "3", "label": "(3) 交通安全：花 2 金币获得 1 护甲", "disabled": p.coins < 2},
                {"value": "4", "label": "(4) 不迷信，转身离开"},
            ], handle)

        elif eid == "event_jitan":
            def handle(ch):
                if ch == "1" and p.max_hp > 1:
                    p.max_hp -= 1
                    if p.hp > p.max_hp:
                        p.hp = p.max_hp
                    p.max_abilities += 1
                    self.log(f"⛪ {p.name} 献出生命，生命上限降至 {p.max_hp}，能力上限升至 {p.max_abilities}！", "event")
                elif ch == "2" and p.coins >= 4 and discard_le4:
                    self.lose_coins(p.id, 4, reason="祭坛献上财富")
                    self._ask_pick_from_discard(p, discard_le4, "从弃牌堆选择 1 张价格 ≤ 4 的牌")
                elif ch == "3" and ge3_cost_cards:
                    self._ask_discard_cards(p, ge3_cost_cards, 1, 1, "弃置 1 张价格 ≥ 3 的手牌", lambda _: self.gain_coins(p.id, 5, reason="祭坛献出宝物"))
                else:
                    self.log(f"{p.name} 离开了祭坛。")
            ask_event_choice([
                {"value": "1", "label": "(1) 献出生命：生命上限-1，能力上限+1", "disabled": p.max_hp <= 1},
                {"value": "2", "label": "(2) 献上财富：花 4 金币从弃牌堆选1张价格≤4的牌", "disabled": p.coins < 4 or len(discard_le4) == 0},
                {"value": "3", "label": "(3) 献出宝物：弃置1张价格≥3的手牌，获得 5 金币", "disabled": len(ge3_cost_cards) == 0},
                {"value": "4", "label": "(4) 不求收获，无需付出"},
            ], handle)

        elif eid == "event_kuihuabaodian":
            def handle(ch):
                if ch == "1" and damage_cards:
                    def after_disc(_):
                        self.lose_hp_direct(p.id, 1, reason="修炼葵花宝典")
                        if p.alive:
                            p.kuihua_mod = True
                            self.log(f"📕 {p.name} 练成《葵花宝典》！此后每回合一次可花 2 金币使出牌上限+1！", "event")
                    self._ask_discard_cards(p, damage_cards, 1, 1, "弃置 1 张伤害道具牌以练功", after_disc)
                else:
                    self.log(f"{p.name} 抛弃了《葵花宝典》。")
            ask_event_choice([
                {"value": "1", "label": "(1) 练！：弃1张伤害道具牌并失1生命，此后每回合可花2金币出牌上限+1", "disabled": len(damage_cards) == 0},
                {"value": "2", "label": "(2) 传宗接代，抛弃此书"},
            ], handle)

        elif eid == "event_cangbaotu":
            def handle(ch):
                if ch == "1":
                    tries = 0
                    while tries < 30:
                        tries += 1
                        c = self.draw_shop_card()
                        if not c:
                            break
                        if c.get("cost", 0) <= 4:
                            self.give_card_to_hand(p.id, c, reason="藏宝图宝藏")
                            break
                        else:
                            self.discard_card(c)
                            self.log(f"🗺️ 藏宝图摸到【{c['name']}】（{c['cost']}金币 > 4），弃置重摸。")
                else:
                    self.gain_coins(p.id, 3, reason="卖掉藏宝图")
            ask_event_choice([
                {"value": "1", "label": "(1) 拿走宝藏：摸商店牌直到价格 ≤ 4"},
                {"value": "2", "label": "(2) 复原并卖掉藏宝图：获得 3 金币"},
            ], handle)

        elif eid == "event_jietouxiaofan":
            def handle(ch):
                if ch == "1" and p.coins >= 3:
                    self.lose_coins(p.id, 3, reason="街头小贩买货")
                    c = self.draw_shop_card()
                    if c:
                        self.give_card_to_hand(p.id, c, reason="街头小贩")
                elif ch == "2" and damage_cards:
                    def after_disc(_):
                        for _ in range(2):
                            c = self.draw_shop_card()
                            if c:
                                self.give_card_to_hand(p.id, c, reason="抢劫小贩")
                    self._ask_discard_cards(p, damage_cards, 1, 1, "弃置 1 张伤害道具牌抢劫小贩", after_disc)
                else:
                    self.gain_coins(p.id, 2, reason="告诉警察叔叔")
            ask_event_choice([
                {"value": "1", "label": "(1) 买一些：花 3 金币摸 1 张商店牌", "disabled": p.coins < 3},
                {"value": "2", "label": "(2) 抢劫：弃 1 张伤害道具牌，摸 2 张商店牌", "disabled": len(damage_cards) == 0},
                {"value": "3", "label": "(3) 告诉警察叔叔：获得 2 金币"},
            ], handle)

        elif eid == "event_xunlianrenou":
            def handle(ch):
                if ch == "1" and ge2_cards:
                    def after_disc(_):
                        self.gain_coins(p.id, 3, reason="击破训练人偶")
                        c = self.draw_shop_card()
                        if c:
                            self.give_card_to_hand(p.id, c, reason="训练人偶宝藏")
                    self._ask_discard_cards(p, ge2_cards, 1, 1, "弃置 1 张最大伤害 ≥ 2 的道具牌", after_disc)
                else:
                    self.log(f"{p.name} 无视了训练人偶。")
            ask_event_choice([
                {"value": "1", "label": "(1) 击打：弃1张最大伤害≥2的道具牌，得3金币并摸1张牌", "disabled": len(ge2_cards) == 0},
                {"value": "2", "label": "(2) 无视"},
            ], handle)

        elif eid == "event_xuyuanjing":
            def handle(ch):
                if ch == "1" and p.coins >= 3:
                    self.lose_coins(p.id, 3, reason="许愿井")
                    c = self.draw_shop_card()
                    if c:
                        self.give_card_to_hand(p.id, c, reason="许愿井")
                elif ch == "2":
                    self.gain_coins(p.id, 3, reason="许愿井捞钱")
                elif ch == "3" and len(p.hand) >= 2:
                    def after_disc(_):
                        for _ in range(3):
                            c = self.draw_shop_card()
                            if c:
                                self.give_card_to_hand(p.id, c, reason="许愿井回礼")
                    self._ask_discard_cards(p, p.hand, 2, 2, "选择 2 张手牌扔进许愿井", after_disc)
            ask_event_choice([
                {"value": "1", "label": "(1) 许愿：花 3 金币摸 1 张商店牌", "disabled": p.coins < 3},
                {"value": "2", "label": "(2) 捞钱：获得 3 金币"},
                {"value": "3", "label": "(3) 扔东西进去：弃 2 张手牌，摸 3 张商店牌", "disabled": len(p.hand) < 2},
            ], handle)

        elif eid == "event_duma":
            def handle(ch):
                if ch == "1" and p.coins >= 2:
                    def on_bet(res: Dict[str, Any]):
                        bet = max(2, min(p.coins, int(res.get("number", 2))))
                        p.coins -= bet
                        self.log(f"🐎 {p.name} 押注 {bet} 金币在【白马】上！")
                        def on_roll(v):
                            if v <= 4:
                                win = max(1, bet // 2)
                                p.coins += bet
                                self.gain_coins(p.id, win, reason="押白马获胜(返本+盈利)")
                            else:
                                self.log(f"🐎 白马落败，{p.name} 失去了 {bet} 金币。")
                        self.request_dice(p.id, "赌马(白马)", on_roll)
                    self.push_pending(
                        {
                            "type": "choose_number",
                            "player_id": p.id,
                            "title": "🐎 赌马：押注白马",
                            "description": f"请选择押注金币数量（2 ~ {p.coins}）：",
                            "min": 2,
                            "max": p.coins,
                            "default": min(2, p.coins),
                        },
                        on_bet,
                        front=True,
                    )
                elif ch == "2" and p.coins >= 1:
                    def on_bet(res: Dict[str, Any]):
                        bet = max(1, min(p.coins, int(res.get("number", 1))))
                        p.coins -= bet
                        self.log(f"🐎 {p.name} 押注 {bet} 金币在【黑马】上！")
                        def on_roll(v):
                            if v <= 2:
                                p.coins += bet
                                self.gain_coins(p.id, bet, reason="押黑马大胜(返本+盈利)")
                            elif v <= 4:
                                p.coins += bet
                                self.log(f"🐎 赛场平局，退回 {p.name} 所押的 {bet} 金币。")
                            else:
                                self.log(f"🐎 黑马落败，{p.name} 失去了 {bet} 金币。")
                        self.request_dice(p.id, "赌马(黑马)", on_roll)
                    self.push_pending(
                        {
                            "type": "choose_number",
                            "player_id": p.id,
                            "title": "🐎 赌马：押注黑马",
                            "description": f"请选择押注金币数量（1 ~ {p.coins}）：",
                            "min": 1,
                            "max": p.coins,
                            "default": min(2, p.coins),
                        },
                        on_bet,
                        front=True,
                    )
                else:
                    self.log(f"{p.name} 遵纪守法，拒绝了赌博。")
            ask_event_choice([
                {"value": "1", "label": "(1) 押白马（至少2金）：1-4 赢半注（向下取整，至少+1），5-6 输掉", "disabled": p.coins < 2},
                {"value": "2", "label": "(2) 押黑马：1-2 赢全注，3-4 退本金，5-6 输掉", "disabled": p.coins < 1},
                {"value": "3", "label": "(3) 遵纪守法，拒绝赌博"},
            ], handle)

        elif eid == "event_yeshengmogu":
            def handle(ch):
                if ch == "1":
                    def on_roll(v):
                        if v <= 4:
                            self.heal_hp(p.id, 1, reason="野生蘑菇美味")
                        else:
                            self.deal_damage(None, p.id, 1, reason="野生蘑菇中毒")
                    self.request_dice(p.id, "吃野生蘑菇", on_roll)
                else:
                    self.gain_coins(p.id, 2, reason="卖掉野生蘑菇")
            ask_event_choice([
                {"value": "1", "label": "(1) 吃掉：掷骰 1-4 回 1 血，5-6 受 1 伤"},
                {"value": "2", "label": "(2) 卖掉：获得 2 金币"},
            ], handle)

        elif eid == "event_xianjingxiang":
            def handle(ch):
                if ch == "1":
                    self.lose_hp_direct(p.id, 1, reason="陷阱箱")
                    if p.alive:
                        for _ in range(2):
                            c = self.draw_shop_card()
                            if c:
                                self.give_card_to_hand(p.id, c, reason="陷阱箱")
                else:
                    self.log(f"{p.name} 把陷阱箱扔到了路边。")
            ask_event_choice([
                {"value": "1", "label": "(1) 打开：失去 1 生命，摸 2 张商店牌"},
                {"value": "2", "label": "(2) 扔到路边"},
            ], handle)

        elif eid == "event_jihuan":
            def handle(ch):
                if ch == "1" and len(p.hand) > 0:
                    def after_disc(disc_list):
                        if not disc_list:
                            return
                        target_val = sum(c.get("cost", 0) for c in disc_list)
                        gained_val = 0
                        drawn_cards = []
                        while gained_val <= target_val and len(drawn_cards) < 12:
                            c = self.draw_shop_card()
                            if not c:
                                break
                            drawn_cards.append(c)
                            gained_val += c.get("cost", 0)
                        for c in drawn_cards:
                            self.give_card_to_hand(p.id, c, reason="集换")
                    self._ask_discard_cards(p, p.hand, 1, len(p.hand), "选择要集换弃置的手牌（摸牌直到总价超过所弃牌）", after_disc)
                else:
                    self.log(f"{p.name} 拒绝了集换。")
            ask_event_choice([
                {"value": "1", "label": "(1) 换几张：弃置任意张手牌，摸牌直到总价超过所弃牌", "disabled": len(p.hand) == 0},
                {"value": "2", "label": "(2) 败家玩意，不玩"},
            ], handle)

    # ---------------------- 辅助弹窗 ----------------------
    def _ask_discard_cards(
        self,
        p: Player,
        eligible_cards: List[Dict[str, Any]],
        min_sel: int,
        max_sel: int,
        desc: str,
        callback: Callable[[List[Dict[str, Any]]], None],
    ):
        def on_res(res: Dict[str, Any]):
            uids = res.get("card_uids", [])
            discarded = []
            for uid in uids:
                for idx, c in enumerate(p.hand):
                    if c["uid"] == uid:
                        disc = p.hand.pop(idx)
                        self.discard_card(disc)
                        discarded.append(disc)
                        self.log(f"🗑️ {p.name} 弃置了【{disc['name']}】。")
                        break
            callback(discarded)

        self.push_pending(
            {
                "type": "choose_cards",
                "player_id": p.id,
                "title": "选择弃置手牌",
                "description": desc,
                "cards": deepcopy(eligible_cards),
                "min_select": min_sel,
                "max_select": max_sel,
            },
            on_res,
            front=True,
        )

    def _ask_pick_from_discard(self, p: Player, pool: List[Dict[str, Any]], title: str):
        if not pool:
            self.log("弃牌堆中没有可选卡牌。")
            return
        # 去重展示最后若干张或全部
        opts = [
            {"value": c["uid"], "label": f"【{c['name']}】（{c['cost']}金 · {'能力' if c['category']=='ability' else '道具'}）{c['effect']}"}
            for c in reversed(pool[-20:])
        ]

        def on_pick(res: Dict[str, Any]):
            uid = res.get("choice")
            for pile in (self.item_discard, self.ability_discard):
                for idx, c in enumerate(pile):
                    if c["uid"] == uid:
                        picked = pile.pop(idx)
                        self.give_card_to_hand(p.id, picked, reason="回收")
                        return

        self.push_pending(
            {
                "type": "choose_option",
                "player_id": p.id,
                "title": title,
                "description": "请从弃牌堆中选择 1 张牌加入手牌：",
                "options": opts,
            },
            on_pick,
            front=True,
        )

    # ---------------------- 准备阶段 & 双商店（随机商店 3+1 / 基础商店） ----------------------
    def _open_shop(self, p: Player, return_phase: str = "action", is_branch: bool = False):
        self.phase = "shop"
        self.shop_type = "random"
        self.opened_shop_this_turn = True
        self.shop_return_phase = return_phase
        p.shop_bought_count = 0
        item_cnt = 4 if p.has_ability("ability_gouwuche") else 3
        self.shop_items = []
        for _ in range(item_cnt):
            c = self.draw_item_card()
            if c:
                self.shop_items.append({"card": c, "discount_half": False, "sold": False})
        ab = self.draw_ability_card()
        if ab:
            self.shop_items.append({"card": ab, "discount_half": False, "sold": False})
        tag = "（分店）" if is_branch else ""
        self.log(f"🏪 {p.name} 打开了随机商店{tag}，展示 {item_cnt} 张道具 + 1 张能力。", "shop")
        self.bump()

    def _refresh_basic_shop_items(self, p: Player):
        self.shop_items = []
        for cfg in BASIC_SHOP_CONFIG:
            cid = cfg["id"]
            c = DB.make_instance(cid)
            bought_n = p.basic_bought_counts.get(cid, 0)
            c["cost"] = cfg["base"] + bought_n * cfg["step"]
            self.shop_items.append({
                "card": c,
                "discount_half": False,
                "sold": p.basic_bought_total >= 3,
                "basic_id": cid,
                "base_price": cfg["base"],
                "step_price": cfg["step"],
                "bought_this_turn": bought_n,
            })

    def _open_basic_shop(self, p: Player, return_phase: str = "action", is_branch: bool = False):
        self.phase = "shop"
        self.shop_type = "basic"
        self.opened_shop_this_turn = True
        self.shop_return_phase = return_phase
        p.basic_bought_total = 0
        self._refresh_basic_shop_items(p)
        tag = "（分店）" if is_branch else ""
        self.log(f"🧰 {p.name} 打开了基础商店{tag}（每次最多买 3 张，同名牌本回合递增加价）。", "shop")
        self.bump()

    def get_shop_item_price(self, p: Player, shop_entry: Dict[str, Any]) -> int:
        if self.shop_type == "basic":
            return shop_entry["card"].get("cost", 0)
        base = shop_entry["card"].get("cost", 0)
        if shop_entry.get("discount_half"):
            base = math.ceil(base / 2)
        # 会员卡：每次在随机商店购买的第二张牌价格-2
        if p.has_ability("ability_huiyuanka") and p.shop_bought_count == 1:
            base = max(0, base - 2)
        return base

    def action_prepare_earn(self, pid: str) -> Dict[str, Any]:
        if self.phase != "prepare" or self.current_player.id != pid or self.pending:
            return {"ok": False, "error": "当前无法执行准备阶段赚钱"}
        p = self.current_player
        amt = 4 if p.has_ability("ability_zili") else 2
        self.gain_coins(p.id, amt, reason="准备阶段赚钱")
        self._enter_action_phase()
        self.bump()
        return {"ok": True}

    def action_prepare_shop(self, pid: str) -> Dict[str, Any]:
        if self.phase != "prepare" or self.current_player.id != pid or self.pending:
            return {"ok": False, "error": "当前无法打开随机商店"}
        self._open_shop(self.current_player, return_phase="action")
        return {"ok": True}

    def action_prepare_basic_shop(self, pid: str) -> Dict[str, Any]:
        if self.phase != "prepare" or self.current_player.id != pid or self.pending:
            return {"ok": False, "error": "当前无法打开基础商店"}
        self._open_basic_shop(self.current_player, return_phase="action")
        return {"ok": True}

    def action_shop_buy(self, pid: str, card_uid: str) -> Dict[str, Any]:
        if self.phase != "shop" or self.current_player.id != pid or self.pending:
            return {"ok": False, "error": "当前无法购买商品"}
        p = self.current_player

        if self.shop_type == "basic":
            if p.basic_bought_total >= 3:
                return {"ok": False, "error": "本次基础商店已达购买上限（最多 3 张）"}
            entry = next((e for e in self.shop_items if e["card"]["uid"] == card_uid or e.get("basic_id") == card_uid), None)
            if not entry:
                return {"ok": False, "error": "基础商品不存在"}
            price = self.get_shop_item_price(p, entry)
            if p.coins < price:
                return {"ok": False, "error": f"金币不足（需要 {price} 金币）"}
            p.coins -= price
            cid = entry["basic_id"]
            p.basic_bought_counts[cid] = p.basic_bought_counts.get(cid, 0) + 1
            p.basic_bought_total += 1
            p.stats["cards_bought"] += 1
            bought_card = DB.make_instance(cid)
            self.log(f"🧰 {p.name} 在基础商店花费 {price} 金币购买了【{bought_card['name']}】（本次已购 {p.basic_bought_total}/3）！", "shop")
            self.give_card_to_hand(p.id, bought_card, reason="基础商店")
            self._refresh_basic_shop_items(p)
            self.bump()
            return {"ok": True}

        entry = next((e for e in self.shop_items if e["card"]["uid"] == card_uid and not e["sold"]), None)
        if not entry:
            return {"ok": False, "error": "商品不存在或已售罄"}
        price = self.get_shop_item_price(p, entry)
        if p.coins < price:
            return {"ok": False, "error": f"金币不足（需要 {price} 金币）"}
        p.coins -= price
        entry["sold"] = True
        p.shop_bought_count += 1
        p.stats["cards_bought"] += 1
        self.log(f"🛍️ {p.name} 花费 {price} 金币购买了【{entry['card']['name']}】！", "shop")
        self.give_card_to_hand(p.id, entry["card"], reason="随机商店")
        self.bump()
        return {"ok": True}

    def action_shop_refresh(self, pid: str) -> Dict[str, Any]:
        if self.phase != "shop" or self.current_player.id != pid or self.pending:
            return {"ok": False, "error": "当前无法刷新商店"}
        if self.shop_type != "random":
            return {"ok": False, "error": "【刷新】仅可在随机商店使用"}
        p = self.current_player
        if not p.has_ability("ability_shuaxin"):
            return {"ok": False, "error": "你没有【刷新】能力"}
        if p.used_refresh_this_turn:
            return {"ok": False, "error": "本回合已使用过【刷新】"}
        if p.coins < 2:
            return {"ok": False, "error": "金币不足 2"}
        p.coins -= 2
        p.used_refresh_this_turn = True
        for e in self.shop_items:
            if not e["sold"]:
                self.discard_card(e["card"])
        item_cnt = 4 if p.has_ability("ability_gouwuche") else 3
        self.shop_items = []
        for _ in range(item_cnt):
            c = self.draw_item_card()
            if c:
                self.shop_items.append({"card": c, "discount_half": False, "sold": False})
        ab = self.draw_ability_card()
        if ab:
            self.shop_items.append({"card": ab, "discount_half": False, "sold": False})
        self.log(f"🔄 {p.name} 发动【刷新】花费 2 金币重抽随机商店！", "shop")
        self.bump()
        return {"ok": True}

    def action_shop_close(self, pid: str) -> Dict[str, Any]:
        if self.phase != "shop" or self.current_player.id != pid or self.pending:
            return {"ok": False, "error": "当前无法离开商店"}
        if self.shop_type == "random":
            for e in self.shop_items:
                if not e["sold"]:
                    self.discard_card(e["card"])
        self.shop_items = []
        if self.shop_return_phase == "prepare":
            self.phase = "prepare"
        else:
            self._enter_action_phase()
        self.bump()
        return {"ok": True}

    # ---------------------- 行动阶段 ----------------------
    def _enter_action_phase(self):
        if self.check_game_over():
            return
        p = self.current_player
        if p.skip_action_this_turn:
            self.log(f"⏭️ {p.name} 跳过本回合行动阶段。")
            self.end_turn()
            return
        self.phase = "action"
        self.bump()

    def action_earn(self, pid: str) -> Dict[str, Any]:
        if self.phase != "action" or self.current_player.id != pid or self.pending:
            return {"ok": False, "error": "当前无法行动阶段赚钱"}
        p = self.current_player
        if p.item_plays_used > 0 or p.played_any_card_this_turn:
            return {"ok": False, "error": "本行动阶段已出牌，无法再选择赚钱"}
        amt = 4 if p.has_ability("ability_zili") else 2
        self.gain_coins(p.id, amt, reason="行动阶段赚钱")
        self._finish_one_action_phase()
        return {"ok": True}

    def action_end_action(self, pid: str) -> Dict[str, Any]:
        if self.phase != "action" or self.current_player.id != pid or self.pending:
            return {"ok": False, "error": "当前无法结束行动阶段"}
        self._finish_one_action_phase()
        return {"ok": True}

    def _finish_one_action_phase(self):
        if self.check_game_over():
            return
        p = self.current_player
        p.action_phases_left -= 1
        if p.action_phases_left > 0 and p.alive:
            # 第二次行动阶段（动作如潮）
            p.item_plays_used = 0
            p.item_plays_limit = 1
            self.log(f"⚡ 【动作如潮】{p.name} 进入本回合第二次行动阶段！", "turn")
            self.bump()
            return
        self.end_turn()

    def action_corpse_whip(self, pid: str, target_pid: str) -> Dict[str, Any]:
        """大乱斗专属「鞭尸」：行动阶段每回合限 1 次（不占出牌次数），弃置一张带伤害的牌使死亡玩家接下来 2 个幽灵回合无法造成伤害"""
        if self.game_mode != "ffa":
            return {"ok": False, "error": "鞭尸仅在大乱斗模式可用"}
        if self.phase != "action" or self.current_player.id != pid or self.pending:
            return {"ok": False, "error": "仅可在自己的行动阶段进行鞭尸"}
        p = self.current_player
        if p.used_corpse_whip_this_turn:
            return {"ok": False, "error": "本回合已经进行过鞭尸"}
        if target_pid not in self.player_map:
            return {"ok": False, "error": "目标玩家不存在"}
        target = self.get_player(target_pid)
        if target.alive:
            return {"ok": False, "error": "只能对已阵亡的玩家进行鞭尸"}
        dmg_cards = [c for c in p.hand if DB.is_damage_item(c)]
        if not dmg_cards:
            return {"ok": False, "error": "手牌中没有可造成伤害的牌（基础/道具）用于鞭尸"}

        def after_disc(disc):
            if disc:
                p.used_corpse_whip_this_turn = True
                target.ghost_silenced_turns = 2
                target.stats["whipped_count"] += 1
                self.log(f"🪦 {p.name} 弃置【{disc[0]['name']}】对【{target.name}】进行了鞭尸！{target.name} 接下来 2 个幽灵回合无法攻击！", "play")

        self._ask_discard_cards(
            p,
            dmg_cards,
            1,
            1,
            f"【鞭尸】选择 1 张带伤害的牌弃置，压制幽灵【{target.name}】2 回合（不计入出牌次数）",
            after_disc,
        )
        return {"ok": True}

    def end_turn(self):
        if self.check_game_over():
            return
        p = self.current_player

        def finish_turn_after_discard():
            if self.check_game_over():
                return
            if p.alive:
                # 龟甲：本回合没出牌获得1护甲
                if not p.played_any_card_this_turn and p.has_ability("ability_guijia"):
                    self.gain_armor(p.id, 1, reason="龟甲")
                # 借贷到期结算
                if p.debt_ready_this_turn > 0:
                    debts = p.debt_ready_this_turn
                    p.debt_ready_this_turn = 0
                    for _ in range(debts):
                        if p.coins >= 4:
                            self.lose_coins(p.id, 4, reason="偿还借贷")
                        else:
                            self.log(f"🏦 {p.name} 金币不足 4，无力偿还【借贷】，受到 1 点伤害！", "damage")
                            self.deal_damage(None, p.id, 1, reason="借贷违约")
                            if not p.alive or self.phase == "game_over":
                                return
                # 重置仪式匕首标记（从现在起直到下次自己回合之间是否掉血）
                p.lost_hp_since_last_turn = False

            if self.check_game_over():
                return
            self._advance_to_next_player()

        # V2：手牌上限在回合结束时结算（最多保留 5 张）
        if p.alive and len(p.hand) > 5:
            self._check_hand_overflow(p.id, on_done=finish_turn_after_discard)
            return

        finish_turn_after_discard()

    # ---------------------- 主动能力触发 ----------------------
    def action_use_active_ability(self, pid: str, ability_key: str) -> Dict[str, Any]:
        if self.current_player.id != pid or self.pending or self.phase == "game_over":
            return {"ok": False, "error": "当前无法发动主动能力"}
        p = self.current_player

        if ability_key == "haste":
            if not p.has_ability("ability_jiasushu"):
                return {"ok": False, "error": "未装备【加速术】"}
            if p.used_haste_this_turn:
                return {"ok": False, "error": "本回合已使用过【加速术】"}
            if p.coins < 3:
                return {"ok": False, "error": "金币不足 3"}
            p.coins -= 3
            p.used_haste_this_turn = True
            p.item_plays_limit += 1
            self.log(f"⚡ {p.name} 发动【加速术】花费 3 金币，本回合出牌上限 +1（{p.item_plays_limit}）！")
            self.bump()
            return {"ok": True}

        if ability_key == "kuihua":
            if not p.kuihua_mod:
                return {"ok": False, "error": "未修炼【葵花宝典】"}
            if p.used_kuihua_this_turn:
                return {"ok": False, "error": "本回合已使用过【葵花宝典】"}
            if p.coins < 2:
                return {"ok": False, "error": "金币不足 2"}
            p.coins -= 2
            p.used_kuihua_this_turn = True
            p.item_plays_limit += 1
            self.log(f"📕 {p.name} 运转【葵花宝典】花费 2 金币，本回合出牌上限 +1（{p.item_plays_limit}）！")
            self.bump()
            return {"ok": True}

        if ability_key == "reforge":
            if not p.has_ability("ability_chongzhu"):
                return {"ok": False, "error": "未装备【重铸】"}
            if p.used_reforge_this_turn:
                return {"ok": False, "error": "本回合已使用过【重铸】"}
            if not p.hand:
                return {"ok": False, "error": "没有手牌可供重铸"}

            def after_disc(disc):
                if disc:
                    p.used_reforge_this_turn = True
                    c = self.draw_shop_card()
                    if c:
                        self.give_card_to_hand(p.id, c, reason="重铸")

            self._ask_discard_cards(p, p.hand, 1, 1, "【重铸】选择 1 张手牌弃置并重摸 1 张商店牌", after_disc)
            return {"ok": True}

        return {"ok": False, "error": "未知主动能力"}

    # ---------------------- 出牌管线（能力牌 & 基础/道具牌） ----------------------
    def _is_card_free_now(self, p: Player, card: Dict[str, Any], effective: Optional[Dict[str, Any]] = None) -> bool:
        eff = effective or card
        if eff["category"] == "ability":
            return True
        if self.phase == "shop":
            return True
        cid = eff["id"]
        if cid in FREE_ACTION_ITEM_IDS:
            return True
        if cid == "item_bengdai" and not p.used_free_bandage_this_turn:
            return True
        if cid == "item_xiaodao" and p.free_xiaodao_remaining > 0:
            return True
        if card["uid"] in p.free_card_uids:
            return True
        return False

    def can_play_card(self, p: Player, card: Dict[str, Any]) -> Tuple[bool, str]:
        if card["uid"] in p.blocked_card_uids:
            return False, "此牌本回合被【不准】禁止打出"
        cid = card["id"]

        if self.phase == "shop":
            if cid == "item_jiedai":
                return True, ""
            if cid == "item_zhekouquan":
                if self.shop_type != "random":
                    return False, "【折扣券】仅可在随机商店使用"
                return True, ""
            return False, "商店阶段仅可打出【借贷】或【折扣券】"

        if self.phase != "action":
            return False, "仅可在行动阶段出牌"

        if card["category"] == "ability":
            can_equip = (p.max_abilities > 0) and (not p.has_ability(cid))
            if not can_equip and not p.alien_mod:
                if p.has_ability(cid):
                    return False, "不能同时生效两张同名能力牌"
                return False, "你的能力牌上限为 0"
            return True, ""

        # 基础/道具牌
        if cid in REACTION_ONLY_ITEM_IDS:
            return False, "此牌仅在特定响应时机打出"
        if cid in SHOP_PHASE_ITEM_IDS:
            return False, "此牌仅在打开商店后打出"
        if cid == "item_dianju":
            other_non_basic = [c for c in p.hand if c["uid"] != card["uid"] and DB.is_non_basic_item(c)]
            if len(other_non_basic) < 3:
                return False, "【电锯】需要至少 3 张其他非基础道具牌用于弃置"
        if cid == "item_mofangzhe" and len(p.hand) < 2:
            return False, "【模仿者】需要至少有 1 张其他手牌"
        if cid == "item_yinshuaji" and len(p.hand) < 2:
            return False, "【印刷机】需要至少有 1 张其他手牌"
        if cid == "item_jiqvshengming" and len(p.hand) < 2:
            return False, "【汲取生命】需要至少有 1 张其他手牌可弃置"

        is_free = self._is_card_free_now(p, card)
        if not is_free and p.item_plays_used >= p.item_plays_limit:
            return False, "本行动阶段非能力牌出牌次数已用尽"
        return True, ""

    def action_play_card(self, pid: str, card_uid: str, as_item_uid: Optional[str] = None) -> Dict[str, Any]:
        if self.current_player.id != pid or self.pending or self.phase not in ("action", "shop"):
            return {"ok": False, "error": "当前无法出牌"}
        p = self.current_player
        card = next((c for c in p.hand if c["uid"] == card_uid), None)
        if not card:
            return {"ok": False, "error": "手牌中不存在该牌"}

        # 外星人改造：将手牌中的能力牌视为另一张手牌道具打出
        mimic_card = None
        if as_item_uid:
            if not (p.alien_mod and card["category"] == "ability") and card["id"] != "item_mofangzhe":
                return {"ok": False, "error": "无法以此方式模仿出牌"}
            mimic_card = next((c for c in p.hand if c["uid"] == as_item_uid and c["uid"] != card_uid), None)
            if not mimic_card:
                return {"ok": False, "error": "模仿目标手牌无效"}

        ok, err = self.can_play_card(p, card)
        if not ok:
            return {"ok": False, "error": err}

        # 如果打出的是模仿者但未指定模仿目标，弹出选择窗口
        if card["id"] == "item_mofangzhe" and not mimic_card:
            other_playable = [
                c for c in p.hand
                if c["uid"] != card["uid"] and c["id"] not in REACTION_ONLY_ITEM_IDS and c["id"] not in SHOP_PHASE_ITEM_IDS
            ]
            if not other_playable:
                return {"ok": False, "error": "没有其他可模仿的手牌"}

            def on_mimic(res: Dict[str, Any]):
                uids = res.get("card_uids", [])
                if uids:
                    self.action_play_card(pid, card_uid, as_item_uid=uids[0])

            self.push_pending(
                {
                    "type": "choose_cards",
                    "player_id": pid,
                    "title": "🎭 模仿者：选择要模仿的手牌",
                    "description": "选择 1 张其他手牌，将【模仿者】视为该牌打出：",
                    "cards": deepcopy(other_playable),
                    "min_select": 1,
                    "max_select": 1,
                },
                on_mimic,
            )
            return {"ok": True}

        # 如果有外星人改造且打出能力牌且没指定模式，询问正常装备还是当基础/道具打
        if p.alien_mod and card["category"] == "ability" and not mimic_card:
            other_items = [
                c for c in p.hand
                if DB.is_playable_non_ability(c) and c["id"] not in REACTION_ONLY_ITEM_IDS and c["id"] not in SHOP_PHASE_ITEM_IDS
            ]
            if other_items:
                opts = []
                if p.max_abilities > 0 and not p.has_ability(card["id"]):
                    opts.append({"value": "equip", "label": f"正常装备能力牌【{card['name']}】"})
                for it in other_items:
                    opts.append({"value": it["uid"], "label": f"👽 外星人改造：视为【{it['name']}】打出"})

                def on_alien(res: Dict[str, Any]):
                    ch = res.get("choice", "equip")
                    if ch == "equip":
                        self._commit_play_card(p, card, None)
                    else:
                        self._commit_play_card(p, card, next((c for c in p.hand if c["uid"] == ch), None))

                self.push_pending(
                    {
                        "type": "choose_option",
                        "player_id": pid,
                        "title": "👽 外星人改造出牌选择",
                        "description": f"选择如何打出【{card['name']}】：",
                        "options": opts,
                    },
                    on_alien,
                )
                return {"ok": True}

        self._commit_play_card(p, card, mimic_card)
        return {"ok": True}

    def _commit_play_card(self, p: Player, card: Dict[str, Any], mimic_card: Optional[Dict[str, Any]]):
        # 检查 13点（出牌前手牌总价值 == 13）
        double_effect = p.has_ability("ability_13dian") and p.hand_total_cost() == 13
        effective = mimic_card if mimic_card else card
        eff_is_non_ability = DB.is_playable_non_ability(effective)

        # 计算消耗类型（若被【不准】反制则完整退回，不计入对方出牌次数）
        used_play_slot = False
        used_free_bandage = False
        used_free_xiaodao = False
        prev_played_any = p.played_any_card_this_turn

        if eff_is_non_ability and self.phase != "shop":
            if effective["id"] in FREE_ACTION_ITEM_IDS or (card["uid"] in p.free_card_uids):
                pass
            elif effective["id"] == "item_bengdai" and not p.used_free_bandage_this_turn:
                p.used_free_bandage_this_turn = True
                used_free_bandage = True
            elif effective["id"] == "item_xiaodao" and p.free_xiaodao_remaining > 0:
                p.free_xiaodao_remaining -= 1
                used_free_xiaodao = True
            else:
                p.item_plays_used += 1
                used_play_slot = True

        # 从手牌移出
        p.hand.remove(card)
        p.played_any_card_this_turn = True
        p.stats["cards_played"] += 1
        self._active_play_card = effective
        self._play_seq += 1
        self.recent_plays.append({
            "seq": self._play_seq,
            "turn": self.turn_number,
            "player_id": p.id,
            "player_name": p.name,
            "target_id": None,
            "target_name": None,
            "card": {
                "id": effective["id"],
                "uid": card.get("uid", effective.get("uid", "")),
                "name": effective["name"],
                "image": effective.get("image", ""),
                "category": effective.get("category", "item"),
                "cost": effective.get("cost", 0),
                "effect": effective.get("effect", ""),
            },
        })
        if len(self.recent_plays) > 5:
            self.recent_plays = self.recent_plays[-5:]

        if mimic_card:
            self.log(f"🃏 {p.name} 打出【{card['name']}】（视为【{mimic_card['name']}】）！", "play")
        else:
            self.log(f"🃏 {p.name} 打出【{card['name']}】！", "play")

        if double_effect:
            self.log(f"✨ {p.name} 手牌总价值恰好为 13，触发【13点】——此牌生效两次！", "event")

        # 检查【不准】反制窗口（2v2 仅询敌方）
        counters = [
            op for op in self.enemy_alive_players(p.id)
            if any(c["id"] == "item_buzhun" and c["uid"] not in op.blocked_card_uids for c in op.hand)
        ]

        def resolve_not_countered():
            if not eff_is_non_ability:
                self._equip_ability(p, card)
                self._offer_memory_return(p, card)
            else:
                self.discard_card(card)
                self._resolve_item_effect(p, card, effective, times=2 if double_effect else 1)
                self._trigger_after_item_played(p, card, effective=effective)
            if self.phase in ("prepare", "shop", "action") and self.pending is None and not self.current_player.alive:
                self._advance_to_next_player()

        if not counters:
            resolve_not_countered()
            self.bump()
            return

        def ask_counter(idx: int):
            if idx >= len(counters):
                resolve_not_countered()
                return
            op = counters[idx]
            if not op.alive:
                ask_counter(idx + 1)
                return
            bz_card = next((c for c in op.hand if c["id"] == "item_buzhun" and c["uid"] not in op.blocked_card_uids), None)
            if not bz_card:
                ask_counter(idx + 1)
                return

            def on_bz(res: Dict[str, Any]):
                if res.get("choice") == "counter":
                    op.hand.remove(bz_card)
                    self.discard_card(bz_card)
                    # V2 不准：不计入对方出牌次数，退回手牌并本回合禁打
                    if used_play_slot:
                        p.item_plays_used = max(0, p.item_plays_used - 1)
                    if used_free_bandage:
                        p.used_free_bandage_this_turn = False
                    if used_free_xiaodao:
                        p.free_xiaodao_remaining += 1
                    p.played_any_card_this_turn = prev_played_any
                    p.hand.append(card)
                    p.blocked_card_uids.add(card["uid"])
                    op.stats["counters_used"] += 1
                    self.log(f"🚫 {op.name} 打出【不准】！取消了 {p.name} 的【{card['name']}】并将其退回手牌（不计入出牌次数，本回合无法再次打出）。", "play")
                    self._trigger_after_item_played(op, bz_card, from_reaction=True)
                else:
                    ask_counter(idx + 1)

            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": op.id,
                    "title": "🚫 打出【不准】反制？",
                    "description": f"{p.name} 打出了【{effective['name']}】（{effective['effect']}），是否打出【不准】将其取消并退回手牌？",
                    "options": [
                        {"value": "counter", "label": "打出【不准】反制！"},
                        {"value": "pass", "label": "放行"},
                    ],
                },
                on_bz,
                front=True,
            )

        ask_counter(0)
        self.bump()

    def _equip_ability(self, p: Player, card: Dict[str, Any]):
        if p.has_ability(card["id"]):
            self.discard_card(card)
            self.log(f"{p.name} 已生效同名能力【{card['name']}】，无法重复装备。")
            return
        if p.max_abilities <= 0:
            self.discard_card(card)
            self.log(f"{p.name} 能力上限为 0，【{card['name']}】进入弃牌堆。")
            return
        if len(p.abilities) < p.max_abilities:
            p.abilities.append(card)
            self.log(f"🌟 {p.name} 装备了能力牌【{card['name']}】！", "play")
        else:
            def on_replace(res: Dict[str, Any]):
                uid = res.get("choice")
                for idx, a in enumerate(p.abilities):
                    if a["uid"] == uid:
                        old = p.abilities.pop(idx)
                        self.discard_card(old)
                        p.abilities.append(card)
                        self.log(f"🌟 {p.name} 用【{card['name']}】替换了旧能力【{old['name']}】！", "play")
                        return
                self.discard_card(card)

            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": p.id,
                    "title": "能力牌已达上限",
                    "description": f"你已装备 {len(p.abilities)}/{p.max_abilities} 张能力牌，请选择要替换掉的旧能力牌：",
                    "options": [
                        {"value": a["uid"], "label": f"替换【{a['name']}】({a['effect']})"}
                        for a in p.abilities
                    ],
                },
                on_replace,
            )

    def _trigger_after_item_played(self, p: Player, real_card: Dict[str, Any], effective: Optional[Dict[str, Any]] = None, from_reaction: bool = False):
        eff = effective or real_card
        # 返利：每次打出基础/道具牌获得 1 金币
        if p.alive and p.has_ability("ability_fanli"):
            self.gain_coins(p.id, 1, reason="返利")

        # 碰！：其他玩家（2v2 限敌方）打出基础/道具牌时，若自己手牌中有与之相同的牌，获得之
        for op in self.enemy_alive_players(p.id):
            if op.has_ability("ability_peng") and any(c["id"] == eff["id"] for c in op.hand):
                copy_card = DB.make_instance(eff["id"])
                self.log(f"🀄 {op.name} 触发【碰！】，手牌中也有【{eff['name']}】，获得一张【{eff['name']}】！", "event")
                self.give_card_to_hand(op.id, copy_card, reason="碰！")

        if not from_reaction:
            self._offer_memory_return(p, real_card)

    def _offer_memory_return(self, p: Player, card: Dict[str, Any]):
        if not p.alive or not p.has_ability("ability_huiyi"):
            return
        mem_cost = card.get("cost", 0) + 2
        if p.coins < mem_cost:
            return
        # 道具牌在弃牌堆中，或刚打出的基础牌也可发动回忆拿回一张
        is_basic = DB.is_basic_card(card)
        in_discard = card in self.item_discard or card in self.ability_discard
        if not is_basic and not in_discard:
            return

        def on_mem(res: Dict[str, Any]):
            if res.get("choice") == "yes" and p.coins >= mem_cost:
                if is_basic:
                    p.coins -= mem_cost
                    self.log(f"💭 {p.name} 发动【回忆】花费 {mem_cost} 金币，将【{card['name']}】收回手牌！", "play")
                    self.give_card_to_hand(p.id, DB.make_instance(card["id"]), reason="回忆")
                elif self.remove_from_discard(card):
                    p.coins -= mem_cost
                    self.log(f"💭 {p.name} 发动【回忆】花费 {mem_cost} 金币，将【{card['name']}】收回手牌！", "play")
                    self.give_card_to_hand(p.id, card, reason="回忆")

        self.push_pending(
            {
                "type": "choose_option",
                "player_id": p.id,
                "title": "💭 发动【回忆】？",
                "description": f"是否花费 {mem_cost} 金币将刚打出的【{card['name']}】返回手牌？",
                "options": [
                    {"value": "yes", "label": f"花费 {mem_cost} 金币收回【{card['name']}】"},
                    {"value": "no", "label": "不用了"},
                ],
            },
            on_mem,
        )

    # ---------------------- 道具牌具体效果实现 ----------------------
    def _resolve_item_effect(self, p: Player, real_card: Dict[str, Any], card: Dict[str, Any], times: int = 1):
        is_dmg_card = DB.is_damage_item(card)

        def run_times(remaining: int, dmg_mult: int = 1):
            if remaining <= 0 or not p.alive or self.phase == "game_over":
                return
            self._execute_single_item(p, card, dmg_mult, lambda: run_times(remaining - 1, dmg_mult))

        # V2 巨武器大师：打出能造成伤害的牌时可选掷骰，4-6 伤害翻倍，1-3 无效
        if is_dmg_card and p.has_ability("ability_juwuqidashi"):
            def on_gwm(res: Dict[str, Any]):
                if res.get("choice") == "roll":
                    def on_roll(v: int):
                        if v >= 4:
                            self.log(f"🪓 【巨武器大师】掷出 {v} 点，【{card['name']}】伤害翻倍！", "damage")
                            run_times(times, dmg_mult=2)
                        else:
                            self.log(f"🪓 【巨武器大师】掷出 {v} 点，【{card['name']}】本次无效！", "dice")
                    self.request_dice(p.id, "巨武器大师", on_roll)
                else:
                    run_times(times, dmg_mult=1)

            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": p.id,
                    "title": "🪓 发动【巨武器大师】？",
                    "description": f"你打出了伤害牌【{card['name']}】。掷骰 4-6 伤害翻倍，1-3 此牌无效：",
                    "options": [
                        {"value": "roll", "label": "掷骰赌翻倍（4-6翻倍 / 1-3无效）"},
                        {"value": "normal", "label": "稳定打出（不掷骰）"},
                    ],
                },
                on_gwm,
                front=True,
            )
        else:
            run_times(times, dmg_mult=1)

    def _record_play_target(self, actor_id: str, target_id: Optional[str]):
        if not target_id or not self.recent_plays:
            return
        tp = self.player_map.get(target_id)
        if not tp:
            return
        for item in reversed(self.recent_plays):
            if item["player_id"] == actor_id and item["turn"] == self.turn_number:
                if not item["target_name"]:
                    item["target_id"] = tp.id
                    item["target_name"] = tp.name
                elif tp.name not in item["target_name"]:
                    item["target_name"] = f"{item['target_name']}、{tp.name}"
                break

    def _ask_single_target(self, p: Player, title: str, callback: Callable[[Optional[str]], None], include_self: bool = False, enemies_only: bool = True):
        if include_self:
            targets = self.alive_players()
        elif enemies_only:
            targets = self.enemy_alive_players(p.id)
        else:
            targets = self.other_alive_players(p.id)
        if not targets:
            callback(None)
            return
        if len(targets) == 1:
            self._record_play_target(p.id, targets[0].id)
            callback(targets[0].id)
            return

        def on_choice(res: Dict[str, Any]):
            tid = res.get("choice")
            self._record_play_target(p.id, tid)
            callback(tid)

        self.push_pending(
            {
                "type": "choose_option",
                "target_pick": True,
                "preview_card_id": self._active_play_card["id"] if self._active_play_card else None,
                "player_id": p.id,
                "title": title,
                "description": "请选择 1 名目标玩家：",
                "options": [
                    {"value": t.id, "label": f"{t.name}（❤️{t.hp}/{t.max_hp} 🛡️{t.armor} 💰{t.coins}）"}
                    for t in targets
                ],
            },
            on_choice,
            front=True,
        )

    def _execute_single_item(self, p: Player, card: Dict[str, Any], dmg_mult: int, done: Callable[[], None]):
        cid = card["id"]

        if cid == "item_xiaodao":
            self._ask_single_target(p, "小刀：选择攻击目标", lambda tid: self.deal_damage(p.id, tid, 1 * dmg_mult, "小刀", on_done=done) if tid else done())

        elif cid == "item_bengdai":
            self.heal_hp(p.id, 1, reason="绷带")
            done()

        elif cid == "item_hujia":
            self.gain_armor(p.id, 1, reason="护甲")
            done()

        elif cid == "item_yuandun":
            self.gain_armor(p.id, 2, reason="圆盾")
            done()

        elif cid == "item_linshishengming":
            self.heal_hp(p.id, 2, reason="临时生命")
            p.temp_hp_loss += 2
            done()

        elif cid == "item_yanwu":
            p.smoke_prevent += 1
            self.log(f"🐉 {p.name} 召唤烟雾，下个回合开始前可防止 1 次伤害！", "armor")
            done()

        elif cid == "item_shafang":
            before = p.armor
            self.gain_armor(p.id, 1, reason="沙防掩义手")
            if p.armor > before:
                p.temp_armor_loss += 1
            done()

        elif cid == "item_jiedai":
            self.gain_coins(p.id, 3, reason="借贷")
            p.debt_due += 1
            self.log(f"🏦 {p.name} 下个回合结束时需偿还 4 金币。")
            done()

        elif cid == "item_zhekouquan":
            avail = [e for e in self.shop_items if not e["sold"]]
            if not avail:
                done()
                return
            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": p.id,
                    "title": "🏷️ 折扣券：选择一件商品半价",
                    "description": "使该商品价格减半（向上取整）：",
                    "options": [
                        {"value": e["card"]["uid"], "label": f"【{e['card']['name']}】原价 {e['card']['cost']} → {math.ceil(e['card']['cost']/2)}"}
                        for e in avail
                    ],
                },
                lambda res: (
                    [e.__setitem__("discount_half", True) for e in avail if e["card"]["uid"] == res.get("choice")],
                    self.log(f"🏷️ {p.name} 使用了【折扣券】！", "shop"),
                    done(),
                ),
                front=True,
            )

        elif cid == "item_longduan":
            for op in self.other_alive_players(p.id):
                paid = self.lose_coins(op.id, 2, reason="垄断上交")
                if paid > 0:
                    self.gain_coins(p.id, paid, reason="垄断收取")
            done()

        elif cid == "item_zhadan":
            targets = self.alive_players()
            def next_t(i):
                if i >= len(targets) or self.phase == "game_over":
                    done()
                    return
                self.deal_damage(p.id, targets[i].id, 1 * dmg_mult, "炸弹", consume_sharp=(i == 0), on_done=lambda: next_t(i + 1))
            next_t(0)

        elif cid == "item_dianju":
            # V2 电锯：弃置至少 3 张非基础道具牌，造成 3 伤害，每多弃 1 张额外 +1 伤害
            eligible = [c for c in p.hand if DB.is_non_basic_item(c)]
            if len(eligible) < 3:
                self.log(f"🪚 {p.name} 手牌中非基础道具不足 3 张，【电锯】未能发动。")
                done()
                return

            def after_disc(disc):
                cnt = len(disc)
                if cnt < 3:
                    done()
                    return
                total_dmg = cnt * dmg_mult
                self.log(f"🪚 {p.name} 弃置了 {cnt} 张道具牌启动【电锯】，即将造成 {total_dmg} 点伤害！", "damage")
                self._ask_single_target(
                    p,
                    f"电锯：选择目标造成 {total_dmg} 点伤害",
                    lambda tid: self.deal_damage(p.id, tid, total_dmg, "电锯", on_done=done) if tid else done(),
                )

            self._ask_discard_cards(
                p,
                eligible,
                3,
                len(eligible),
                "【电锯】选择至少 3 张非基础道具牌弃置（弃 3 张打 3 伤，每多弃 1 张额外 +1 伤）",
                after_disc,
            )

        elif cid == "item_guanxing":
            p.stargaze_next = True
            self.log(f"🔭 {p.name} 启动【观星】，下次摸事件牌将 3 选 1！")
            done()

        elif cid == "item_dubo":
            def on_roll(v):
                self.gain_coins(p.id, v, reason="读博")
                done()
            self.request_dice(p.id, "读博", on_roll)

        elif cid == "item_modaoshi":
            p.sharp_bonus += 1
            self.log(f"🔪 {p.name} 使用【磨刀石】，下一次造成伤害 +1！")
            done()

        elif cid == "item_neihejiasu":
            p.item_plays_limit += 1
            self.log(f"⚡ {p.name} 使用【内核加速】，本回合出牌上限 +1（{p.item_plays_limit}）！")
            done()

        elif cid == "item_yishibishou":
            base_dmg = 2 if p.lost_hp_since_last_turn else 1
            self._ask_single_target(p, f"仪式匕首：选择目标（造成 {base_dmg * dmg_mult} 伤）", lambda tid: self.deal_damage(p.id, tid, base_dmg * dmg_mult, "仪式匕首", on_done=done) if tid else done())

        elif cid == "item_wangzhesangzhong":
            def on_target(tid):
                if not tid:
                    done()
                    return
                t = self.get_player(tid)
                base_dmg = 2 if t.hp < t.max_hp else 1
                self.deal_damage(p.id, tid, base_dmg * dmg_mult, "亡者丧钟", on_done=done)
            self._ask_single_target(p, "亡者丧钟：选择攻击目标", on_target)

        elif cid == "item_cijian":
            def on_target(tid):
                if not tid:
                    done()
                    return
                self.deal_damage(p.id, tid, 1 * dmg_mult, "刺剑(第1击)", on_done=lambda: self.deal_damage(p.id, tid, 1 * dmg_mult, "刺剑(第2击)", on_done=done))
            self._ask_single_target(p, "刺剑：选择目标造成 2 次 1 点伤害", on_target)

        elif cid == "item_kuojian":
            others = self.enemy_alive_players(p.id)
            if len(others) <= 2:
                def hit(i):
                    if i >= len(others) or self.phase == "game_over":
                        done()
                        return
                    self.deal_damage(p.id, others[i].id, 1 * dmg_mult, "阔剑", consume_sharp=(i == 0), on_done=lambda: hit(i + 1))
                hit(0)
            else:
                self._ask_multi_targets(p, others, 2, "阔剑：选择 2 名目标", lambda tids: self._hit_list(p.id, tids, 1 * dmg_mult, "阔剑", done))

        elif cid == "item_jujian":
            def on_roll(v):
                cnt = math.ceil(v / 2)
                others = self.enemy_alive_players(p.id)
                actual = min(cnt, len(others))
                self.log(f"🗡️ 【巨剑】掷出 {v} 点，可对 {actual} 名目标造成 {1 * dmg_mult} 点伤害！")
                if actual >= len(others):
                    self._hit_list(p.id, [o.id for o in others], 1 * dmg_mult, "巨剑", done)
                else:
                    self._ask_multi_targets(p, others, actual, f"巨剑：选择 {actual} 名目标", lambda tids: self._hit_list(p.id, tids, 1 * dmg_mult, "巨剑", done))
            self.request_dice(p.id, "巨剑", on_roll)

        elif cid == "item_shuangrenjian":
            def on_roll(v):
                if v == 1:
                    self.deal_damage(p.id, p.id, 1, "双刃剑反伤", consume_sharp=False, on_done=lambda: self._ask_single_target(p, "双刃剑：选择目标造成 1 伤害", lambda tid: self.deal_damage(p.id, tid, 1 * dmg_mult, "双刃剑", on_done=done) if tid else done()))
                elif v <= 5:
                    self._ask_single_target(p, "双刃剑：选择目标造成 1 伤害", lambda tid: self.deal_damage(p.id, tid, 1 * dmg_mult, "双刃剑", on_done=done) if tid else done())
                else:
                    self._ask_single_target(p, "双刃剑：选择目标造成 2 伤害", lambda tid: self.deal_damage(p.id, tid, 2 * dmg_mult, "双刃剑", on_done=done) if tid else done())
            self.request_dice(p.id, "双刃剑", on_roll)

        elif cid == "item_shuangrenjujian":
            def on_roll(v):
                others = [o.id for o in self.other_alive_players(p.id)]
                if v == 1:
                    self.deal_damage(p.id, p.id, 1, "双刃巨剑反伤", consume_sharp=False, on_done=done)
                elif v <= 4:
                    self.deal_damage(p.id, p.id, 1, "双刃巨剑反伤", consume_sharp=False, on_done=lambda: self._hit_list(p.id, others, 1 * dmg_mult, "双刃巨剑", done))
                else:
                    self.deal_damage(p.id, p.id, 1, "双刃巨剑反伤", consume_sharp=False, on_done=lambda: self._hit_list(p.id, others, 2 * dmg_mult, "双刃巨剑", done))
            self.request_dice(p.id, "双刃巨剑", on_roll)

        elif cid == "item_kexuelao":
            max_dmg = min(3, p.coins // 3)
            if max_dmg <= 0:
                self.log(f"🧪 {p.name} 金币不足 3，【科学佬】未能造成伤害。")
                done()
                return
            opts = [{"value": str(k), "label": f"花费 {k*3} 金币，造成 {k * dmg_mult} 点伤害"} for k in range(1, max_dmg + 1)]
            def on_spend(res):
                k = int(res.get("choice", "1"))
                self.lose_coins(p.id, k * 3, reason="科学佬")
                self._ask_single_target(p, f"科学佬：选择目标造成 {k * dmg_mult} 伤", lambda tid: self.deal_damage(p.id, tid, k * dmg_mult, "科学佬", on_done=done) if tid else done())
            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": p.id,
                    "title": "🧪 科学佬：选择投入金币",
                    "description": "每 3 金币造成 1 点伤害，至多 3 点：",
                    "options": opts,
                },
                on_spend,
                front=True,
            )

        elif cid == "item_lunpandu":
            alive = self.alive_players()
            def roll_next(i):
                if i >= len(alive) or self.phase == "game_over":
                    done()
                    return
                pl = alive[i]
                if not pl.alive:
                    roll_next(i + 1)
                    return
                def on_r(v):
                    if v <= 2:
                        self.deal_damage(p.id, pl.id, 1 * dmg_mult, "轮盘赌中弹", consume_sharp=False, on_done=lambda: roll_next(i + 1))
                    else:
                        roll_next(i + 1)
                self.request_dice(pl.id, "轮盘赌", on_r)
            roll_next(0)

        elif cid == "item_lebusishu":
            def on_target(tid):
                if not tid:
                    done()
                    return
                t = self.get_player(tid)
                def on_r(v):
                    if v != 1:
                        t.skip_action_next = True
                        self.log(f"🚫 {t.name} 掷出 {v} 点，中了【乐不思蜀】，下回合跳过行动阶段！")
                    else:
                        self.log(f"🎉 {t.name} 掷出 1 点，挣脱了【乐不思蜀】！")
                    done()
                self.request_dice(t.id, "乐不思蜀判定", on_r)
            self._ask_single_target(p, "乐不思蜀：选择目标玩家", on_target)

        elif cid == "item_pindian":
            def on_target(tid):
                if not tid:
                    done()
                    return
                t = self.get_player(tid)
                def on_r1(v1):
                    def on_r2(v2):
                        if v1 > v2:
                            self.deal_damage(p.id, t.id, 1 * dmg_mult, f"拼点({v1} vs {v2})", on_done=done)
                        elif v2 > v1:
                            self.deal_damage(t.id, p.id, 1, f"拼点反噬({v1} vs {v2})", on_done=done)
                        else:
                            self.log(f"🤝 拼点平局（{v1} vs {v2}），无事发生。")
                            done()
                    self.request_dice(t.id, "拼点(防守)", on_r2)
                self.request_dice(p.id, "拼点(发起)", on_r1)
            self._ask_single_target(p, "拼点：选择拼点对象", on_target)

        elif cid == "item_caiquan":
            def on_target(tid):
                if not tid:
                    done()
                    return
                t = self.get_player(tid)
                def on_rps(res):
                    resp = res.get("responses", {})
                    c1 = resp.get(p.id, {}).get("choice", "rock")
                    c2 = resp.get(t.id, {}).get("choice", "rock")
                    names = {"rock": "✊石头", "scissors": "✌️剪刀", "paper": "✋布"}
                    self.log(f"✊ 猜拳揭晓：{p.name} 出 {names[c1]}，{t.name} 出 {names[c2]}！")
                    beats = {("rock", "scissors"), ("scissors", "paper"), ("paper", "rock")}
                    if c1 == c2:
                        self.log("🤝 猜拳平局！")
                        done()
                    elif (c1, c2) in beats:
                        self.deal_damage(p.id, t.id, 1 * dmg_mult, "猜拳落败", on_done=done)
                    else:
                        self.gain_coins(t.id, 2, reason="猜拳获胜")
                        done()

                self.push_pending(
                    {
                        "type": "choose_option",
                        "multi": True,
                        "waiting_players": [p.id, t.id],
                        "responses": {},
                        "title": f"✊ 猜拳对决：{p.name} vs {t.name}",
                        "description": f"{t.name} 胜则获 2 金币，负则受 1 点伤害！请选择出拳：",
                        "options": [
                            {"value": "rock", "label": "✊ 石头"},
                            {"value": "scissors", "label": "✌️ 剪刀"},
                            {"value": "paper", "label": "✋ 布"},
                        ],
                    },
                    on_rps,
                    front=True,
                )
            self._ask_single_target(p, "猜拳：选择猜拳对象", on_target)

        elif cid == "item_jiqvshengming":
            if not p.hand:
                done()
                return
            self._ask_discard_cards(p, p.hand, 1, 1, "【汲取生命】弃置 1 张手牌恢复 1 生命", lambda _: (self.heal_hp(p.id, 1, reason="汲取生命"), done()))

        elif cid == "item_zhiliaocanjuan":
            def on_roll(v):
                if v <= 2:
                    if p.hand:
                        self._ask_discard_cards(p, p.hand, 1, 1, "治疗残卷(1-2)：弃置 1 张手牌恢复 1 生命", lambda _: (self.heal_hp(p.id, 1, reason="治疗残卷"), done()))
                    else:
                        self.log("治疗残卷：无手牌可弃，无效。")
                        done()
                elif v <= 4:
                    self.heal_hp(p.id, 1, reason="治疗残卷")
                    done()
                else:
                    if p.hand:
                        self._ask_discard_cards(p, p.hand, 1, 1, "治疗残卷(5-6)：弃置 1 张手牌恢复 2 生命", lambda _: (self.heal_hp(p.id, 2, reason="治疗残卷"), done()))
                    else:
                        self.log("治疗残卷：无手牌可弃，无效。")
                        done()
            self.request_dice(p.id, "治疗残卷", on_roll)

        elif cid == "item_jiaohuan":
            alive_with_hand = [pl for pl in self.alive_players() if len(pl.hand) > 0]
            if len(alive_with_hand) < 2:
                self.log("🔄 【交换】有效玩家不足，无事发生。")
                done()
                return

            def on_exch(res):
                resp = res.get("responses", {})
                alive_order = self.alive_players()
                giving = {}
                for pl in alive_order:
                    if pl.hand:
                        uid = resp.get(pl.id, {}).get("choice")
                        chosen = next((c for c in pl.hand if c["uid"] == uid), pl.hand[0])
                        pl.hand.remove(chosen)
                        giving[pl.id] = chosen
                for i, pl in enumerate(alive_order):
                    if pl.id in giving:
                        nxt = alive_order[(i + 1) % len(alive_order)]
                        nxt.hand.append(giving[pl.id])
                        self.log(f"🔄 {pl.name} 将 1 张手牌交给了 {nxt.name}。")
                done()

            # 为每位有手牌的玩家构建专属选项（前端根据 viewer_id 过滤显示）
            per_player_options = {
                pl.id: [{"value": c["uid"], "label": f"【{c['name']}】（{c['cost']}金）"} for c in pl.hand]
                for pl in alive_with_hand
            }
            self.push_pending(
                {
                    "type": "choose_option",
                    "multi": True,
                    "waiting_players": [pl.id for pl in alive_with_hand],
                    "responses": {},
                    "title": "🔄 交换：选择 1 张手牌交给下一顺位",
                    "description": "所有玩家同时选择 1 张手牌传给下一顺位玩家：",
                    "per_player_options": per_player_options,
                    "options": [],
                },
                on_exch,
                front=True,
            )

        elif cid == "item_xipai":
            # 弃置所有手牌，获得等量（计入此牌）商店牌，随后弃置价格大于所弃牌最大价格的手牌
            discarded = list(p.hand)
            max_cost = max([card.get("cost", 0)] + [c.get("cost", 0) for c in discarded])
            draw_cnt = len(discarded) + 1
            for c in discarded:
                p.hand.remove(c)
                self.discard_card(c)
            kept = 0
            for _ in range(draw_cnt):
                nc = self.draw_shop_card()
                if not nc:
                    break
                if nc.get("cost", 0) > max_cost:
                    self.discard_card(nc)
                    self.log(f"🔀 【洗牌】摸到【{nc['name']}】（{nc['cost']}金 > 上限{max_cost}），自动弃置。")
                else:
                    p.hand.append(nc)
                    kept += 1
            self.log(f"🔀 {p.name} 【洗牌】重摸 {draw_cnt} 张，保留了 {kept} 张价格 ≤ {max_cost} 的牌！")
            done()

        elif cid == "item_yinshuaji":
            if not p.hand:
                done()
                return
            def on_pick(res):
                uids = res.get("card_uids", [])
                if not uids:
                    done()
                    return
                target_card = next((c for c in p.hand if c["uid"] == uids[0]), None)
                if not target_card:
                    done()
                    return
                found = None
                if DB.is_basic_card(target_card):
                    found = DB.make_instance(target_card["id"])
                else:
                    for pool in (self.item_discard, self.ability_discard, self.item_deck, self.ability_deck):
                        for idx, c in enumerate(pool):
                            if c["id"] == target_card["id"]:
                                found = pool.pop(idx)
                                break
                        if found:
                            break
                if found:
                    self.give_card_to_hand(p.id, found, reason="印刷机复制")
                else:
                    self.gain_coins(p.id, target_card.get("cost", 0), reason="印刷机折现")
                done()

            self.push_pending(
                {
                    "type": "choose_cards",
                    "player_id": p.id,
                    "title": "🖨️ 印刷机：选择 1 张手牌复制",
                    "description": "从弃牌堆或商店牌堆获取 1 张同名牌，若没有则获得等量价格的金币：",
                    "cards": deepcopy(p.hand),
                    "min_select": 1,
                    "max_select": 1,
                },
                on_pick,
                front=True,
            )

        elif cid == "item_suxingniantu":
            # 从弃牌堆或商店牌堆选一张价值 <= 4 的牌
            pool_map: Dict[str, Tuple[List[Dict[str, Any]], Dict[str, Any]]] = {}
            for pool in (self.item_discard, self.ability_discard, self.item_deck, self.ability_deck):
                for c in pool:
                    if c.get("cost", 0) <= 4 and c["id"] not in pool_map:
                        pool_map[c["id"]] = (pool, c)
            if not pool_map:
                self.log("【塑性粘土】牌堆中没有价格 ≤ 4 的牌。")
                done()
                return
            opts = [
                {"value": cid_k, "label": f"【{c['name']}】（{c['cost']}金 · {'能力' if c['category']=='ability' else '道具'}）{c['effect']}"}
                for cid_k, (_, c) in sorted(pool_map.items(), key=lambda x: (x[1][1]["cost"], x[1][1]["name"]))
            ]
            def on_clay(res):
                chosen_cid = res.get("choice")
                if chosen_cid in pool_map:
                    src_list, card_obj = pool_map[chosen_cid]
                    if card_obj in src_list:
                        src_list.remove(card_obj)
                        self.give_card_to_hand(p.id, card_obj, reason="塑性粘土")
                done()
            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": p.id,
                    "title": "🏺 塑性粘土：选择 1 张价格 ≤ 4 的牌",
                    "description": "从弃牌堆或商店牌堆中任选 1 张价格不大于 4 的牌加入手牌：",
                    "options": opts,
                },
                on_clay,
                front=True,
            )

        elif cid == "item_huanshi":
            def on_world(res):
                ch = res.get("choice", "knives")
                if ch == "knives":
                    p.free_xiaodao_remaining = 3
                    self.log(f"⏱️ 【幻世 The World！】{p.name} 本回合最多 3 张【小刀】不计入出牌次数！", "play")
                    done()
                else:
                    if not p.hand:
                        done()
                        return
                    def on_pick(res2):
                        for uid in res2.get("card_uids", []):
                            p.free_card_uids.add(uid)
                        self.log(f"⏱️ 【幻世 The World！】{p.name} 指定了 {len(res2.get('card_uids', []))} 张手牌本回合不计入出牌次数！", "play")
                        done()
                    self.push_pending(
                        {
                            "type": "choose_cards",
                            "player_id": p.id,
                            "title": "⏱️ 幻世：选择至多 2 张手牌",
                            "description": "选中的手牌本回合打出时不计入出牌次数：",
                            "cards": deepcopy(p.hand),
                            "min_select": 1,
                            "max_select": min(2, len(p.hand)),
                        },
                        on_pick,
                        front=True,
                    )
            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": p.id,
                    "title": "⏱️ 幻世 [The World！]",
                    "description": "选择一项时间暂停效果：",
                    "options": [
                        {"value": "knives", "label": "本回合最多 3 张【小刀】不计入出牌次数"},
                        {"value": "two_cards", "label": "选择 2 张手牌使其本回合不计入出牌次数", "disabled": len(p.hand) == 0},
                    ],
                },
                on_world,
                front=True,
            )

        elif cid == "item_quxiao":
            # 取消：将任意一张已生效的能力牌置入弃牌堆（若目标有【随从】必须优先选【随从】；2v2 优先列敌方，也可拆己方）
            opts = []
            for pl in self.alive_players():
                if not pl.abilities:
                    continue
                is_enemy = (pl.id != p.id) and (self.game_mode != "2v2" or pl.team != p.team)
                suicong = [a for a in pl.abilities if a["id"] == "ability_suicong"]
                candidates = suicong if (is_enemy and suicong) else pl.abilities
                for a in candidates:
                    opts.append({
                        "value": f"{pl.id}:{a['uid']}",
                        "label": f"{pl.name} 的【{a['name']}】({a['effect']})",
                    })
            if not opts:
                self.log("❌ 【取消】场上没有任何已生效的能力牌。")
                done()
                return
            def on_cancel(res):
                val = res.get("choice", "")
                if ":" in val:
                    tpid, auid = val.split(":", 1)
                    tp = self.get_player(tpid)
                    for idx, a in enumerate(tp.abilities):
                        if a["uid"] == auid:
                            rem = tp.abilities.pop(idx)
                            self.discard_card(rem)
                            p.stats["counters_used"] += 1
                            self.log(f"❌ {p.name} 使用【取消】，移除了 {tp.name} 的能力牌【{rem['name']}】！", "play")
                            break
                done()
            self.push_pending(
                {
                    "type": "choose_option",
                    "player_id": p.id,
                    "title": "❌ 取消：移除一张生效能力牌",
                    "description": "选择要置入弃牌堆的能力牌（若目标拥有【随从】则必须优先选择）：",
                    "options": opts,
                },
                on_cancel,
                front=True,
            )

        else:
            done()

    def _ask_multi_targets(self, p: Player, candidates: List[Player], count: int, title: str, callback: Callable[[List[str]], None]):
        chosen: List[str] = []

        def pick_next():
            if len(chosen) >= count:
                callback(chosen)
                return
            rem = [c for c in candidates if c.id not in chosen]
            if not rem:
                callback(chosen)
                return
            def on_multi_choice(res: Dict[str, Any]):
                tid = res.get("choice")
                self._record_play_target(p.id, tid)
                chosen.append(tid)
                pick_next()

            self.push_pending(
                {
                    "type": "choose_option",
                    "target_pick": True,
                    "preview_card_id": self._active_play_card["id"] if self._active_play_card else None,
                    "player_id": p.id,
                    "title": f"{title}（第 {len(chosen)+1}/{count} 个）",
                    "description": "请选择目标玩家：",
                    "options": [
                        {"value": t.id, "label": f"{t.name}（❤️{t.hp}/{t.max_hp} 🛡️{t.armor}）"}
                        for t in rem
                    ],
                },
                on_multi_choice,
                front=True,
            )

        pick_next()

    def _hit_list(self, source_pid: str, target_ids: List[str], dmg: int, reason: str, done: Callable[[], None]):
        def step(i):
            if i >= len(target_ids) or self.phase == "game_over":
                done()
                return
            self.deal_damage(source_pid, target_ids[i], dmg, reason, consume_sharp=(i == 0), on_done=lambda: step(i + 1))
        step(0)

    # ---------------------- 导出状态视图 ----------------------
    def to_state_dict(self, viewer_id: Optional[str] = None, reveal_all: bool = False) -> Dict[str, Any]:
        p = self.current_player
        shop_view = []
        for e in self.shop_items:
            shop_view.append({
                "card": deepcopy(e["card"]),
                "discount_half": e["discount_half"],
                "sold": e["sold"],
                "effective_price": self.get_shop_item_price(p, e),
            })

        pending_view = None
        if self.pending:
            pending_view = deepcopy(self.pending)
            # 对多玩家各自不同的选项（如交换），按视角定制
            if "per_player_options" in pending_view:
                if viewer_id and viewer_id in pending_view["per_player_options"]:
                    pending_view["options"] = pending_view["per_player_options"][viewer_id]
                del pending_view["per_player_options"]

        viewer_team = self.player_map[viewer_id].team if (viewer_id and viewer_id in self.player_map) else None
        players_view = []
        for pl in self.players:
            can_see = reveal_all or (viewer_id == pl.id) or (
                self.game_mode == "2v2"
                and self.reveal_teammate_hand
                and viewer_team is not None
                and pl.team == viewer_team
            )
            players_view.append(pl.to_public_dict(viewer_id=viewer_id, reveal_all=can_see))

        return {
            "version": self.version,
            "game_mode": self.game_mode,
            "reveal_teammate_hand": self.reveal_teammate_hand,
            "blood_moon_enabled": self.blood_moon_enabled,
            "blood_moon_active": self.blood_moon_enabled and self.turn_number >= self.blood_moon_turn,
            "blood_moon_turn": self.blood_moon_turn,
            "turn_number": self.turn_number,
            "current_player_id": p.id,
            "phase": self.phase,
            "opened_shop_this_turn": self.opened_shop_this_turn,
            "shop_type": self.shop_type,
            "winner_id": self.winner_id,
            "winner_team": self.winner_team,
            "team_revived": deepcopy(self.team_revived),
            "item_deck_count": len(self.item_deck),
            "ability_deck_count": len(self.ability_deck),
            "shop_deck_count": len(self.item_deck) + len(self.ability_deck),
            "event_deck_count": len(self.event_deck),
            "discard_count": len(self.item_discard) + len(self.ability_discard),
            "basic_bought_total": p.basic_bought_total,
            "basic_bought_limit": 3,
            "current_event": deepcopy(self.current_event),
            "shop_items": shop_view,
            "recent_plays": deepcopy(self.recent_plays),
            "last_dice": deepcopy(self.last_dice),
            "pending": pending_view,
            "players": players_view,
            "logs": self.logs[-50:],
        }
