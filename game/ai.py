import random
from typing import Any, Dict, List, Optional

from .cards import DB, FREE_ACTION_ITEM_IDS, REACTION_ONLY_ITEM_IDS, SHOP_PHASE_ITEM_IDS
from .engine import GameEngine, Player


class SmartAI:
    """为《不知道》设计的轻量启发式 AI，每次调用 step_once 执行一个清晰动作"""

    def step_once(self, engine: GameEngine) -> bool:
        """若当前轮到 AI 操作或 AI 需要响应 pending，执行一步并返回 True；否则返回 False"""
        if engine.phase == "game_over":
            return False

        # 1. 优先响应挂起交互
        if engine.pending is not None:
            pend = engine.pending
            if pend.get("multi"):
                waiting = list(pend.get("waiting_players", []))
                for pid in waiting:
                    pl = engine.get_player(pid)
                    if pl.is_ai:
                        payload = self._decide_pending(engine, pl, pend)
                        engine.resolve_pending(pid, payload)
                        return True
                return False
            else:
                pid = pend.get("player_id")
                if pid:
                    pl = engine.get_player(pid)
                    if pl.is_ai:
                        payload = self._decide_pending(engine, pl, pend)
                        engine.resolve_pending(pid, payload)
                        return True
                return False

        # 2. 轮到 AI 主回合
        p = engine.current_player
        if not p.is_ai or not p.alive:
            return False

        if engine.phase == "prepare":
            return self._act_prepare(engine, p)
        if engine.phase == "shop":
            return self._act_shop(engine, p)
        if engine.phase == "action":
            return self._act_action(engine, p)
        return False

    def _act_prepare(self, engine: GameEngine, p: Player) -> bool:
        # 金币 >= 4 且手牌未满时优先开商店
        if p.coins >= 4 and len(p.hand) < 5:
            engine.action_prepare_shop(p.id)
        else:
            engine.action_prepare_earn(p.id)
        return True

    def _act_shop(self, engine: GameEngine, p: Player) -> bool:
        # 先看手里有没有折扣券或借贷
        for c in list(p.hand):
            if c["id"] == "item_zhekouquan" and any(not e["sold"] and e["card"]["cost"] >= 4 for e in engine.shop_items):
                ok, _ = engine.can_play_card(p, c)
                if ok:
                    engine.action_play_card(p.id, c["uid"])
                    return True

        # 评估可买商品
        best_entry = None
        best_score = -1.0
        for e in engine.shop_items:
            if e["sold"]:
                continue
            price = engine.get_shop_item_price(p, e)
            if p.coins < price or len(p.hand) >= 5:
                continue
            score = self._score_shop_card(p, e["card"], price)
            if score > best_score:
                best_score = score
                best_entry = e

        if best_entry and best_score >= 1.5:
            engine.action_shop_buy(p.id, best_entry["card"]["uid"])
            return True

        engine.action_shop_close(p.id)
        return True

    def _act_action(self, engine: GameEngine, p: Player) -> bool:
        # 1. 优先装备能力牌（不占道具次数）
        if len(p.abilities) < p.max_abilities:
            for c in list(p.hand):
                if c["category"] == "ability":
                    ok, _ = engine.can_play_card(p, c)
                    if ok:
                        engine.action_play_card(p.id, c["uid"])
                        return True

        # 2. 优先使用免费道具（绷带在掉血时用、读博、沙防掩义手）
        for c in list(p.hand):
            if c["category"] == "item" and c["id"] in FREE_ACTION_ITEM_IDS:
                if c["id"] == "item_bengdai" and p.hp >= p.max_hp:
                    continue
                if c["id"] == "item_shafang" and p.armor >= p.max_armor:
                    continue
                if c["id"] == "item_neihejiasu":
                    # 只有手里有多张可打道具才开加速
                    playable_items = [x for x in p.hand if x["category"] == "item" and x["id"] not in FREE_ACTION_ITEM_IDS and x["id"] not in REACTION_ONLY_ITEM_IDS and x["id"] not in SHOP_PHASE_ITEM_IDS]
                    if len(playable_items) < 2:
                        continue
                ok, _ = engine.can_play_card(p, c)
                if ok:
                    engine.action_play_card(p.id, c["uid"])
                    return True

        # 3. 挑一张最佳道具牌打出
        best_card = None
        best_val = 0.0
        for c in list(p.hand):
            if c["category"] != "item":
                continue
            ok, _ = engine.can_play_card(p, c)
            if not ok:
                continue
            val = self._score_play_item(engine, p, c)
            if val > best_val:
                best_val = val
                best_card = c

        if best_card:
            engine.action_play_card(p.id, best_card["uid"])
            return True

        # 4. 如果没出过任何牌，直接赚钱；否则结束行动阶段
        if p.item_plays_used == 0 and not p.played_any_card_this_turn:
            engine.action_earn(p.id)
        else:
            engine.action_end_action(p.id)
        return True

    def _score_shop_card(self, p: Player, card: Dict[str, Any], price: int) -> float:
        cid = card["id"]
        score = 3.0 - price * 0.15
        if card["category"] == "ability" and len(p.abilities) < p.max_abilities:
            score += 2.2
        if cid == "item_bengdai" and p.hp <= 4:
            score += 2.5
        if cid in ("item_hujia", "item_yuandun") and p.armor < p.max_armor:
            score += 1.8
        if DB.is_damage_item(card):
            score += 2.0
        if cid in ("item_buzhun", "item_dubo", "item_longduan"):
            score += 1.6
        return score

    def _score_play_item(self, engine: GameEngine, p: Player, card: Dict[str, Any]) -> float:
        cid = card["id"]
        if cid in ("item_hujia", "item_yuandun"):
            return 4.0 if p.armor < p.max_armor else 0.0
        if cid == "item_linshishengming":
            return 3.5 if p.hp <= 2 else 0.0
        if cid == "item_jiqvshengming":
            return 3.0 if (p.hp <= 3 and len(p.hand) >= 3) else 0.0
        if cid == "item_zhiliaocanjuan":
            return 3.2 if p.hp <= 4 else 0.0
        if cid == "item_zhadan":
            return 3.8 if (p.hp + p.armor >= 3) else 0.5
        if cid == "item_shuangrenjujian":
            return 4.5 if (p.hp + p.armor >= 3) else 0.5
        if cid == "item_kexuelao":
            return 4.2 if p.coins >= 3 else 0.0
        if cid == "item_quxiao":
            has_enemy_ab = any(len(op.abilities) > 0 for op in engine.other_alive_players(p.id))
            return 4.0 if has_enemy_ab else 0.0
        if cid == "item_mofangzhe":
            return 2.5 if len(p.hand) >= 2 else 0.0
        if DB.is_damage_item(card):
            return 5.0 + card.get("cost", 0) * 0.2
        if cid in ("item_longduan", "item_lebusishu", "item_modaoshi", "item_yanwu", "item_guanxing"):
            return 3.5
        return 1.5

    def _decide_pending(self, engine: GameEngine, p: Player, pend: Dict[str, Any]) -> Dict[str, Any]:
        ptype = pend.get("type")

        if ptype == "choose_number":
            mn = pend.get("min", 1)
            mx = pend.get("max", 1)
            return {"number": min(mx, max(mn, min(2, mx)))}

        if ptype == "choose_cards":
            cards = pend.get("cards", [])
            min_sel = pend.get("min_select", 0)
            max_sel = pend.get("max_select", 1)
            if "破甲" in pend.get("title", ""):
                # 破甲：手牌富余时弃最便宜的牌
                if len(cards) >= 3:
                    cheapest = sorted(cards, key=lambda c: c.get("cost", 0))[0]
                    return {"card_uids": [cheapest["uid"]]}
                return {"card_uids": []}
            if "模仿者" in pend.get("title", "") or "印刷机" in pend.get("title", "") or "幻世" in pend.get("title", ""):
                # 选最贵的牌
                ordered = sorted(cards, key=lambda c: -c.get("cost", 0))
                cnt = min(max_sel, max(min_sel, 1))
                return {"card_uids": [c["uid"] for c in ordered[:cnt]]}
            # 默认弃牌：弃最便宜的牌
            ordered = sorted(cards, key=lambda c: c.get("cost", 0))
            cnt = min(len(ordered), max(min_sel, 1 if min_sel > 0 else 0))
            return {"card_uids": [c["uid"] for c in ordered[:cnt]]}

        # choose_option
        if "per_player_options" in pend and p.id in pend["per_player_options"]:
            opts = pend["per_player_options"][p.id]
        else:
            opts = pend.get("options", [])

        enabled = [o for o in opts if not o.get("disabled")]
        if not enabled:
            return {"choice": opts[0]["value"] if opts else ""}

        title = pend.get("title", "")
        # 反制类决策：不准
        if "不准" in title:
            return {"choice": "counter" if random.random() < 0.7 else "pass"}
        # 语出惊人：只在对方投出极端点数时偶尔用
        if "语出惊人" in title:
            return {"choice": "use" if random.random() < 0.35 else "pass"}
        # 灌铅骰子：默认保留原点数，或低点改6
        if "灌铅骰子" in title:
            return {"choice": "keep"}
        # 巨武器大师：50% 赌翻倍
        if "巨武器大师" in title:
            return {"choice": "roll" if random.random() < 0.45 else "normal"}
        # 选攻击目标：优先低血量
        if "选择" in title and "目标" in title:
            others = {op.id: op for op in engine.other_alive_players(p.id)}
            scored = []
            for o in enabled:
                tp = others.get(o["value"])
                if tp:
                    scored.append((tp.hp + tp.armor, o["value"]))
            if scored:
                scored.sort()
                return {"choice": scored[0][1]}
        # 猜拳 / 单双：随机
        if "猜拳" in title or "单双" in title:
            return {"choice": random.choice(enabled)["value"]}
        # 医疗站 / 回血事件：掉血才花钱回血
        if "医疗站" in title or "神社" in title:
            if p.hp >= p.max_hp:
                return {"choice": enabled[-1]["value"]}
        # 避免自杀选扣血事件
        if ("安全宝箱" in title or "陷阱箱" in title or "葵花宝典" in title) and p.hp <= 2:
            return {"choice": enabled[-1]["value"]}

        # 默认倾向于选第一个可用正面选项，偶尔随机
        return {"choice": enabled[0]["value"]}


AI = SmartAI()
