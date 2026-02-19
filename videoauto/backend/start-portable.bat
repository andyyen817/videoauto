@echo off
chcp 65001 >nul
setlocal

echo ========================================
echo 启动 Backend 服务器 
echo ========================================
echo.

set "SCRIPT_DIR=%~dp0"
set "PATH=%SCRIPT_DIR%portable\nodejs;%SCRIPT_DIR%portable\python;%SCRIPT_DIR%portable\python\Scripts;%PATH%"
set "PLAYWRIGHT_BROWSERS_PATH=%SCRIPT_DIR%..\playwright-browsers"

REM 检查环境
if not exist "%SCRIPT_DIR%portable\nodejs\node.exe" (
    echo 错误: Node.js 未找到
    echo portable 文件夹不完整，请重新解压
    pause
    exit /b 1
)

if not exist "%SCRIPT_DIR%portable\python\python.exe" (
    echo 错误: Python 未找到
    echo portable 文件夹不完整，请重新解压
    pause
    exit /b 1
)

echo ✓ Node.js: %SCRIPT_DIR%portable\nodejs\node.exe
echo ✓ Python: %SCRIPT_DIR%portable\python\python.exe
echo.
echo 服务器地址: http://localhost:8765
echo 按 Ctrl+C 停止服务器
echo.

cd /d "%SCRIPT_DIR%"
"%SCRIPT_DIR%portable\nodejs\node.exe" server.js

pause
