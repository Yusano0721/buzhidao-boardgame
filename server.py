import base64
import json
import mimetypes
import os
import queue
import random
import re
import socket
import string
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Optional

from game.ai import AI
from game.cards import DB, DATA_DIR
from game.engine import GameEngine

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
CARDS_DIR = os.path.join(STATIC_DIR, "cards")

AI_NAMES = ["冷面赌徒·AI", "酒馆老板·AI", "炼金术士·AI", "神秘旅人·AI"]


def get_lan_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


class Room:
    def __init__(self, room_id: str, mode: str = "solo", game_mode: str = "ffa", reveal_teammate_hand: bool = True, blood_moon: bool = False):
        self.room_id = room_id
        self.mode = mode  # "solo" (人机), "hotseat" (本地热座), "online" (联机房间)
        self.game_mode = "2v2" if game_mode == "2v2" else "ffa"
        self.reveal_teammate_hand = bool(reveal_teammate_hand)
        self.blood_moon = bool(blood_moon)
        self.created_at = time.time()
        self.lock = threading.RLock()
        self.seats: List[Dict[str, Any]] = []
        self.engine: Optional[GameEngine] = None
        self.subscribers: List[queue.Queue] = []
        self._ai_running = False

    def add_seat(self, name: str, is_ai: bool = False) -> Dict[str, Any]:
        with self.lock:
            idx = len(self.seats)
            pid = f"p{idx + 1}"
            token = "".join(random.choices(string.ascii_lowercase + string.digits, k=12))
            if self.game_mode == "2v2":
                red_cnt = sum(1 for s in self.seats if s.get("team") == "red")
                blue_cnt = sum(1 for s in self.seats if s.get("team") == "blue")
                team = "red" if red_cnt <= blue_cnt else "blue"
            else:
                team = None
            seat = {"id": pid, "name": name.strip() or f"玩家{idx+1}", "is_ai": is_ai, "token": token, "team": team}
            self.seats.append(seat)
            self.broadcast()
            return seat

    def toggle_seat_team(self, pid: str) -> Dict[str, Any]:
        with self.lock:
            if self.engine is not None:
                return {"ok": False, "error": "游戏已经开始，无法更换队伍"}
            if self.game_mode != "2v2":
                return {"ok": False, "error": "仅 2v2 模式支持切换队伍"}
            seat = next((s for s in self.seats if s["id"] == pid), None)
            if not seat:
                return {"ok": False, "error": "席位不存在"}
            seat["team"] = "blue" if seat.get("team") == "red" else "red"
            self.broadcast()
            return {"ok": True, "team": seat["team"]}

    def remove_seat(self, pid: str):
        with self.lock:
            if self.engine is not None:
                return
            self.seats = [s for s in self.seats if s["id"] != pid]
            self.broadcast()

    def start_game(self) -> Dict[str, Any]:
        with self.lock:
            if self.game_mode == "2v2":
                if len(self.seats) != 4:
                    return {"ok": False, "error": "2v2 组队模式需要正好 4 名玩家（可添加 AI 补位）"}
                red_cnt = sum(1 for s in self.seats if s.get("team") == "red")
                blue_cnt = sum(1 for s in self.seats if s.get("team") == "blue")
                if red_cnt != 2 or blue_cnt != 2:
                    return {"ok": False, "error": f"请先调整队伍至红队 2 人、蓝队 2 人（当前红 {red_cnt} / 蓝 {blue_cnt}）"}
            if len(self.seats) < 2:
                return {"ok": False, "error": "至少需要 2 名玩家才能开始游戏"}
            self.engine = GameEngine(self.seats, game_mode=self.game_mode, reveal_teammate_hand=self.reveal_teammate_hand, blood_moon=self.blood_moon)
            self.broadcast()
            self._schedule_ai()
            return {"ok": True}

    def restart_game(self) -> Dict[str, Any]:
        with self.lock:
            if self.game_mode == "2v2" and len(self.seats) != 4:
                return {"ok": False, "error": "2v2 模式需要 4 名玩家"}
            if len(self.seats) < 2:
                return {"ok": False, "error": "玩家不足"}
            self.engine = GameEngine(self.seats, game_mode=self.game_mode, reveal_teammate_hand=self.reveal_teammate_hand, blood_moon=self.blood_moon)
            self.broadcast()
            self._schedule_ai()
            return {"ok": True}

    def subscribe(self) -> queue.Queue:
        q: queue.Queue = queue.Queue(maxsize=32)
        with self.lock:
            self.subscribers.append(q)
        return q

    def unsubscribe(self, q: queue.Queue):
        with self.lock:
            if q in self.subscribers:
                self.subscribers.remove(q)

    def broadcast(self):
        dead = []
        for q in self.subscribers:
            try:
                q.put_nowait("update")
            except queue.Full:
                pass
            except Exception:
                dead.append(q)
        for q in dead:
            self.subscribers.remove(q)

    def _schedule_ai(self):
        if self._ai_running:
            return
        self._ai_running = True
        t = threading.Thread(target=self._ai_loop, daemon=True)
        t.start()

    def _ai_loop(self):
        try:
            steps = 0
            while steps < 80:
                time.sleep(0.55)
                with self.lock:
                    if not self.engine or self.engine.phase == "game_over":
                        break
                    acted = AI.step_once(self.engine)
                    if acted:
                        steps += 1
                        self.broadcast()
                    else:
                        break
        finally:
            with self.lock:
                self._ai_running = False

    def get_snapshot(self, viewer_id: Optional[str] = None) -> Dict[str, Any]:
        with self.lock:
            # 在热座模式下，如果没指定 viewer_id，自动切换到当前需要操作/响应的真人玩家视角
            effective_viewer = viewer_id
            if self.engine and self.mode == "hotseat":
                effective_viewer = self._infer_hotseat_viewer()

            return {
                "room_id": self.room_id,
                "mode": self.mode,
                "game_mode": self.game_mode,
                "reveal_teammate_hand": self.reveal_teammate_hand,
                "started": self.engine is not None,
                "seats": [{"id": s["id"], "name": s["name"], "is_ai": s["is_ai"], "team": s.get("team")} for s in self.seats],
                "viewer_id": effective_viewer,
                "state": self.engine.to_state_dict(viewer_id=effective_viewer) if self.engine else None,
            }

    def _infer_hotseat_viewer(self) -> Optional[str]:
        assert self.engine is not None
        if self.engine.pending:
            pend = self.engine.pending
            if pend.get("multi"):
                for pid in pend.get("waiting_players", []):
                    if not self.engine.get_player(pid).is_ai:
                        return pid
            else:
                pid = pend.get("player_id")
                if pid and not self.engine.get_player(pid).is_ai:
                    return pid
        cur = self.engine.current_player
        if not cur.is_ai:
            return cur.id
        # 若当前是 AI 回合，保留第一个存活真人视角
        for pl in self.engine.players:
            if not pl.is_ai and pl.alive:
                return pl.id
        return self.engine.players[0].id


class RoomManager:
    def __init__(self):
        self.lock = threading.RLock()
        self.rooms: Dict[str, Room] = {}

    def create_room(self, mode: str, host_name: str, ai_count: int = 1, hotseat_names: Optional[List[str]] = None, game_mode: str = "ffa", reveal_teammate_hand: bool = True, blood_moon: bool = False) -> Dict[str, Any]:
        with self.lock:
            while True:
                rid = "".join(random.choices(string.ascii_uppercase + string.digits, k=4))
                if rid not in self.rooms:
                    break
            gmode = "2v2" if game_mode == "2v2" else "ffa"
            room = Room(rid, mode=mode, game_mode=gmode, reveal_teammate_hand=reveal_teammate_hand, blood_moon=blood_moon)
            self.rooms[rid] = room

            if mode == "solo":
                host = room.add_seat(host_name or "玩家1", is_ai=False)
                need_ai = 3 if gmode == "2v2" else max(1, min(3, ai_count))
                for i in range(need_ai):
                    room.add_seat(AI_NAMES[i % len(AI_NAMES)], is_ai=True)
                room.start_game()
                return {"ok": True, "room_id": rid, "player_id": host["id"], "token": host["token"]}

            if mode == "hotseat":
                names = hotseat_names or ["玩家1", "玩家2"]
                first = None
                for i, nm in enumerate(names[:4]):
                    s = room.add_seat(nm or f"玩家{i+1}", is_ai=False)
                    if first is None:
                        first = s
                need_ai = max(0, 4 - len(room.seats)) if gmode == "2v2" else max(0, min(4 - len(room.seats), ai_count))
                for i in range(need_ai):
                    room.add_seat(AI_NAMES[i % len(AI_NAMES)], is_ai=True)
                room.start_game()
                return {"ok": True, "room_id": rid, "player_id": first["id"], "token": first["token"]}

            # online 联机大厅房间
            host = room.add_seat(host_name or "房主", is_ai=False)
            return {"ok": True, "room_id": rid, "player_id": host["id"], "token": host["token"]}

    def get_room(self, rid: str) -> Optional[Room]:
        with self.lock:
            return self.rooms.get(rid.upper())


ROOMS = RoomManager()


class GameHTTPHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args):
        # 精简终端日志
        pass

    def _send_json(self, data: Any, status: int = 200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> Dict[str, Any]:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_HEAD(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(parsed.path)
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/healthz":
            self._send_json({"ok": True, "status": "healthy"})
            return

        if path == "/api/catalog":
            self._send_json(DB.get_catalog())
            return

        if path == "/api/local_info":
            port = self.server.server_address[1]
            ip = get_lan_ip()
            self._send_json({"lan_ip": ip, "port": port, "lan_url": f"http://{ip}:{port}"})
            return

        if path.startswith("/api/rooms/"):
            parts = path.strip("/").split("/")
            if len(parts) >= 3:
                rid = parts[2].upper()
                room = ROOMS.get_room(rid)
                if not room:
                    self._send_json({"ok": False, "error": "房间不存在"}, 404)
                    return
                viewer_id = qs.get("player_id", [None])[0]
                if len(parts) == 4 and parts[3] == "state":
                    self._send_json({"ok": True, **room.get_snapshot(viewer_id=viewer_id)})
                    return
                if len(parts) == 4 and parts[3] == "events":
                    self._handle_sse(room, viewer_id)
                    return

        # 静态文件服务
        if path == "/" or path == "":
            rel_path = "index.html"
        elif path == "/editor/":
            self.send_response(302)
            self.send_header("Location", "/editor")
            self.end_headers()
            return
        elif path == "/editor":
            rel_path = "editor.html"
        elif path.startswith("/static/"):
            rel_path = path[len("/static/"):]
        else:
            rel_path = path.lstrip("/")

        full_path = os.path.normpath(os.path.join(STATIC_DIR, rel_path))
        if not full_path.startswith(os.path.normpath(STATIC_DIR)) or not os.path.isfile(full_path):
            self.send_error(404, "File Not Found")
            return

        ctype, _ = mimetypes.guess_type(full_path)
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"

        with open(full_path, "rb") as f:
            content = f.read()
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(content)))
        if full_path.lower().endswith(".png"):
            self.send_header("Cache-Control", "public, max-age=86400")
        else:
            self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(content)

    def _handle_sse(self, room: Room, viewer_id: Optional[str]):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        q = room.subscribe()
        try:
            # 立即推一次全量状态
            snap = json.dumps(room.get_snapshot(viewer_id=viewer_id), ensure_ascii=False)
            self.wfile.write(f"data: {snap}\n\n".encode("utf-8"))
            self.wfile.flush()

            while True:
                try:
                    q.get(timeout=15)
                    snap = json.dumps(room.get_snapshot(viewer_id=viewer_id), ensure_ascii=False)
                    self.wfile.write(f"data: {snap}\n\n".encode("utf-8"))
                    self.wfile.flush()
                except queue.Empty:
                    self.wfile.write(b": keepalive\n\n")
                    self.wfile.flush()
        except Exception:
            pass
        finally:
            room.unsubscribe(q)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = urllib.parse.unquote(parsed.path)
        body = self._read_json()

        if path == "/api/editor/save_card_image":
            folder_map = {
                "item": "items",
                "items": "items",
                "basic": "items",
                "ability": "abilities",
                "abilities": "abilities",
                "event": "events",
                "events": "events",
                "back": "backs",
                "backs": "backs",
            }
            cat = str(body.get("category", "items")).lower()
            folder = folder_map.get(cat, "items")
            raw_name = str(body.get("filename", "")).strip()
            data_url = str(body.get("data_url", ""))
            if not raw_name or not data_url.startswith("data:image/png;base64,"):
                self._send_json({"ok": False, "error": "缺少有效文件名或 PNG 图像数据"}, 400)
                return
            safe_name = os.path.basename(raw_name).replace("\\", "").replace("/", "")
            safe_name = re.sub(r'[<>:"|?*]', "_", safe_name)
            if not safe_name.lower().endswith(".png"):
                safe_name += ".png"
            target_dir = os.path.normpath(os.path.join(CARDS_DIR, folder))
            target_path = os.path.normpath(os.path.join(target_dir, safe_name))
            if not target_path.startswith(os.path.normpath(CARDS_DIR)):
                self._send_json({"ok": False, "error": "非法保存路径"}, 400)
                return
            try:
                os.makedirs(target_dir, exist_ok=True)
                img_bytes = base64.b64decode(data_url.split(",", 1)[1])
                with open(target_path, "wb") as f:
                    f.write(img_bytes)
                self._send_json({
                    "ok": True,
                    "path": f"/static/cards/{folder}/{safe_name}",
                    "file": safe_name,
                })
            except Exception as e:
                self._send_json({"ok": False, "error": f"保存图片失败：{e}"}, 500)
            return

        if path == "/api/editor/save_catalog":
            try:
                items = body.get("items")
                abilities = body.get("abilities")
                events = body.get("events")
                if not isinstance(items, list) or not isinstance(abilities, list) or not isinstance(events, list):
                    self._send_json({"ok": False, "error": "数据格式不正确，需要 items / abilities / events 数组"}, 400)
                    return

                def clean_card(c: Dict[str, Any], default_cat: str) -> Dict[str, Any]:
                    out = {k: v for k, v in c.items() if k not in ("image", "uid", "category")}
                    if default_cat == "item" and "type" not in out:
                        out["type"] = "item"
                    if default_cat == "ability" and "type" not in out:
                        out["type"] = "ability"
                    return out

                clean_items = [clean_card(c, "item") for c in items]
                clean_abilities = [clean_card(c, "ability") for c in abilities]
                clean_events = [clean_card(c, "event") for c in events]

                with open(os.path.join(DATA_DIR, "items.json"), "w", encoding="utf-8") as f:
                    json.dump(clean_items, f, ensure_ascii=False, indent=2)
                with open(os.path.join(DATA_DIR, "abilities.json"), "w", encoding="utf-8") as f:
                    json.dump(clean_abilities, f, ensure_ascii=False, indent=2)
                with open(os.path.join(DATA_DIR, "events.json"), "w", encoding="utf-8") as f:
                    json.dump(clean_events, f, ensure_ascii=False, indent=2)

                DB.reload()

                # 同步刷新静态离线版 cards_data.js
                js_catalog = {
                    "events": [
                        {**c, "category": "event", "image": f"static/cards/events/{c.get('file', '')}"}
                        for c in clean_events
                    ],
                    "abilities": [
                        {**c, "category": "ability", "image": f"static/cards/abilities/{c.get('file', '')}"}
                        for c in clean_abilities
                    ],
                    "items": [
                        {**c, "category": "item", "image": f"static/cards/items/{c.get('file', '')}"}
                        for c in clean_items
                    ],
                    "backs": {
                        "event": "static/cards/events/ChatGPT Image 2026年8月10日 16_09_39.png",
                        "ability": "static/cards/abilities/牌背.png",
                        "item": "static/cards/items/牌背.png",
                    },
                }
                js_text = "window.CARDS_CATALOG = " + json.dumps(js_catalog, ensure_ascii=False, indent=2) + ";\n"
                with open(os.path.join(STATIC_DIR, "cards_data.js"), "w", encoding="utf-8") as f:
                    f.write(js_text)

                self._send_json({"ok": True, "counts": {"items": len(clean_items), "abilities": len(clean_abilities), "events": len(clean_events)}})
            except Exception as e:
                self._send_json({"ok": False, "error": f"保存词库失败：{e}"}, 500)
            return

        if path == "/api/rooms":
            mode = body.get("mode", "solo")
            host_name = body.get("name", "玩家1")
            ai_count = int(body.get("ai_count", 1))
            hotseat_names = body.get("hotseat_names")
            game_mode = body.get("game_mode", "ffa")
            reveal_mate = bool(body.get("reveal_teammate_hand", True))
            blood_moon = bool(body.get("blood_moon", False))
            res = ROOMS.create_room(mode=mode, host_name=host_name, ai_count=ai_count, hotseat_names=hotseat_names, game_mode=game_mode, reveal_teammate_hand=reveal_mate, blood_moon=blood_moon)
            self._send_json(res)
            return

        if path.startswith("/api/rooms/"):
            parts = path.strip("/").split("/")
            if len(parts) < 4:
                self._send_json({"ok": False, "error": "无效路径"}, 400)
                return
            rid = parts[2].upper()
            action = parts[3]
            room = ROOMS.get_room(rid)
            if not room:
                self._send_json({"ok": False, "error": "房间不存在，请检查房间号"}, 404)
                return

            if action == "join":
                with room.lock:
                    if room.engine is not None:
                        self._send_json({"ok": False, "error": "游戏已经开始，无法加入"}, 400)
                        return
                    if len(room.seats) >= 4:
                        self._send_json({"ok": False, "error": "房间已满（最多 4 人）"}, 400)
                        return
                    seat = room.add_seat(body.get("name", "新玩家"), is_ai=False)
                    self._send_json({"ok": True, "room_id": rid, "player_id": seat["id"], "token": seat["token"]})
                    return

            if action == "add_ai":
                with room.lock:
                    if room.engine is not None or len(room.seats) >= 4:
                        self._send_json({"ok": False, "error": "无法添加 AI"}, 400)
                        return
                    idx = sum(1 for s in room.seats if s["is_ai"])
                    room.add_seat(AI_NAMES[idx % len(AI_NAMES)], is_ai=True)
                    self._send_json({"ok": True})
                    return

            if action == "remove_seat":
                room.remove_seat(body.get("player_id", ""))
                self._send_json({"ok": True})
                return

            if action == "switch_team":
                res = room.toggle_seat_team(body.get("player_id", ""))
                self._send_json(res, 200 if res["ok"] else 400)
                return

            if action == "start":
                res = room.start_game()
                self._send_json(res, 200 if res["ok"] else 400)
                return

            if action == "restart":
                res = room.restart_game()
                self._send_json(res, 200 if res["ok"] else 400)
                return

            if action == "action":
                with room.lock:
                    if not room.engine:
                        self._send_json({"ok": False, "error": "游戏尚未开始"}, 400)
                        return
                    eng = room.engine
                    pid = body.get("player_id")
                    if room.mode == "hotseat" and not pid:
                        pid = room._infer_hotseat_viewer()
                    act_type = body.get("type")

                    if act_type == "prepare_earn":
                        res = eng.action_prepare_earn(pid)
                    elif act_type == "prepare_shop":
                        res = eng.action_prepare_shop(pid)
                    elif act_type == "prepare_basic_shop":
                        res = eng.action_prepare_basic_shop(pid)
                    elif act_type == "shop_buy":
                        res = eng.action_shop_buy(pid, body.get("card_uid", ""))
                    elif act_type == "shop_refresh":
                        res = eng.action_shop_refresh(pid)
                    elif act_type == "shop_close":
                        res = eng.action_shop_close(pid)
                    elif act_type == "play_card":
                        res = eng.action_play_card(pid, body.get("card_uid", ""), body.get("as_item_uid"))
                    elif act_type == "corpse_whip":
                        res = eng.action_corpse_whip(pid, body.get("target_pid", ""))
                    elif act_type == "action_earn":
                        res = eng.action_earn(pid)
                    elif act_type == "end_action":
                        res = eng.action_end_action(pid)
                    elif act_type == "active_ability":
                        res = eng.action_use_active_ability(pid, body.get("ability_key", ""))
                    elif act_type == "resolve_pending":
                        res = eng.resolve_pending(pid, body.get("payload", {}))
                    else:
                        res = {"ok": False, "error": f"未知操作类型: {act_type}"}

                    if res.get("ok"):
                        room.broadcast()
                        room._schedule_ai()
                    self._send_json(res, 200 if res.get("ok") else 400)
                    return

        self._send_json({"ok": False, "error": "未知接口"}, 404)


def run_server(host: str = "0.0.0.0", port: int = 8765):
    server = ThreadingHTTPServer((host, port), GameHTTPHandler)
    lan_ip = get_lan_ip()
    print("=" * 54)
    print("  《不知道》卡牌对战桌游网页版已启动！")
    print(f"  本机访问：http://127.0.0.1:{port}")
    print(f"  局域网联机：http://{lan_ip}:{port}")
    print("  按 Ctrl+C 停止服务")
    print("=" * 54)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n服务已停止。")
        server.server_close()


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8765"))
    run_server(port=port)
