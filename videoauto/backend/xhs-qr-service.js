/**
 * 小红书二维码和登录服务
 * 使用Playwright爬取小红书登录二维码
 */

const fs = require('fs');
const path = require('path');

// 🔧 必须在 require playwright 之前设置浏览器路径
// 修复：使用 VideoAuto 内部的 portable/playwright，完全独立配置
const videoAutoRoot = path.resolve(__dirname, '..');
const browserPath = path.join(videoAutoRoot, 'backend', 'portable', 'playwright');
process.env.PLAYWRIGHT_BROWSERS_PATH = browserPath;
console.log(`[xhs-qr-service] 设置浏览器路径: ${browserPath}`);

const { chromium } = require('playwright');

class XHSQRService {
    constructor() {
        this.browser = null;
        this.contexts = {
            explore: null,
            creator: null
        };
        this.pages = {
            explore: null,
            creator: null
        };
        this.qrCodeCache = {
            explore: { url: null, timestamp: 0 },
            creator: { url: null, timestamp: 0 }
        };
        // 🔑 分别保存两个平台的cookies
        this.cookiePaths = {
            explore: path.join(__dirname, 'GetCreator', 'RedBook', 'cookies.json'),  // 小红书主站（爬取用）
            creator: path.join(__dirname, 'xhs-toolkit-main', 'xhs_cookies.json')  // 创作者中心（自动发布用）
        };
        // 🔑 添加锁机制，防止并发调用getQRCode
        this.qrCodeLocks = {
            explore: false,
            creator: false
        };
    }

    /**
     * 初始化浏览器（修复个人资料错误）
     */
    async initBrowser() {
        if (this.browser) {
            try {
                // 检查浏览器是否还在运行
                await this.browser.version();
                return;
            } catch (e) {
                // 浏览器已关闭，重新创建
                console.log('浏览器已关闭，重新启动...');
                this.browser = null;
            }
        }

        try {
            console.log('正在启动Playwright浏览器...');

            // 🔧 修复：明确指定浏览器可执行文件路径，兼容不同版本
            const videoAutoRoot = path.resolve(__dirname, '..');
            const browserPath = path.join(videoAutoRoot, 'backend', 'portable', 'playwright');

            // 查找可用的 chromium 版本
            let executablePath = null;
            const possiblePaths = [
                path.join(browserPath, 'chromium-1208', 'chrome-win', 'chrome.exe'),
                path.join(browserPath, 'chromium-1208', 'chrome-win64', 'chrome.exe'),
                path.join(browserPath, 'chromium-1200', 'chrome-win64', 'chrome.exe'),
                path.join(browserPath, 'chromium_headless_shell-1208', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
                path.join(browserPath, 'chromium_headless_shell-1200', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe')
            ];

            for (const testPath of possiblePaths) {
                if (fs.existsSync(testPath)) {
                    executablePath = testPath;
                    console.log(`[xhs-qr-service] 找到浏览器: ${executablePath}`);
                    break;
                }
            }

            if (!executablePath) {
                throw new Error(`未找到可用的 Chromium 浏览器。请运行: npx playwright install chromium`);
            }

            // 使用Promise.race添加20秒超时
            const launchPromise = chromium.launch({
                executablePath: executablePath, // 明确指定可执行文件路径
                headless: true,
                timeout: 20000, // Playwright内置超时
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',
                    '--disable-blink-features=AutomationControlled',
                    '--disable-extensions',
                    '--disable-gpu',
                    '--disable-software-rasterizer',
                    '--disable-background-networking',
                    '--disable-default-apps',
                    '--disable-sync',
                    '--disable-translate',
                    '--metrics-recording-only',
                    '--mute-audio',
                    '--no-first-run',
                    '--safebrowsing-disable-auto-update',
                    '--disable-client-side-phishing-detection',
                    '--disable-component-update',
                    '--disable-hang-monitor',
                    '--no-proxy-server',  // 🔧 禁用代理服务器
                    '--proxy-server=direct://',  // 🔧 直连，不使用代理
                    '--proxy-bypass-list=*'  // 🔧 所有地址都绕过代理
                ]
            });

            const timeoutPromise = new Promise((_, reject) => {
                setTimeout(() => reject(new Error('浏览器启动超时(20秒)')), 20000);
            });

            this.browser = await Promise.race([launchPromise, timeoutPromise]);
            console.log('✅ Playwright浏览器已启动');
        } catch (error) {
            console.error('❌ 启动浏览器失败:', error);
            console.error('提示: 请确保已安装Playwright浏览器，运行: npx playwright install chromium');
            throw error;
        }
    }

    /**
     * 获取二维码（修复个人资料错误）
     */
    async getQRCode(type = 'explore') {
        try {
            console.log(`\n========== [${type}] 开始获取二维码 ==========`);

            // 🔑 检查是否有其他请求正在获取二维码
            if (this.qrCodeLocks[type]) {
                console.log(`[${type}] 另一个请求正在获取二维码，等待...`);
                // 等待最多5秒
                for (let i = 0; i < 10; i++) {
                    await new Promise(resolve => setTimeout(resolve, 500));
                    if (!this.qrCodeLocks[type]) {
                        break;
                    }
                }
                // 如果还在锁定，返回缓存或错误
                if (this.qrCodeLocks[type]) {
                    const cache = this.qrCodeCache[type];
                    if (cache.url) {
                        console.log(`[${type}] 使用缓存的二维码（锁定中）`);
                        return { success: true, qrCodeUrl: cache.url, fromCache: true };
                    }
                    throw new Error('获取二维码被锁定，请稍后重试');
                }
            }

            // 🔑 设置锁
            this.qrCodeLocks[type] = true;

            // 检查缓存（30秒内有效）
            const cache = this.qrCodeCache[type];
            if (cache.url && Date.now() - cache.timestamp < 30000) {
                console.log(`[${type}] 使用缓存的二维码`);
                this.qrCodeLocks[type] = false;  // 释放锁
                return { success: true, qrCodeUrl: cache.url, fromCache: true };
            }

            console.log(`[${type}] 步骤1: 初始化浏览器...`);
            await this.initBrowser();
            console.log(`[${type}] ✓ 浏览器已就绪`);

            // 🔧 修复：先关闭旧的上下文和页面，避免冲突
            // 注意：只关闭存储在 this.pages[type] 和 this.contexts[type] 中的页面
            // 不会影响 checkLoginStatus 创建的临时上下文
            if (this.pages[type]) {
                try {
                    await this.pages[type].close();
                    console.log(`[${type}] ✓ 已关闭旧页面`);
                } catch (e) {
                    console.log(`[${type}] 关闭旧页面失败: ${e.message}`);
                }
                this.pages[type] = null;
            }

            if (this.contexts[type]) {
                try {
                    await this.contexts[type].close();
                    console.log(`[${type}] ✓ 已关闭旧上下文`);
                } catch (e) {
                    console.log(`[${type}] 关闭旧上下文失败: ${e.message}`);
                }
                this.contexts[type] = null;
            }

            // 等待一下，确保资源释放
            await new Promise(resolve => setTimeout(resolve, 500));

            // 创建新的上下文和页面
            console.log(`[${type}] 步骤2: 创建新上下文...`);
            this.contexts[type] = await this.browser.newContext({
                userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                viewport: { width: 1366, height: 768 },
                ignoreHTTPSErrors: true,
                bypassCSP: true
            });
            console.log(`[${type}] ✓ 上下文创建成功`);

            console.log(`[${type}] 步骤3: 创建新页面...`);
            this.pages[type] = await this.contexts[type].newPage();
            const page = this.pages[type];
            console.log(`[${type}] ✓ 页面创建成功`);

            const url = type === 'creator'
                ? 'https://creator.xiaohongshu.com/login'
                : 'https://www.xiaohongshu.com/explore';

            console.log(`[${type}] 步骤4: 访问 ${url}...`);
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
            console.log(`[${type}] ✓ 页面加载完成`);

            console.log(`[${type}] 步骤5: 等待页面渲染...`);
            await page.waitForTimeout(3000);
            console.log(`[${type}] ✓ 页面渲染完成`);

            let qrCodeUrl = null;

            if (type === 'creator') {
                console.log(`[${type}] 步骤6: 查找创作者中心二维码...`);
                // 创作者中心：点击二维码登录图标
                try {
                    console.log(`[${type}] 查找"二维码登录"图标...`);
                    // 查找二维码登录图标（根据class）
                    const qrIconSelectors = [
                        'img.css-wemwzq',  // 根据提供的class
                        'img[class*="wemwzq"]',
                        '[class*="qr-icon"]',
                        'img[alt*="二维码登录"]'
                    ];

                    let qrIconClicked = false;
                    for (const selector of qrIconSelectors) {
                        try {
                            console.log(`[${type}] 尝试图标选择器: ${selector}`);
                            const qrIcon = await page.locator(selector).first();
                            if (await qrIcon.isVisible({ timeout: 3000 })) {
                                console.log(`[${type}] 找到二维码图标: ${selector}，点击...`);
                                await qrIcon.click();
                                await page.waitForTimeout(2000);
                                qrIconClicked = true;
                                console.log(`[${type}] ✓ 已点击二维码登录图标`);
                                break;
                            }
                        } catch (e) {
                            console.log(`[${type}] 图标选择器 ${selector} 失败: ${e.message}`);
                            continue;
                        }
                    }

                    if (!qrIconClicked) {
                        console.log(`[${type}] 未找到二维码图标，尝试文本按钮...`);
                        const qrLoginBtn = await page.locator('text=二维码登录').first();
                        if (await qrLoginBtn.isVisible({ timeout: 3000 })) {
                            console.log(`[${type}] 找到"二维码登录"文本按钮，点击...`);
                            await qrLoginBtn.click();
                            await page.waitForTimeout(2000);
                            console.log(`[${type}] ✓ 已点击二维码登录按钮`);
                        }
                    }
                } catch (e) {
                    console.log(`[${type}] 点击二维码登录失败: ${e.message}`);
                }

                // 查找二维码图片（根据提供的class）
                console.log(`[${type}] 查找二维码图片...`);
                const qrSelectors = [
                    'img.css-1lhmg90',  // 根据提供的class
                    'img[class*="1lhmg90"]',
                    'img[alt*="二维码"]',
                    'img[alt*="QR"]',
                    'canvas',
                    '.qrcode img',
                    '[class*="qrcode"] img',
                    '[class*="QRCode"] img'
                ];

                console.log(`[${type}] 尝试 ${qrSelectors.length} 个二维码选择器...`);
                for (const selector of qrSelectors) {
                    try {
                        console.log(`[${type}] 尝试二维码选择器: ${selector}`);
                        const element = await page.locator(selector).first();
                        if (await element.isVisible({ timeout: 3000 })) {
                            qrCodeUrl = await element.getAttribute('src');
                            if (qrCodeUrl && qrCodeUrl.length > 100) {  // 确保是有效的URL
                                console.log(`[${type}] ✅ 找到二维码: ${selector}`);
                                console.log(`[${type}] 二维码URL长度: ${qrCodeUrl.length}`);
                                break;
                            }
                        }
                    } catch (e) {
                        console.log(`[${type}] 二维码选择器 ${selector} 失败: ${e.message}`);
                        continue;
                    }
                }

                // 如果是canvas，截图
                if (!qrCodeUrl) {
                    console.log(`[${type}] 尝试从canvas截取二维码...`);
                    try {
                        const canvas = await page.locator('canvas').first();
                        if (await canvas.isVisible({ timeout: 2000 })) {
                            const screenshot = await canvas.screenshot();
                            qrCodeUrl = `data:image/png;base64,${screenshot.toString('base64')}`;
                            console.log(`[${type}] ✅ 从canvas截取二维码成功`);
                        }
                    } catch (e) {
                        console.log(`[${type}] canvas截取失败: ${e.message}`);
                    }
                }

            } else {
                console.log(`[${type}] 步骤6: 查找小红书二维码...`);
                // 小红书主站：直接查找二维码
                const qrSelectors = [
                    'img[alt*="二维码"]',
                    'img[alt*="QR"]',
                    'canvas',
                    '.qrcode img',
                    '[class*="qrcode"] img'
                ];

                console.log(`[${type}] 尝试 ${qrSelectors.length} 个选择器...`);
                for (const selector of qrSelectors) {
                    try {
                        const element = await page.locator(selector).first();
                        if (await element.isVisible({ timeout: 2000 })) {
                            qrCodeUrl = await element.getAttribute('src');
                            if (qrCodeUrl) {
                                console.log(`[${type}] ✅ 找到二维码: ${selector}`);
                                break;
                            }
                        }
                    } catch (e) {
                        continue;
                    }
                }

                // 如果是canvas，截图
                if (!qrCodeUrl) {
                    console.log(`[${type}] 尝试从canvas截取二维码...`);
                    try {
                        const canvas = await page.locator('canvas').first();
                        if (await canvas.isVisible({ timeout: 2000 })) {
                            const screenshot = await canvas.screenshot();
                            qrCodeUrl = `data:image/png;base64,${screenshot.toString('base64')}`;
                            console.log(`[${type}] ✅ 从canvas截取二维码成功`);
                        }
                    } catch (e) {
                        console.log(`[${type}] canvas截取失败: ${e.message}`);
                    }
                }
            }

            if (!qrCodeUrl) {
                // 如果都找不到，截取整个页面的一部分
                console.log(`[${type}] ⚠️ 未找到二维码元素，尝试截取页面区域`);
                try {
                    const screenshot = await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 400 } });
                    qrCodeUrl = `data:image/png;base64,${screenshot.toString('base64')}`;
                    console.log(`[${type}] ✓ 页面截图成功（fallback）`);
                } catch (e) {
                    console.error(`[${type}] ❌ 页面截图也失败: ${e.message}`);
                    throw new Error('无法获取二维码：所有方法都失败了');
                }
            }

            // 缓存二维码
            this.qrCodeCache[type] = {
                url: qrCodeUrl,
                timestamp: Date.now()
            };

            // 🔑 释放锁
            this.qrCodeLocks[type] = false;

            console.log(`========== [${type}] 二维码获取成功 ==========\n`);
            return { success: true, qrCodeUrl };

        } catch (error) {
            // 🔑 释放锁
            this.qrCodeLocks[type] = false;

            console.error(`========== [${type}] 二维码获取失败 ==========`);
            console.error(`[${type}] 错误类型: ${error.name}`);
            console.error(`[${type}] 错误信息: ${error.message}`);
            console.error(`[${type}] 错误堆栈:`, error.stack);
            console.log(`========================================\n`);
            return { success: false, message: error.message };
        }
    }

    /**
     * 检查登录状态（参考 GetCreator 和 AutoSubmit 的方法）
     */
    async checkLoginStatus(type = 'explore') {
        try {
            console.log(`\n========== [${type}] 开始检查登录状态 ==========`);

            const cookiePath = this.cookiePaths[type];
            console.log(`[${type}] Cookie路径: ${cookiePath}`);

            // 🔑 关键修复：如果有正在使用的页面（用户正在扫码），直接检查那个页面
            if (this.pages[type] && this.contexts[type]) {
                try {
                    console.log(`[${type}] 检查现有页面的登录状态...`);
                    const page = this.pages[type];
                    const currentUrl = page.url();
                    console.log(`[${type}] 当前URL: ${currentUrl}`);

                    // 检查URL是否包含 login 或 signin
                    const isLoginPage = currentUrl.includes('login') || currentUrl.includes('signin');
                    const isLoggedIn = !isLoginPage;

                    console.log(`[${type}] URL检测: ${isLoggedIn ? '✓ 已登录' : '✗ 未登录'} (isLoginPage: ${isLoginPage})`);

                    // 如果检测到已登录，保存cookies
                    if (isLoggedIn) {
                        console.log(`[${type}] 检测到已登录，保存最新cookies...`);
                        const latestCookies = await this.contexts[type].cookies();

                        // 获取localStorage数据
                        let localStorageData = [];
                        try {
                            localStorageData = await page.evaluate(() => {
                                let data = [];
                                try {
                                    for (let i = 0; i < localStorage.length; i++) {
                                        const key = localStorage.key(i);
                                        if (key) {
                                            data.push({ name: key, value: localStorage.getItem(key) });
                                        }
                                    }
                                } catch (e) {
                                    console.error('获取localStorage失败:', e);
                                }
                                return data;
                            });
                        } catch (e) {
                            console.log(`[${type}] 获取localStorage失败: ${e.message}`);
                        }

                        // 保存cookies
                        await this.saveCookies(type, latestCookies, localStorageData);
                    }

                    console.log(`========== [${type}] 检查完成: ${isLoggedIn ? '已登录' : '未登录'} ==========\n`);
                    return { success: true, isLoggedIn };
                } catch (error) {
                    console.log(`[${type}] 检查现有页面失败: ${error.message}，尝试从cookies文件检查...`);
                    // 继续执行下面的逻辑
                }
            }

            // 如果没有现有页面，或者检查失败，从cookies文件检查
            console.log(`[${type}] 从cookies文件检查登录状态...`);

            // 检查cookies文件
            if (!fs.existsSync(cookiePath)) {
                console.log(`[${type}] cookies文件不存在`);
                return { success: true, isLoggedIn: false };
            }

            const cookiesData = JSON.parse(fs.readFileSync(cookiePath, 'utf-8'));

            // 检查cookies是否存在且有效
            if (!cookiesData.cookies || cookiesData.cookies.length === 0) {
                console.log(`[${type}] cookies为空`);
                return { success: true, isLoggedIn: false };
            }

            // 🔑 参考 GetCreator 的 pong() 方法：检查 a1 cookie
            const a1Cookie = cookiesData.cookies.find(c => c.name === 'a1');
            const hasA1 = a1Cookie && a1Cookie.value && a1Cookie.value.length > 20;

            console.log(`[${type}] a1 cookie 检查: ${hasA1 ? '✓ 存在且有效' : '✗ 不存在或无效'}`);
            if (a1Cookie) {
                console.log(`[${type}] a1 长度: ${a1Cookie.value?.length || 0}`);
            }

            // 如果没有 a1 cookie，直接返回未登录
            if (!hasA1) {
                console.log(`[${type}] ✗ 缺少有效的 a1 cookie，判定为未登录`);
                console.log(`========== [${type}] 检查完成: 未登录 ==========\n`);
                return { success: true, isLoggedIn: false };
            }

            // 🔑 参考 AutoSubmit 的方法：访问页面检查URL
            console.log(`[${type}] a1 cookie有效，进行页面验证...`);
            await this.initBrowser();

            // 创建独立的临时上下文，不影响 getQRCode
            let testContext = null;
            let testPage = null;

            try {
                testContext = await this.browser.newContext({
                    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                    viewport: { width: 1366, height: 768 },
                    ignoreHTTPSErrors: true,
                    bypassCSP: true
                });

                await testContext.addCookies(cookiesData.cookies);
                testPage = await testContext.newPage();

                const url = type === 'creator'
                    ? 'https://creator.xiaohongshu.com/new/home'
                    : 'https://www.xiaohongshu.com/explore';

                console.log(`[${type}] 访问页面: ${url}`);
                await testPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
                await testPage.waitForTimeout(2000);

                const currentUrl = testPage.url();
                console.log(`[${type}] 当前URL: ${currentUrl}`);

                // 🔑 参考 AutoSubmit：检查URL是否包含 login 或 signin
                const isLoginPage = currentUrl.includes('login') || currentUrl.includes('signin');
                const isLoggedIn = !isLoginPage;

                console.log(`[${type}] URL检测: ${isLoggedIn ? '✓ 已登录' : '✗ 未登录'} (isLoginPage: ${isLoginPage})`);

                // 🔑 如果检测到已登录，保存最新的cookies
                if (isLoggedIn) {
                    console.log(`[${type}] 检测到已登录，保存最新cookies...`);
                    const latestCookies = await testContext.cookies();

                    // 获取localStorage数据（参考AutoSubmit）
                    let localStorageData = [];
                    try {
                        localStorageData = await testPage.evaluate(() => {
                            let data = [];
                            try {
                                for (let i = 0; i < localStorage.length; i++) {
                                    const key = localStorage.key(i);
                                    if (key) {
                                        data.push({ name: key, value: localStorage.getItem(key) });
                                    }
                                }
                            } catch (e) {
                                console.error('获取localStorage失败:', e);
                            }
                            return data;
                        });
                    } catch (e) {
                        console.log(`[${type}] 获取localStorage失败: ${e.message}`);
                    }

                    // 保存cookies
                    await this.saveCookies(type, latestCookies, localStorageData);
                }

                // 关闭临时上下文
                if (testContext) {
                    await testContext.close();
                    console.log(`[${type}] ✓ 已关闭临时验证上下文`);
                }
                console.log(`========== [${type}] 检查完成: ${isLoggedIn ? '已登录' : '未登录'} ==========\n`);

                return { success: true, isLoggedIn };
            } catch (error) {
                console.error(`[${type}] 验证登录状态失败:`, error);
                // 确保关闭临时上下文
                if (testContext) {
                    try {
                        await testContext.close();
                        console.log(`[${type}] ✓ 已关闭临时验证上下文（异常处理）`);
                    } catch (e) {
                        console.log(`[${type}] 关闭临时上下文失败: ${e.message}`);
                    }
                }
                console.log(`========== [${type}] 检查完成: 验证失败，判定为未登录 ==========\n`);
                // 验证失败，认为未登录
                return { success: true, isLoggedIn: false };
            }

        } catch (error) {
            console.error(`[${type}] 检查登录状态失败:`, error);
            console.log(`========== [${type}] 检查完成: 异常 ==========\n`);
            return { success: false, message: error.message };
        }
    }

    /**
     * 保存cookies（参考 GetCreator 和 AutoSubmit）
     */
    async saveCookies(type, cookies, cookiesData) {
        try {
            const cookiePath = this.cookiePaths[type];
            const dir = path.dirname(cookiePath);

            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }

            // 🔑 参考 AutoSubmit：保存 cookies 和 localStorage (cookiesData)
            const dataToSave = { cookies };
            if (cookiesData) {
                dataToSave.cookiesData = cookiesData;
            }

            fs.writeFileSync(cookiePath, JSON.stringify(dataToSave, null, 2), 'utf-8');
            console.log(`✅ [${type}] Cookies已保存到: ${cookiePath}`);
            return { success: true };
        } catch (error) {
            console.error(`[${type}] 保存cookies失败:`, error);
            return { success: false, message: error.message };
        }
    }

    /**
     * 关闭浏览器（改进错误处理）
     */
    async close() {
        console.log('[close] 开始关闭浏览器资源...');

        // 关闭页面
        for (const type of ['explore', 'creator']) {
            if (this.pages[type]) {
                try {
                    await this.pages[type].close();
                    console.log(`[close] ✓ 已关闭 ${type} 页面`);
                } catch (error) {
                    console.log(`[close] 关闭 ${type} 页面失败: ${error.message}`);
                }
                this.pages[type] = null;
            }
        }

        // 关闭上下文
        for (const type of ['explore', 'creator']) {
            if (this.contexts[type]) {
                try {
                    await this.contexts[type].close();
                    console.log(`[close] ✓ 已关闭 ${type} 上下文`);
                } catch (error) {
                    console.log(`[close] 关闭 ${type} 上下文失败: ${error.message}`);
                }
                this.contexts[type] = null;
            }
        }

        // 关闭浏览器
        if (this.browser) {
            try {
                await this.browser.close();
                console.log('[close] ✓ 已关闭浏览器');
            } catch (error) {
                console.log(`[close] 关闭浏览器失败: ${error.message}`);
            }
            this.browser = null;
        }

        console.log('[close] ✅ 浏览器资源清理完成');
    }
}

// 单例模式
let instance = null;

function getXHSQRService() {
    if (!instance) {
        instance = new XHSQRService();
    }
    return instance;
}

module.exports = { getXHSQRService };
