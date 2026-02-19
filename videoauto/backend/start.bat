@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion

echo ╔════════════════════════════════════════════════════════════╗
echo ║     Video Materials AutoGEN Workstation - 启动器          ║
echo ╚════════════════════════════════════════════════════════════╝
echo.

REM 设置工作目录
set "SCRIPT_DIR=%~dp0"
cd /d "%SCRIPT_DIR%"

REM ============================================================
REM 环境检查
REM ============================================================

echo [1/4] 检查运行环境...

REM 检查 Node.js
if not exist "portable\nodejs\node.exe" (
    echo ❌ 错误: Node.js 未找到
    echo 请确保这是完整的便携包，包含 portable 文件夹
    echo.
    echo 解决方案:
    echo 1. 运行 install-everything.bat 完成安装
    echo 2. 或确保 portable\nodejs\node.exe 存在
    pause
    exit /b 1
)
echo ✓ Node.js 已就绪

REM 检查 Python
if not exist "portable\python\python.exe" (
    echo ❌ 错误: Python 未找到
    echo.
    echo 解决方案:
    echo 1. 运行 install-everything.bat 完成安装
    echo 2. 或确保 portable\python\python.exe 存在
    pause
    exit /b 1
)
echo ✓ Python 已就绪

REM 检查 node_modules
if not exist "node_modules" (
    echo ⚠️  警告: node_modules 未找到
    echo 正在安装 Backend 依赖...
    echo.
    portable\nodejs\npm install
    if !errorlevel! neq 0 (
        echo ❌ 依赖安装失败
        pause
        exit /b 1
    )
)
echo ✓ Backend 依赖已就绪

REM ============================================================
REM 配置检查
REM ============================================================

echo.
echo [2/4] 检查配置文件...

if not exist "env.yaml" (
    echo ⚠️  警告: env.yaml 不存在
    if exist "env.yaml.example" (
        copy env.yaml.example env.yaml >nul
        echo ✓ 已创建 env.yaml，请编辑填写 API keys
        echo.
        echo 按任意键打开配置文件...
        pause >nul
        notepad env.yaml
        echo.
        echo 配置完成后，请重新运行此脚本
        pause
        exit /b 0
    ) else (
        echo ❌ 错误: env.yaml.example 也不存在
        pause
        exit /b 1
    )
)
echo ✓ 配置文件已就绪

REM ============================================================
REM 设置环境变量
REM ============================================================

echo.
echo [3/4] 配置运行环境...

set "PATH=%SCRIPT_DIR%portable\nodejs;%SCRIPT_DIR%portable\python;%SCRIPT_DIR%portable\python\Scripts;%PATH%"
set "PLAYWRIGHT_BROWSERS_PATH=%SCRIPT_DIR%..\playwright-browsers"
set "PYTHONIOENCODING=utf-8"

echo ✓ 环境变量已设置

REM ============================================================
REM 启动服务器
REM ============================================================

echo.
echo [4/4] 启动 Backend 服务器...
echo.
echo ════════════════════════════════════════════════════════════
echo   Backend 服务器已启动
echo   访问地址: http://localhost:8765
echo   按 Ctrl+C 停止服务器
echo ════════════════════════════════════════════════════════════
echo.

"%SCRIPT_DIR%portable\nodejs\node.exe" "%SCRIPT_DIR%server.js"

if errorlevel 1 (
    echo.
    echo ❌ 服务器启动失败
    echo.
    echo 常见问题:
    echo 1. 端口 8765 被占用 - 关闭占用端口的程序
    echo 2. 配置文件错误 - 检查 env.yaml 格式
    echo 3. 依赖缺失 - 运行 install-everything.bat
    echo.
    pause
    exit /b 1
)
