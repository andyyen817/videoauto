# 小红书创作者数据获取工具 - 详细实现文档

## 项目概述

### 功能说明
**实现：**
1. 根据关键词搜索相关帖子
2. 提取创作者详细信息（昵称、粉丝数、关注数等）
3. 获取创作者的所有帖子
4. 下载帖子的图片和视频（包括封面图和视频文件）
5. 获取帖子的评论数据
6. 将数据保存为 JSON 格式
---

## 执行方式

### 基本命令格式

```bash
cd Get_Creator/RedBook
node get_creator_id.js [选项]
```

### 命令行参数

| 参数 | 简写 | 说明 | 示例 |
|------|------|------|------|
| `--keyword` | `-k` | 搜索关键词（搜索模式） | `--keyword "舞蹈"` |
| `--creator-id` | - | 直接爬取指定创作者ID | `--creator-id "64ec7db3000000000101053e"` |
| `--max-creators` | `-c` | 最大创作者数量（搜索模式） | `--max-creators 5` |
| `--max-posts` | `-p` | 每个创作者最大帖子数 | `--max-posts 10` |
| `--max-comments` | `-m` | 每个帖子最大评论数 | `--max-comments 20` |

### 使用示例

#### 1. 搜索模式（按关键词搜索创作者）

```bash
# 搜索 "舞蹈" 相关创作者，最多 5 个，每人最多 10 个帖子
node get_creator_id.js --keyword "舞蹈" --max-creators 5 --max-posts 10

# 搜索 "宠物仓鼠" 相关内容
node get_creator_id.js -k "宠物仓鼠" -c 3 -p 20 -m 50
```

#### 2. 直接爬取模式（按创作者ID）

```bash
# 爬取指定创作者的所有帖子
node get_creator_id.js --creator-id "64ec7db3000000000101053e" --max-posts 100
```


## 完整实现流程
### 详细步骤说明
#### 1: 浏览器启动与登录检测
```javascript
async launchBrowser() {
    this.browser = await chromium.launch({
        headless: CONFIG.HEADLESS,
        args: ['--start-maximized']
    });

    // 注入反检测脚本
    this.context = await this.browser.newContext();
    const page = await this.context.newPage();

    // 加载 stealth.min.js 防止被识别为自动化脚本
    await page.addInitScript({
        path: path.join(__dirname, 'stealth.min.js')
    });

    // 加载保存的 Cookie
    await this.loadCookies();

    // 检测登录状态
    await this.checkLogin();
}
```

#### 2: 搜索笔记（搜索模式）

```javascript
async searchNotes(keyword, maxCount) {
    // 1. 访问搜索页面
    await this.page.goto(`${CONFIG.INDEX_URL}/search_result?keyword=${keyword}`);

    // 2. 从页面提取 __INITIAL_STATE__ 数据
    const state = await this.page.evaluate(() => {
        return window.__INITIAL_STATE__;
    });

    // 3. 调用搜索 API
    const apiUrl = `${CONFIG.API_HOST}/api/sns/web/v1/search/notes`;
    const response = await this.page.request.fetch(apiUrl, {
        method: 'POST',
        headers: this.generateHeaders(),
        body: JSON.stringify({
            keyword: keyword,
            page: 1,
            page_size: 20,
            search_id: this.getSearchId(),
            sort: 'general'
        })
    });

    return await response.json();
}
```

#### 3: 获取帖子详情
```javascript
async getNoteDetail(noteId, xsecToken, xsecSource) {
    // 1：使用 Feed API
    try {
        const apiUrl = `${CONFIG.API_HOST}/api/sns/web/v1/feed`;
        const response = await this.page.request.fetch(apiUrl, {
            method: 'POST',
            headers: this.generateHeaders(),
            body: JSON.stringify({
                source_note_id: noteId,
                image_formats: ['jpg', 'webp', 'avif'],
                extra: { need_body_topic: 1 },
                xsec_source: xsecSource,
                xsec_token: xsecToken
            })
        });

        if (response.ok()) {
            return await response.json();
        }
    } catch (e) {
        console.log('Feed API 调用失败，尝试从 HTML 获取...');
    }

    // 2：从 HTML 页面提取（降级方案）
    return await this.getNoteByIdFromHtml(noteId, xsecSource, xsecToken);
}
```
#### 4: 从 HTML 提取数据
```javascript
extractNoteDetailFromHtml(noteId, html) {
    // 1. 使用正则提取 __INITIAL_STATE__
    const match = html.match(/window\.__INITIAL_STATE__\s*=\s*({.+?})<\/script>/s);
    let state = match[1].replace(/:undefined/g, ':null');
    // 2. 解析 JSON
    const noteDict = JSON.parse(state);
    // 3. 从 noteDetailMap 中提取笔记数据
    let note = noteDict?.note?.note_detail_map?.[noteId]?.note ||
                  noteDict?.note?.noteDetailMap?.[noteId]?.note;

    // 4. 提取关键字段
    if (note) {
        // 图片列表
        const imageList = note.image_list || note.imageList;
        note.image_list = imageList;

        // 视频数据
        if (note.video) {
            // video 字段已存在于 note 对象中
        }

        note.type = note.type || 'normal';
        if (note.video) {
            note.type = 'video'; 
        }
    }

    return note;
}
```

#### 5: 媒体文件下载

##### 5.1 图片下载
```javascript
async getNoteImages(noteItem, client, noteTitle) {
    const imageList = noteItem.image_list || [];

    let picNum = 0;
    for (const pic of imageList) {
        const url = pic.url || pic.urlDefault;

        // 下载图片内容
        const content = await client.getNoteMedia(url);

        // 保存图片
        const extensionFileName = `${picNum}.jpg`;
        await this.updateXhsNoteImage(noteId, content, extensionFileName, noteTitle);
        picNum++;
    }
}
```

##### 5.2 视频下载

```javascript
getVideoUrlArr(noteItem) {
    // 1. 检查笔记类型
    if (noteItem.type !== 'video') {
        return [];
    }

    // 2. 获取 video 字段
    const video = noteItem.video;
    if (!video) {
        return [];
    }

    // 3. 获取无水印视频
    const consumer = video.consumer;
    let originVideoKey = '';

    if (consumer) {
        originVideoKey = consumer.origin_video_key || consumer.originVideoKey || '';
    }

    if (originVideoKey !== '') {
        return [`http://sns-video-bd.xhscdn.com/${originVideoKey}`];
    }

    // 4. 降级：使用有水印视频
    const media = video.media;
    if (media && media.stream) {
        const videos = media.stream.h264;

        if (Array.isArray(videos)) {
            // 使用 masterUrl (驼峰命名) 
            return videos
                .map(v => v.masterUrl || v.master_url || v.url || '')
                .filter(Boolean);
        }
    }
    return [];
}
```

#### 6: 保存文件
```javascript
async storeImage(noticeId, picContent, extensionFileName, noteTitle) {
    // noteTitle 
    const safeTitle = safeFilename(noteTitle || noticeId);
    const ext = path.extname(extensionFileName) || '.jpg';
    const seq = path.basename(extensionFileName, ext);
    const fileName = `${safeTitle}_${seq}${ext}`;
    const saveFileName = path.join(this.imageStorePath, fileName);
    ensureDir(this.imageStorePath);

    // 保存文件
    fs.writeFileSync(saveFileName, picContent);
    console.log(`[DataStorage.storeImage] save image ${saveFileName} success ...`);
}

async storeVideo(noticeId, videoContent, extensionFileName, noteTitle) {
    const safeTitle = safeFilename(noteTitle || noticeId);
    const ext = path.extname(extensionFileName) || '.mp4';
    const seq = path.basename(extensionFileName, ext);
    const fileName = `${safeTitle}_${seq}${ext}`;
    const saveFileName = path.join(this.videoStorePath, fileName);

    // 保存
    fs.writeFileSync(saveFileName, videoContent);
    console.log(`[DataStorage.storeVideo] save video ${saveFileName} success ...`);
}
```
---

## 输出文件目录
```
Get_Creator/
├── RedBook/
│   ├── get_creator_id.js           # 主程序
│   ├── stealth.min.js              # 反检测脚本
│   ├── package.json                # 依赖配置
│   └── .xhs_cookies.json          # 保存的 Cookie
├── creator_detail/
│   └── RedBook/                    # JSON 数据目录
│       ├── 育空狼小孩_狼.json
│       ├── zzzzz_狼.json
│       └── ...
└── creator_resource/
    └── RedBook/                    # 媒体文件目录
        ├── 经济上行的感觉回来了《ZOO》教学_0.mp4
        ├── 经济上行的感觉回来了《ZOO》教学_0.jpg
        ├── 当发条人去参加舞蹈比赛_0.mp4
        ├── 当发条人去参加舞蹈比赛_0.jpg
        └── ...
```