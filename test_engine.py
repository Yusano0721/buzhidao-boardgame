from game.ai import AI
from game.cards import DB
from game.engine import GameEngine


def drain_pending(eng: GameEngine):
    guard = 0
    while eng.pending is not None and guard < 40:
        guard += 1
        pend = eng.pending
        if pend.get("multi"):
            for pid in list(pend.get("waiting_players", [])):
                payload = AI._decide_pending(eng, eng.get_player(pid), pend)
                eng.resolve_pending(pid, payload)
        else:
            pid = pend["player_id"]
            payload = AI._decide_pending(eng, eng.get_player(pid), pend)
            eng.resolve_pending(pid, payload)
    if eng.phase == "shop":
        eng.action_shop_close(eng.current_player.id)
    eng.current_player.skip_action_this_turn = False


def test_v2_catalog():
    assert len(DB.events) == 30
    assert len(DB.abilities) == 20
    assert len(DB.items) == 40
    item_deck = DB.build_item_deck()
    ability_deck = DB.build_ability_deck()
    assert len(item_deck) == 121, f"Expected 121 non-basic items, got {len(item_deck)}"
    assert len(ability_deck) == 40, f"Expected 40 ability cards (20x2), got {len(ability_deck)}"
    assert all(not DB.is_basic_card(c) for c in item_deck), "Basic cards must not appear in random item deck"
    print(f"[PASS] V2 catalog OK: 121 items + 40 abilities + 30 events")


def test_v2_dual_shops_and_basic_pricing():
    from game.engine import Player
    assert Player("t", "T").coins == 5, "Initial coins must be 5 in V2"
    eng = GameEngine([
        {"id": "p1", "name": "Alice", "is_ai": False},
        {"id": "p2", "name": "Bob", "is_ai": False},
    ])
    drain_pending(eng)
    p1 = eng.get_player("p1")
    p1.coins = 20

    # 测试基础商店递增加价 & 最多买 3 张
    assert eng.action_prepare_basic_shop("p1")["ok"]
    assert eng.shop_type == "basic"
    # 买第 1 张绷带：3 金
    assert eng.action_shop_buy("p1", "item_bengdai")["ok"]
    assert p1.coins == 17
    # 买第 2 张绷带：5 金（+2）
    assert eng.action_shop_buy("p1", "item_bengdai")["ok"]
    assert p1.coins == 12
    # 买第 1 张小刀：2 金
    assert eng.action_shop_buy("p1", "item_xiaodao")["ok"]
    assert p1.coins == 10
    # 买第 4 张应被拒绝（上限 3 张）
    assert not eng.action_shop_buy("p1", "item_hujia")["ok"]
    assert eng.action_shop_close("p1")["ok"]
    assert eng.phase == "action"

    # 测试绷带首张免费，第二张占出牌次数
    p1.hp = 3
    bandages = [c for c in p1.hand if c["id"] == "item_bengdai"]
    assert len(bandages) == 2
    assert eng.action_play_card("p1", bandages[0]["uid"])["ok"]
    assert p1.item_plays_used == 0 and p1.used_free_bandage_this_turn
    assert eng.action_play_card("p1", bandages[1]["uid"])["ok"]
    assert p1.item_plays_used == 1
    # 基础牌使用后不进公共弃牌堆
    assert all(not DB.is_basic_card(c) for c in eng.all_discard_cards())
    print("[PASS] Basic shop escalation, 3-buy cap, first-bandage-free & basic-discard exclusion OK!")


def test_v2_random_shop_and_cards():
    eng = GameEngine([
        {"id": "p1", "name": "Alice", "is_ai": False},
        {"id": "p2", "name": "Bob", "is_ai": False},
    ])
    drain_pending(eng)
    p1 = eng.get_player("p1")
    p2 = eng.get_player("p2")

    # 测试随机商店 3 道具 + 1 能力
    assert eng.action_prepare_shop("p1")["ok"]
    assert eng.shop_type == "random"
    cats = [e["card"]["category"] for e in eng.shop_items]
    assert cats.count("item") == 3 and cats.count("ability") == 1, f"Unexpected shop composition: {cats}"
    assert eng.action_shop_close("p1")["ok"]

    # 测试不准：退回手牌、不计入对方出牌次数、本回合封禁
    knife = DB.make_instance("item_xiaodao")
    buzhun = DB.make_instance("item_buzhun")
    p1.hand.append(knife)
    p2.hand.append(buzhun)
    assert eng.action_play_card("p1", knife["uid"])["ok"]
    assert eng.pending is not None and eng.pending["player_id"] == "p2"
    assert eng.resolve_pending("p2", {"choice": "counter"})["ok"]
    assert p1.item_plays_used == 0, "Countered card must NOT consume item_plays_used in V2"
    assert knife["uid"] in p1.blocked_card_uids
    assert not eng.can_play_card(p1, knife)[0]

    # 测试蜷身：失去生命后触发获得 2 护甲（每轮限 1 次）
    p2.abilities.append(DB.make_instance("ability_quanshen"))
    p2.armor = 0
    hp0 = p2.hp
    eng.deal_damage("p1", "p2", 1, reason="测试蜷身")
    assert p2.hp == hp0 - 1
    assert p2.armor == 2 and p2.quanshen_used_this_round

    # 测试电锯：不能用基础牌凑数，必须 >= 3 张非基础道具
    p1.hand.clear()
    saw = DB.make_instance("item_dianju")
    p1.hand.append(saw)
    p1.hand.extend([DB.make_instance("item_xiaodao") for _ in range(3)])
    assert not eng.can_play_card(p1, saw)[0], "Basic cards must not satisfy chainsaw requirement"
    p1.hand.extend([DB.make_instance("item_modaoshi") for _ in range(3)])
    assert eng.can_play_card(p1, saw)[0]

    # 测试回合末手牌上限：回合中允许 >5 张，end_turn 时才弹弃牌
    assert len(p1.hand) == 7
    assert eng.pending is None
    eng.action_end_action("p1")
    assert eng.pending is not None and "回合结束" in eng.pending["title"]
    print("[PASS] 3+1 random shop, V2 不准, V2 蜷身, V2 电锯 & end-of-turn hand limit OK!")


def test_v2_2v2_revive_and_ffa_ghost():
    # 1. 测试 2v2 交错落座与跳回合复活保能力
    eng2 = GameEngine([
        {"id": "p1", "name": "红1", "is_ai": False, "team": "red"},
        {"id": "p2", "name": "红2", "is_ai": False, "team": "red"},
        {"id": "p3", "name": "蓝1", "is_ai": False, "team": "blue"},
        {"id": "p4", "name": "蓝2", "is_ai": False, "team": "blue"},
    ], game_mode="2v2")
    assert [p.team for p in eng2.players] == ["red", "blue", "red", "blue"]
    drain_pending(eng2)
    p_red2 = eng2.get_player("p2")
    p_red2.abilities.append(DB.make_instance("ability_fanli"))
    eng2.lose_hp_direct("p2", 10, reason="测试阵亡")
    assert not p_red2.alive and len(p_red2.abilities) == 1, "2v2 dead player must keep frozen abilities"

    # 切回 p1 回合时，应该在回合初弹出复活队友选项（固定下一张事件牌避免下家全局事件干扰断言）
    eng2.event_deck.append(DB.make_instance("event_yiwaizhicai"))
    eng2.current_idx = 0
    eng2.start_turn()
    assert eng2.pending is not None and "队友复活" in eng2.pending["title"]
    assert eng2.resolve_pending("p1", {"choice": "revive"})["ok"]
    assert p_red2.alive and p_red2.hp == 2 and p_red2.coins == 5 and len(p_red2.abilities) == 1
    assert eng2.team_revived["red"] is True
    print("[PASS] 2v2 interleaved seating & skip-turn revive preserving abilities OK!")

    # 2. 测试大乱斗鞭尸压制幽灵
    eng3 = GameEngine([
        {"id": "p1", "name": "A", "is_ai": False},
        {"id": "p2", "name": "B", "is_ai": False},
        {"id": "p3", "name": "C", "is_ai": False},
    ], game_mode="ffa")
    drain_pending(eng3)
    eng3.action_prepare_earn("p1")
    eng3.lose_hp_direct("p2", 10, reason="击杀")
    p1 = eng3.get_player("p1")
    p2 = eng3.get_player("p2")
    k = DB.make_instance("item_xiaodao")
    p1.hand.append(k)
    assert eng3.action_corpse_whip("p1", "p2")["ok"]
    assert eng3.resolve_pending("p1", {"card_uids": [k["uid"]]})["ok"]
    assert p2.ghost_silenced_turns == 2 and p1.item_plays_used == 0
    print("[PASS] FFA corpse whip & ghost silencing OK!")


def test_ai_simulations():
    # 大乱斗 2/3/4 人全 AI 模拟
    for num_players in (2, 3, 4):
        players = [{"id": f"p{i+1}", "name": f"AI-{i+1}", "is_ai": True} for i in range(num_players)]
        eng = GameEngine(players, game_mode="ffa")
        steps = 0
        while eng.phase != "game_over" and steps < 4000:
            acted = AI.step_once(eng)
            assert acted, f"FFA AI stalled at turn {eng.turn_number}, phase={eng.phase}, pending={eng.pending}"
            steps += 1
        assert eng.phase == "game_over", f"FFA {num_players}P did not finish in 4000 steps"
        print(f"[PASS] FFA {num_players}P AI finished in {eng.turn_number} turns ({steps} actions), winner={eng.winner_id}")

    # 2v2 全 AI 模拟
    players_2v2 = [{"id": f"p{i+1}", "name": f"AI-{i+1}", "is_ai": True} for i in range(4)]
    eng2 = GameEngine(players_2v2, game_mode="2v2")
    steps = 0
    while eng2.phase != "game_over" and steps < 4000:
        acted = AI.step_once(eng2)
        assert acted, f"2v2 AI stalled at turn {eng2.turn_number}, phase={eng2.phase}, pending={eng2.pending}"
        steps += 1
    assert eng2.phase == "game_over", "2v2 AI did not finish in 4000 steps"
    print(f"[PASS] 2v2 AI finished in {eng2.turn_number} turns ({steps} actions), winner_team={eng2.winner_team}, revived={eng2.team_revived}")


def test_v2_blood_moon_and_stats():
    eng = GameEngine([
        {"id": "p1", "name": "A", "is_ai": True},
        {"id": "p2", "name": "B", "is_ai": True},
        {"id": "p3", "name": "C", "is_ai": True},
    ], game_mode="ffa", blood_moon=True)
    eng.turn_number = 12
    p1, p2 = eng.get_player("p1"), eng.get_player("p2")
    p2.armor = 0
    p2.smoke_prevent = 0
    p2.abilities.clear()
    hp0 = p2.hp
    eng.deal_damage("p1", "p2", 1, reason="血月测试")
    assert p2.hp == hp0 - 2, f"Expected blood moon +1 dmg, got {hp0 - p2.hp}"
    assert p1.stats["damage_dealt"] >= 2 and p2.stats["damage_taken"] >= 2
    steps = 0
    while eng.phase != "game_over" and steps < 2500:
        assert AI.step_once(eng)
        steps += 1
    assert eng.phase == "game_over"
    st = eng.to_state_dict()
    assert st["blood_moon_enabled"] and st["blood_moon_active"]
    assert all("stats" in p and p["stats"]["coins_earned"] > 0 for p in st["players"])
    print(f"[PASS] Blood Moon (+1 dmg) & scoreboard stats verified in {eng.turn_number} turns!")


if __name__ == "__main__":
    test_v2_catalog()
    test_v2_dual_shops_and_basic_pricing()
    test_v2_random_shop_and_cards()
    test_v2_2v2_revive_and_ffa_ghost()
    test_v2_blood_moon_and_stats()
    test_ai_simulations()
    print("ALL V2 TESTS PASSED!")
