@echo off
chcp 65001 >nul
echo ========================================
echo PaddleSpeech TTS Web 服务启动器
echo ========================================
echo.
echo 正在启动服务，请稍候...
echo.

cd /d D:\VideoAuto\paddlespeech
C:\Users\DELL\AppData\Local\Programs\Python\Python310\python.exe web_server.py

pause
