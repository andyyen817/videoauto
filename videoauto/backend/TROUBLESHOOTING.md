# 故障排查指南

本指南帮助你解决安装和运行过程中可能遇到的常见问题。

## 目录

- [安装问题](#安装问题)
- [运行时问题](#运行时问题)
- [网络问题](#网络问题)
- [依赖问题](#依赖问题)
- [性能问题](#性能问题)
- [平台特定问题](#平台特定问题)

## 安装问题

### 问题 1: 自动安装脚本失败

**症状**:
- 安装脚本中途退出
- 显示下载失败错误
- 某些依赖安装失败

**诊断步骤**:

1. **查看安装日志**
   ```bash
   # Windows
   type backend\install.log

   # Linux/Mac
   cat backend/install.log
   ```

2. **检查网络连接**
   ```bash
   # 测试网络
   ping nodejs.org
   ping pypi.org
   ```

3. **检查磁盘空间**
   ```bash
   # Windows
   dir

   # Linux/Mac
   df -h
   ```

**解决方案**:

**方案 1: 重新运行安装脚本**
```bash
# 脚本支持断点续传
cd backend
install-everything.bat  # Windows
./install-everything.sh  # Linux/Mac
```

**方案 2: 使用国内镜像**
```bash
# npm 镜像
npm config set registry https://registry.npmmirror.com

# pip 镜像
pip config set global.index-url https://pypi.tuna.tsinghua.edu.cn/simple
```

**方案 3: 手动安装**
- 参考 [详细安装指南](INSTALLATION_GUIDE.md) 进行手动安装

### 问题 2: Node.js 安装失败

**症状**:
- 无法下载 Node.js
- 解压失败
- node 命令不可用

**解决方案**:

**Windows**:
```cmd
# 手动下载 Node.js
# 访问: https://nodejs.org/dist/v20.11.0/node-v20.11.0-win-x64.zip
# 或镜像: https://npmmirror.com/mirrors/node/v20.11.0/node-v20.11.0-win-x64.zip

# 解压到 backend\portable\nodejs
# 添加到 PATH
set PATH=%CD%\backend\portable\nodejs;%PATH%
```

**Linux/Mac**:
```bash
# 使用 nvm 安装
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.0/install.sh | bash
source ~/.bashrc
nvm install 20.11.0
nvm use 20.11.0
```

### 问题 3: Python 安装失败

**症状**:
- 无法下载 Python
- pip 不可用
- 虚拟环境创建失败

**解决方案**:

**Windows**:
```cmd
# 手动下载 Python
# 访问: https://www.python.org/ftp/python/3.11.7/python-3.11.7-amd64.exe

# 安装时勾选 "Add Python to PATH"

# 验证安装
python --version
pip --version
```

**Linux**:
```bash
# Ubuntu/Debian
sudo apt update
sudo apt install -y python3.11 python3.11-venv python3-pip

# CentOS/RHEL
sudo yum install -y python3.11 python3.11-pip
```

**Mac**:
```bash
# 使用 Homebrew
brew install python@3.11
```

### 问题 4: npm install 失败

**症状**:
- 依赖下载失败
- 权限错误
- 版本冲突

**解决方案**:

**方案 1: 清理缓存**
```bash
npm cache clean --force
rm -rf node_modules package-lock.json
npm install
```

**方案 2: 使用镜像**
```bash
npm config set registry https://registry.npmmirror.com
npm install
```

**方案 3: 增加超时时间**
```bash
npm config set timeout 600000
npm install
```

**方案 4: 逐个安装**
```bash
npm install axios
npm install playwright
npm install js-yaml
# ... 其他依赖
```

### 问题 5: pip install 失败

**症状**:
- Python 包下载失败
- 编译错误
- 依赖冲突

**解决方案**:

**方案 1: 升级 pip**
```bash
python -m pip install --upgrade pip
```

**方案 2: 使用镜像**
```bash
pip install -r requirements-all.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
```

**方案 3: 安装编译工具**

**Windows**:
```cmd
# 安装 Visual Studio Build Tools
# 下载: https://visualstudio.microsoft.com/visual-cpp-build-tools/
```

**Linux**:
```bash
# Ubuntu/Debian
sudo apt install -y build-essential python3-dev

# CentOS/RHEL
sudo yum install -y gcc gcc-c++ python3-devel
```

**方案 4: 跳过可选依赖**
```bash
# 只安装核心依赖
pip install fastapi uvicorn requests aiohttp pydantic
```

### 问题 6: Playwright 浏览器安装失败

**症状**:
- 浏览器下载超时
- 安装失败
- 权限错误

**解决方案**:

**方案 1: 使用镜像**
```bash
# Windows
set PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright/
npx playwright install chromium

# Linux/Mac
export PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright/
npx playwright install chromium
```

**方案 2: 手动下载**
```bash
# 下载浏览器到指定目录
npx playwright install chromium --with-deps
```

**方案 3: 使用系统浏览器**
```bash
# 安装系统依赖
# Ubuntu/Debian
sudo apt install -y chromium-browser

# Mac
brew install chromium
```

## 运行时问题

### 问题 7: Backend 启动失败

**症状**:
- 服务器无法启动
- 端口被占用
- 配置文件错误

**诊断步骤**:

1. **检查端口占用**
   ```bash
   # Windows
   netstat -ano | findstr :8765

   # Linux/Mac
   lsof -i :8765
   ```

2. **检查配置文件**
   ```bash
   # 验证 YAML 语法
   cat backend/env.yaml
   ```

3. **查看错误日志**
   ```bash
   # 查看终端输出
   node backend/server.js
   ```

**解决方案**:

**方案 1: 结束占用端口的进程**
```bash
# Windows
taskkill /PID <进程ID> /F

# Linux/Mac
kill -9 <进程ID>
```

**方案 2: 修复配置文件**
```bash
# 重新创建配置文件
cd backend
cp env.yaml.example env.yaml
nano env.yaml
```

**方案 3: 检查依赖**
```bash
# 重新安装依赖
cd backend
npm install
```

### 问题 8: Frontend 启动失败

**症状**:
- Vite 服务器无法启动
- 编译错误
- 端口被占用

**解决方案**:

**方案 1: 清理并重新安装**
```bash
cd frontend
rm -rf node_modules .vite
npm install
npm run dev
```

**方案 2: 修改端口**
```bash
# 编辑 vite.config.ts
# 修改 server.port 为其他端口
npm run dev -- --port 5174
```

**方案 3: 检查 TypeScript 错误**
```bash
# 运行类型检查
npm run build
```

### 问题 9: API 请求失败

**症状**:
- 前端无法连接后端
- 404 错误
- CORS 错误

**诊断步骤**:

1. **检查 Backend 是否运行**
   ```bash
   curl http://localhost:8765/api/projects/list
   ```

2. **检查网络请求**
   - 打开浏览器开发者工具 (F12)
   - 查看 Network 标签
   - 检查请求 URL 和响应

**解决方案**:

**方案 1: 确保 Backend 运行**
```bash
cd backend
node server.js
```

**方案 2: 检查 API 端点**
```bash
# 测试 API
curl http://localhost:8765/api/projects/list
```

**方案 3: 检查防火墙**
```bash
# Windows
# 允许端口 8765 通过防火墙

# Linux
sudo ufw allow 8765
```

### 问题 10: XHS 登录失败

**症状**:
- 无法获取二维码
- 扫码后登录失败
- Cookie 失效

**解决方案**:

**方案 1: 检查 Playwright**
```bash
# 确保 Playwright 浏览器已安装
npx playwright install chromium
```

**方案 2: 清理浏览器数据**
```bash
# 删除浏览器缓存
rm -rf backend/xhs-toolkit-main/.auth
```

**方案 3: 手动获取 Cookie**
```bash
# 1. 在浏览器中登录小红书
# 2. 打开开发者工具 (F12)
# 3. 复制 Cookie
# 4. 粘贴到 env.yaml
```

## 网络问题

### 问题 11: 下载速度慢

**症状**:
- 依赖下载非常慢
- 经常超时

**解决方案**:

**方案 1: 使用国内镜像**
```bash
# npm 镜像
npm config set registry https://registry.npmmirror.com
npm config set disturl https://npmmirror.com/dist

# pip 镜像
pip config set global.index-url https://pypi.tuna.tsinghua.edu.cn/simple

# Playwright 镜像
export PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright/
```

**方案 2: 使用代理**
```bash
# npm 代理
npm config set proxy http://proxy.example.com:8080
npm config set https-proxy http://proxy.example.com:8080

# pip 代理
pip install --proxy http://proxy.example.com:8080 <package>
```

**方案 3: 增加超时时间**
```bash
npm config set timeout 600000
```

### 问题 12: 无法访问外网

**症状**:
- 无法下载依赖
- API 调用失败

**解决方案**:

**方案 1: 检查网络连接**
```bash
ping google.com
ping nodejs.org
```

**方案 2: 配置 DNS**
```bash
# 使用公共 DNS
# Windows: 网络设置 -> DNS 服务器 -> 8.8.8.8
# Linux: /etc/resolv.conf -> nameserver 8.8.8.8
```

**方案 3: 使用 VPN 或代理**
```bash
# 配置系统代理
# 或使用 VPN 软件
```

## 依赖问题

### 问题 13: 版本冲突

**症状**:
- 依赖版本不兼容
- 运行时错误

**解决方案**:

**方案 1: 锁定版本**
```bash
# 使用 package-lock.json
npm ci

# 使用 requirements.txt 指定版本
pip install -r requirements-all.txt
```

**方案 2: 清理并重新安装**
```bash
# Node.js
rm -rf node_modules package-lock.json
npm install

# Python
pip uninstall -y -r requirements-all.txt
pip install -r requirements-all.txt
```

### 问题 14: 缺少系统依赖

**症状**:
- 编译失败
- 运行时缺少库

**解决方案**:

**Ubuntu/Debian**:
```bash
sudo apt install -y \
    build-essential \
    python3-dev \
    libssl-dev \
    libffi-dev \
    libjpeg-dev \
    libpng-dev \
    ffmpeg
```

**CentOS/RHEL**:
```bash
sudo yum install -y \
    gcc gcc-c++ make \
    python3-devel \
    openssl-devel \
    libffi-devel \
    libjpeg-devel \
    libpng-devel \
    ffmpeg
```

**Mac**:
```bash
brew install \
    python@3.11 \
    openssl \
    libffi \
    jpeg \
    libpng \
    ffmpeg
```

## 性能问题

### 问题 15: 运行缓慢

**症状**:
- 应用响应慢
- CPU 占用高
- 内存占用高

**诊断步骤**:

1. **检查系统资源**
   ```bash
   # Windows
   taskmgr

   # Linux/Mac
   top
   htop
   ```

2. **检查日志**
   ```bash
   # 查看是否有错误或警告
   cat backend/install.log
   ```

**解决方案**:

**方案 1: 增加内存**
```bash
# 关闭其他应用
# 增加系统内存
```

**方案 2: 优化配置**
```yaml
# 编辑 env.yaml
advanced:
  max_concurrent_tasks: 1  # 减少并发任务
  cache:
    enabled: true  # 启用缓存
```

**方案 3: 使用 GPU 加速**
```bash
# 安装 GPU 版本的 PyTorch
pip install torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cu118
```

### 问题 16: 磁盘空间不足

**症状**:
- 安装失败
- 无法创建文件

**解决方案**:

**方案 1: 清理缓存**
```bash
# npm 缓存
npm cache clean --force

# pip 缓存
pip cache purge

# 临时文件
rm -rf backend/temp
rm -rf backend/output
```

**方案 2: 移动数据目录**
```yaml
# 编辑 env.yaml
video:
  output_dir: "/path/to/large/disk/output"
  temp_dir: "/path/to/large/disk/temp"
```

## 平台特定问题

### Windows 特定问题

**问题 17: 路径过长**

**症状**:
- 无法创建文件
- 路径超过 260 字符

**解决方案**:
```cmd
# 启用长路径支持
reg add HKLM\SYSTEM\CurrentControlSet\Control\FileSystem /v LongPathsEnabled /t REG_DWORD /d 1 /f
```

**问题 18: 权限错误**

**症状**:
- 无法写入文件
- 无法执行脚本

**解决方案**:
```cmd
# 以管理员身份运行
# 右键 -> 以管理员身份运行
```

### Linux 特定问题

**问题 19: 权限错误**

**症状**:
- 无法执行脚本
- 无法写入文件

**解决方案**:
```bash
# 添加执行权限
chmod +x install-everything.sh
chmod +x start-backend.sh

# 修改文件所有者
sudo chown -R $USER:$USER .
```

**问题 20: 缺少系统库**

**症状**:
- 运行时错误
- 找不到共享库

**解决方案**:
```bash
# 安装系统依赖
sudo apt install -y libglib2.0-0 libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libdbus-1-3 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libpango-1.0-0 libcairo2 libasound2
```

### Mac 特定问题

**问题 21: Xcode 命令行工具缺失**

**症状**:
- 编译失败
- 找不到 gcc

**解决方案**:
```bash
# 安装 Xcode 命令行工具
xcode-select --install
```

**问题 22: M1/M2 芯片兼容性**

**症状**:
- 某些依赖无法安装
- 运行时错误

**解决方案**:
```bash
# 使用 Rosetta 2
arch -x86_64 npm install
arch -x86_64 pip install -r requirements-all.txt

# 或安装 ARM 版本
# 确保使用 ARM 版本的 Node.js 和 Python
```

## 获取更多帮助

如果以上方案都无法解决你的问题:

1. **查看详细日志**
   ```bash
   cat backend/install.log
   ```

2. **搜索错误信息**
   - 复制错误信息到 Google 搜索
   - 查看 Stack Overflow

3. **提交 Issue**
   - 访问项目 GitHub 仓库
   - 提交详细的错误报告
   - 包含日志和系统信息

4. **联系支持**
   - 查看项目文档
   - 加入社区讨论

## 诊断信息收集

提交问题时，请提供以下信息:

```bash
# 系统信息
uname -a  # Linux/Mac
systeminfo  # Windows

# 软件版本
node --version
npm --version
python --version
pip --version

# 安装日志
cat backend/install.log

# 错误信息
# 复制完整的错误堆栈
```

---

**希望这个指南能帮助你解决问题！** 🔧
