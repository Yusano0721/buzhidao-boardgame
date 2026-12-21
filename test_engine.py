import sys
from game.ai import AI
from game.cards import DB
from game.engine import GameEngine


def test_catalog():
    assert len(DB.events) == 30, f"Expected 30 events, got {len(DB.events)}"
    assert len(DB.abilities) == 20, f"Expected 20 abilities, got {len(DB.abilities)}"
    assert len(DB.items) == 40, f"Expected 40 items, got {len(DB.items)}"
    shop = DB.build_shop_deck()
    assert len(shop) > 140, f"Shop deck too small: {len(shop)}"
    print(f"[PASS] Card catalog OK: 30 events, 20 abilities, 40 items ({len(shop)} total shop cards)")


def test_ai_simulations():
    for num_players in (2, 3, 4):
        players = [{"id": f"p{i+1}", "name": f"AI-{i+1}", "is_ai": True} for i in range(num_players)]
        eng = GameEngine(players)
        steps = 0
        while eng.phase != "game_over" and steps < 3000:
            acted = AI.step_once(eng)
            assert acted, f"AI stalled at turn {eng.turn_number}, phase={eng.phase}, pending={eng.pending}"
            steps += 1
        assert eng.phase == "game_over", f"Game did not finish in 3000 steps (turn {eng.turn_number})"
        print(f"[PASS] {num_players}P AI simulation finished in {eng.turn_number} turns ({steps} actions), winner={eng.winner_id}")


def test_core_mechanics():
    eng = GameEngine([
        {"id": "p1", "name": "Alice", "is_ai": False},
        {"id": "p2", "name": "Bob", "is_ai": False},
    ])
    # 先跳过开局可能弹出的事件交互
    while eng.pending is not None:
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
        eng.action_shop_close("p1")

    p1 = eng.get_player("p1")
    p2 = eng.get_player("p2")
    assert eng.phase == "prepare"
    # 测试准备阶段赚钱
    coins_before = p1.coins
    assert eng.action_prepare_earn("p1")["ok"]
    assert p1.coins == coins_before + 2
    assert eng.phase == "action"

    # 测试发一张小刀给 p1，发一张不准给 p2
    knife = DB.make_instance("item_xiaodao")
    buzhun = DB.make_instance("item_buzhun")
    p1.hand.append(knife)
    p2.hand.append(buzhun)

    hp_before = p2.hp
    res = eng.action_play_card("p1", knife["uid"])
    assert res["ok"]
    # 应该弹出 p2 的不准反制窗口
    assert eng.pending is not None and eng.pending["player_id"] == "p2"
    # p2 选择反制
    assert eng.resolve_pending("p2", {"choice": "counter"})["ok"]
    # 小刀退回 p1 手牌且本回合被封禁，p2 没掉血
    assert p2.hp == hp_before
    assert any(c["uid"] == knife["uid"] for c in p1.hand)
    assert knife["uid"] in p1.blocked_card_uids
    print("[PASS] Core mechanics & counter ('不准') window verified!")


if __name__ == "__main__":
    test_catalog()
    test_core_mechanics()
    test_ai_simulations()
    print("ALL TESTS PASSED!")
