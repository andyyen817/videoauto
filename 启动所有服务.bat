@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

echo ╔════════════════════════════════════════════════════════════╗
echo ║         VideoAuto - 启动所有服务                          ║
echo ║  PaddleSpeech:5000  Backend:8200  Frontend:3200           ║
echo ╚════════════════════════════════════════════════════════════╝
echo.

set "PYTHON310=C:\Users\DELL\AppData\Local\Programs\Python\Python310\python.exe"
set "NODE=D:\VideoAuto\videoauto\backend\portable\nodejs\node.exe"
set "PADDLESPEECH_DIR=D:\VideoAuto\paddlespeech"
set "BACKEND_DIR=D:\VideoAuto\videoauto\backend"
set "FRONTEND_DIR=D:\VideoAuto\videoauto\frontend"

REM ---- 检查 Python 3.10 ----
if not exist "%PYTHON310%" (
    echo [错误] 未找到 Python 3.10: %PYTHON310%
    pause & exit /b 1
)
echo [OK] Python 3.10: %PYTHON310%

REM ---- 检查 Node.js ----
if not exist "%NODE%" (
    echo [错误] 未找到 Node.js: %NODE%
    pause & exit /b 1
)
echo [OK] Node.js: %NODE%
echo.

REM ---- 启动 PaddleSpeech TTS 服务 (端口 5000) ----
echo [1/3] 启动 PaddleSpeech TTS 服务 (http://localhost:5000)...
start "PaddleSpeech TTS :5000" cmd /k "chcp 65001 >nul && cd /d %PADDLESPEECH_DIR% && set PYTHONIOENCODING=utf-8 && %PYTHON310% web_server.py"

echo     等待 PaddleSpeech 初始化模型（约30秒）...
timeout /t 5 /nobreak >nul

REM ---- 启动 Node.js Backend (端口 8200) ----
echo [2/3] 启动 Node.js Backend (http://localhost:8200)...
start "Backend Node.js :8200" cmd /k "chcp 65001 >nul && cd /d %BACKEND_DIR% && set PYTHONIOENCODING=utf-8 && %NODE% server.js"

timeout /t 3 /nobreak >nul

REM ---- 启动前端 (端口 3200) ----
echo [3/3] 启动前端 (http://localhost:3200)...
start "Frontend Vite :3200" cmd /k "chcp 65001 >nul && cd /d %FRONTEND_DIR% && npm run dev"

echo.
echo ════════════════════════════════════════════════════════════
echo   所有服务已启动，请查看各窗口日志
echo.
echo   PaddleSpeech TTS : http://localhost:5000
echo   Node.js Backend  : http://localhost:8200
echo   前端界面         : http://localhost:3200
echo.
echo   注意：PaddleSpeech 首次加载模型需要约30秒
echo ════════════════════════════════════════════════════════════
echo.
pause
