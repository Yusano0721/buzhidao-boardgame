import json
import os
import random
from copy import deepcopy
from typing import Dict, List, Any

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, "data")

# V2 基础牌 ID（移出随机商店，单列为基础商店常驻牌）
BASIC_ITEM_IDS = {
    "item_xiaodao",
    "item_bengdai",
    "item_hujia",
}

# 基础商店基础起价与本回合同名递增加价配置
BASIC_SHOP_CONFIG = [
    {"id": "item_xiaodao", "base": 2, "step": 1},
    {"id": "item_hujia",   "base": 3, "step": 1},
    {"id": "item_bengdai", "base": 3, "step": 2},
]

# 能造成伤害的牌 ID 集合（含基础小刀，用于巨武器大师、冰精、葵花宝典、街头小贩、鞭尸等判定）
DAMAGE_ITEM_IDS = {
    "item_xiaodao",          # 小刀(基础): 1
    "item_zhadan",           # 炸弹: 1 AOE
    "item_dianju",           # 电锯: 3+
    "item_yishibishou",      # 仪式匕首: 1~2
    "item_shuangrenjujian",  # 双刃巨剑: 1~2 AOE
    "item_kexuelao",         # 科学佬: 1~3
    "item_lunpandu",         # 轮盘赌: 1
    "item_wangzhesangzhong", # 亡者丧钟: 1~2
    "item_cijian",           # 刺剑: 1x2
    "item_jujian",           # 巨剑: 1 x ceil(d/2)
    "item_pindian",          # 拼点: 1
    "item_caiquan",          # 猜拳: 1
    "item_kuojian",          # 阔剑: 1 x 2
    "item_shuangrenjian",    # 双刃剑: 1~2
}

# 最大伤害不低于 2 的牌（用于训练人偶）
MAX_DAMAGE_GE2_ITEM_IDS = {
    "item_dianju",           # 3+
    "item_yishibishou",      # 2
    "item_shuangrenjujian",  # 2
    "item_kexuelao",         # 3
    "item_wangzhesangzhong", # 2
    "item_cijian",           # 1x2 = 2
    "item_jujian",           # 至多3目标各1
    "item_kuojian",          # 2目标各1
    "item_shuangrenjian",    # 2
}

# 始终不计入出牌次数的道具牌（注：绷带在 V2 改为每回合首张免费，由引擎动态判定）
FREE_ACTION_ITEM_IDS = {
    "item_shafang",
    "item_dubo",
    "item_neihejiasu",
}

# 商店阶段可打出的道具牌
SHOP_PHASE_ITEM_IDS = {
    "item_jiedai",
    "item_zhekouquan",
}

# 仅响应时机打出的道具牌（不能在行动阶段直接裸打）
REACTION_ONLY_ITEM_IDS = {
    "item_buzhun",
    "item_guanqiantouzi",
    "item_yuchujingren",
}


class CardDatabase:
    def __init__(self):
        self._uid_counter = 0
        self.events: List[Dict[str, Any]] = []
        self.abilities: List[Dict[str, Any]] = []
        self.items: List[Dict[str, Any]] = []
        self.by_id: Dict[str, Dict[str, Any]] = {}
        self.reload()

    def reload(self):
        with open(os.path.join(DATA_DIR, "events.json"), "r", encoding="utf-8") as f:
            self.events = json.load(f)
        with open(os.path.join(DATA_DIR, "abilities.json"), "r", encoding="utf-8") as f:
            self.abilities = json.load(f)
        with open(os.path.join(DATA_DIR, "items.json"), "r", encoding="utf-8") as f:
            self.items = json.load(f)

        self.by_id = {}
        for c in self.events:
            c["category"] = "event"
            c["image"] = f"/static/cards/events/{c['file']}"
            self.by_id[c["id"]] = c
        for c in self.abilities:
            c["category"] = "ability"
            c["image"] = f"/static/cards/abilities/{c['file']}"
            self.by_id[c["id"]] = c
        for c in self.items:
            c["category"] = "basic" if (c.get("tier") == "basic" or c["id"] in BASIC_ITEM_IDS) else "item"
            c["image"] = f"/static/cards/items/{c['file']}"
            self.by_id[c["id"]] = c

    def next_uid(self) -> str:
        self._uid_counter += 1
        return f"c{self._uid_counter}"

    def make_instance(self, card_id: str) -> Dict[str, Any]:
        base = deepcopy(self.by_id[card_id])
        base["uid"] = self.next_uid()
        return base

    def build_item_deck(self) -> List[Dict[str, Any]]:
        """随机商店道具牌堆：仅含非基础道具（37 种共 121 张）"""
        deck = []
        for c in self.items:
            if c["id"] in BASIC_ITEM_IDS or c.get("tier") == "basic":
                continue
            for _ in range(c.get("count", 1)):
                deck.append(self.make_instance(c["id"]))
        random.shuffle(deck)
        return deck

    def build_ability_deck(self) -> List[Dict[str, Any]]:
        """随机商店能力牌堆：20 种能力牌每种 2 张（共 40 张）"""
        deck = []
        for c in self.abilities:
            for _ in range(c.get("count", 2)):
                deck.append(self.make_instance(c["id"]))
        random.shuffle(deck)
        return deck

    def build_shop_deck(self) -> List[Dict[str, Any]]:
        """兼容接口：返回非基础道具堆 + 能力堆合并"""
        deck = self.build_item_deck() + self.build_ability_deck()
        random.shuffle(deck)
        return deck

    def build_event_deck(self) -> List[Dict[str, Any]]:
        deck = [self.make_instance(c["id"]) for c in self.events]
        random.shuffle(deck)
        return deck

    def is_basic_card(self, card: Dict[str, Any]) -> bool:
        return card.get("id") in BASIC_ITEM_IDS or card.get("category") == "basic"

    def is_non_basic_item(self, card: Dict[str, Any]) -> bool:
        return card.get("category") == "item" and not self.is_basic_card(card)

    def is_playable_non_ability(self, card: Dict[str, Any]) -> bool:
        return card.get("category") in ("item", "basic")

    def is_damage_item(self, card: Dict[str, Any]) -> bool:
        return card.get("id") in DAMAGE_ITEM_IDS

    def is_max_damage_ge2(self, card: Dict[str, Any]) -> bool:
        return card.get("id") in MAX_DAMAGE_GE2_ITEM_IDS

    def get_catalog(self) -> Dict[str, Any]:
        return {
            "events": self.events,
            "abilities": self.abilities,
            "items": self.items,
            "backs": {
                "event": "/static/cards/events/ChatGPT Image 2026年8月10日 16_09_39.png",
                "ability": "/static/cards/abilities/牌背.png",
                "item": "/static/cards/items/牌背.png",
            },
        }


DB = CardDatabase()
