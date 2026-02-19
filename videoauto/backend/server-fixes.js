/**
 * 一键自动发布功能修复代码
 *
 * 修复内容：
 * 1. 增强素材库检测 - 支持全局素材库、小红书素材库
 * 2. 小红书爬取严格过滤视频
 * 3. 实现混剪视频生成逻辑
 */

const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { promisify } = require('util');
const execPromise = promisify(exec);
const axios = require('axios');

// 获取 FFmpeg 路径
function getFFmpegPath() {
    // 优先使用 asr 目录下的 ffmpeg
    const asrPath = path.join(__dirname, 'asr', 'ffmpeg.exe');
    if (fs.existsSync(asrPath)) {
        return asrPath;
    }
    // 其次检查 ffmpeg-binary 目录
    const localPath = path.join(__dirname, '..', 'ffmpeg-binary', 'bin', 'ffmpeg.exe');
    if (fs.existsSync(localPath)) {
        return localPath;
    }
    return 'ffmpeg';
}

// ==================== 修复1: 增强素材库检测 ====================

/**
 * 从素材库获取素材（增强版）
 * 检测多个位置：全局素材库、小红书素材库、项目素材库
 */
async function handleGetMaterialsForProject_FIXED(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { projectPath } = JSON.parse(body);
            console.log(`[素材库增强] 项目路径: ${projectPath}`);

            const materials = [];

            // 1️⃣ 检测全局素材库 materials/
            console.log('\n========== 检测全局素材库 ==========');
            const globalMaterialsPath = path.join(__dirname, 'materials');
            if (fs.existsSync(globalMaterialsPath)) {
                // 检测 products/
                const productsPath = path.join(globalMaterialsPath, 'products');
                if (fs.existsSync(productsPath)) {
                    const products = fs.readdirSync(productsPath);
                    console.log(`[全局素材库] 找到 ${products.length} 个产品`);

                    for (const product of products) {
                        if (product === '_index.json') continue;

                        const productPath = path.join(productsPath, product);
                        const segmentsPath = path.join(productPath, 'segments');

                        if (fs.existsSync(segmentsPath)) {
                            const segments = fs.readdirSync(segmentsPath);
                            for (const segment of segments) {
                                if (/\.(mp4|mov|avi|mkv)$/i.test(segment)) {
                                    const filePath = path.join(segmentsPath, segment);
                                    const stat = fs.statSync(filePath);
                                    materials.push({
                                        name: segment,
                                        path: filePath,
                                        size: stat.size,
                                        type: 'product_segment',
                                        product: product,
                                        source: 'global_materials'
                                    });
                                    console.log(`  ✓ 产品片段: ${product}/${segment}`);
                                }
                            }
                        }
                    }
                }

                // 检测 digital_humans/
                const digitalHumansPath = path.join(globalMaterialsPath, 'digital_humans');
                if (fs.existsSync(digitalHumansPath)) {
                    const dhs = fs.readdirSync(digitalHumansPath);
                    console.log(`[全局素材库] 找到 ${dhs.length} 个数字人`);

                    for (const dh of dhs) {
                        if (dh === '_index.json') continue;

                        const dhPath = path.join(digitalHumansPath, dh);
                        const sceneVideo = path.join(dhPath, 'scene_video.mp4');

                        if (fs.existsSync(sceneVideo)) {
                            const stat = fs.statSync(sceneVideo);
                            materials.push({
                                name: `${dh}_scene.mp4`,
                                path: sceneVideo,
                                size: stat.size,
                                type: 'digital_human',
                                digitalHuman: dh,
                                source: 'global_materials'
                            });
                            console.log(`  ✓ 数字人场景: ${dh}`);
                        }
                    }
                }
            } else {
                console.log('[全局素材库] ✗ 不存在');
            }

            // 2️⃣ 检测小红书素材库 data/materials/xhs/library/
            console.log('\n========== 检测小红书素材库 ==========');
            const xhsLibraryPath = path.join(__dirname, 'data', 'materials', 'xhs', 'library');
            if (fs.existsSync(xhsLibraryPath)) {
                // 读取索引文件
                const indexPath = path.join(xhsLibraryPath, 'index.json');
                if (fs.existsSync(indexPath)) {
                    const libraryIndex = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                    const items = Array.isArray(libraryIndex) ? libraryIndex : [];
                    console.log(`[小红书素材库] 索引中有 ${items.length} 个素材`);

                    // 只添加视频类型
                    const videoItems = items.filter(item => item.type === 'video');
                    console.log(`[小红书素材库] 其中 ${videoItems.length} 个是视频`);

                    for (const item of videoItems) {
                        if (fs.existsSync(item.file_path)) {
                            const stat = fs.statSync(item.file_path);
                            materials.push({
                                name: path.basename(item.file_path),
                                path: item.file_path,
                                size: stat.size,
                                type: 'xhs_video',
                                noteId: item.note_id,
                                title: item.title,
                                source: 'xhs_library',
                                metadata: item.metadata
                            });
                            console.log(`  ✓ 小红书视频: ${item.title}`);
                        }
                    }
                } else {
                    console.log('[小红书素材库] ✗ 索引文件不存在');
                }
            } else {
                console.log('[小红书素材库] ✗ 不存在');
            }

            // 3️⃣ 检测项目素材库 {projectPath}/materials/
            console.log('\n========== 检测项目素材库 ==========');
            const projectMaterialsPath = path.join(projectPath, 'materials');
            if (fs.existsSync(projectMaterialsPath)) {
                const files = fs.readdirSync(projectMaterialsPath);
                console.log(`[项目素材库] 找到 ${files.length} 个文件`);

                for (const file of files) {
                    const filePath = path.join(projectMaterialsPath, file);
                    const stat = fs.statSync(filePath);
                    if (stat.isFile() && /\.(mp4|mov|avi|mkv)$/i.test(file)) {
                        materials.push({
                            name: file,
                            path: filePath,
                            size: stat.size,
                            type: 'project_video',
                            source: 'project_materials'
                        });
                        console.log(`  ✓ 项目视频: ${file}`);
                    }
                }
            } else {
                console.log('[项目素材库] ✗ 不存在');
            }

            // 4️⃣ 检测项目小红书素材 {projectPath}/xhs_materials/
            console.log('\n========== 检测项目小红书素材 ==========');
            const projectXHSPath = path.join(projectPath, 'xhs_materials');
            if (fs.existsSync(projectXHSPath)) {
                const files = fs.readdirSync(projectXHSPath);
                console.log(`[项目小红书素材] 找到 ${files.length} 个文件`);

                // 读取元数据文件（如果存在）
                const metadataPath = path.join(projectXHSPath, '_metadata.json');
                let metadata = {};
                if (fs.existsSync(metadataPath)) {
                    try {
                        metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'));
                    } catch (e) {
                        console.log(`  ⚠️ 元数据文件读取失败: ${e.message}`);
                    }
                }

                for (const file of files) {
                    if (file === '_metadata.json') continue;

                    const filePath = path.join(projectXHSPath, file);
                    const stat = fs.statSync(filePath);
                    if (stat.isFile() && /\.(mp4|mov|avi|mkv)$/i.test(file)) {
                        // 检查元数据确认是视频类型
                        const fileMeta = metadata[file];

                        // 🔧 修复：如果元数据存在且明确标记为非视频，才跳过
                        // 如果元数据不存在或未定义 note_type，则根据文件扩展名判断（已经通过上面的正则匹配）
                        if (fileMeta && fileMeta.note_type && fileMeta.note_type !== 'video') {
                            console.log(`  ✗ 跳过非视频笔记: ${file} (类型: ${fileMeta.note_type})`);
                            continue;
                        }

                        materials.push({
                            name: file,
                            path: filePath,
                            size: stat.size,
                            type: 'xhs_downloaded',
                            source: 'project_xhs',
                            metadata: fileMeta || { note_type: 'video' }  // 如果元数据缺失，默认标记为视频
                        });
                        console.log(`  ✓ 小红书视频: ${file}${!fileMeta ? ' (无元数据，根据扩展名判断)' : ''}`);
                    }
                }
            } else {
                console.log('[项目小红书素材] ✗ 不存在');
            }

            console.log(`\n========== 素材统计 ==========`);
            console.log(`总计找到 ${materials.length} 个视频素材`);
            console.log(`  - 全局素材库: ${materials.filter(m => m.source === 'global_materials').length}`);
            console.log(`  - 小红书素材库: ${materials.filter(m => m.source === 'xhs_library').length}`);
            console.log(`  - 项目素材库: ${materials.filter(m => m.source === 'project_materials').length}`);
            console.log(`  - 项目小红书: ${materials.filter(m => m.source === 'project_xhs').length}`);

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, materials }));

        } catch (error) {
            console.error('[素材库增强] 获取素材失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// ==================== 修复2: 小红书爬取严格过滤视频 ====================

/**
 * 搜索并下载小红书素材（修复版）
 * 严格过滤视频类型，不下载图片笔记
 */
async function handleXHSSearchAndDownload_FIXED(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { keyword, limit = 10, downloadPath } = JSON.parse(body);

            console.log(`\n========== 小红书视频搜索 ==========`);
            console.log(`关键词: ${keyword}`);
            console.log(`目标数量: ${limit}`);

            // 确保下载目录存在
            if (!fs.existsSync(downloadPath)) {
                fs.mkdirSync(downloadPath, { recursive: true });
            }

            // 使用 GetCreator 的搜索功能
            const { XHSCreatorCollector } = await import('./GetCreator/RedBook/get_creator_id.js');

            const collector = new XHSCreatorCollector();
            await collector.launchBrowser();
            await collector.checkLogin();
            await collector.initClient();

            // 搜索笔记
            console.log(`正在搜索笔记...`);
            const searchResult = await collector.searchNotes(keyword, 1);

            if (!searchResult || !searchResult.items || searchResult.items.length === 0) {
                await collector.close();
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, materials: [], message: '未找到相关素材' }));
                return;
            }

            console.log(`搜索到 ${searchResult.items.length} 个笔记`);

            // 🔑 关键修复：预先过滤出视频笔记
            const videoNotes = searchResult.items.filter(note => {
                // 检查是否有视频URL，而不是依赖type字段
                const hasVideo = note.note_card &&
                               note.note_card.video &&
                               (note.note_card.video.media?.stream?.h264 || note.note_card.video.consumer?.origin_video_key);

                if (!hasVideo) {
                    console.log(`  ✗ 跳过非视频笔记: ${note.note_card?.display_title || '无标题'} (类型: ${note.note_card?.type || 'unknown'})`);
                }

                return hasVideo;
            });

            console.log(`\n过滤结果:`);
            console.log(`  - 总笔记数: ${searchResult.items.length}`);
            console.log(`  - 视频笔记: ${videoNotes.length}`);
            console.log(`  - 图片笔记: ${searchResult.items.length - videoNotes.length}`);

            if (videoNotes.length === 0) {
                await collector.close();
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    materials: [],
                    message: `找到 ${searchResult.items.length} 个笔记，但都不是视频类型`
                }));
                return;
            }

            // 下载视频素材
            const materials = [];
            const downloadLimit = Math.min(limit, videoNotes.length);
            const downloadMetadata = {}; // 保存元数据

            console.log(`\n开始下载 ${downloadLimit} 个视频...`);

            for (let i = 0; i < downloadLimit; i++) {
                const note = videoNotes[i];

                try {
                    const videoUrl = note.note_card.video.media.stream.h264[0].master_url;
                    const noteTitle = note.note_card.display_title || note.note_card.title || `video_${i}`;

                    // 清理文件名
                    const safeTitle = noteTitle.replace(/[<>:"/\\|?*]/g, '').substring(0, 50);
                    const videoFileName = `${safeTitle}_${Date.now()}.mp4`;
                    const videoPath = path.join(downloadPath, videoFileName);

                    console.log(`[${i + 1}/${downloadLimit}] 下载: ${noteTitle}`);
                    console.log(`  URL: ${videoUrl.substring(0, 60)}...`);

                    // 🔧 关键修复：使用 collector 的 downloadMedia 方法（带 cookies 和正确的 headers）
                    // collector.client 在 initClient() 中已经初始化
                    const success = await collector.downloadMedia(collector.client, videoUrl, videoPath);

                    if (!success) {
                        throw new Error('下载失败');
                    }

                    const stat = fs.statSync(videoPath);
                    materials.push({
                        name: videoFileName,
                        path: videoPath,
                        size: stat.size,
                        title: noteTitle,
                        noteId: note.id,
                        type: 'video',
                        url: videoUrl
                    });

                    // 保存元数据
                    downloadMetadata[videoFileName] = {
                        note_id: note.id,
                        note_type: 'video',
                        title: noteTitle,
                        url: videoUrl,
                        downloaded_at: new Date().toISOString()
                    };

                    console.log(`  ✓ 下载成功: ${(stat.size / 1024 / 1024).toFixed(2)} MB`);

                } catch (error) {
                    console.error(`  ✗ 下载失败: ${error.message}`);
                }

                // 延迟避免请求过快
                await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 1000));
            }

            // 保存元数据文件到下载目录
            if (Object.keys(downloadMetadata).length > 0) {
                const metadataPath = path.join(downloadPath, '_metadata.json');
                fs.writeFileSync(metadataPath, JSON.stringify(downloadMetadata, null, 2), 'utf-8');
                console.log(`\n元数据已保存: ${metadataPath}`);
            }

            await collector.close();

            console.log(`\n========== 下载完成 ==========`);
            console.log(`成功下载 ${materials.length} 个视频`);

            // 🔑 关键修复：同时保存到全局小红书素材库
            console.log(`\n========== 保存到全局素材库 ==========`);
            const globalLibraryPath = path.join(__dirname, 'data', 'materials', 'xhs', 'library');
            if (!fs.existsSync(globalLibraryPath)) {
                fs.mkdirSync(globalLibraryPath, { recursive: true });
            }

            // 读取或创建索引文件
            const indexPath = path.join(globalLibraryPath, 'index.json');
            let libraryIndex = [];
            if (fs.existsSync(indexPath)) {
                try {
                    libraryIndex = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                    if (!Array.isArray(libraryIndex)) libraryIndex = [];
                } catch (e) {
                    console.error('读取索引文件失败:', e);
                    libraryIndex = [];
                }
            }

            // 复制视频到全局库并更新索引
            for (const material of materials) {
                try {
                    const globalFileName = path.basename(material.path);
                    const globalFilePath = path.join(globalLibraryPath, globalFileName);

                    // 复制文件
                    fs.copyFileSync(material.path, globalFilePath);
                    console.log(`  ✓ 复制到全局库: ${globalFileName}`);

                    // 添加到索引
                    libraryIndex.push({
                        note_id: material.noteId,
                        title: material.title,
                        type: 'video',
                        file_path: globalFilePath,
                        url: material.url,
                        size: material.size,
                        added_at: new Date().toISOString(),
                        keyword: keyword,
                        metadata: {
                            source: 'xhs_search',
                            download_path: downloadPath
                        }
                    });
                } catch (e) {
                    console.error(`  ✗ 复制失败: ${e.message}`);
                }
            }

            // 保存索引文件
            fs.writeFileSync(indexPath, JSON.stringify(libraryIndex, null, 2), 'utf-8');
            console.log(`索引文件已更新: ${indexPath}`);
            console.log(`全局素材库现有 ${libraryIndex.length} 个素材`);

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, materials }));

        } catch (error) {
            console.error('[小红书搜索] 失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// ==================== 修复3: 实现混剪视频生成逻辑 ====================

/**
 * 生成混剪视频（实现版）
 * 参考 hot-workflow.js 的实现
 */
async function handleGenerateMixedVideo_FIXED(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { projectPath, config } = JSON.parse(body);

            console.log(`\n========== 生成混剪视频 ==========`);
            console.log(`项目路径: ${projectPath}`);
            console.log(`配置:`, config);

            // 1. 获取素材列表
            console.log('\n步骤1: 获取素材列表...');
            const materialsResponse = await new Promise((resolve) => {
                const mockReq = {
                    on: (event, handler) => {
                        if (event === 'data') {
                            handler(JSON.stringify({ projectPath }));
                        } else if (event === 'end') {
                            handler();
                        }
                    }
                };
                const mockRes = {
                    writeHead: () => {},
                    end: (data) => resolve(JSON.parse(data))
                };
                handleGetMaterialsForProject_FIXED(mockReq, mockRes);
            });

            if (!materialsResponse.success || materialsResponse.materials.length === 0) {
                throw new Error('没有可用的素材');
            }

            const materials = materialsResponse.materials;
            console.log(`找到 ${materials.length} 个素材`);

            // 2. 选择素材（优先使用小红书素材库和全局素材库）
            console.log('\n步骤2: 选择素材...');
            const selectedMaterials = [];

            // 优先级：小红书素材库 > 全局素材库 > 项目素材
            const priorityOrder = ['xhs_library', 'global_materials', 'project_xhs', 'project_materials'];

            for (const source of priorityOrder) {
                const sourceMaterials = materials.filter(m => m.source === source);
                selectedMaterials.push(...sourceMaterials);

                // 如果已经有足够的素材，停止
                if (selectedMaterials.length >= 5) break;
            }

            // 限制最多5个素材
            const finalMaterials = selectedMaterials.slice(0, 5);
            console.log(`选择了 ${finalMaterials.length} 个素材用于混剪`);
            finalMaterials.forEach((m, i) => {
                console.log(`  ${i + 1}. ${m.name} (来源: ${m.source})`);
            });

            // 3. 创建输出目录
            const outputDir = path.join(projectPath, 'output');
            if (!fs.existsSync(outputDir)) {
                fs.mkdirSync(outputDir, { recursive: true });
            }

            // 4. 生成 FFmpeg 拼接文件
            console.log('\n步骤3: 生成 FFmpeg 拼接配置...');
            const concatFilePath = path.join(outputDir, 'concat_list.txt');
            const concatContent = finalMaterials.map(m => `file '${m.path.replace(/\\/g, '/')}'`).join('\n');
            fs.writeFileSync(concatFilePath, concatContent, 'utf-8');
            console.log(`拼接配置已保存: ${concatFilePath}`);

            // 5. 使用 FFmpeg 拼接视频
            console.log('\n步骤4: 使用 FFmpeg 拼接视频...');
            const timestamp = Date.now();
            const outputVideoPath = path.join(outputDir, `mixed_video_${timestamp}.mp4`);

            const ffmpegPath = getFFmpegPath();
            console.log(`使用 FFmpeg: ${ffmpegPath}`);

            const ffmpegCmd = `"${ffmpegPath}" -f concat -safe 0 -i "${concatFilePath}" -c copy "${outputVideoPath}"`;
            console.log(`执行命令: ${ffmpegCmd}`);

            try {
                const { stdout, stderr } = await execPromise(ffmpegCmd);
                console.log('FFmpeg 输出:', stdout);
                if (stderr) console.log('FFmpeg 错误:', stderr);
            } catch (error) {
                console.error('FFmpeg 执行失败:', error);
                // 如果 -c copy 失败，尝试重新编码
                console.log('尝试重新编码...');
                const reencodeCmd = `"${ffmpegPath}" -f concat -safe 0 -i "${concatFilePath}" -c:v libx264 -c:a aac "${outputVideoPath}"`;
                const { stdout, stderr } = await execPromise(reencodeCmd);
                console.log('FFmpeg 重新编码输出:', stdout);
            }

            // 6. 验证输出文件
            if (!fs.existsSync(outputVideoPath)) {
                throw new Error('视频生成失败：输出文件不存在');
            }

            const stat = fs.statSync(outputVideoPath);
            console.log(`\n========== 生成完成 ==========`);
            console.log(`输出路径: ${outputVideoPath}`);
            console.log(`文件大小: ${(stat.size / 1024 / 1024).toFixed(2)} MB`);

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                videoPath: outputVideoPath,
                materialsUsed: finalMaterials.length,
                fileSize: stat.size
            }));

        } catch (error) {
            console.error('[混剪视频] 生成失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// ==================== 导出修复函数 ====================

module.exports = {
    handleGetMaterialsForProject_FIXED,
    handleXHSSearchAndDownload_FIXED,
    handleGenerateMixedVideo_FIXED
};
