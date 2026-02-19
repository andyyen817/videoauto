/**
 * 小红书爬虫服务
 * 封装浏览器管理、登录流程、爬取任务、数据回流
 */

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import taskManager, { TaskStatus } from './xhs-task-manager.js';

const execPromise = promisify(exec);
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 导入 GetCreator 模块
const REDBOOK_DIR = path.join(__dirname, '..', 'GetCreator', 'RedBook');
const CREATOR_DATA_DIR = path.join(__dirname, '..', 'data', 'materials', 'xhs', 'library');

// 获取 GetCreator 模块的 file:// URL (用于动态导入)
function getModulePath(relativePath) {
    const fullPath = path.join(__dirname, '..', relativePath);
    return 'file://' + fullPath.replace(/\\/g, '/');
}

// 配置
const CONFIG = {
    COOKIE_FILE: path.join(REDBOOK_DIR, '.xhs_cookies.json'),
    INDEX_URL: "https://www.xiaohongshu.com",
    HEADLESS: true,  // 🔧 改为后台运行，不显示浏览器窗口
    CDP_MODE: false
};

// 辅助函数：获取 FFmpeg 路径
function getFFmpegPath() {
    const ffmpegPath = path.join(__dirname, '..', 'ffmpeg', 'bin', 'ffmpeg.exe');
    return fs.existsSync(ffmpegPath) ? ffmpegPath : 'ffmpeg';
}

// 辅助函数：获取 FFprobe 路径
function getFFprobePath() {
    const ffprobePath = path.join(__dirname, '..', 'ffmpeg', 'bin', 'ffprobe.exe');
    return fs.existsSync(ffprobePath) ? ffprobePath : 'ffprobe';
}

// 辅助函数：获取视频时长
async function getVideoDuration(videoPath) {
    try {
        const ffprobePath = getFFprobePath();
        const cmd = `"${ffprobePath}" -v quiet -show_entries format=duration -of json "${videoPath}"`;
        const { stdout } = await execPromise(cmd);
        const data = JSON.parse(stdout);
        return parseFloat(data.format?.duration || 0);
    } catch (e) {
        console.log(`   ⚠️ 获取视频时长失败: ${e.message}`);
        return 0;
    }
}

// 辅助函数：获取视频信息
async function getVideoInfo(videoPath) {
    try {
        const ffprobePath = getFFprobePath();
        const cmd = `"${ffprobePath}" -v quiet -select_streams v:0 -show_entries stream=width,height -of json "${videoPath}"`;
        const { stdout } = await execPromise(cmd);
        const data = JSON.parse(stdout);
        const stream = data.streams?.[0];

        if (!stream) {
            return { width: 0, height: 0, aspectRatio: '16:9', videoType: 'horizontal' };
        }

        const width = stream.width || 0;
        const height = stream.height || 0;
        const aspectRatio = height > 0 ? (width / height).toFixed(2) : '1.78';

        // 判断视频类型
        let videoType = 'horizontal';
        if (width < height) {
            videoType = 'vertical';
        } else if (Math.abs(width - height) < 50) {
            videoType = 'square';
        }

        return { width, height, aspectRatio, videoType };
    } catch (e) {
        console.log(`   ⚠️ 获取视频信息失败: ${e.message}`);
        return { width: 0, height: 0, aspectRatio: '16:9', videoType: 'horizontal' };
    }
}

// 辅助函数：生成视频缩略图
async function generateThumbnail(videoPath, thumbnailPath) {
    try {
        const ffmpegPath = getFFmpegPath();
        // 从视频 1 秒处提取一帧作为缩略图
        const cmd = `"${ffmpegPath}" -ss 1 -i "${videoPath}" -vframes 1 -q:v 2 -y "${thumbnailPath}"`;
        await execPromise(cmd);
        return fs.existsSync(thumbnailPath);
    } catch (e) {
        console.log(`   ⚠️ 生成缩略图失败: ${e.message}`);
        return false;
    }
}

/**
 * 小红书服务类
 */
class XHSService {
    constructor() {
        this.loginCollector = null;
        this.loginCheckInterval = null;
        this.currentLoginTaskId = null;
        this.collector = null;
    }

    /**
     * 初始化浏览器
     */
    async initBrowser() {
        // 这个方法不再需要，collector会管理自己的浏览器
        return true;
    }

    /**
     * 检查登录状态
     */
    async checkLoginStatus() {
        try {
            // 动态导入 GetCreator 模块 (chromium 从顶部导入)
            const { XHSClient } = await import(getModulePath('GetCreator/RedBook/get_creator_id.js'));

            // 创建一个临时浏览器来检查登录状态
            const browser = await chromium.launch({
                headless: CONFIG.HEADLESS,
                args: [
                    '--disable-blink-features=AutomationControlled',
                    '--no-sandbox',
                    '--disable-setuid-sandbox'
                ]
            });

            const context = await browser.newContext({
                viewport: { width: 1920, height: 1080 },
                userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            });

            // 加载保存的 cookies
            if (fs.existsSync(CONFIG.COOKIE_FILE)) {
                try {
                    const cookies = JSON.parse(fs.readFileSync(CONFIG.COOKIE_FILE, 'utf-8'));
                    await context.addCookies(cookies);
                } catch (e) {
                    console.log('[XHSService] 加载 cookies 失败:', e.message);
                }
            }

            const page = await context.newPage();
            const client = new XHSClient(page, context);
            await client.updateCookies();

            const isLoggedIn = await client.pong();

            await browser.close();
            return isLoggedIn;

        } catch (error) {
            console.error('[XHSService] 检查登录状态失败:', error.message);
            return false;
        }
    }

    /**
     * 获取登录二维码
     */
    async getLoginQRCode() {
        try {
            // 动态导入 GetCreator 模块 (chromium 从顶部导入)
            const { XHSClient } = await import(getModulePath('GetCreator/RedBook/get_creator_id.js'));

            // 创建一个临时浏览器来获取二维码
            const browser = await chromium.launch({
                headless: CONFIG.HEADLESS,
                args: [
                    '--disable-blink-features=AutomationControlled',
                    '--no-sandbox',
                    '--disable-setuid-sandbox'
                ]
            });

            const context = await browser.newContext({
                viewport: { width: 1920, height: 1080 },
                userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            });

            // 加载保存的 cookies
            if (fs.existsSync(CONFIG.COOKIE_FILE)) {
                try {
                    const cookies = JSON.parse(fs.readFileSync(CONFIG.COOKIE_FILE, 'utf-8'));
                    await context.addCookies(cookies);
                } catch (e) {
                    console.log('[XHSService] 加载 cookies 失败:', e.message);
                }
            }

            const page = await context.newPage();

            // 访问小红书首页
            await page.goto('https://www.xiaohongshu.com', {
                waitUntil: 'networkidle',
                timeout: 30000
            });

            // 等待2秒
            await page.waitForTimeout(2000);

            // 检查是否已经显示登录框
            const hasLoginDialog = await page.evaluate(() => {
                const qrImg = document.querySelector('img.qrcode-img');
                if (qrImg) {
                    const rect = qrImg.getBoundingClientRect();
                    return { found: true, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
                }
                return { found: false };
            });

            if (!hasLoginDialog.found) {
                // 尝试点击登录按钮
                await page.evaluate(() => {
                    const btns = document.querySelectorAll('button, a');
                    for (const btn of btns) {
                        const text = btn.textContent || '';
                        if (text.includes('登录') || text.includes('Log in')) {
                            btn.click();
                            return true;
                        }
                    }
                    return false;
                });
                await page.waitForTimeout(3000);
            }

            // 获取二维码图片
            const qrImg = await page.$('img.qrcode-img');
            if (!qrImg) {
                await browser.close();
                throw new Error('未找到二维码图片');
            }

            // 截图并转为 base64
            const screenshot = await qrImg.screenshot();
            const base64 = screenshot.toString('base64');
            const dataUrl = `data:image/png;base64,${base64}`;

            // 保存引用用于登录监听
            this.loginCollector = { browser, context, page };

            return { success: true, qrcode: dataUrl };

        } catch (error) {
            console.error('[XHSService] 获取二维码失败:', error.message);
            return { success: false, error: error.message };
        }
    }

    /**
     * 开始登录监听
     */
    async startLoginMonitor(taskId) {
        this.currentLoginTaskId = taskId;

        // 清除旧的监听
        if (this.loginCheckInterval) {
            clearInterval(this.loginCheckInterval);
        }

        // 每2秒检查一次登录状态
        this.loginCheckInterval = setInterval(async () => {
            if (!this.loginCollector) return;

            try {
                // 动态导入 GetCreator 模块
                const { XHSClient } = await import(getModulePath('GetCreator/RedBook/get_creator_id.js'));

                const { page, context } = this.loginCollector;
                const client = new XHSClient(page, context);
                await client.updateCookies();

                const isLoggedIn = await client.pong();

                if (isLoggedIn) {
                    // 登录成功
                    if (this.loginCheckInterval) {
                        clearInterval(this.loginCheckInterval);
                        this.loginCheckInterval = null;
                    }

                    // 保存 cookies
                    const cookies = await context.cookies();
                    fs.mkdirSync(path.dirname(CONFIG.COOKIE_FILE), { recursive: true });
                    fs.writeFileSync(CONFIG.COOKIE_FILE, JSON.stringify(cookies, null, 2));

                    // 关闭登录浏览器
                    if (this.loginCollector) {
                        await this.loginCollector.browser.close();
                        this.loginCollector = null;
                    }

                    // 更新任务状态
                    if (this.currentLoginTaskId) {
                        taskManager.updateTaskStatus(this.currentLoginTaskId, TaskStatus.COMPLETED);
                        taskManager.updateProgress(this.currentLoginTaskId, 1, 1, '登录成功！');
                    }

                    this.currentLoginTaskId = null;
                } else {
                    // 更新进度
                    if (this.currentLoginTaskId) {
                        const task = taskManager.getTask(this.currentLoginTaskId);
                        if (task) {
                            taskManager.updateProgress(
                                this.currentLoginTaskId,
                                Date.now() - new Date(task.createdAt).getTime(),
                                300000, // 5分钟超时
                                '等待扫码登录...'
                            );
                        }
                    }
                }
            } catch (error) {
                console.error('[XHSService] 登录检查失败:', error.message);
            }
        }, 2000);

        return { success: true };
    }

    /**
     * 取消登录
     */
    async cancelLogin() {
        if (this.loginCheckInterval) {
            clearInterval(this.loginCheckInterval);
            this.loginCheckInterval = null;
        }

        if (this.currentLoginTaskId) {
            taskManager.updateTaskStatus(this.currentLoginTaskId, TaskStatus.CANCELLED);
            this.currentLoginTaskId = null;
        }

        // 关闭登录浏览器
        if (this.loginCollector) {
            try {
                await this.loginCollector.browser.close();
            } catch (e) {
                // 忽略关闭错误
            }
            this.loginCollector = null;
        }

        return { success: true };
    }

    /**
     * 执行爬取任务
     */
    async executeCrawlTask(taskId) {
        try {
            taskManager.updateTaskStatus(taskId, TaskStatus.RUNNING);
            taskManager.updateProgress(taskId, 0, 100, '初始化浏览器...');

            // 动态导入 GetCreator 模块
            const { XHSCreatorCollector } = await import(getModulePath('GetCreator/RedBook/get_creator_id.js'));

            const task = taskManager.getTask(taskId);
            const { keyword, maxNotes, maxComments, enableMedia, enableComments } = task.config;

            // 创建收集器（它将管理自己的浏览器）
            taskManager.updateProgress(taskId, 10, 100, '启动浏览器...');
            this.collector = new XHSCreatorCollector();

            // 启动浏览器
            await this.collector.launchBrowser();

            // 检查登录状态（如果已登录的cookie有效，则跳过扫码）
            taskManager.updateProgress(taskId, 20, 100, '检查登录状态...');
            const isLoggedIn = await this.collector.checkLogin();

            if (!isLoggedIn) {
                throw new Error('未登录，请先扫码登录');
            }

            // 初始化客户端
            taskManager.updateProgress(taskId, 25, 100, '初始化API客户端...');
            await this.collector.initClient();

            // 搜索笔记
            taskManager.updateProgress(taskId, 30, 100, `搜索关键词: ${keyword}...`);
            const searchResult = await this.collector.searchNotes(keyword, 1);

            if (!searchResult || !searchResult.items || searchResult.items.length === 0) {
                throw new Error('未找到相关笔记');
            }

            const items = searchResult.items.filter(item => item.model_type !== 'rec_query' && item.model_type !== 'hot_query');
            const totalItems = Math.min(items.length, maxNotes);

            taskManager.updateProgress(taskId, 30, 100, `找到 ${items.length} 个笔记，开始爬取...`);

            const results = [];
            let processedCount = 0;

            for (const item of items) {
                if (processedCount >= maxNotes) break;

                const noteCard = item.note_card || {};
                const noteId = item.id || noteCard.note_id || noteCard.id;
                const userId = noteCard.user?.user_id || '';

                if (!noteId || !userId) {
                    continue;
                }

                taskManager.updateProgress(
                    taskId,
                    30 + (processedCount / totalItems) * 60,
                    100,
                    `爬取笔记 ${processedCount + 1}/${totalItems}...`
                );

                try {
                    const noteDetail = await this.collector.collectPostDetailFromSearch(item, userId, maxComments);

                    if (noteDetail) {
                        results.push({
                            note_id: noteId,
                            title: noteDetail.post_info.title,
                            desc: noteDetail.post_info.desc,
                            ...noteDetail
                        });

                        taskManager.addResult(taskId, noteDetail);
                    }

                    processedCount++;

                } catch (error) {
                    console.error(`[XHSService] 爬取笔记 ${noteId} 失败:`, error.message);
                }

                // 延迟避免请求过快
                await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 1000));
            }

            taskManager.updateProgress(taskId, 95, 100, '整理爬取结果...');

            // 扫描已下载的媒体文件
            taskManager.updateProgress(taskId, 96, 100, '扫描媒体文件...');
            const mediaDir = path.join(__dirname, '..', 'GetCreator', 'creator_resource', 'xhs');
            const mediaFilesMap = await this.scanMediaFiles(mediaDir);

            // 构建最终结果
            const finalResults = {
                keyword,
                totalNotes: results.length,
                notes: results.map(note => {
                    const noteTitle = note.post_info.title || '';
                    // 匹配媒体文件（根据笔记标题）
                    const matchedMedia = this.matchMediaFiles(noteTitle, mediaFilesMap);
                    return {
                        id: note.post_info.post_id,
                        title: note.post_info.title,
                        desc: note.post_info.desc,
                        nickname: note.post_info.nickname,
                        avatar: note.post_info.avatar,
                        liked_count: note.post_info.liked_count,
                        collected_count: note.post_info.collected_count,
                        comment_count: note.post_info.comment_count,
                        note_url: note.post_info.note_url,
                        type: note.post_info.type,
                        create_time: note.post_info.create_time,
                        media_files: matchedMedia,
                        comments: note.comments || []
                    };
                })
            };

            taskManager.setResults(taskId, finalResults);
            taskManager.updateTaskStatus(taskId, TaskStatus.COMPLETED);
            taskManager.updateProgress(taskId, 100, 100, `爬取完成！共获取 ${results.length} 个笔记`);

            return finalResults;

        } catch (error) {
            console.error('[XHSService] 执行爬取任务失败:', error.message);
            taskManager.updateTaskStatus(taskId, TaskStatus.FAILED, error.message);
            throw error;
        }
    }

    /**
     * 停止当前任务
     */
    async stopTask(taskId) {
        const task = taskManager.getTask(taskId);
        if (!task) {
            return { success: false, error: '任务不存在' };
        }

        if (task.status !== TaskStatus.RUNNING) {
            return { success: false, error: '任务未在运行中' };
        }

        taskManager.updateTaskStatus(taskId, TaskStatus.CANCELLED);

        // 关闭collector的浏览器
        if (this.collector && this.collector.browser) {
            try {
                await this.collector.browser.close();
            } catch (e) {
                // 忽略关闭错误
            }
            this.collector = null;
        }

        return { success: true };
    }

    /**
     * 扫描媒体文件目录
     */
    async scanMediaFiles(mediaDir) {
        const mediaFiles = [];
        if (!fs.existsSync(mediaDir)) {
            return mediaFiles;
        }

        const files = fs.readdirSync(mediaDir);
        for (const file of files) {
            const filePath = path.join(mediaDir, file);
            const stat = fs.statSync(filePath);
            if (stat.isFile()) {
                const ext = path.extname(file).toLowerCase();
                const baseName = path.basename(file, ext);
                // 文件名格式: {noteTitle}_{序号}.{ext}
                const parts = baseName.split('_');
                const noteTitle = parts.slice(0, -1).join('_'); // 除去最后的序号

                mediaFiles.push({
                    file_path: filePath,
                    file_name: file,
                    note_title: noteTitle,
                    type: ext === '.mp4' || ext === '.mov' || ext === '.avi' ? 'video' : 'image',
                    ext: ext,
                    seq: parseInt(parts[parts.length - 1]) || 0
                });
            }
        }

        return mediaFiles;
    }

    /**
     * 匹配笔记的媒体文件
     */
    matchMediaFiles(noteTitle, mediaFilesMap) {
        // 清理笔记标题用于匹配
        const cleanTitle = (noteTitle || '').replace(/[<>:"/\\|?*]/g, '').trim();

        // 匹配文件名以笔记标题开头的文件
        const matched = mediaFilesMap.filter(m => {
            const cleanFileTitle = m.note_title.replace(/[<>:"/\\|?*]/g, '').trim();
            return cleanFileTitle === cleanTitle || cleanFileTitle.startsWith(cleanTitle);
        });

        // 按序号排序
        matched.sort((a, b) => a.seq - b.seq);

        // 获取服务器根目录（用于构建绝对路径）
        const serverRoot = path.join(__dirname, '..');

        return matched.map(m => {
            // 计算从服务器根目录到文件的相对路径
            const relativePath = path.relative(serverRoot, m.file_path).replace(/\\/g, '/');

            return {
                type: m.type,
                local_path: m.file_path,
                url: `/api/xhs/crawler/file/${relativePath}`,
                thumbnail: m.type === 'video' ? '' : m.file_path
            };
        });
    }

    /**
     * 导入素材到素材库
     */
    async importToLibrary(taskId, selections, projectPath = null) {
        try {
            const task = taskManager.getTask(taskId);
            if (!task || !task.results || !task.results.notes) {
                throw new Error('任务结果不存在');
            }

            const imported = [];
            const libraryPath = path.join(__dirname, '..', 'data', 'materials', 'xhs', 'library');

            // 确保 index.json 存在
            const indexPath = path.join(libraryPath, 'index.json');
            let libraryIndex = [];

            if (fs.existsSync(indexPath)) {
                const content = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                // 确保 libraryIndex 是数组
                libraryIndex = Array.isArray(content) ? content : [];
            }

            // 如果提供了项目路径，准备项目素材库（使用主素材库索引）
            let projectSegmentsPath = null;
            let projectThumbnailsPath = null;
            let projectIndexPath = null;
            let projectIndex = { version: '1.0', lastUpdated: new Date().toISOString(), items: [] };

            if (projectPath) {
                // 使用项目的主素材库目录
                projectSegmentsPath = path.join(projectPath, 'segments');
                projectThumbnailsPath = path.join(projectPath, 'thumbnails');
                projectIndexPath = path.join(projectSegmentsPath, '_index.json');

                // 确保目录存在
                fs.mkdirSync(projectSegmentsPath, { recursive: true });
                fs.mkdirSync(projectThumbnailsPath, { recursive: true });

                // 加载项目索引
                if (fs.existsSync(projectIndexPath)) {
                    try {
                        projectIndex = JSON.parse(fs.readFileSync(projectIndexPath, 'utf-8'));
                        if (!projectIndex.items) {
                            projectIndex = { version: '1.0', lastUpdated: new Date().toISOString(), items: [] };
                        }
                    } catch (e) {
                        console.log('⚠️ 读取项目索引失败，创建新索引');
                    }
                }
            }

            for (const noteId of selections) {
                const note = task.results.notes.find(n => n.id === noteId);
                if (!note) continue;

                const mediaFiles = note.media_files || [];

                for (const media of mediaFiles) {
                    const sourcePath = media.local_path;
                    if (!fs.existsSync(sourcePath)) continue;

                    const ext = path.extname(sourcePath);
                    const isVideo = ext === '.mp4' || ext === '.mov' || ext === '.avi';

                    // 只处理视频文件
                    if (!isVideo) continue;

                    // 1. 保存到全局素材库
                    const targetDir = path.join(libraryPath, 'videos');
                    const targetFileName = `${noteId}_${path.basename(sourcePath)}`;
                    const targetPath = path.join(targetDir, targetFileName);

                    // 复制文件到全局素材库
                    fs.mkdirSync(targetDir, { recursive: true });
                    fs.copyFileSync(sourcePath, targetPath);

                    console.log(`   📹 处理视频: ${targetFileName}`);

                    // 获取视频信息
                    const duration = await getVideoDuration(targetPath);
                    const videoInfo = await getVideoInfo(targetPath);
                    console.log(`   视频时长: ${duration.toFixed(1)}秒, 尺寸: ${videoInfo.width}x${videoInfo.height}`);

                    // 生成正确的视频访问 URL
                    const itemUrl = `/api/library/segment-file?path=${encodeURIComponent(targetPath)}`;

                    // 添加到全局索引（使用新格式）
                    const libraryItem = {
                        id: `${noteId}_${path.basename(sourcePath, ext)}`,
                        note_id: noteId,
                        title: note.title,
                        description: note.desc || note.title || '小红书素材', // 使用 description 字段
                        type: 'video',
                        file_path: targetPath,
                        url: itemUrl,
                        thumbnail: '',
                        duration: Math.round(duration * 100) / 100,
                        width: videoInfo.width,
                        height: videoInfo.height,
                        aspectRatio: videoInfo.aspectRatio,
                        videoType: videoInfo.videoType,
                        metadata: {
                            source: 'xiaohongshu',
                            keyword: task.config.keyword,
                            imported_at: new Date().toISOString(),
                            liked_count: note.liked_count,
                            collected_count: note.collected_count,
                            comment_count: note.comment_count
                        }
                    };

                    libraryIndex.push(libraryItem);
                    imported.push(libraryItem);

                    // 2. 如果提供了项目路径，也保存到项目素材库
                    if (projectSegmentsPath) {
                        const projectTargetPath = path.join(projectSegmentsPath, targetFileName);
                        fs.copyFileSync(sourcePath, projectTargetPath);

                        // 生成缩略图
                        const thumbnailFileName = `${path.basename(targetFileName, ext)}.jpg`;
                        const thumbnailPath = path.join(projectThumbnailsPath, thumbnailFileName);
                        const thumbnailGenerated = await generateThumbnail(projectTargetPath, thumbnailPath);
                        const thumbnailUrl = thumbnailGenerated
                            ? `/api/library/thumbnail?path=${encodeURIComponent(thumbnailPath)}`
                            : '';

                        console.log(`   ${thumbnailGenerated ? '✅' : '⚠️'} 缩略图${thumbnailGenerated ? '已生成' : '生成失败'}`);

                        // 添加到项目索引（使用统一的新格式）
                        const projectItem = {
                            id: `xhs_${noteId}_${path.basename(sourcePath, ext)}`,
                            sourceVideo: note.title || targetFileName,
                            path: projectTargetPath,
                            thumbnail: thumbnailUrl,
                            startTime: 0,
                            endTime: duration,
                            duration: Math.round(duration * 100) / 100,
                            label: '小红书素材',
                            description: note.desc || note.title || '小红书素材', // 使用 description 字段
                            confidence: 1.0,
                            width: videoInfo.width,
                            height: videoInfo.height,
                            aspectRatio: videoInfo.aspectRatio,
                            videoType: videoInfo.videoType,
                            analyzedBy: 'xhs-import',
                            source: 'xiaohongshu',
                            note_id: noteId,
                            metadata: {
                                keyword: task.config.keyword,
                                liked_count: note.liked_count,
                                collected_count: note.collected_count,
                                comment_count: note.comment_count
                            },
                            createdAt: new Date().toISOString()
                        };

                        projectIndex.items.push(projectItem);
                        console.log(`✅ 已保存到项目素材库: ${projectTargetPath}`);
                    }
                }
            }

            // 保存全局索引
            fs.writeFileSync(indexPath, JSON.stringify(libraryIndex, null, 2));

            // 保存项目索引
            if (projectIndexPath) {
                projectIndex.lastUpdated = new Date().toISOString();
                fs.writeFileSync(projectIndexPath, JSON.stringify(projectIndex, null, 2));
                console.log(`✅ 已更新项目素材库索引: ${projectIndexPath}`);
            }

            return { success: true, imported };

        } catch (error) {
            console.error('[XHSService] 导入素材失败:', error.message);
            return { success: false, error: error.message };
        }
    }

    /**
     * 获取素材库列表
     */
    async getLibraryList() {
        try {
            const libraryPath = path.join(__dirname, '..', 'data', 'materials', 'xhs', 'library');
            const indexPath = path.join(libraryPath, 'index.json');

            if (!fs.existsSync(indexPath)) {
                return { success: true, items: [] };
            }

            const content = fs.readFileSync(indexPath, 'utf-8');
            const libraryIndex = JSON.parse(content);

            // 确保是数组
            const items = Array.isArray(libraryIndex) ? libraryIndex : [];

            // 按导入时间倒序排列
            items.sort((a, b) => {
                const timeA = new Date(a.metadata?.imported_at || 0).getTime();
                const timeB = new Date(b.metadata?.imported_at || 0).getTime();
                return timeB - timeA;
            });

            return { success: true, items };
        } catch (error) {
            console.error('[XHSService] 获取素材库列表失败:', error.message);
            return { success: false, error: error.message };
        }
    }

    /**
     * 获取素材库文件
     */
    getLibraryFile(relativePath) {
        const libraryPath = path.join(__dirname, '..', 'data', 'materials', 'xhs', 'library');
        const fullPath = path.join(libraryPath, relativePath);

        if (!fs.existsSync(fullPath)) {
            return null;
        }

        return fullPath;
    }

    /**
     * 关闭浏览器
     */
    async close() {
        if (this.loginCheckInterval) {
            clearInterval(this.loginCheckInterval);
            this.loginCheckInterval = null;
        }

        // 关闭登录浏览器
        if (this.loginCollector) {
            try {
                await this.loginCollector.browser.close();
            } catch (e) {
                // 忽略关闭错误
            }
            this.loginCollector = null;
        }

        // 关闭collector的浏览器
        if (this.collector && this.collector.browser) {
            try {
                await this.collector.browser.close();
            } catch (e) {
                // 忽略关闭错误
            }
            this.collector = null;
        }
    }
}

// 导出单例实例
const xhsService = new XHSService();

export { XHSService, xhsService };
export default xhsService;
