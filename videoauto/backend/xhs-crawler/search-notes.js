import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// 动态导入 GetCreator 模块 - 使用 pathToFileURL 解决 Windows 路径问题
async function searchNotes(keyword, limit) {
    const getCreatorPath = path.join(__dirname, '..', 'GetCreator', 'RedBook', 'get_creator_id.js');
    const { XHSCreatorCollector } = await import(pathToFileURL(getCreatorPath).href);

    // 创建收集器实例
    const collector = new XHSCreatorCollector();

    // 启动浏览器
    await collector.launchBrowser();
    await collector.initClient();

    try {
        // 搜索笔记
        const searchResults = await collector.searchNotes(keyword, 1);

        if (!searchResults || !searchResults.items || searchResults.items.length === 0) {
            return { notes: [] };
        }

        // 过滤非查询类型的item
        const items = searchResults.items.filter(item =>
            item.model_type !== 'rec_query' && item.model_type !== 'hot_query'
        );

        const results = [];

        for (const item of items.slice(0, limit)) {
            const noteCard = item.note_card || {};
            const noteId = item.id || noteCard.note_id || noteCard.id;
            const userId = noteCard.user?.user_id || '';

            if (!noteId) continue;

            // 获取笔记详情
            try {
                const noteDetail = await collector.client.getNoteById(noteId, 'pc_search', '');
                if (noteDetail) {
                    const videoUrl = noteDetail.video?.media?.stream?.h264?.[0]?.master_url || '';
                    results.push({
                        note_id: noteId,
                        title: noteDetail.title || noteCard.title || '',
                        desc: noteDetail.desc || noteCard.desc || '',
                        liked_count: noteDetail.interaction_info?.liked_count || noteCard.liked_count || 0,
                        collected_count: noteDetail.interaction_info?.collected_count || noteCard.collected_count || 0,
                        comment_count: noteDetail.interaction_info?.comment_count || noteCard.comment_count || 0,
                        share_count: noteDetail.interaction_info?.share_count || noteCard.share_count || 0,
                        author_id: userId,
                        author_name: noteCard.user?.nickname || '',
                        avatar: noteCard.user?.avatar || '',
                        note_url: `https://www.xiaohongshu.com/explore/${noteId}`,
                        type: noteDetail.type || 'normal',
                        video_url: videoUrl,
                        cover_url: noteDetail.images?.info_list?.[0]?.url || noteCard.cover?.url_default || '',
                        is_video: !!videoUrl  // 添加明确的视频标识
                    });
                }
            } catch (e) {
                // 使用搜索结果中的基础信息
                results.push({
                    note_id: noteId,
                    title: noteCard.title || '',
                    desc: noteCard.desc || '',
                    liked_count: noteCard.liked_count || 0,
                    collected_count: noteCard.collected_count || 0,
                    comment_count: noteCard.comment_count || 0,
                    share_count: noteCard.share_count || 0,
                    author_id: userId,
                    author_name: noteCard.user?.nickname || '',
                    avatar: noteCard.user?.avatar || '',
                    note_url: `https://www.xiaohongshu.com/explore/${noteId}`,
                    type: noteCard.type || 'normal',
                    video_url: '',
                    cover_url: noteCard.cover?.url_default || '',
                    is_video: false
                });
            }
        }

        return { notes: results };

    } finally {
        // 关闭浏览器 - 使用 close() 方法
        await collector.close();
    }
}

// 执行搜索
const keyword = process.argv[2];
const limit = parseInt(process.argv[3]) || 20;

searchNotes(keyword, limit)
    .then(result => {
        console.log(JSON.stringify(result));
    })
    .catch(error => {
        console.error(JSON.stringify({ error: error.message, stack: error.stack }));
        process.exit(1);
    });
