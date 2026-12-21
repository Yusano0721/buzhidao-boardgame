---
title: 不知道卡牌对战桌游
emoji: 🃏
colorFrom: yellow
colorTo: green
sdk: docker
app_port: 8765
pinned: false
---

# 《不知道》卡牌对战桌游网页版

零第三方依赖的 Python 3.12 + 原生 HTML/CSS/JS 网页对战桌游，完整收录 30 张事件牌、20 张能力牌、40 张道具牌（共 90 张原版卡牌），支持：
- 🤖 人机对战（1~3 名 AI）
- 👥 本地热座（2~4 人同屏 + 防窥交接遮罩）
- 🌐 多人在线房间联机（4 位房间号 + SSE 实时同步）
- 🎨 高清羊皮纸卡面 / 原版 PNG 卡面一键切换

## 本地运行
直接双击 `start.bat`，或在终端执行：
```bash
python server.py
```
然后打开浏览器访问 `http://127.0.0.1:8765`。

## 免费永久部署到公网（推荐 Render）
1. 将本文件夹推送到一个 GitHub 仓库（公开或私有均可）。
2. 打开 [Render](https://render.com) 并用 GitHub 登录。
3. 点击 **New +** → **Web Service**（或 **Blueprint**），选择你的仓库：
   - **Runtime**: Python 3
   - **Build Command**: 留空（零依赖无需安装）
   - **Start Command**: `python server.py`
   - **Instance Type**: Free
4. 点击 **Create Web Service**，等待约 1 分钟部署完成，即可拿到一个永久的 `https://xxx.onrender.com` 公网网址，发给任何朋友就能随时联机！

> 也内置了 `Dockerfile` 和 `Procfile`，同样支持直接一键部署到 **Railway**、**Zeabur** 或 **Fly.io**。
