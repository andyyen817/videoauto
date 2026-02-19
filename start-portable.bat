@echo off
chcp 65001 >nul
setlocal

echo ========================================
echo 视频生成工作站 - 一键启动
echo ========================================
echo.

set "ROOT_DIR=%~dp0"
set "BACKEND_DIR=%ROOT_DIR%backend"
set "FRONTEND_DIR=%ROOT_DIR%frontend"
set "PATH=%BACKEND_DIR%\portable\nodejs;%BACKEND_DIR%\portable\python;%BACKEND_DIR%\portable\python\Scripts;%PATH%"
set "PLAYWRIGHT_BROWSERS_PATH=%ROOT_DIR%playwright-browsers"

REM 检查环境
if not exist "%BACKEND_DIR%\portable\nodejs\node.exe" (
    echo 错误: Node.js 未找到
    echo portable 文件夹不完整，请重新解压
    pause
    exit /b 1
)

if not exist "%BACKEND_DIR%\portable\python\python.exe" (
    echo 错误: Python 未找到
    echo portable 文件夹不完整，请重新解压
    pause
    exit /b 1
)

echo ✓ Node.js: %BACKEND_DIR%\portable\nodejs\node.exe
echo ✓ Python: %BACKEND_DIR%\portable\python\python.exe
echo.

REM 启动 Backend
echo [1/2] 启动 Backend 服务器...
start "Backend Server" cmd /k "cd /d "%BACKEND_DIR%" && "%BACKEND_DIR%\portable\nodejs\node.exe" server.js"

REM 等待 Backend 启动
timeout /t 3 /nobreak >nul

REM 启动 Frontend
if exist "%FRONTEND_DIR%\package.json" (
    echo [2/2] 启动 Frontend 开发服务器...
    start "Frontend Dev Server" cmd /k "cd /d "%FRONTEND_DIR%" && "%BACKEND_DIR%\portable\nodejs\npm.cmd" run dev"
) else (
    echo ⚠ Frontend 目录不存在，跳过
)

echo.
echo ========================================
echo 服务已启动
echo ========================================
echo.
echo 访问地址:
echo   Backend:  http://localhost:8765
echo   Frontend: http://localhost:5173
echo.
echo 按任意键关闭此窗口...
pause >nul
