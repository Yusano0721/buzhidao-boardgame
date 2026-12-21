@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动《不知道》卡牌对战桌游网页版...
start "" http://127.0.0.1:8765
python server.py
pause
