const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec, execFile, spawn } = require('child_process');
const yaml = require('js-yaml');

// ==================== 一键发布功能修复 ====================
const {
    handleGetMaterialsForProject_FIXED,
    handleXHSSearchAndDownload_FIXED,
    handleGenerateMixedVideo_FIXED
} = require('./server-fixes.js');
const { EdgeTTS } = require('./edge-tts.js');
const edgeTTS = new EdgeTTS();
const { EnhancedEdgeTTS } = require('./edge-tts-enhanced.js');
const enhancedEdgeTTS = new EnhancedEdgeTTS();  // 🎙️ EasyVoice 改进版 Edge TTS
const { SystemTTS } = require('./system-tts.js');
const systemTTS = new SystemTTS();  // 🎙️ 系统TTS - 备选方案
const { PaddleSpeechTTS } = require('./paddlespeech-tts.js');
const paddleSpeechTTS = new PaddleSpeechTTS();  // 🎙️ PaddleSpeech TTS - 首选方案（高质量中文）
const iconv = require('iconv-lite');

// 🔑 小红书二维码服务
const { getXHSQRService } = require('./xhs-qr-service.js');
const xhsQRService = getXHSQRService();

// 修复 __dirname - 获取脚本所在目录的绝对路径
if (__dirname === '.') {
    __dirname = path.resolve(process.cwd(), path.dirname('server.js'));
}

// Text Splitter for video segments
const TextSplitter = require('./utils/text-splitter.js');

// ==================== 小红书爬虫服务 ====================
// XHS crawler service (ES Module - loaded dynamically)
let xhsService = null;
let xhsTaskManager = null;

// 动态加载 XHS 爬虫服务
async function initXHSService() {
    try {
        const module = await import('./xhs-crawler/xhs-service.js');
        xhsService = module.default;
        const taskModule = await import('./xhs-crawler/xhs-task-manager.js');
        xhsTaskManager = taskModule.default;
        console.log('✅ XHS 爬虫服务已加载');
    } catch (error) {
        console.log('⚠️ XHS 爬虫服务加载失败:', error.message);
    }
}

// 在服务器启动时初始化
initXHSService();

// ==================== 小红书二维码服务 ====================

// 将 exec 包装为 Promise
function execPromise(command, options = {}) {
    return new Promise((resolve, reject) => {
        exec(command, { maxBuffer: 50 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
            if (error) {
                reject(error);
            } else {
                resolve({ stdout, stderr });
            }
        });
    });
}



// 🔒 固定端口配置：AI营销系统端口
const FORBIDDEN_PORTS = [3000, 3001, 3002, 3003, 5000, 5001, 5002, 5003, 8000, 8080, 8081, 8100];
const PORT = 8200; // AI营销系统后端端口

// 读取配置文件
function loadConfig() {
    try {
        const configPath = path.join(__dirname, 'env.yaml');
        console.log(`🔍 尝试加载配置文件: ${configPath}`);
        console.log(`   文件是否存在: ${fs.existsSync(configPath)}`);
        
        if (!fs.existsSync(configPath)) {
            console.error('❌ 配置文件不存在!');
            return {};
        }
        
        const fileContents = fs.readFileSync(configPath, 'utf8');
        console.log(`   文件大小: ${fileContents.length} 字节`);
        console.log(`   文件内容前100字符: ${fileContents.substring(0, 100)}`);
        
        const config = yaml.load(fileContents);
        console.log(`   解析结果类型: ${typeof config}`);
        console.log(`   解析结果键: ${config ? Object.keys(config).join(', ') : '无'}`);
        
        return config;
    } catch (error) {
        console.error('❌ 读取配置文件失败:', error.message);
        console.error('   错误堆栈:', error.stack);
        return {};
    }
}

const config = loadConfig();

// 🔧 配置文件加载检查
console.log('\n========================================');
console.log('🔧 配置文件加载检查');
console.log('========================================');
console.log(`config 类型: ${typeof config}`);
console.log(`config 键数量: ${Object.keys(config || {}).length}`);

if (!config || Object.keys(config).length === 0) {
    console.error('❌ 配置文件加载失败或为空!');
    console.error('   请检查 env.yaml 文件是否存在');
    console.error('   路径:', path.join(__dirname, 'env.yaml'));
} else {
    console.log('✅ 配置文件加载成功');
    console.log(`   Gemini-API-KEY: ${config['Gemini-API-KEY'] ? '已配置 ✓' : '未配置 ✗'}`);
    console.log(`   Gemini-BASE-URL: ${config['Gemini-BASE-URL'] || '使用默认'}`);
    console.log(`   Gemini-MODEL: ${config['Gemini-MODEL'] || '使用默认'}`);
}
console.log('========================================\n');

// ==================== Gemini API 集成 ====================

/**
 * 调用 Gemini API 分析图像
 */
async function analyzeImageWithGemini(imagePath) {
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
    const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';
    
    if (!apiKey) {
        console.log('⚠️ Gemini API Key 未配置，使用规则标注');
        return null;
    }
    
    try {
        // 读取图像并转为 base64
        const imageBuffer = fs.readFileSync(imagePath);
        const base64Image = imageBuffer.toString('base64');
        const mimeType = 'image/jpeg';
        
        const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;
        
        const requestBody = {
            contents: [{
                parts: [
                    {
                        text: `分析这张视频截图，进行多维度分析。

1. 主要类别（从以下选择）：
   产品展示、使用场景、细节特写、真人出镜、环境展示、效果对比、包装展示、配件展示、功能演示、用户体验

2. 情绪氛围：温馨、激动、专业、轻松、紧张、愉悦、严肃、活力

3. 色调风格：暖色调、冷色调、中性色调、高对比、柔和、明亮、暗调

4. 动作类型：静态展示、动态演示、人物互动、产品操作、场景切换

5. 场景元素：室内、户外、厨房、办公室、客厅、卧室、浴室、商场、自然风景、工厂、实验室

6. 适合的营销场景：开箱、测评、教程、种草、对比、科普、故事、促销

7. 关键词标签：提取3-5个描述画面内容的关键词

请以 JSON 格式返回：
{
  "primary": "主要类别",
  "confidence": 0.85,
  "secondary": "次要类别",
  "description": "简短描述（20字以内）",
  "emotion": "情绪氛围",
  "colorTone": "色调风格",
  "action": "动作类型",
  "sceneElements": ["场景元素1", "场景元素2"],
  "suitableFor": ["适合场景1", "适合场景2"],
  "keywords": ["关键词1", "关键词2", "关键词3"]
}`
                    },
                    {
                        inline_data: {
                            mime_type: mimeType,
                            data: base64Image
                        }
                    }
                ]
            }],
            generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 500
            }
        };
        
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'x-goog-api-key': apiKey,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(requestBody),
            timeout: 30000
        });
        
        if (!response.ok) {
            throw new Error(`Gemini API 错误: ${response.status}`);
        }
        
        const result = await response.json();
        
        if (result.candidates && result.candidates[0]?.content?.parts?.[0]?.text) {
            const text = result.candidates[0].content.parts[0].text;
            
            // 尝试解析 JSON
            const jsonMatch = text.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                try {
                    const jsonStr = fixJsonString(jsonMatch[0]);
                    const parsed = JSON.parse(jsonStr);
                    // 确保所有字段都存在
                    return {
                        primary: parsed.primary || '产品展示',
                        confidence: parsed.confidence || 0.5,
                        secondary: parsed.secondary || '',
                        description: parsed.description || '',
                        emotion: parsed.emotion || '专业',
                        colorTone: parsed.colorTone || '中性色调',
                        action: parsed.action || '静态展示',
                        sceneElements: parsed.sceneElements || [],
                        suitableFor: parsed.suitableFor || [],
                        keywords: parsed.keywords || []
                    };
                } catch (e) {
                    // 解析失败，返回基础信息
                    return { 
                        primary: '产品展示', 
                        confidence: 0.5, 
                        description: text.substring(0, 50),
                        emotion: '专业',
                        colorTone: '中性色调',
                        action: '静态展示',
                        sceneElements: [],
                        suitableFor: [],
                        keywords: []
                    };
                }
            }
        }
        
        return null;
    } catch (error) {
        console.error('Gemini API 调用失败:', error.message);
        return null;
    }
}

/**
 * 🆕 分析数字人图片内容
 * 用于上传数字人图片时,识别人物特征和适合场景
 */
async function analyzeDigitalHumanImage(imagePath) {
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
    const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';
    
    if (!apiKey) {
        console.log('⚠️ Gemini API Key 未配置，跳过AI分析');
        return {
            gender: '未知',
            ageGroup: '未知',
            appearance: '无法识别',
            temperament: [],
            suitableScenes: [],
            description: '数字人图片'
        };
    }
    
    try {
        // 读取图片并转换为base64
        const imageBuffer = fs.readFileSync(imagePath);
        const base64Image = imageBuffer.toString('base64');
        const mimeType = 'image/jpeg';
        
        const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;
        
        const prompt = `请详细分析这张数字人图片,提取以下信息:

1. 性别: 男/女/未知
2. 年龄段: 青年(18-35)/中年(36-55)/老年(56+)/未知
3. 外貌特征: 描述服装风格、发型、整体形象(20字以内)
4. 气质特点: 从以下选择2-3个: 专业、亲和、权威、活力、温和、严肃、时尚、传统、知性、阳光
5. 适合的视频场景类型: 从以下选择2-3个: 科技产品、生活用品、教育培训、养生健康、商务办公、美妆时尚、母婴育儿、家居装修、美食烹饪、运动健身
6. 完整描述: 用一句话(30字以内)描述这个数字人的整体特征

请以JSON格式返回:
{
  "gender": "男/女/未知",
  "ageGroup": "青年/中年/老年/未知",
  "appearance": "外貌特征描述",
  "temperament": ["特点1", "特点2"],
  "suitableScenes": ["场景1", "场景2"],
  "description": "完整的一句话描述"
}`;

        const requestBody = {
            contents: [{
                parts: [
                    { text: prompt },
                    {
                        inline_data: {
                            mime_type: mimeType,
                            data: base64Image
                        }
                    }
                ]
            }],
            generationConfig: {
                temperature: 0.3,
                maxOutputTokens: 500
            }
        };
        
        console.log(`🤖 调用 Gemini 分析数字人图片...`);
        
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'x-goog-api-key': apiKey,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(requestBody),
            timeout: 30000
        });
        
        if (!response.ok) {
            throw new Error(`Gemini API 错误: ${response.status}`);
        }
        
        const result = await response.json();
        
        if (result.candidates && result.candidates[0]?.content?.parts?.[0]?.text) {
            const text = result.candidates[0].content.parts[0].text;
            console.log(`📝 AI 返回: ${text.substring(0, 200)}...`);
            
            // 解析JSON
            const jsonMatch = text.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                try {
                    const parsed = JSON.parse(jsonMatch[0]);
                    console.log(`✅ AI分析成功:`, parsed);
                    return {
                        gender: parsed.gender || '未知',
                        ageGroup: parsed.ageGroup || '未知',
                        appearance: parsed.appearance || '无法识别',
                        temperament: Array.isArray(parsed.temperament) ? parsed.temperament : [],
                        suitableScenes: Array.isArray(parsed.suitableScenes) ? parsed.suitableScenes : [],
                        description: parsed.description || '数字人图片'
                    };
                } catch (e) {
                    console.error('❌ JSON解析失败:', e);
                }
            }
        }
        
        // 如果解析失败,返回默认值
        return {
            gender: '未知',
            ageGroup: '未知',
            appearance: '无法识别',
            temperament: [],
            suitableScenes: [],
            description: '数字人图片'
        };
        
    } catch (error) {
        console.error('❌ 数字人图片分析失败:', error);
        return {
            gender: '未知',
            ageGroup: '未知',
            appearance: '分析失败',
            temperament: [],
            suitableScenes: [],
            description: '数字人图片'
        };
    }
}

/**
 * 调用 Gemini API 生成营销标题
 * 使用 JSON 格式返回，避免 Gemini 3 模型思考过程干扰
 */
async function generateTitlesWithGemini(videoAnalysis, productInfo, platform, count = 10) {
    // 🔧 修复：检查 config 对象是否存在
    if (!config || typeof config !== 'object') {
        console.error('❌ config 对象未定义或无效');
        return null;
    }
    
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
    const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';
    
    const titleCount = count || 10;
    
    console.log(`\n🔧 generateTitlesWithGemini 被调用`);
    console.log(`   API Key: ${apiKey ? '已配置' : '未配置'}`);
    console.log(`   Model: ${model}`);
    console.log(`   请求标题数量: ${titleCount}`);
    
    if (!apiKey) {
        console.log(`   ⚠️ API Key 未配置，返回 null`);
        return null;
    }
    
    try {
        const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;
        
        const platformStyle = {
            'douyin': '抖音风格：简短有力、吸引眼球、带有悬念或反转',
            'xiaohongshu': '小红书风格：真诚分享、种草推荐、带有emoji',
            'shipinhao': '视频号风格：正式专业、信息丰富',
            'kuaishou': '快手风格：接地气、真实感、生活化',
            'bilibili': 'B站风格：年轻化、有趣、知识性'
        };
        
        // 从 videoAnalysis 中提取完整信息
        const topic = videoAnalysis?.topic || '';
        const detailedProductInfo = videoAnalysis?.productInfo || productInfo || '';
        const targetAudience = videoAnalysis?.targetAudience || '';
        const contentDirection = videoAnalysis?.contentDirection || '';
        
        // 生成标题占位符列表
        const titlePlaceholders = Array.from({length: titleCount}, (_, i) => `"标题${i+1}"`).join(', ');
        
        const requestBody = {
            contents: [{
                parts: [{
                    text: `你是一个专业的短视频营销标题专家。请根据以下产品信息，生成${titleCount}个吸引人的营销视频标题。

【产品/主题名称】：${topic || productInfo || '未知产品'}
【产品详细信息】：${detailedProductInfo || '无详细信息'}
【目标用户画像】：${targetAudience || '通用用户'}
【内容方向】：${contentDirection || '产品推广'}
【目标平台】：${platform || 'douyin'}
【平台风格要求】：${platformStyle[platform] || platformStyle['douyin']}

生成要求：
1. 标题必须与产品直接相关
2. 每个标题8-18个中文字
3. 适合${platform || '抖音'}平台风格
4. 包含产品卖点或用户痛点
5. 🆕 每个标题必须有明显差异,从不同角度切入:
   - 痛点型(强调问题): 如"还在喝含微塑料的水?"
   - 解决方案型(强调效果): 如"99.9%过滤微塑料"
   - 对比型(与竞品对比): 如"普通净水器vs去微塑料净水器"
   - 疑问型(引发好奇): 如"为什么医生都推荐这款净水器?"
   - 数据型(用数字说话): 如"0.1微米精度拦截"
   - 场景型(使用场景): 如"给宝宝最安全的饮用水"
   - 情感型(情感共鸣): 如"守护家人健康从一杯水开始"
   - 权威型(专家推荐): 如"环保专家力荐"
   - 优惠型(促销信息): 如"限时优惠"
   - 故事型(用户故事): 如"用了3个月的真实感受"

⚠️ 输出格式要求（非常重要）：
请只返回一个 JSON 对象，格式如下：
{"titles": [${titlePlaceholders}]}

不要返回任何其他内容，只返回这个 JSON 对象。`
                }]
            }],
            generationConfig: {
                temperature: 0.9,  // 🔧 提高温度,增加多样性
                maxOutputTokens: 10000,
                topP: 0.95,        // 🆕 添加topP参数
                topK: 40           // 🆕 添加topK参数
            }
        };
        
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'x-goog-api-key': apiKey,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(requestBody),
            timeout: 30000
        });
        
        if (!response.ok) {
            throw new Error(`Gemini API 错误: ${response.status}`);
        }
        
        const result = await response.json();
        
        if (result.candidates && result.candidates[0]?.content?.parts) {
            const parts = result.candidates[0].content.parts;
            
            // 获取所有文本内容
            let allText = '';
            for (const part of parts) {
                if (part.text) {
                    allText += part.text;
                }
            }
            
            console.log(`   📝 AI 原始返回 (${allText.length} 字符):\n${allText.substring(0, 500)}...`);
            
            // 方法1：尝试提取并解析 JSON
            try {
                // 先尝试提取 JSON 对象
                const jsonMatch = allText.match(/\{[\s\S]*?"titles"[\s\S]*?\[[\s\S]*?\][\s\S]*?\}/);
                if (jsonMatch) {
                    console.log(`   🔍 找到 JSON 结构，长度: ${jsonMatch[0].length}`);
                    try {
                        const jsonStr = fixJsonString(jsonMatch[0]);
                        const jsonData = JSON.parse(jsonStr);
                        if (jsonData.titles && Array.isArray(jsonData.titles)) {
                            const titles = jsonData.titles
                                .filter(t => typeof t === 'string' && t.length > 3)
                                .slice(0, titleCount);
                            console.log(`   ✅ JSON 解析成功: ${titles.length} 个标题`);
                            return titles;
                        }
                    } catch (parseError) {
                        console.log(`   ⚠️ JSON 解析失败: ${parseError.message}`);
                        console.log(`   📋 JSON 内容: ${jsonMatch[0].substring(0, 200)}...`);
                    }
                }
            } catch (matchError) {
                console.log(`   ⚠️ JSON 匹配失败: ${matchError.message}`);
            }
            
            // 方法2：尝试提取 titles 数组
            try {
                const arrayMatch = allText.match(/"titles"\s*:\s*\[([\s\S]*?)\]/);
                if (arrayMatch) {
                    console.log(`   🔍 找到 titles 数组`);
                    // 提取数组中的字符串
                    const arrayContent = arrayMatch[1];
                    const titleMatches = arrayContent.match(/"([^"]+)"/g);
                    if (titleMatches) {
                        const titles = titleMatches
                            .map(t => t.replace(/^"|"$/g, ''))
                            .filter(t => t.length > 3)
                            .slice(0, titleCount);
                        console.log(`   ✅ 数组提取成功: ${titles.length} 个标题`);
                        return titles;
                    }
                }
            } catch (arrayError) {
                console.log(`   ⚠️ 数组提取失败: ${arrayError.message}`);
            }
            
            // 方法3：回退到换行分割（兼容旧模型）
            console.log(`   🔄 尝试换行分割...`);
            const lines = allText.split('\n');
            const titles = [];
            
            for (let line of lines) {
                // 清理行：移除编号、标记、多余空格
                let cleaned = line
                    .replace(/^[\d\.\-\*\s]+/, '')  // 移除开头的编号
                    .replace(/^["']|["']$/g, '')    // 移除首尾引号
                    .trim();
                
                // 过滤条件：长度合适，不包含 JSON 符号，不是空行
                if (cleaned.length >= 5 && 
                    cleaned.length <= 60 && 
                    !cleaned.includes('{') && 
                    !cleaned.includes('}') &&
                    !cleaned.includes('[') &&
                    !cleaned.includes(']') &&
                    !cleaned.includes('titles') &&
                    !cleaned.match(/^(生成要求|输出格式|注意)/)) {
                    titles.push(cleaned);
                    if (titles.length >= titleCount) break;
                }
            }
            
            if (titles.length > 0) {
                console.log(`   ✅ 换行分割成功: ${titles.length} 个标题`);
                console.log(`   📋 返回的标题:`, titles);
                return titles;
            }
            
            console.log(`   ❌ 所有解析方法都失败了`);
        }
        
        console.log(`   ⚠️ 函数即将返回 null`);
        return null;
    } catch (error) {
        console.error(`   ❌ 异常: ${error.message}`);
        console.error(error.stack);
        return null;
    }
}

/**
 * 调用 Gemini API 分析项目主题，生成项目设置建议
 */
async function analyzeTopicWithGemini(topic) {
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
    const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';
    
    if (!apiKey) {
        throw new Error('Gemini API Key 未配置');
    }
    
    try {
        const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;
        
        const requestBody = {
            contents: [{
                parts: [{
                    text: `你是一个专业的短视频内容策划专家。用户想要制作关于「${topic}」的短视频内容。

请分析这个主题，并提供以下建议：

1. 目标用户画像：描述最可能对这个主题感兴趣的观众群体（年龄、职业、兴趣、痛点等）

2. 视频内容方向：建议的视频内容风格和方向（如科普讲解、情感共鸣、实用教程等）

3. 产品信息/产品特点：根据主题分析可能的产品核心卖点和特点
   - 如果是产品类主题，列出产品的核心功能、优势、差异化卖点
   - 如果是非产品类主题（如科普、教程），描述内容的核心价值和亮点
   - 用简洁有力的语言描述，便于营销使用

4. 需要的素材类型：列出制作这类视频需要的素材类型
   - 请提供 10-15 个具体的素材类型
   - 包含通用类型（如：产品展示、真人出镜、数据图表、专家访谈）
   - 也包含主题相关的特定类型（根据主题特点定制）
   - 每个类型用简洁的词语描述（5-15个字）

5. 推荐发布平台：根据内容特点推荐最适合的1-3个平台

请以 JSON 格式返回，格式如下：
{
    "targetAudience": "目标用户画像描述（2-3句话）",
    "contentDirection": "视频内容方向描述（2-3句话）",
    "productInfo": "产品核心卖点和特点描述（2-4句话，包含关键卖点）",
    "materialTypes": ["素材类型1", "素材类型2", "素材类型3", ...],
    "recommendedPlatforms": ["平台1", "平台2"]
}

注意：
- 平台只能从以下选项中选择：抖音、小红书、B站、视频号、YouTube、快手
- 素材类型要具体实用，10-15个为宜，不要太笼统
- productInfo 要突出核心卖点，便于后续营销视频制作
- 回答要专业且接地气`
                }]
            }],
            generationConfig: {
                temperature: 0.7,
                maxOutputTokens: 4000
            }
        };
        
        console.log('📤 调用 Gemini 分析主题...');
        
        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'x-goog-api-key': apiKey,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(requestBody)
        });
        
        if (!response.ok) {
            const errorText = await response.text();
            console.error('Gemini API 错误响应:', errorText);
            throw new Error(`Gemini API 错误: ${response.status}`);
        }
        
        const result = await response.json();
        console.log('📥 Gemini 返回结果');
        
        if (result.candidates && result.candidates[0]?.content?.parts) {
            const parts = result.candidates[0].content.parts;
            
            // 查找非思考过程的文本部分（gemini-3-flash-preview 可能包含 thought 部分）
            let text = '';
            for (const part of parts) {
                if (part.text && !part.thought) {
                    text = part.text;
                    break;
                }
            }
            
            // 如果没找到，使用第一个文本
            if (!text && parts[0]?.text) {
                text = parts[0].text;
            }
            
            console.log('📝 AI 返回文本长度:', text.length);
            console.log('📝 AI 返回文本 (前500字符):', text.substring(0, 500));
            console.log('📝 AI 返回文本 (后200字符):', text.substring(text.length - 200));
            
            // 尝试解析 JSON
            try {
                const fixedText = fixJsonString(text);
                const parsed = JSON.parse(fixedText);
                console.log('✅ 主题分析成功');
                return parsed;
            } catch (parseError) {
                console.log('⚠️ 直接解析失败:', parseError.message);
                
                // 尝试从文本中提取 JSON
                const jsonMatch = text.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                    console.log('📝 提取的 JSON 长度:', jsonMatch[0].length);
                    try {
                        const jsonStr = fixJsonString(jsonMatch[0]);
                        const parsed = JSON.parse(jsonStr);
                        console.log('✅ 主题分析成功（从文本提取）');
                        return parsed;
                    } catch (e) {
                        console.error('❌ JSON 解析失败:', e.message);
                        console.error('📋 提取的 JSON:', jsonMatch[0].substring(0, 1000));
                    }
                }
                
                // 最后尝试：手动构建默认响应
                console.log('⚠️ 尝试使用默认响应...');
                return {
                    targetAudience: "关注健康生活的消费者群体",
                    contentDirection: "科普讲解与产品展示相结合",
                    materialTypes: [
                        "产品展示", "功能演示", "科普讲解", "数据图表", 
                        "专家访谈", "用户反馈", "使用场景", "效果对比",
                        "真人出镜", "品牌宣传", "教程演示", "对比测试"
                    ],
                    recommendedPlatforms: ["抖音", "小红书", "B站"]
                };
            }
        }
        
        console.error('❌ 响应格式异常:', JSON.stringify(result).substring(0, 500));
        throw new Error('AI 返回结果格式异常');
    } catch (error) {
        console.error('❌ 分析主题失败:', error.message);
        throw error;
    }
}

// ==================== 环境检测 ====================
function isHeadlessEnvironment() {
    if (process.env.HEADLESS === '1' || process.env.DISABLE_FOLDER_OPEN === '1') {
        return true;
    }

    try {
        // 常见容器标识文件
        if (fs.existsSync('/.dockerenv') || fs.existsSync('/run/.containerenv')) {
            return true;
        }
    } catch (error) {
        return true;
    }

    // Linux 无显示变量时大概率没有桌面
    if (process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
        return true;
    }

    return false;
}

// 下载文件辅助函数
function downloadFile(url, dest) {
    return new Promise((resolve, reject) => {
        const file = fs.createWriteStream(dest);
        https.get(url, (response) => {
            response.pipe(file);
            file.on('finish', () => {
                file.close(resolve);
            });
        }).on('error', (err) => {
            fs.unlink(dest, () => {}); // 删除失败的文件
            reject(err);
        });
    });
}

// MIME类型映射
const MIME_TYPES = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon'
};

// 项目数据目录
const PROJECTS_ROOT = path.join(__dirname, 'data', 'projects');

// 确保项目目录存在
if (!fs.existsSync(PROJECTS_ROOT)) {
    fs.mkdirSync(PROJECTS_ROOT, { recursive: true });
}

const server = http.createServer((req, res) => {
    // 处理CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    console.log(`${req.method} ${req.url}`);

    // ==================== 项目管理 API ====================
    
    // 获取项目列表（从服务器目录扫描）
    if (req.url === '/api/projects/list' && req.method === 'GET') {
        handleProjectsList(req, res);
        return;
    }
    
    // 创建新项目
    if (req.url === '/api/projects/create' && req.method === 'POST') {
        handleProjectCreate(req, res);
        return;
    }
    
    // 删除项目
    if (req.url.startsWith('/api/projects/delete') && req.method === 'DELETE') {
        handleProjectDelete(req, res);
        return;
    }
    
    // 更新项目设置
    if (req.url === '/api/projects/update-settings' && req.method === 'POST') {
        handleProjectUpdateSettings(req, res);
        return;
    }

    // 处理API请求 - 保存文案文件
    if (req.url === '/api/save-copywriting' && req.method === 'POST') {
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                const { projectPath, ttsData, imageData } = data;
                
                // 创建文案文件夹
                const copywritingFolder = path.join(projectPath, '文案');
                
                if (!fs.existsSync(copywritingFolder)) {
                    fs.mkdirSync(copywritingFolder, { recursive: true });
                }
                
                // 保存TTS文案
                const ttsFilePath = path.join(copywritingFolder, 'TTS文案.json');
                fs.writeFileSync(ttsFilePath, JSON.stringify(ttsData, null, 2), 'utf-8');
                
                // 保存图像文案
                const imageFilePath = path.join(copywritingFolder, '图像文案.json');
                fs.writeFileSync(imageFilePath, JSON.stringify(imageData, null, 2), 'utf-8');
                
                // 保存完整数据
                const fullDataPath = path.join(copywritingFolder, '完整数据.json');
                fs.writeFileSync(fullDataPath, JSON.stringify({ TTS文案: ttsData, 图像文案: imageData }, null, 2), 'utf-8');
                
                console.log(`✅ 文案已保存到: ${copywritingFolder}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: true, 
                    message: '文案保存成功',
                    path: copywritingFolder 
                }));
                
            } catch (error) {
                console.error('❌ 保存文案失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `保存失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 生成TTS（同步）
    if (req.url === '/api/generate-tts' && req.method === 'POST') {
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { projectPath, apiKey, promptAudioUrl, promptText, inputs, emoText, useEmoText } = data;
                
                // 构建请求体
                const requestBody = {
                    input: inputs,
                    model: 'IndexTTS-2',
                    prompt_audio_url: promptAudioUrl,
                    prompt_text: promptText,
                    voice: 'alloy',
                    use_emo_text: useEmoText
                };
                
                // 只有在useEmoText为true时才添加emo_text字段
                if (useEmoText && emoText) {
                    requestBody.emo_text = emoText;
                }
                
                console.log('🎙️ 开始生成TTS...');
                
                // 调用同步TTS API
                const response = await fetch('https://ai.gitee.com/v1/audio/speech', {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${apiKey}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(requestBody)
                });
                
                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                }
                
                // 创建TTS文件夹
                const ttsFolder = path.join(projectPath, 'tts');
                if (!fs.existsSync(ttsFolder)) {
                    fs.mkdirSync(ttsFolder, { recursive: true });
                }
                
                // 创建文本文件夹
                const textFolder = path.join(ttsFolder, 'text');
                if (!fs.existsSync(textFolder)) {
                    fs.mkdirSync(textFolder, { recursive: true });
                }
                
                // 获取下一个编号
                const files = fs.readdirSync(ttsFolder).filter(f => f.match(/^\d+\.wav$/));
                const nextNumber = files.length > 0 
                    ? Math.max(...files.map(f => parseInt(f.split('.')[0]))) + 1 
                    : 1;
                
                const audioPath = path.join(ttsFolder, `${nextNumber}.wav`);
                
                // 保存音频流
                const buffer = await response.arrayBuffer();
                fs.writeFileSync(audioPath, Buffer.from(buffer));
                
                
                console.log(`✅ 音频已保存: ${audioPath}`);
                
                
                // 保存文本到 text/{nextNumber}.txt
                const textPath = path.join(textFolder, `${nextNumber}.txt`);
                fs.writeFileSync(textPath, inputs, 'utf-8');
                
                console.log(`✅ 文本已保存: ${textPath}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: true,
                    filename: `${nextNumber}.wav`,
                    message: '语音生成成功'
                }));
                
            } catch (error) {
                console.error('❌ TTS生成失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `生成失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 打开TTS文件夹
    if (req.url === '/api/open-tts-folder' && req.method === 'POST') {
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                const { projectPath } = data;
                
                const ttsFolder = path.join(projectPath, 'tts');
                
                if (!fs.existsSync(ttsFolder)) {
                    fs.mkdirSync(ttsFolder, { recursive: true });
                }

                // 无桌面环境（如 Docker）直接返回路径，避免 xdg-open 等命令失败
                if (isHeadlessEnvironment()) {
                    console.log(`🗂️ 运行在无桌面环境，已返回路径: ${ttsFolder}`);
                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: true,
                        message: '容器/无桌面环境，请在宿主机手动打开此路径',
                        path: ttsFolder
                    }));
                    return;
                }

                // 使用系统命令打开文件夹
                const command = process.platform === 'win32' 
                    ? `explorer "${ttsFolder}"` 
                    : process.platform === 'darwin'
                    ? `open "${ttsFolder}"`
                    : `xdg-open "${ttsFolder}"`;
                
                exec(command, (error) => {
                    if (error) {
                        console.error('打开文件夹失败:', error);
                    }
                });
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true }));
                
            } catch (error) {
                console.error('❌ 打开文件夹失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `打开失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 打开项目目录
    if (req.url === '/api/open-project-folder' && req.method === 'POST') {
        let body = '';

        req.on('data', chunk => {
            body += chunk.toString();
        });

        req.on('end', () => {
            try {
                const data = body ? JSON.parse(body) : {};
                const { projectPath } = data;

                if (!projectPath || typeof projectPath !== 'string') {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: false,
                        message: '无效的项目路径'
                    }));
                    return;
                }

                const resolvedPath = path.resolve(projectPath);

                if (!fs.existsSync(resolvedPath)) {
                    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: false,
                        message: '项目路径不存在'
                    }));
                    return;
                }

                if (isHeadlessEnvironment()) {
                    console.log(`🗂️ 运行在无桌面环境，已返回路径: ${resolvedPath}`);
                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: true,
                        message: '容器/无桌面环境，请在宿主机手动打开此路径',
                        path: resolvedPath
                    }));
                    return;
                }

                const command = process.platform === 'win32'
                    ? `explorer "${resolvedPath}"`
                    : process.platform === 'darwin'
                    ? `open "${resolvedPath}"`
                    : `xdg-open "${resolvedPath}"`;

                exec(command, (error) => {
                    if (error) {
                        console.error('打开项目目录失败:', error);
                    }
                });

                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true }));
            } catch (error) {
                console.error('打开项目目录失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: false,
                    message: `打开失败: ${error.message}`
                }));
            }
        });

        return;
    }

    // ========== B站字幕获取 API ==========
    if (req.url === '/api/get-bilibili-subtitle' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { url } = data;
                
                if (!url) {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ success: false, message: '请提供B站视频链接' }));
                    return;
                }
                
                console.log('🎬 获取B站字幕:', url);
                const result = await getBilibiliSubtitle(url);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify(result));
                
            } catch (error) {
                console.error('获取B站字幕失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        });
        return;
    }

    // ========== 文案生成 API (使用 Gemini) ==========
    if (req.url === '/api/generate-copywriting' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { url } = data;
                
                if (!url) {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ success: false, message: '请提供B站视频链接' }));
                    return;
                }
                
                console.log('📝 生成文案:', url);
                
                // 1. 获取字幕
                const subtitleResult = await getBilibiliSubtitle(url);
                if (!subtitleResult.success) {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ success: false, message: '获取字幕失败: ' + subtitleResult.message }));
                    return;
                }
                
                const subtitleText = subtitleResult.data.subtitleItemVoList
                    .map(item => item.text || item.withTimestamp)
                    .join('\n');
                
                // 2. 调用 Gemini 生成文案
                const copywriting = await generateCopywritingWithGemini(subtitleText, subtitleResult.data.title);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    data: copywriting
                }));
                
            } catch (error) {
                console.error('生成文案失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        });
        return;
    }

    // ========== AI 分析项目主题 API ==========
    if (req.url === '/api/analyze-project-topic' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { topic } = data;
                
                if (!topic) {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ success: false, message: '请提供项目主题' }));
                    return;
                }
                
                console.log('🤖 AI 分析项目主题:', topic);
                
                // 调用 Gemini 分析主题
                const analysisResult = await analyzeTopicWithGemini(topic);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    data: analysisResult
                }));
                
            } catch (error) {
                console.error('AI 分析主题失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        });
        return;
    }

    
    // ========== Edge TTS 免费语音合成 API ==========
    if (req.url === '/api/edge-tts/voices' && req.method === 'GET') {
        (async () => {
            try {
                // 🎙️ 返回所有可用TTS引擎的声音列表
                const systemVoices = systemTTS.getVoices();
                const edgeVoices = await enhancedEdgeTTS.getVoices();

                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    data: {
                        system: systemVoices,
                        edge: edgeVoices,
                        default: 'system'  // 默认使用系统TTS
                    }
                }));
            } catch (error) {
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        })();
        return;
    }

    if (req.url === '/api/edge-tts/synthesize' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { text, voice, rate, projectPath, ttsEngine } = data;
                if (!text) {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ success: false, message: '请提供文本' }));
                    return;
                }

                // 🎙️ TTS引擎选择：优先使用SystemTTS（免费、稳定、无需网络）
                const engine = ttsEngine || 'system'; // 默认使用系统TTS
                console.log(`TTS 合成 [${engine}]:`, text.substring(0, 30));

                let result;
                let audioFormat = 'mp3';

                if (engine === 'system') {
                    // 使用系统TTS（首选）
                    result = await systemTTS.synthesize(text, voice, { speed: rate ? (1 + rate / 100) : 1.0 });
                    audioFormat = 'wav';
                } else if (engine === 'enhanced') {
                    // 使用增强版Edge TTS（备选）
                    result = await enhancedEdgeTTS.synthesize(text, voice || 'zh-CN-XiaoxiaoNeural', { rate: rate || 0 });
                } else {
                    // 使用原版Edge TTS（备选）
                    result = await edgeTTS.synthesize(text, voice || 'zh-CN-XiaoxiaoNeural', { rate: rate || 0 });
                }

                let outputDir = projectPath ? path.join(projectPath, 'tts') : path.join(__dirname, 'tts_output');
                if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
                const timestamp = Date.now();
                const audioPath = path.join(outputDir, `${engine}_tts_${timestamp}.${audioFormat}`);
                result.toFile(audioPath);
                const srtContent = result.getCaptionSrtString();
                let srtPath = null;
                if (srtContent) {
                    srtPath = path.join(outputDir, `${engine}_tts_${timestamp}.srt`);
                    fs.writeFileSync(srtPath, srtContent, 'utf-8');
                }
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, audioPath, srtPath, audioSize: result.audioBuffer.length, engine, format: audioFormat }));
            } catch (error) {
                console.error('TTS合成失败:', error.message);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        });
        return;
    }

    if (req.url === '/api/default-tts-config' && req.method === 'GET') {
        const defaultConfig = {
            apiKey: config ? config['TTS-API-KEY'] || '' : '',
            promptAudioUrl: config ? config['TTS-Prompt-Audio-URL'] || '' : '',
            promptText: config ? config['TTS-Prompt-Text'] || '' : '',
            defaultProjectRoot: config ? config['Default-Project-Root'] || '' : ''
        };

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
            success: true,
            data: defaultConfig
        }));
        return;
    }

    if (req.url === '/api/open-asr-tool' && req.method === 'POST') {
        let body = '';

        req.on('data', chunk => {
            body += chunk.toString();
        });

        req.on('end', () => {
            try {
                const asrToolPath = path.join(__dirname, 'asr', 'AsrTools.exe');

                if (!fs.existsSync(asrToolPath)) {
                    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: false,
                        message: '未找到字幕生成工具'
                    }));
                    return;
                }

                if (process.platform !== 'win32') {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: false,
                        message: '当前系统不支持启动字幕生成工具'
                    }));
                    return;
                }

                const child = execFile(asrToolPath, {
                    cwd: path.dirname(asrToolPath)
                }, (error) => {
                    if (error) {
                        console.error('打开字幕生成工具失败:', error);
                    }
                });

                if (child && typeof child.unref === 'function') {
                    child.unref();
                }

                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    message: '字幕生成工具已打开'
                }));
            } catch (error) {
                console.error('启动字幕生成工具失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: false,
                    message: `打开失败: ${error.message}`
                }));
            }
        });

        return;
    }

    // 处理API请求 - 生成图片（文本模式）
    if (req.url === '/api/generate-image-text' && req.method === 'POST') {
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { projectPath, imageType, prompt, aspectRatio, characterName, backgroundName } = data;
                
                // 确定保存目录
                let saveDir;
                let filename;
                let name = characterName || backgroundName; // 支持两种参数名
                
                if (imageType === 'character') {
                    saveDir = path.join(projectPath, 'image', 'character');
                    filename = `${name}.png`;
                } else if (imageType === 'background') {
                    saveDir = path.join(projectPath, 'image', 'background');
                    // 如果提供了背景名称，直接使用；否则自动编号
                    if (name && name.trim()) {
                        filename = `${name}.png`;
                    } else {
                        // 获取下一个编号
                        if (!fs.existsSync(saveDir)) {
                            fs.mkdirSync(saveDir, { recursive: true });
                        }
                        const files = fs.readdirSync(saveDir).filter(f => f.match(/^\d+\.png$/));
                        const nextNumber = files.length > 0 
                            ? Math.max(...files.map(f => parseInt(f.split('.')[0]))) + 1 
                            : 1;
                        filename = `${nextNumber}.png`;
                    }
                } else {
                    throw new Error('无效的imageType');
                }
                
                // 确保目录存在
                if (!fs.existsSync(saveDir)) {
                    fs.mkdirSync(saveDir, { recursive: true });
                }
                
                const savePath = path.join(saveDir, filename);
                
                // 调用Gemini API生成图片
                const apiKey = config['Gemini-API-KEY'];
                const baseUrl = config['Gemini-BASE-URL'];
                const model = config['Gemini-MODEL'];
                const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;
                
                const requestBody = {
                    contents: [{
                        parts: [
                            { text: prompt }
                        ]
                    }]
                };
                
                if (aspectRatio) {
                    requestBody.generationConfig = {
                        imageConfig: {
                            aspectRatio: aspectRatio
                        }
                    };
                }
                console.log(endpoint);
                
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: {
                        'x-goog-api-key': apiKey,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(requestBody),
                    timeout: 120000
                });
                
                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(`HTTP ${response.status}: ${errorText}`);
                }
                
                const responseData = await response.json();
                
                // 调试：打印响应结构
                console.log('图片生成API响应:', JSON.stringify(responseData, null, 2).substring(0, 1500));
                
                // 提取图像数据
                if (!responseData.candidates || responseData.candidates.length === 0) {
                    if (responseData.error) {
                        throw new Error(`API错误: ${responseData.error.message || JSON.stringify(responseData.error)}`);
                    }
                    throw new Error('API响应中没有找到生成的图像，模型可能不支持图像生成');
                }
                
                const candidate = responseData.candidates[0];
                if (!candidate.content || !candidate.content.parts) {
                    console.log('候选内容:', JSON.stringify(candidate, null, 2));
                    throw new Error('API响应格式不正确');
                }
                
                let imageData = null;
                for (const part of candidate.content.parts) {
                    console.log('Part类型:', Object.keys(part));
                    if (part.inlineData && part.inlineData.data) {
                        imageData = part.inlineData.data;
                        break;
                    }
                    if (part.text) {
                        console.log('API返回文本(非图像):', part.text.substring(0, 300));
                    }
                }
                
                if (!imageData) {
                    throw new Error('未找到图像数据。gemini-3-flash-preview 不支持图像生成，请在 env.yaml 中将 Gemini-MODEL 改为支持图像生成的模型如 gemini-2.0-flash-exp');
                }
                
                // 解码并保存图像
                const imageBytes = Buffer.from(imageData, 'base64');
                fs.writeFileSync(savePath, imageBytes);
                
                console.log(`✅ 图片生成成功: ${savePath}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    file_path: savePath,
                    file_size: imageBytes.length,
                    message: `图片生成成功: ${savePath}`
                }));
                
            } catch (error) {
                console.error('❌ 图片生成失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `生成失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 生成图片（参考图模式）
    if (req.url === '/api/generate-image-reference' && req.method === 'POST') {
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { projectPath, imageType, imagePaths, prompt, aspectRatio, characterName, backgroundName } = data;
                
                // 验证参考图片路径
                const validImagePaths = imagePaths.filter(p => {
                    const trimmed = p.trim();
                    return trimmed && fs.existsSync(trimmed);
                });
                
                if (validImagePaths.length === 0) {
                    throw new Error('没有找到有效的参考图片文件');
                }
                
                // 确定保存目录和文件名
                let saveDir;
                let filename;
                let name = characterName || backgroundName; // 支持两种参数名
                
                if (imageType === 'character') {
                    saveDir = path.join(projectPath, 'image', 'character');
                    filename = `${name}.png`;
                } else if (imageType === 'background') {
                    saveDir = path.join(projectPath, 'image', 'background');
                    // 如果提供了背景名称，直接使用；否则自动编号
                    if (name && name.trim()) {
                        filename = `${name}.png`;
                    } else {
                        // 获取下一个编号
                        if (!fs.existsSync(saveDir)) {
                            fs.mkdirSync(saveDir, { recursive: true });
                        }
                        const files = fs.readdirSync(saveDir).filter(f => f.match(/^\d+\.png$/));
                        const nextNumber = files.length > 0 
                            ? Math.max(...files.map(f => parseInt(f.split('.')[0]))) + 1 
                            : 1;
                        filename = `${nextNumber}.png`;
                    }
                } else {
                    throw new Error('无效的imageType');
                }
                
                if (!fs.existsSync(saveDir)) {
                    fs.mkdirSync(saveDir, { recursive: true });
                }
                
                const savePath = path.join(saveDir, filename);
                
                // 读取参考图片并转换为base64
                const parts = [];
                
                for (const imagePath of validImagePaths) {
                    const trimmedPath = imagePath.trim();
                    if (fs.existsSync(trimmedPath)) {
                        const imageBuffer = fs.readFileSync(trimmedPath);
                        const base64Image = imageBuffer.toString('base64');
                        
                        // 获取文件扩展名以确定MIME类型
                        const ext = path.extname(trimmedPath).toLowerCase();
                        let mimeType = 'image/jpeg';
                        if (ext === '.png') mimeType = 'image/png';
                        else if (ext === '.gif') mimeType = 'image/gif';
                        else if (ext === '.webp') mimeType = 'image/webp';
                        
                        parts.push({
                            inlineData: {
                                mimeType: mimeType,
                                data: base64Image
                            }
                        });
                    }
                }
                
                parts.push({ text: prompt });
                
                // 调用Gemini API
                const apiKey = config['Gemini-API-KEY'];
                const baseUrl = config['Gemini-BASE-URL'];
                const model = config['Gemini-MODEL'];
                const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;
                
                const requestBody = {
                    contents: [{
                        parts: parts
                    }]
                };
                
                if (aspectRatio) {
                    requestBody.generationConfig = {
                        imageConfig: {
                            aspectRatio: aspectRatio
                        }
                    };
                }
                
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: {
                        'x-goog-api-key': apiKey,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(requestBody),
                    timeout: 120000
                });
                
                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(`HTTP ${response.status}: ${errorText}`);
                }
                
                const responseData = await response.json();
                
                // 提取图像数据
                if (!responseData.candidates || responseData.candidates.length === 0) {
                    throw new Error('API响应中没有找到生成的图像');
                }
                
                const candidate = responseData.candidates[0];
                if (!candidate.content || !candidate.content.parts) {
                    throw new Error('API响应格式不正确');
                }
                
                let imageData = null;
                for (const part of candidate.content.parts) {
                    if (part.inlineData && part.inlineData.data) {
                        imageData = part.inlineData.data;
                        break;
                    }
                }
                
                if (!imageData) {
                    throw new Error('未找到图像数据');
                }
                
                // 解码并保存图像
                const imageBytes = Buffer.from(imageData, 'base64');
                fs.writeFileSync(savePath, imageBytes);
                
                console.log(`✅ 图片生成成功: ${savePath}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    file_path: savePath,
                    file_size: imageBytes.length,
                    message: `图片生成成功: ${savePath}`
                }));
                
            } catch (error) {
                console.error('❌ 图片生成失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `生成失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 保存草稿
    if (req.url === '/api/save-draft' && req.method === 'POST') {
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                const { projectPath, draftData } = data;
                
                // 创建draft文件夹
                const draftFolder = path.join(projectPath, '.draft');
                if (!fs.existsSync(draftFolder)) {
                    fs.mkdirSync(draftFolder, { recursive: true });
                }
                
                // 保存草稿文件
                const draftPath = path.join(draftFolder, 'workspace-draft.json');
                fs.writeFileSync(draftPath, JSON.stringify(draftData, null, 2), 'utf-8');
                
                console.log(`✅ 草稿已保存: ${draftPath}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: true, 
                    message: '草稿已保存' 
                }));
                
            } catch (error) {
                console.error('❌ 保存草稿失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `保存失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 加载草稿
    if (req.url === '/api/load-draft' && req.method === 'POST') {
        console.log('[DEBUG] /api/load-draft 路由匹配成功');
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                const { projectPath } = data;
                
                // 读取草稿文件
                const draftPath = path.join(projectPath, '.draft', 'workspace-draft.json');
                
                if (!fs.existsSync(draftPath)) {
                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: false,
                        message: '没有找到保存的草稿'
                    }));
                    return;
                }
                
                const draftContent = fs.readFileSync(draftPath, 'utf-8');
                const draftData = JSON.parse(draftContent);
                
                console.log(`✅ 草稿已加载: ${draftPath}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: true, 
                    data: draftData 
                }));
                
            } catch (error) {
                console.error('❌ 加载草稿失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `加载失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 清空草稿
    if (req.url === '/api/clear-draft' && req.method === 'POST') {
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                const { projectPath } = data;
                
                // 删除草稿文件
                const draftPath = path.join(projectPath, '.draft', 'workspace-draft.json');
                
                if (fs.existsSync(draftPath)) {
                    fs.unlinkSync(draftPath);
                    console.log(`✅ 草稿已清空: ${draftPath}`);
                }
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: true, 
                    message: '草稿已清空' 
                }));
                
            } catch (error) {
                console.error('❌ 清空草稿失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `清空失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 打开图片所在文件夹
    if (req.url === '/api/open-image-folder' && req.method === 'POST') {
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                const { filePath } = data;
                
                if (!filePath) {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ 
                        success: false, 
                        message: '未提供文件路径' 
                    }));
                    return;
                }

                // 提取文件所在的目录
                const folderPath = path.dirname(filePath);
                
                if (!fs.existsSync(folderPath)) {
                    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ 
                        success: false, 
                    message: '目录不存在' 
                }));
                return;
            }
                
                if (isHeadlessEnvironment()) {
                    console.log(`🗂️ 运行在无桌面环境，已返回路径: ${folderPath}`);
                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ 
                        success: true,
                        message: '容器/无桌面环境，请在宿主机手动打开此路径',
                        path: folderPath
                    }));
                    return;
                }

                // 使用系统命令打开文件夹
                const command = process.platform === 'win32' 
                    ? `explorer "${folderPath}"` 
                    : process.platform === 'darwin'
                    ? `open "${folderPath}"`
                    : `xdg-open "${folderPath}"`;
                
                exec(command, (error) => {
                    if (error) {
                        console.error('❌ 打开文件夹失败:', error);
                    }
                });
                
                console.log(`✅ 已打开文件夹: ${folderPath}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: true,
                    message: '文件夹已打开'
                }));
                
            } catch (error) {
                console.error('❌ 打开文件夹失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `打开失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 自由创作图片
    if (req.url === '/api/free-create-image' && req.method === 'POST') {
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { projectPath, prompt, aspectRatio, saveFolder, referenceImages } = data;
                
                if (!prompt) {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ 
                        success: false, 
                        message: '请提供提示词' 
                    }));
                    return;
                }
                
                // 确定保存目录
                const saveDir = saveFolder || path.join(projectPath, 'free-create');
                
                // 确保目录存在
                if (!fs.existsSync(saveDir)) {
                    fs.mkdirSync(saveDir, { recursive: true });
                }
                
                // 生成文件名（使用时间戳）
                const timestamp = Date.now();
                const filename = `free-create-${timestamp}.png`;
                const savePath = path.join(saveDir, filename);
                
                // 调用Gemini API生成图片
                const apiKey = config['Gemini-API-KEY'];
                const baseUrl = config['Gemini-BASE-URL'];
                const model = config['Gemini-MODEL'];
                const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;
                
                // 构建请求体
                const requestBody = {
                    contents: [{
                        parts: []
                    }]
                };
                
                // 如果有参考图片，添加到请求中
                if (referenceImages && referenceImages.length > 0) {
                    referenceImages.forEach(img => {
                        requestBody.contents[0].parts.push({
                            inlineData: {
                                mimeType: 'image/png',
                                data: img.data
                            }
                        });
                    });
                }
                
                // 添加提示词
                requestBody.contents[0].parts.push({
                    text: prompt
                });
                
                // 如果有比例设置，添加到配置中
                if (aspectRatio) {
                    requestBody.generationConfig = {
                        imageConfig: {
                            aspectRatio: aspectRatio
                        }
                    };
                }
                
                console.log('开始自由创作图片...');
                console.log('提示词:', prompt);
                console.log('比例:', aspectRatio || '自动');
                console.log('参考图数量:', referenceImages ? referenceImages.length : 0);
                
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: {
                        'x-goog-api-key': apiKey,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(requestBody),
                    timeout: 120000
                });
                
                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(`HTTP ${response.status}: ${errorText}`);
                }
                
                const responseData = await response.json();
                
                // 提取图像数据
                if (!responseData.candidates || responseData.candidates.length === 0) {
                    throw new Error('API响应中没有找到生成的图像');
                }
                
                const candidate = responseData.candidates[0];
                if (!candidate.content || !candidate.content.parts) {
                    throw new Error('API响应格式不正确');
                }
                
                let imageData = null;
                for (const part of candidate.content.parts) {
                    if (part.inlineData && part.inlineData.data) {
                        imageData = part.inlineData.data;
                        break;
                    }
                }
                
                if (!imageData) {
                    throw new Error('未找到图像数据');
                }
                
                // 解码并保存图像
                const imageBytes = Buffer.from(imageData, 'base64');
                fs.writeFileSync(savePath, imageBytes);
                
                console.log(`✅ 图片已保存: ${savePath}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: true,
                    imagePath: savePath,
                    imageData: imageData,
                    message: '图片生成成功'
                }));
                
            } catch (error) {
                console.error('❌ 自由创作图片失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `生成失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 保存自由创作图片到指定文件夹
    if (req.url === '/api/save-free-create-image' && req.method === 'POST') {
        let body = '';
        
        req.on('data', chunk => {
            body += chunk.toString();
        });
        
        req.on('end', () => {
            try {
                const data = JSON.parse(body);
                const { imagePath, targetFolder } = data;
                
                if (!imagePath || !targetFolder) {
                    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ 
                        success: false, 
                        message: '参数不完整' 
                    }));
                    return;
                }
                
                // 检查源文件是否存在
                if (!fs.existsSync(imagePath)) {
                    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ 
                        success: false, 
                        message: '源文件不存在' 
                    }));
                    return;
                }
                
                // 确保目标目录存在
                if (!fs.existsSync(targetFolder)) {
                    fs.mkdirSync(targetFolder, { recursive: true });
                }
                
                // 复制文件
                const filename = path.basename(imagePath);
                const targetPath = path.join(targetFolder, filename);
                fs.copyFileSync(imagePath, targetPath);
                
                console.log(`✅ 图片已复制到: ${targetPath}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: true,
                    targetPath: targetPath,
                    message: '图片已保存'
                }));
                
            } catch (error) {
                console.error('❌ 保存图片失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: `保存失败: ${error.message}` 
                }));
            }
        });
        
        return;
    }

    // 处理API请求 - 获取图片（base64格式，用于预览）
    if (req.url.startsWith('/api/get-image?') && req.method === 'GET') {
        try {
            const urlParams = new URLSearchParams(req.url.split('?')[1]);
            const filePath = urlParams.get('path');
            
            if (!filePath || !fs.existsSync(filePath)) {
                res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: false, 
                    message: '文件不存在' 
                }));
                return;
            }
            
            const imageBuffer = fs.readFileSync(filePath);
            const base64Image = imageBuffer.toString('base64');
            
            // 获取文件扩展名以确定MIME类型
            const ext = path.extname(filePath).toLowerCase();
            let mimeType = 'image/jpeg';
            if (ext === '.png') mimeType = 'image/png';
            else if (ext === '.gif') mimeType = 'image/gif';
            else if (ext === '.webp') mimeType = 'image/webp';
            
            const dataUrl = `data:${mimeType};base64,${base64Image}`;
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                data_url: dataUrl
            }));
            
        } catch (error) {
            console.error('❌ 获取图片失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ 
                success: false, 
                message: `获取失败: ${error.message}` 
            }));
        }
        
        return;
    }

    // ========== AI视频模仿 API ==========
    
    // 视频上传 API
    if (req.url === '/api/upload-video' && req.method === 'POST') {
        let body = [];
        let contentType = req.headers['content-type'] || '';
        
        req.on('data', chunk => { body.push(chunk); });
        req.on('end', async () => {
            try {
                const buffer = Buffer.concat(body);
                
                // 解析 multipart/form-data
                const boundary = contentType.split('boundary=')[1];
                if (!boundary) {
                    throw new Error('无效的请求格式');
                }
                
                const parts = parseMultipart(buffer, boundary);
                const videoFile = parts.find(p => p.name === 'video');
                const projectPath = parts.find(p => p.name === 'projectPath')?.data?.toString() || '';
                
                if (!videoFile || !videoFile.data) {
                    throw new Error('未找到视频文件');
                }
                
                // 验证文件大小 (100MB)
                if (videoFile.data.length > 100 * 1024 * 1024) {
                    throw new Error('视频文件过大，最大支持 100MB');
                }
                
                // 创建保存目录
                const sourceDir = path.join(projectPath, 'source');
                if (!fs.existsSync(sourceDir)) {
                    fs.mkdirSync(sourceDir, { recursive: true });
                }
                
                // 保存视频文件
                const filename = videoFile.filename || 'video.mp4';
                const videoPath = path.join(sourceDir, filename);
                fs.writeFileSync(videoPath, videoFile.data);
                
                // 获取视频元数据
                const metadata = await getVideoMetadata(videoPath);
                
                console.log(`✅ 视频已上传: ${videoPath}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    videoPath: videoPath,
                    metadata: metadata
                }));
                
            } catch (error) {
                console.error('❌ 视频上传失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        });
        return;
    }
    
    // 视频分析 API
    if (req.url === '/api/analyze-video' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { videoPath, projectPath } = data;
                
                if (!videoPath || !fs.existsSync(videoPath)) {
                    throw new Error('视频文件不存在');
                }
                
                console.log('🔍 开始分析视频:', videoPath);
                
                // 检查视频大小，决定分析方式
                const stats = fs.statSync(videoPath);
                let analysisData;
                
                if (stats.size > 20 * 1024 * 1024) {
                    // 大视频：提取关键帧分析
                    analysisData = await analyzeVideoByFrames(videoPath, projectPath);
                } else {
                    // 小视频：直接分析
                    analysisData = await analyzeVideoDirectly(videoPath, projectPath);
                }
                
                // 保存分析结果
                const analysisDir = path.join(projectPath, 'analysis');
                if (!fs.existsSync(analysisDir)) {
                    fs.mkdirSync(analysisDir, { recursive: true });
                }
                fs.writeFileSync(
                    path.join(analysisDir, 'video_analysis.json'),
                    JSON.stringify(analysisData, null, 2)
                );
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, analysis: analysisData }));
                
            } catch (error) {
                console.error('❌ 视频分析失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        });
        return;
    }
    
    // 文案生成 API
    if (req.url === '/api/generate-script' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { videoAnalysis, userRequirements, style, projectPath } = data;
                
                const script = await generateVideoScript(videoAnalysis, userRequirements, style);
                
                // 保存脚本
                const analysisDir = path.join(projectPath, 'analysis');
                if (!fs.existsSync(analysisDir)) {
                    fs.mkdirSync(analysisDir, { recursive: true });
                }
                fs.writeFileSync(
                    path.join(analysisDir, 'script.json'),
                    JSON.stringify(script, null, 2)
                );
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, script: script }));
                
            } catch (error) {
                console.error('❌ 文案生成失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        });
        return;
    }
    
    // 字幕生成 API
    if (req.url === '/api/generate-subtitle' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { audioPath, projectPath, sceneId, language } = data;
                
                const result = await generateWordLevelSubtitle(audioPath, projectPath, sceneId, language);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, ...result }));
                
            } catch (error) {
                console.error('❌ 字幕生成失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        });
        return;
    }
    
    // 视频合成 API
    if (req.url === '/api/compose-video' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', async () => {
            try {
                const data = JSON.parse(body);
                const { projectPath, scenes, output } = data;
                
                const result = await composeVideo(projectPath, scenes, output);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, ...result }));
                
            } catch (error) {
                console.error('❌ 视频合成失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        });
        return;
    }

    // ==================== 智能混剪 API ====================
    
    // 智能混剪 - 上传长视频
    if (req.url === '/api/remix/upload-video' && req.method === 'POST') {
        handleRemixUploadVideo(req, res);
        return;
    }
    
    // 智能混剪 - 获取视频元数据
    if (req.url === '/api/remix/video-metadata' && req.method === 'POST') {
        handleRemixVideoMetadata(req, res);
        return;
    }
    
    // 智能混剪 - 视频拆分
    if (req.url === '/api/remix/split-video' && req.method === 'POST') {
        handleRemixSplitVideo(req, res);
        return;
    }
    
    // 智能混剪 - 获取缩略图
    if (req.url.startsWith('/api/remix/thumbnail/') && req.method === 'GET') {
        handleRemixThumbnail(req, res);
        return;
    }
    
    // 智能混剪 - 获取视频片段
    if (req.url.startsWith('/api/remix/segment/') && (req.method === 'GET' || req.method === 'HEAD')) {
        handleRemixSegment(req, res);
        return;
    }
    
    // 智能混剪 - 语义标注
    if (req.url === '/api/remix/tag-segments' && req.method === 'POST') {
        handleRemixTagSegments(req, res);
        return;
    }
    
    // 智能混剪 - 素材匹配
    if (req.url === '/api/remix/match-materials' && req.method === 'POST') {
        handleRemixMatchMaterials(req, res);
        return;
    }
    
    // 智能混剪 - 数字人生成
    if (req.url === '/api/remix/generate-digital-human' && req.method === 'POST') {
        handleRemixGenerateDigitalHuman(req, res);
        return;
    }
    
    // 智能混剪 - 视频混剪
    if (req.url === '/api/remix/mix-video' && req.method === 'POST') {
        handleRemixMixVideo(req, res);
        return;
    }
    
    // 智能混剪 - 字幕生成
    if (req.url === '/api/remix/generate-subtitles' && req.method === 'POST') {
        handleRemixGenerateSubtitles(req, res);
        return;
    }
    
    // 智能混剪 - 多平台适配
    if (req.url === '/api/remix/adapt-platforms' && req.method === 'POST') {
        handleRemixAdaptPlatforms(req, res);
        return;
    }
    
    // 智能混剪 - AI 生成标题
    if (req.url === '/api/remix/generate-titles' && req.method === 'POST') {
        handleRemixGenerateTitles(req, res);
        return;
    }
    
    // 智能混剪 - 声音克隆
    if (req.url === '/api/remix/clone-voice' && req.method === 'POST') {
        handleRemixCloneVoice(req, res);
        return;
    }
    
    // 智能混剪 - 场景克隆
    if (req.url === '/api/remix/clone-scene' && req.method === 'POST') {
        handleRemixCloneScene(req, res);
        return;
    }

    // 🆕 生成字幕预览封面
    if (req.url === '/api/remix/generate-subtitle-preview' && req.method === 'POST') {
        handleGenerateSubtitlePreview(req, res);
        return;
    }

    // 🆕 智能混剪 - 图生视频 (Veo 3.1 I2V)
    if (req.url === '/api/remix/generate-video-from-image' && req.method === 'POST') {
        handleRemixGenerateVideoFromImage(req, res);
        return;
    }
    
    // 素材库 API - v4 新增
    // 上传视频
    if (req.url === '/api/library/upload-video' && req.method === 'POST') {
        handleLibraryUploadVideo(req, res);
        return;
    }
    // 智能分析视频
    if (req.url === '/api/library/analyze-videos' && req.method === 'POST') {
        handleLibraryAnalyzeVideos(req, res);
        return;
    }
    // 导入小红书视频到素材库
    if (req.url === '/api/library/import-xhs-video' && req.method === 'POST') {
        handleLibraryImportXHSVideo(req, res);
        return;
    }
    // 获取素材片段列表
    if (req.url.startsWith('/api/library/segments') && req.method === 'GET') {
        handleLibraryListSegments(req, res);
        return;
    }
    // 删除素材片段
    if (req.url.startsWith('/api/library/segments/') && req.method === 'DELETE') {
        handleLibraryDeleteSegment(req, res);
        return;
    }
    // 获取片段文件
    if (req.url.startsWith('/api/library/segment-file') && req.method === 'GET') {
        handleLibrarySegmentFile(req, res);
        return;
    }
    // 获取缩略图文件
    if (req.url.startsWith('/api/library/thumbnail') && req.method === 'GET') {
        handleLibraryThumbnail(req, res);
        return;
    }
    // 获取声音文件
    if (req.url.startsWith('/api/library/voice-file') && req.method === 'GET') {
        handleLibraryVoiceFile(req, res);
        return;
    }
    
    // 素材库 API - 原有
    if (req.url === '/api/library/products' && req.method === 'GET') {
        handleLibraryListProducts(req, res);
        return;
    }
    if (req.url === '/api/library/products' && req.method === 'POST') {
        handleLibraryAddProduct(req, res);
        return;
    }
    if (req.url.startsWith('/api/library/digital-humans') && req.method === 'GET') {
        handleLibraryListDigitalHumans(req, res);
        return;
    }
    // 🔧 修复：支持带查询参数的 POST 请求，但排除 DELETE 路由
    if (req.url.startsWith('/api/library/digital-humans') && 
        !req.url.includes('/api/library/digital-humans/') && 
        req.method === 'POST') {
        handleLibraryAddDigitalHuman(req, res);
        return;
    }
    if (req.url.startsWith('/api/library/digital-humans/') && req.method === 'DELETE') {
        handleLibraryDeleteDigitalHuman(req, res);
        return;
    }
    // 🆕 获取数字人图片
    if (req.url.startsWith('/api/library/digital-human-image') && req.method === 'GET') {
        handleLibraryDigitalHumanImage(req, res);
        return;
    }
    if (req.url.startsWith('/api/library/voices') && req.method === 'GET') {
        handleLibraryListVoices(req, res);
        return;
    }
    if (req.url === '/api/library/voices' && req.method === 'POST') {
        handleLibraryUploadVoice(req, res);
        return;
    }
    if (req.url.startsWith('/api/library/voices/') && req.method === 'DELETE') {
        handleLibraryDeleteVoice(req, res);
        return;
    }

    // ==================== 小红书爬虫 API ====================
    // 检查登录状态
    if (req.url === '/api/xhs/login/status' && req.method === 'GET') {
        handleXHSLoginStatus(req, res);
        return;
    }
    // 启动登录流程（获取二维码）
    if (req.url === '/api/xhs/login/start' && req.method === 'POST') {
        handleXHSLoginStart(req, res);
        return;
    }
    // 取消登录
    if (req.url === '/api/xhs/login/cancel' && req.method === 'POST') {
        handleXHSLoginCancel(req, res);
        return;
    }
    // 启动爬虫任务
    if (req.url === '/api/xhs/task/start' && req.method === 'POST') {
        handleXHSTaskStart(req, res);
        return;
    }
    // 停止爬虫任务
    if (req.url === '/api/xhs/task/stop' && req.method === 'POST') {
        handleXHSTaskStop(req, res);
        return;
    }
    // 获取任务状态
    if (req.url.startsWith('/api/xhs/task/status') && req.method === 'GET') {
        handleXHSTaskStatus(req, res);
        return;
    }
    // SSE 任务进度推送
    if (req.url.startsWith('/api/xhs/task/progress') && req.method === 'GET') {
        handleXHSTaskProgress(req, res);
        return;
    }
    // 获取任务结果
    if (req.url.startsWith('/api/xhs/task/results') && req.method === 'GET') {
        handleXHSTaskResults(req, res);
        return;
    }
    // 导入到素材库
    if (req.url === '/api/xhs/import-to-library' && req.method === 'POST') {
        handleXHSImportToLibrary(req, res);
        return;
    }
    // 提取文案
    if (req.url === '/api/xhs/extract-text' && req.method === 'POST') {
        handleXHSExtractText(req, res);
        return;
    }
    // 文案切分
    if (req.url === '/api/text/split' && req.method === 'POST') {
        handleTextSplit(req, res);
        return;
    }
    // 获取素材库列表
    if (req.url === '/api/xhs/library/list' && req.method === 'GET') {
        handleXHSLibraryList(req, res);
        return;
    }
    // 获取素材库文件
    if (req.url.startsWith('/api/xhs/library/file/') && (req.method === 'GET' || req.method === 'HEAD')) {
        handleXHSLibraryFile(req, res);
        return;
    }
    // 获取爬虫下载的原始文件（未导入素材库）
    if (req.url.startsWith('/api/xhs/crawler/file/') && (req.method === 'GET' || req.method === 'HEAD')) {
        handleXHSCrawlerFile(req, res);
        return;
    }

    // ==================== 爆款内容混剪器 API (Hot Content Mixer) ====================
    // 搜索爆款笔记
    if (req.url === '/api/hot-mixer/search-hot' && req.method === 'POST') {
        handleHotMixerSearchHot(req, res);
        return;
    }
    // 提取文案（ASR）
    if (req.url === '/api/hot-mixer/extract-script' && req.method === 'POST') {
        handleHotMixerExtractScript(req, res);
        return;
    }
    // 选择视频片段
    if (req.url === '/api/hot-mixer/select-videos' && req.method === 'POST') {
        handleHotMixerSelectVideos(req, res);
        return;
    }
    // 合并内容（原版）
    if (req.url === '/api/hot-mixer/merge' && req.method === 'POST') {
        handleHotMixerMerge(req, res);
        return;
    }
    // 合并内容（增强版 - PyCaps + 配音 + 转场）
    if (req.url === '/api/hot-mixer/merge-enhanced' && req.method === 'POST') {
        handleHotMixerMergeEnhanced(req, res);
        return;
    }
    // 创建草稿
    if (req.url === '/api/hot-mixer/create-draft' && req.method === 'POST') {
        handleHotMixerCreateDraft(req, res);
        return;
    }
    // 一键生成（完整流程）
    if (req.url === '/api/hot-mixer/generate' && req.method === 'POST') {
        handleHotMixerGenerate(req, res);
        return;
    }
    // 列出草稿
    if (req.url === '/api/hot-mixer/drafts' && req.method === 'GET') {
        handleHotMixerListDrafts(req, res);
        return;
    }
    // 获取草稿详情
    if (req.url.startsWith('/api/hot-mixer/drafts/') && req.method === 'GET' && !req.url.includes('/delete')) {
        handleHotMixerGetDraft(req, res);
        return;
    }
    // 删除草稿
    if (req.url.startsWith('/api/hot-mixer/drafts/') && req.url.endsWith('/delete') && req.method === 'POST') {
        handleHotMixerDeleteDraft(req, res);
        return;
    }
    // 获取统计信息
    if (req.url === '/api/hot-mixer/statistics' && req.method === 'GET') {
        handleHotMixerStatistics(req, res);
        return;
    }
    // 列出分类和标签
    if (req.url === '/api/hot-mixer/categories' && req.method === 'GET') {
        handleHotMixerCategories(req, res);
        return;
    }
    // 列出背景音乐
    if (req.url === '/api/hot-mixer/bgm' && req.method === 'GET') {
        handleHotMixerBgm(req, res);
        return;
    }
    // 发布到小红书
    if (req.url === '/api/hot-mixer/publish-to-xhs' && req.method === 'POST') {
        handleHotMixerPublishToXHS(req, res);
        return;
    }
    // 提供本地视频文件
    if (req.url.startsWith('/api/get-creator-video') && req.method === 'GET') {
        const url = new URL(req.url, `http://${req.headers.host}`);
        const videoPath = url.searchParams.get('path');
        if (videoPath && fs.existsSync(videoPath)) {
            const ext = path.extname(videoPath).toLowerCase();
            const contentType = ext === '.mp4' ? 'video/mp4' : 'video/*';
            res.writeHead(200, { 'Content-Type': contentType });
            const stream = fs.createReadStream(videoPath);
            stream.pipe(res);
            stream.on('error', (err) => {
                console.error('发送视频失败:', err);
                res.writeHead(500);
                res.end();
            });
        } else {
            res.writeHead(404);
            res.end('Video not found');
        }
        return;
    }

    // ==================== 小红书自动发布 API ====================
    // 检查登录状态（使用xhs-toolkit-main，仅用于创作者中心）
    if (req.url === '/api/xhs-toolkit/check-login' && req.method === 'POST') {
        handleXHSToolkitCheckLogin(req, res);
        return;
    }
    // 获取登录二维码（使用xhs-toolkit-main，仅用于创作者中心）
    if (req.url === '/api/xhs-toolkit/get-qr-code' && req.method === 'POST') {
        handleXHSToolkitGetQRCode(req, res);
        return;
    }
    // 保存小红书登录cookies
    if (req.url === '/api/xhs-toolkit/save-cookies' && req.method === 'POST') {
        handleSaveXHSCookies(req, res);
        return;
    }
    // 检查登录状态（旧版本，保留兼容性）
    if (req.url === '/api/xhs-publish/login/status' && req.method === 'GET') {
        handleXHSPublishLoginStatus(req, res);
        return;
    }
    // 登录（旧版本，保留兼容性）
    if (req.url === '/api/xhs-publish/login' && req.method === 'POST') {
        handleXHSPublishLogin(req, res);
        return;
    }
    // 发布草稿
    if (req.url === '/api/xhs-publish/publish' && req.method === 'POST') {
        handleXHSPublishDraft(req, res);
        return;
    }
    // 搜索小红书笔记（使用 Playwright 真实搜索）
    if (req.url === '/api/xhs-publish/search-notes' && req.method === 'POST') {
        handleXHSSearchNotes(req, res);
        return;
    }
    // 获取草稿列表
    if (req.url === '/api/xhs-publish/drafts' && req.method === 'GET') {
        handleXHSPublishListDrafts(req, res);
        return;
    }
    // 获取草稿详情
    if (req.url.startsWith('/api/xhs-publish/drafts/') && req.method === 'GET' && !req.url.includes('/publish')) {
        handleXHSPublishGetDraft(req, res);
        return;
    }

    // ==================== 完整自动工作流 API ====================
    // 完整自动化工作流：从文案生成到自动发布
    if (req.url === '/api/auto-workflow/full-process' && req.method === 'POST') {
        handleAutoWorkflowFullProcess(req, res);
        return;
    }

    // ==================== v4 创作 API ====================
    // AI 生成脚本
    if (req.url === '/api/create/generate-script' && req.method === 'POST') {
        handleCreateGenerateScript(req, res);
        return;
    }
    // 素材驱动脚本生成（混剪真人视频专用）
    if (req.url === '/api/create/generate-script-material-driven' && req.method === 'POST') {
        handleCreateGenerateScriptMaterialDriven(req, res);
        return;
    }
    // AI 生成营销标题
    if (req.url === '/api/create/generate-titles' && req.method === 'POST') {
        handleCreateGenerateTitles(req, res);
        return;
    }
    // 素材匹配
    if (req.url === '/api/create/match-materials' && req.method === 'POST') {
        handleCreateMatchMaterials(req, res);
        return;
    }
    // 生成视频
    if (req.url === '/api/create/generate-video' && req.method === 'POST') {
        handleCreateGenerateVideo(req, res);
        return;
    }

    // ==================== 小红书视频搜索 API ====================
    // 搜索小红书视频素材
    if (req.url === '/api/xhs/search-videos' && req.method === 'POST') {
        handleXHSSearchVideos(req, res);
        return;
    }

    // ==================== 一键自动发布 API ====================
    // 检查小红书登录状态
    if (req.url === '/api/xhs/check-login-status' && req.method === 'POST') {
        handleCheckXHSLoginStatus(req, res);
        return;
    }
    // 获取小红书登录二维码
    if (req.url === '/api/xhs/get-qr-code' && req.method === 'POST') {
        handleGetXHSQRCode(req, res);
        return;
    }
    // 保存小红书登录cookies
    if (req.url === '/api/xhs/save-cookies' && req.method === 'POST') {
        handleSaveXHSCookies(req, res);
        return;
    }
    // 根据项目名称生成标题
    if (req.url === '/api/generate-title-from-project' && req.method === 'POST') {
        handleGenerateTitleFromProject(req, res);
        return;
    }
    // 根据项目设置生成文案
    if (req.url === '/api/generate-copywriting-from-project' && req.method === 'POST') {
        handleGenerateCopywritingFromProject(req, res);
        return;
    }
    // 从素材库获取素材
    if (req.url === '/api/materials/get-for-project' && req.method === 'POST') {
        handleGetMaterialsForProject_FIXED(req, res);
        return;
    }
    // 搜索并下载小红书素材
    if (req.url === '/api/xhs/search-and-download' && req.method === 'POST') {
        handleXHSSearchAndDownload_FIXED(req, res);
        return;
    }
    // 生成混剪视频
    if (req.url === '/api/generate-mixed-video' && req.method === 'POST') {
        handleGenerateMixedVideo_FIXED(req, res);
        return;
    }
    // 生成混剪视频（增强版 - PyCaps + 转场 + 配音 + BGM）
    if (req.url === '/api/generate-mixed-video-enhanced' && req.method === 'POST') {
        handleGenerateMixedVideoEnhanced(req, res);
        return;
    }
    // 自动发布到小红书
    if (req.url === '/api/xhs/auto-publish' && req.method === 'POST') {
        handleXHSAutoPublish(req, res);
        return;
    }

    // 一键自动生成并发布
    if (req.url === '/api/one-click-generate-publish' && req.method === 'POST') {
        handleOneClickGeneratePublish(req, res);
        return;
    }

    // 一键自动生成并发布（新版本 - PaddleSpeech）
    if (req.url === '/api/auto-generate-publish' && req.method === 'POST') {
        handleAutoGeneratePublish(req, res);
        return;
    }

    // ==================== 字幕样式 API ====================
    // 获取字幕样式预设列表
    if (req.url === '/api/subtitle/style-presets' && req.method === 'GET') {
        const presets = getSubtitleStylePresets();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, presets }));
        return;
    }
    // AI提取视频卖点
    if (req.url === '/api/subtitle/extract-selling-points' && req.method === 'POST') {
        handleExtractSellingPoints(req, res);
        return;
    }
    
    // ==================== PyCaps 动态字幕 API ====================
    // 获取 PyCaps 状态和可用样式
    if (req.url === '/api/pycaps/status' && req.method === 'GET') {
        handlePyCapsStatus(req, res);
        return;
    }
    
    // 使用 PyCaps 生成动态字幕
    if (req.url === '/api/pycaps/generate' && req.method === 'POST') {
        handlePyCapsGenerate(req, res);
        return;
    }

    // ==================== 上传文件静态服务 ====================
    // 处理 /uploads 目录的静态文件访问（用于声音克隆和场景克隆）
    if (req.url.startsWith('/uploads/')) {
        const uploadPath = path.join(__dirname, '..', req.url);
        if (fs.existsSync(uploadPath)) {
            const ext = path.extname(uploadPath).toLowerCase();
            const mimeTypes = {
                '.mp3': 'audio/mpeg',
                '.wav': 'audio/wav',
                '.m4a': 'audio/mp4',
                '.mp4': 'video/mp4',
                '.webm': 'video/webm',
                '.mov': 'video/quicktime'
            };
            const contentType = mimeTypes[ext] || 'application/octet-stream';
            
            const stat = fs.statSync(uploadPath);
            res.writeHead(200, {
                'Content-Type': contentType,
                'Content-Length': stat.size,
                'Access-Control-Allow-Origin': '*'
            });
            fs.createReadStream(uploadPath).pipe(res);
            return;
        } else {
            res.writeHead(404, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: '文件不存在' }));
            return;
        }
    }

    // 处理路径 - 去掉查询参数
    let filePath = req.url.split('?')[0];
    filePath = filePath === '/' ? '/index.html' : filePath;
    filePath = path.join(__dirname, filePath);

    // 获取文件扩展名
    const extname = path.extname(filePath);
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';

    // 读取并返回文件
    fs.readFile(filePath, (err, content) => {
        if (err) {
            if (err.code === 'ENOENT') {
                // 文件不存在，返回404
                res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(`
                    <html>
                        <head>
                            <meta charset="utf-8">
                            <title>404 - 未找到</title>
                            <style>
                                body {
                                    font-family: Arial, sans-serif;
                                    display: flex;
                                    justify-content: center;
                                    align-items: center;
                                    height: 100vh;
                                    margin: 0;
                                    background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                                    color: white;
                                }
                                .error-container {
                                    text-align: center;
                                }
                                h1 {
                                    font-size: 6rem;
                                    margin: 0;
                                }
                                p {
                                    font-size: 1.5rem;
                                }
                            </style>
                        </head>
                        <body>
                            <div class="error-container">
                                <h1>404</h1>
                                <p>页面未找到</p>
                                <p><a href="/" style="color: white;">返回首页</a></p>
                            </div>
                        </body>
                    </html>
                `);
            } else {
                // 服务器错误
                res.writeHead(500);
                res.end(`服务器错误: ${err.code}`);
            }
        } else {
            // 成功返回文件
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
});

// ==================== 新增 API 处理函数 ====================

// AI 生成营销标题
function handleRemixGenerateTitles(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { videoAnalysis, productInfo, platform, count } = data;
            
            console.log(`🤖 AI 生成标题: 平台=${platform}, 产品=${productInfo || '通用'}`);
            
            // 尝试使用 Gemini API
            const apiKey = config['Gemini-API-KEY'];
            let titles = [];
            
            if (apiKey) {
                titles = await generateTitlesWithGemini(videoAnalysis, productInfo, platform, count || 5);
            }
            
            // 如果 Gemini 失败，使用模板生成
            if (!titles || titles.length === 0) {
                titles = generateMockTitles(productInfo, platform, count || 5);
            }
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, titles }));
            
        } catch (error) {
            console.error('❌ 生成标题失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 使用 Gemini 生成标题 (已移除重复定义，使用第180行的主函数)
// 注意：此函数已被删除，请使用文件开头的 generateTitlesWithGemini 函数

// 模板生成标题
function generateMockTitles(productInfo, platform, count) {
    const product = productInfo || '这个产品';
    const templates = {
        douyin: [
            `震惊！${product}竟然有这种效果`,
            `用了${product}之后，我再也回不去了`,
            `别再被骗了！${product}的真相`,
            `99%的人不知道的${product}秘密`,
            `实测${product}，效果超出预期`
        ],
        xiaohongshu: [
            `✨ 姐妹们！${product}真的绝了`,
            `🔥 被种草的${product}，真香警告`,
            `💕 ${product}使用一周真实感受`,
            `📦 开箱｜${product}值不值得买`,
            `🌟 ${product}平替？我来告诉你真相`
        ],
        shipinhao: [
            `${product}深度评测：值得入手吗？`,
            `专业解读：${product}的优缺点分析`,
            `${product}使用指南：新手必看`,
            `${product}对比测评：哪款更适合你`,
            `${product}选购攻略：避坑指南`
        ],
        kuaishou: [
            `老铁们看看这${product}咋样`,
            `${product}到底好不好用？实话实说`,
            `花了钱买的${product}，给大家看看`,
            `${product}开箱，看看值不值`,
            `用了${product}，效果你们自己看`
        ]
    };
    
    const platformTemplates = templates[platform] || templates.douyin;
    return platformTemplates.slice(0, count);
}

// 声音克隆
function handleRemixCloneVoice(req, res) {
    // 收集请求数据
    let chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', async () => {
        try {
            const buffer = Buffer.concat(chunks);
            const contentType = req.headers['content-type'] || '';
            
            let audioUrl, name, description, projectPath;
            
            // 判断请求类型：FormData 文件上传 或 JSON
            if (contentType.includes('multipart/form-data')) {
                // 处理文件上传
                const boundary = contentType.split('boundary=')[1];
                if (!boundary) {
                    throw new Error('无效的 multipart 请求格式');
                }
                
                const parts = parseMultipart(buffer, boundary);
                const audioFile = parts.find(p => p.name === 'audio');
                projectPath = parts.find(p => p.name === 'projectPath')?.data?.toString() || '';
                name = parts.find(p => p.name === 'name')?.data?.toString() || `voice_${Date.now()}`;
                description = parts.find(p => p.name === 'description')?.data?.toString() || '克隆声音';
                
                if (!audioFile || !audioFile.data) {
                    throw new Error('请上传音频文件');
                }
                
                console.log(`🎤 声音克隆 - 文件上传模式`);
                console.log(`   文件名: ${audioFile.filename}, 大小: ${audioFile.data.length} bytes`);

                // 保存音频文件到本地 - 使用 VideoAuto/uploads
                const uploadsDir = path.join(__dirname, '..', 'uploads', 'audio');
                if (!fs.existsSync(uploadsDir)) {
                    fs.mkdirSync(uploadsDir, { recursive: true });
                }
                
                const ext = path.extname(audioFile.filename) || '.mp3';
                const savedFilename = `voice_${Date.now()}${ext}`;
                const savedPath = path.join(uploadsDir, savedFilename);
                fs.writeFileSync(savedPath, audioFile.data);
                
                console.log(`   保存到: ${savedPath}`);
                
                // 生成可访问的 URL（本地服务器）
                audioUrl = `http://localhost:8765/uploads/audio/${savedFilename}`;
                console.log(`   音频 URL: ${audioUrl}`);
                
            } else {
                // JSON 模式（兼容旧的调用方式）
                const data = JSON.parse(buffer.toString());
                audioUrl = data.audioUrl;
                name = data.name || `voice_${Date.now()}`;
                description = data.description || '克隆声音';
                
                if (!audioUrl) {
                    throw new Error('请提供音频 URL 或上传音频文件');
                }
                console.log(`🎤 声音克隆 - URL 模式: ${audioUrl}`);
            }
            
            console.log(`🎤 声音克隆: ${name}`);
            
            // 从 env.yaml 或环境变量获取 API Key
            const apiKey = config['YIDEVS-API-KEY'] || process.env.YIDEVS_API_KEY;
            if (!apiKey) {
                // 模拟模式
                const mockVoiceId = `mock_voice_${Date.now()}`;
                console.log(`⚠️ 模拟模式：未配置 YIDEVS_API_KEY，返回模拟 voice_id: ${mockVoiceId}`);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    voiceId: mockVoiceId,
                    voice_id: mockVoiceId,
                    mock: true,
                    message: '模拟模式：未配置 YIDEVS_API_KEY'
                }));
                return;
            }
            
            // 调用 GenHuman API（根据文档使用新端点）
            console.log(`📡 调用 GenHuman voice-clone API...`);
            const response = await fetch('https://api.yidevs.com/api/voice-clone', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    token: apiKey,
                    voice_name: name,
                    audio_url: audioUrl,
                    language: 'zh'
                })
            });
            
            const result = await response.json();
            console.log(`📡 GenHuman 返回:`, JSON.stringify(result));
            
            if (result.success) {
                console.log(`✅ 声音克隆成功: voice_id=${result.data?.voice_id}`);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: true, 
                    voiceId: result.data?.voice_id,
                    ...result.data 
                }));
            } else {
                throw new Error(result.message || result.error || '声音克隆失败');
            }
            
        } catch (error) {
            console.error('❌ 声音克隆失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 场景克隆
function handleRemixCloneScene(req, res) {
    // 收集请求数据
    let chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', async () => {
        try {
            const buffer = Buffer.concat(chunks);
            const contentType = req.headers['content-type'] || '';
            
            let videoUrl, videoName, projectPath;
            
            // 判断请求类型：FormData 文件上传 或 JSON
            if (contentType.includes('multipart/form-data')) {
                // 处理文件上传
                const boundary = contentType.split('boundary=')[1];
                if (!boundary) {
                    throw new Error('无效的 multipart 请求格式');
                }
                
                const parts = parseMultipart(buffer, boundary);
                const videoFile = parts.find(p => p.name === 'video');
                projectPath = parts.find(p => p.name === 'projectPath')?.data?.toString() || '';
                videoName = parts.find(p => p.name === 'videoName')?.data?.toString() || `scene_${Date.now()}`;
                
                if (!videoFile || !videoFile.data) {
                    throw new Error('请上传视频文件');
                }
                
                console.log(`🎬 场景克隆 - 文件上传模式`);
                console.log(`   文件名: ${videoFile.filename}, 大小: ${videoFile.data.length} bytes`);

                // 保存视频文件到本地 - 使用 VideoAuto/uploads
                const uploadsDir = path.join(__dirname, '..', 'uploads', 'video');
                if (!fs.existsSync(uploadsDir)) {
                    fs.mkdirSync(uploadsDir, { recursive: true });
                }
                
                const ext = path.extname(videoFile.filename) || '.mp4';
                const savedFilename = `scene_${Date.now()}${ext}`;
                const savedPath = path.join(uploadsDir, savedFilename);
                fs.writeFileSync(savedPath, videoFile.data);
                
                console.log(`   保存到: ${savedPath}`);
                
                // 生成可访问的 URL（本地服务器）
                videoUrl = `http://localhost:8765/uploads/video/${savedFilename}`;
                console.log(`   视频 URL: ${videoUrl}`);
                
            } else {
                // JSON 模式（兼容旧的调用方式）
                const data = JSON.parse(buffer.toString());
                videoUrl = data.videoUrl;
                videoName = data.videoName || `scene_${Date.now()}`;
                
                if (!videoUrl) {
                    throw new Error('请提供视频 URL 或上传视频文件');
                }
                console.log(`🎬 场景克隆 - URL 模式: ${videoUrl}`);
            }
            
            console.log(`🎬 场景克隆: ${videoName}`);
            
            // 从 env.yaml 或环境变量获取 API Key
            const apiKey = config['YIDEVS-API-KEY'] || process.env.YIDEVS_API_KEY;
            const callbackUrl = config['YIDEVS-CALLBACK-URL'] || process.env.YIDEVS_CALLBACK_URL || 'https://example.com/callback';
            
            if (!apiKey) {
                // 模拟模式
                const mockSceneTaskId = Date.now();
                console.log(`⚠️ 模拟模式：未配置 YIDEVS_API_KEY，返回模拟 scene_task_id: ${mockSceneTaskId}`);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    sceneTaskId: mockSceneTaskId,
                    scene_task_id: mockSceneTaskId,
                    mock: true,
                    message: '模拟模式：未配置 YIDEVS_API_KEY'
                }));
                return;
            }
            
            // 调用 GenHuman API（根据文档使用新端点）
            console.log(`📡 调用 GenHuman character-clone API...`);
            const response = await fetch('https://api.yidevs.com/api/character-clone', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    token: apiKey,
                    character_name: videoName,
                    video_url: videoUrl,
                    callback_url: callbackUrl
                })
            });
            
            const result = await response.json();
            console.log(`📡 GenHuman 返回:`, JSON.stringify(result));
            
            if (result.success) {
                // 文档中返回 character_id，映射为 sceneTaskId
                const characterId = result.data?.character_id;
                console.log(`✅ 数字人克隆成功: character_id=${characterId}`);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ 
                    success: true, 
                    sceneTaskId: characterId,
                    scene_task_id: characterId,
                    character_id: characterId,
                    ...result.data 
                }));
            } else {
                throw new Error(result.message || result.error || '数字人克隆失败');
            }
            
        } catch (error) {
            console.error('❌ 场景克隆失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 🆕 图生视频 - Veo 3.1 I2V
async function handleRemixGenerateVideoFromImage(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { projectPath, imagePath, prompt, duration = 8, aspectRatio = '9:16' } = data;
            
            console.log(`\n🎬 图生视频 (Veo 3.1 I2V)`);
            console.log(`   图片: ${imagePath}`);
            console.log(`   提示词: ${prompt}`);
            console.log(`   时长: ${duration}秒`);
            console.log(`   比例: ${aspectRatio}`);
            
            if (!imagePath || !prompt) {
                throw new Error('请提供图片路径和提示词');
            }
            
            if (duration > 10) {
                throw new Error('Veo 3.1 单次最长10秒');
            }
            
            // 读取图片并转为 base64
            const fullImagePath = path.isAbsolute(imagePath) ? imagePath : path.join(__dirname, imagePath);
            
            if (!fs.existsSync(fullImagePath)) {
                throw new Error(`图片文件不存在: ${fullImagePath}`);
            }
            
            const imageBuffer = fs.readFileSync(fullImagePath);
            const imageBase64 = imageBuffer.toString('base64');
            const imageMimeType = 'image/jpeg';
            
            console.log(`   图片大小: ${(imageBuffer.length / 1024).toFixed(1)} KB`);
            
            // 从配置读取 Veo 3.1 API 信息
            const configData = loadConfig(); // 重新加载配置
            console.log(`   配置数据:`, configData ? Object.keys(configData) : 'undefined');
            
            const apiKey = (configData && configData['VEO31-API-KEY']) || process.env.VEO31_API_KEY || 'sk-0jgUxeoXLuy9oRpozzKWx8TxB1fGJxKtOGwHuswpdZ0F1Kwl';
            const baseUrl = (configData && configData['VEO31-BASE-URL']) || process.env.VEO31_BASE_URL || 'https://ai.t8star.cn';
            const model = (configData && configData['VEO31-MODEL']) || process.env.VEO31_MODEL || 'veo3.1';
            
            console.log(`📡 调用 Veo 3.1 API...`);
            console.log(`   Base URL: ${baseUrl}`);
            console.log(`   Model: ${model}`);
            console.log(`   API Key: ${apiKey ? apiKey.substring(0, 15) + '...' : '(未配置)'}`);
            
            // 调用 Veo 3.1 API
            const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;
            
            const requestBody = {
                contents: [{
                    parts: [
                        {
                            inlineData: {
                                mimeType: imageMimeType,
                                data: imageBase64
                            }
                        },
                        {
                            text: prompt
                        }
                    ]
                }],
                generationConfig: {
                    videoDuration: duration,
                    aspectRatio: aspectRatio,
                    numberOfVideos: 1
                }
            };
            
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`
                },
                body: JSON.stringify(requestBody)
            });
            
            const result = await response.json();
            
            console.log(`📡 Veo 3.1 响应状态: ${response.status}`);
            
            if (!response.ok) {
                console.error(`❌ Veo 3.1 错误:`, JSON.stringify(result));
                throw new Error(result.error?.message || `API 错误: ${response.status}`);
            }
            
            // 处理响应 - 提取视频数据
            let videoPath = null;
            let videoUrl = null;
            let taskId = null;
            
            // 检查是否直接返回视频
            if (result.candidates && result.candidates[0]?.content?.parts) {
                for (const part of result.candidates[0].content.parts) {
                    // 🆕 检查文本中的下载链接（Markdown格式）
                    if (part.text) {
                        const urlMatch = part.text.match(/\[download video\]\((https?:\/\/[^\)]+)\)/i) || 
                                       part.text.match(/(https?:\/\/[^\s]+\.mp4)/i);
                        
                        if (urlMatch) {
                            videoUrl = urlMatch[1];
                            console.log(`🔗 从文本提取视频URL: ${videoUrl}`);
                            
                            // 尝试下载
                            try {
                                console.log(`📥 开始下载视频...`);
                                const videoResponse = await fetch(videoUrl);
                                if (videoResponse.ok) {
                                    const videoBuffer = Buffer.from(await videoResponse.arrayBuffer());
                                    
                                    const generatedDir = path.join(__dirname, projectPath || '', 'generated');
                                    if (!fs.existsSync(generatedDir)) {
                                        fs.mkdirSync(generatedDir, { recursive: true });
                                    }
                                    
                                    const timestamp = Date.now();
                                    const filename = `i2v_${timestamp}.mp4`;
                                    videoPath = path.join(generatedDir, filename);
                                    
                                    fs.writeFileSync(videoPath, videoBuffer);
                                    console.log(`✅ 视频已下载: ${videoPath}`);
                                    console.log(`   文件大小: ${(videoBuffer.length / 1024 / 1024).toFixed(2)} MB`);
                                } else {
                                    console.log(`⚠️ 下载失败: HTTP ${videoResponse.status}`);
                                }
                            } catch (e) {
                                console.log(`⚠️ 下载失败: ${e.message}`);
                            }
                            break;
                        }
                    }
                    
                    // 内联视频数据
                    if (part.inlineData && part.inlineData.mimeType?.includes('video')) {
                        console.log(`💾 检测到内联视频数据，保存中...`);
                        const videoBuffer = Buffer.from(part.inlineData.data, 'base64');
                        
                        // 保存视频
                        const generatedDir = path.join(__dirname, projectPath || '', 'generated');
                        if (!fs.existsSync(generatedDir)) {
                            fs.mkdirSync(generatedDir, { recursive: true });
                        }
                        
                        const timestamp = Date.now();
                        const filename = `i2v_${timestamp}.mp4`;
                        videoPath = path.join(generatedDir, filename);
                        
                        fs.writeFileSync(videoPath, videoBuffer);
                        console.log(`✅ 视频已保存: ${videoPath}`);
                        console.log(`   文件大小: ${(videoBuffer.length / 1024 / 1024).toFixed(2)} MB`);
                        
                        videoUrl = `/api/remix/segment/${encodeURIComponent(videoPath)}`;
                        break;
                    }
                    
                    // 文件URI
                    if (part.fileData?.fileUri) {
                        videoUrl = part.fileData.fileUri;
                        console.log(`🔗 视频URL: ${videoUrl}`);
                        
                        // 尝试下载
                        try {
                            const videoResponse = await fetch(videoUrl);
                            if (videoResponse.ok) {
                                const videoBuffer = Buffer.from(await videoResponse.arrayBuffer());
                                
                                const generatedDir = path.join(__dirname, projectPath || '', 'generated');
                                if (!fs.existsSync(generatedDir)) {
                                    fs.mkdirSync(generatedDir, { recursive: true });
                                }
                                
                                const timestamp = Date.now();
                                const filename = `i2v_${timestamp}.mp4`;
                                videoPath = path.join(generatedDir, filename);
                                
                                fs.writeFileSync(videoPath, videoBuffer);
                                console.log(`✅ 视频已下载: ${videoPath}`);
                            }
                        } catch (e) {
                            console.log(`⚠️ 下载失败: ${e.message}`);
                        }
                        break;
                    }
                }
            }
            
            // 检查是否是异步任务
            if (!videoPath && (result.task_id || result.taskId || result.name)) {
                taskId = result.task_id || result.taskId || result.name;
                console.log(`⏳ 异步任务已提交: ${taskId}`);
            }
            
            if (!videoPath && !taskId) {
                console.log(`⚠️ 未找到视频数据，返回原始响应`);
                console.log(JSON.stringify(result).substring(0, 500));
            }
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                videoPath: videoPath,
                videoUrl: videoUrl,
                taskId: taskId,
                duration: duration,
                message: videoPath ? '视频生成成功' : '任务已提交，请等待生成完成'
            }));
            
        } catch (error) {
            console.error('❌ 图生视频失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ 
                success: false, 
                message: error.message 
            }));
        }
    });
}

// ==================== 素材库 API ====================

// 素材库根目录 - 指向 VideoAuto/materials
const MATERIALS_ROOT = path.join(__dirname, '..', 'materials');

// 确保素材库目录存在
function ensureMaterialsDir() {
    const dirs = ['products', 'digital_humans', 'voices'];
    dirs.forEach(dir => {
        const dirPath = path.join(MATERIALS_ROOT, dir);
        if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
        }
        // 初始化索引文件
        const indexPath = path.join(dirPath, '_index.json');
        if (!fs.existsSync(indexPath)) {
            fs.writeFileSync(indexPath, JSON.stringify({
                version: '1.0',
                lastUpdated: new Date().toISOString(),
                items: []
            }, null, 2));
        }
    });
}
ensureMaterialsDir();

// ==================== v4 新增 API 处理函数 ====================

// 上传视频到素材库
function handleLibraryUploadVideo(req, res) {
    const boundary = req.headers['content-type'].split('boundary=')[1];
    let body = Buffer.alloc(0);
    
    req.on('data', chunk => {
        body = Buffer.concat([body, chunk]);
    });
    
    req.on('end', async () => {
        try {
            // 解析 multipart 数据
            const parts = parseMultipart(body, boundary);
            const videoFile = parts.find(p => p.name === 'video');
            const projectPath = parts.find(p => p.name === 'projectPath')?.data?.toString() || '';
            
            if (!videoFile || !videoFile.data) {
                throw new Error('请上传视频文件');
            }
            
            // 确保上传目录存在
            const uploadsDir = path.join(MATERIALS_ROOT, 'uploads');
            if (!fs.existsSync(uploadsDir)) {
                fs.mkdirSync(uploadsDir, { recursive: true });
            }
            
            // 生成唯一文件名
            const timestamp = Date.now();
            const originalName = videoFile.filename || 'video.mp4';
            const ext = path.extname(originalName) || '.mp4';
            const filename = `video_${timestamp}${ext}`;
            const filePath = path.join(uploadsDir, filename);
            
            // 保存文件
            fs.writeFileSync(filePath, videoFile.data);
            
            // 获取视频信息
            let duration = 0;
            let resolution = '';
            try {
                const ffprobePath = getFFprobePath();
                const probeResult = await execPromise(`"${ffprobePath}" -v quiet -print_format json -show_format -show_streams "${filePath}"`);
                const probeData = JSON.parse(probeResult.stdout);
                duration = parseFloat(probeData.format?.duration || 0);
                const videoStream = probeData.streams?.find(s => s.codec_type === 'video');
                if (videoStream) {
                    resolution = `${videoStream.width}x${videoStream.height}`;
                }
            } catch (e) {
                console.log('获取视频信息失败:', e.message);
            }
            
            const videoInfo = {
                id: `video_${timestamp}`,
                filename: originalName,
                path: filePath,
                duration: Math.round(duration * 100) / 100,
                resolution: resolution,
                uploadedAt: new Date().toISOString()
            };
            
            console.log(`📹 视频已上传: ${originalName} (${duration.toFixed(1)}秒)`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, video: videoInfo }));
            
        } catch (error) {
            console.error('❌ 上传视频失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 导入小红书视频到素材库
function handleLibraryImportXHSVideo(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { projectPath, videoPath, videoTitle } = JSON.parse(body);

            if (!projectPath) {
                throw new Error('缺少项目路径');
            }

            if (!videoPath || !fs.existsSync(videoPath)) {
                throw new Error('视频文件不存在');
            }

            console.log('');
            console.log('========================================');
            console.log('📥 导入小红书视频到素材库');
            console.log('========================================');
            console.log(`📹 视频路径: ${videoPath}`);
            console.log(`📝 视频标题: ${videoTitle}`);
            console.log(`📁 项目路径: ${projectPath}`);
            console.log('');

            // 创建项目目录结构
            const segmentsDir = path.join(projectPath, 'segments');
            const thumbnailsDir = path.join(projectPath, 'thumbnails');

            if (!fs.existsSync(segmentsDir)) fs.mkdirSync(segmentsDir, { recursive: true });
            if (!fs.existsSync(thumbnailsDir)) fs.mkdirSync(thumbnailsDir, { recursive: true });

            // 生成唯一ID
            const timestamp = Date.now();
            const segmentId = `xhs_${timestamp}`;
            const segmentPath = path.join(segmentsDir, `${segmentId}.mp4`);
            const thumbnailPath = path.join(thumbnailsDir, `${segmentId}.jpg`);

            // 复制视频文件到项目目录
            console.log('📋 复制视频文件...');
            fs.copyFileSync(videoPath, segmentPath);

            // 获取视频信息
            console.log('📊 分析视频信息...');
            const duration = await getVideoDuration(segmentPath);
            const videoInfo = await getVideoInfo(segmentPath);

            // 生成缩略图（从视频中间帧）
            console.log('🖼️ 生成缩略图...');
            const ffmpegPath = getFFmpegPath();
            const thumbTime = duration / 2;
            await execPromise(`"${ffmpegPath}" -ss ${thumbTime} -i "${segmentPath}" -vframes 1 -q:v 2 -y "${thumbnailPath}"`);

            // 构建素材对象（使用统一的新格式）
            const segment = {
                id: segmentId,
                sourceVideo: videoTitle || path.basename(videoPath),
                path: segmentPath,
                thumbnail: fs.existsSync(thumbnailPath)
                    ? `/api/library/thumbnail?path=${encodeURIComponent(thumbnailPath)}`
                    : null,
                startTime: 0,
                endTime: duration,
                duration: Math.round(duration * 100) / 100,
                label: '小红书素材',
                description: videoTitle || '小红书素材', // 使用 description 字段
                confidence: 1.0,
                width: videoInfo.width,
                height: videoInfo.height,
                aspectRatio: videoInfo.aspectRatio,
                videoType: videoInfo.videoType,
                analyzedBy: 'xhs-import',
                source: 'xiaohongshu',
                createdAt: new Date().toISOString()
            };

            // 保存到素材库索引
            const indexPath = path.join(projectPath, 'segments', '_index.json');
            let index = { version: '1.0', lastUpdated: new Date().toISOString(), items: [] };

            if (fs.existsSync(indexPath)) {
                try {
                    index = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                } catch (e) {
                    console.log('⚠️ 读取索引失败，创建新索引');
                }
            }

            index.items.push(segment);
            index.lastUpdated = new Date().toISOString();
            fs.writeFileSync(indexPath, JSON.stringify(index, null, 2));

            console.log('✅ 视频导入成功');
            console.log(`   素材ID: ${segmentId}`);
            console.log(`   时长: ${duration.toFixed(1)}秒`);
            console.log(`   尺寸: ${videoInfo.width}x${videoInfo.height} (${videoInfo.videoType})`);
            console.log('');

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                segment: segment,
                message: '视频已成功导入素材库'
            }));

        } catch (error) {
            console.error('❌ 导入小红书视频失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: false,
                message: error.message
            }));
        }
    });
}

// 智能分析视频（Gemini + 拆分 + 标注一体化）- 并发优化版
function handleLibraryAnalyzeVideos(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { videoPaths, projectPath, projectSettings = {}, options = {} } = data;
            
            if (!videoPaths || videoPaths.length === 0) {
                throw new Error('请提供视频路径');
            }
            
            const { minSegmentLength = 5, maxSegmentLength = 30 } = options;
            
            console.log(`🎬 开始智能分析 ${videoPaths.length} 个视频（并发模式）...`);
            if (projectPath) {
                console.log(`   项目路径: ${projectPath}`);
            }
            if (projectSettings.topic) {
                console.log(`   项目主题: ${projectSettings.topic}`);
            }
            
            // 如果有项目路径，保存到项目目录；否则保存到全局目录
            const segmentsDir = projectPath 
                ? path.join(projectPath, 'segments') 
                : path.join(MATERIALS_ROOT, 'segments');
            const thumbnailsDir = projectPath 
                ? path.join(projectPath, 'thumbnails') 
                : path.join(MATERIALS_ROOT, 'thumbnails');
            
            if (!fs.existsSync(segmentsDir)) fs.mkdirSync(segmentsDir, { recursive: true });
            if (!fs.existsSync(thumbnailsDir)) fs.mkdirSync(thumbnailsDir, { recursive: true });
            
            // 并发分析所有视频（每个视频间隔 1 秒启动）
            const analysisPromises = videoPaths.map((videoPath, idx) => {
                return new Promise(async (resolve) => {
                    // 间隔 1 秒启动每个视频的分析
                    await new Promise(r => setTimeout(r, idx * 1000));
                    
                    if (!fs.existsSync(videoPath)) {
                        console.log(`⚠️ 视频不存在: ${videoPath}`);
                        resolve([]);
                        return;
                    }
                    
                    try {
                        console.log(`🚀 开始分析视频 ${idx + 1}/${videoPaths.length}: ${path.basename(videoPath)}`);
                        const segments = await analyzeAndSplitVideo(videoPath, segmentsDir, thumbnailsDir, {
                            minSegmentLength,
                            maxSegmentLength,
                            projectSettings
                        });
                        resolve(segments);
                    } catch (error) {
                        console.log(`⚠️ 视频 ${idx + 1} 分析失败: ${error.message}`);
                        resolve([]);
                    }
                });
            });
            
            // 等待所有视频分析完成
            const results = await Promise.all(analysisPromises);
            const allSegments = results.flat();
            
            // 统计标签分布
            const labelDistribution = {};
            allSegments.forEach(seg => {
                const label = seg.label || '未分类';
                labelDistribution[label] = (labelDistribution[label] || 0) + 1;
            });
            
            // 保存到素材库索引（保存到项目目录或全局目录）
            const indexPath = projectPath 
                ? path.join(projectPath, 'segments', '_index.json')
                : path.join(MATERIALS_ROOT, 'segments', '_index.json');
            let index = { version: '1.0', lastUpdated: new Date().toISOString(), items: [] };
            if (fs.existsSync(indexPath)) {
                try {
                    index = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                } catch (e) {}
            }
            index.items.push(...allSegments);
            index.lastUpdated = new Date().toISOString();
            fs.writeFileSync(indexPath, JSON.stringify(index, null, 2));
            
            console.log(`✅ 智能分析完成: ${allSegments.length} 个片段`);
            console.log(`   索引保存到: ${indexPath}`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                segments: allSegments,
                totalSegments: allSegments.length,
                labelDistribution,
                projectPath: projectPath || null
            }));
            
        } catch (error) {
            console.error('❌ 智能分析失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 智能视频分析与拆分（Gemini + FFmpeg 结合）
async function analyzeAndSplitVideo(videoPath, segmentsDir, thumbnailsDir, options = {}) {
    const { minSegmentLength = 5, maxSegmentLength = 30, projectSettings = {} } = options;
    const sourceFilename = path.basename(videoPath);
    
    console.log(`   📹 分析视频: ${sourceFilename}`);
    
    // 步骤1: 获取视频时长和尺寸信息
    const duration = await getVideoDuration(videoPath);
    const videoInfo = await getVideoInfo(videoPath);
    console.log(`   视频时长: ${duration.toFixed(1)}秒`);
    console.log(`   视频尺寸: ${videoInfo.width}x${videoInfo.height} (${videoInfo.videoType}, 宽高比: ${videoInfo.aspectRatio})`);
    
    // 步骤2: 提取关键帧
    const keyframeCount = Math.min(Math.max(Math.floor(duration / 5), 5), 20);
    const keyframes = await extractKeyframes(videoPath, keyframeCount);
    console.log(`   提取了 ${keyframes.length} 个关键帧`);
    
    // 步骤3: 尝试使用 Gemini 分析（传递视频信息）
    let geminiAnalysis = null;
    if (config['Gemini-API-KEY']) {
        console.log('   调用 Gemini 分析视频内容...');
        geminiAnalysis = await analyzeVideoWithGemini(videoPath, duration, keyframes, projectSettings, videoInfo);
    }
    
    // 步骤4: 确定切分点
    let splitPoints = [];
    if (geminiAnalysis && geminiAnalysis.segments && geminiAnalysis.segments.length > 0) {
        console.log(`   Gemini 建议 ${geminiAnalysis.segments.length} 个片段`);
        splitPoints = geminiAnalysis.segments;
    } else {
        // 备用：使用 FFmpeg 场景检测或固定时长切分
        console.log('   使用 FFmpeg 场景检测...');
        splitPoints = await detectScenesAndCreateSplitPoints(videoPath, duration, minSegmentLength, maxSegmentLength);
    }
    
    // 步骤5: 执行切分并保存
    const segments = [];
    const timestamp = Date.now();
    
    for (let i = 0; i < splitPoints.length; i++) {
        const point = splitPoints[i];
        const segmentId = `seg_${timestamp}_${(i + 1).toString().padStart(3, '0')}`;
        const segmentPath = path.join(segmentsDir, `${segmentId}.mp4`);
        const thumbnailPath = path.join(thumbnailsDir, `${segmentId}.jpg`);
        
        try {
            // 切分视频
            const ffmpegPath = getFFmpegPath();
            const segDuration = point.endTime - point.startTime;
            await execPromise(`"${ffmpegPath}" -ss ${point.startTime} -i "${videoPath}" -t ${segDuration} -c:v libx264 -c:a aac -y "${segmentPath}"`);
            
            // 生成缩略图
            const thumbTime = point.startTime + segDuration / 2;
            await execPromise(`"${ffmpegPath}" -ss ${thumbTime} -i "${videoPath}" -vframes 1 -q:v 2 -y "${thumbnailPath}"`);
            
            if (fs.existsSync(segmentPath)) {
                // 缩略图使用 HTTP URL 而不是本地路径
                const thumbnailUrl = fs.existsSync(thumbnailPath) 
                    ? `/api/library/thumbnail?path=${encodeURIComponent(thumbnailPath)}`
                    : null;
                
                segments.push({
                    id: segmentId,
                    sourceVideo: sourceFilename,
                    path: segmentPath,
                    thumbnail: thumbnailUrl,
                    startTime: point.startTime,
                    endTime: point.endTime,
                    duration: Math.round(segDuration * 100) / 100,
                    label: point.label || '未分类',
                    description: point.description || '',
                    confidence: point.confidence || 0.5,
                    // 新增视频尺寸信息
                    width: videoInfo.width,
                    height: videoInfo.height,
                    aspectRatio: videoInfo.aspectRatio,
                    videoType: videoInfo.videoType,
                    analyzedBy: geminiAnalysis ? 'gemini' : 'ffmpeg',
                    createdAt: new Date().toISOString()
                });
            }
        } catch (e) {
            console.log(`   ⚠️ 切分片段 ${i + 1} 失败:`, e.message);
        }
    }
    
    // 清理关键帧临时文件
    keyframes.forEach(kf => {
        try { if (fs.existsSync(kf.path)) fs.unlinkSync(kf.path); } catch (e) {}
    });
    
    console.log(`   ✅ 生成 ${segments.length} 个片段`);
    return segments;
}

// 提取视频关键帧
async function extractKeyframes(videoPath, count = 15) {
    const ffmpegPath = getFFmpegPath();
    const duration = await getVideoDuration(videoPath);
    const interval = duration / count;
    
    const keyframes = [];
    const tempDir = path.join(os.tmpdir(), `keyframes_${Date.now()}`);
    fs.mkdirSync(tempDir, { recursive: true });
    
    for (let i = 0; i < count; i++) {
        const timestamp = i * interval;
        const outputPath = path.join(tempDir, `frame_${i.toString().padStart(3, '0')}.jpg`);
        
        try {
            await execPromise(`"${ffmpegPath}" -ss ${timestamp} -i "${videoPath}" -vframes 1 -q:v 2 -y "${outputPath}"`);
            
            if (fs.existsSync(outputPath)) {
                keyframes.push({
                    path: outputPath,
                    timestamp: timestamp,
                    index: i
                });
            }
        } catch (e) {
            // 忽略单帧提取失败
        }
    }
    
    return keyframes;
}

// 使用 Gemini 分析视频内容（新版：支持大视频分段上传）
async function analyzeVideoWithGemini(videoPath, videoDuration, keyframes, projectSettings = {}, videoInfo = {}) {
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
    const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';
    
    if (!apiKey) {
        console.log('   ⚠️ 未配置 Gemini API Key');
        return null;
    }
    
    console.log(`   🔑 Gemini 配置: baseUrl=${baseUrl}, model=${model}`);
    
    try {
        // 检查视频文件大小
        const videoStats = fs.statSync(videoPath);
        const videoSizeMB = videoStats.size / (1024 * 1024);
        console.log(`   📁 视频大小: ${videoSizeMB.toFixed(2)} MB`);
        
        if (videoSizeMB <= 20) {
            // 小于 20MB：使用内联视频数据
            console.log('   📤 使用内联方式发送视频...');
            return await analyzeVideoInline(videoPath, videoDuration, apiKey, baseUrl, model, projectSettings, videoInfo);
        } else {
            // 大于 20MB：使用分段上传方案
            console.log('   📤 视频大于 20MB，使用分段分析方案...');
            return await analyzeVideoSegmented(videoPath, videoDuration, apiKey, baseUrl, model, projectSettings, videoInfo);
        }
        
    } catch (error) {
        console.error(`   ❌ Gemini 分析失败: ${error.message}`);
        console.error(`   📋 错误堆栈: ${error.stack}`);
        return null;
    }
}

// 内联方式分析视频（小于 20MB）
async function analyzeVideoInline(videoPath, videoDuration, apiKey, baseUrl, model, projectSettings = {}, videoInfo = {}) {
    const videoBuffer = fs.readFileSync(videoPath);
    const videoBase64 = videoBuffer.toString('base64');
    
    const prompt = createVideoAnalysisPrompt(videoDuration, projectSettings, videoInfo);
    
    const requestBody = {
        contents: [{
            parts: [
                { text: prompt },
                {
                    inline_data: {
                        mime_type: 'video/mp4',
                        data: videoBase64
                    }
                }
            ]
        }],
        generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 8000,
            responseMimeType: 'application/json'
        }
    };
    
    return await sendGeminiRequest(requestBody, apiKey, baseUrl, model);
}

// 分段分析视频（大于 20MB）- 并发优化版
async function analyzeVideoSegmented(videoPath, videoDuration, apiKey, baseUrl, model, projectSettings = {}, videoInfo = {}) {
    const ffmpegPath = getFFmpegPath();
    const tempDir = path.join(os.tmpdir(), `video_segments_${Date.now()}`);
    fs.mkdirSync(tempDir, { recursive: true });
    
    try {
        // 计算需要切分成多少段（每段约 40 秒，更稳定）
        const segmentDuration = 40; // 每段 40 秒
        const segmentCount = Math.ceil(videoDuration / segmentDuration);
        
        console.log(`   📊 将视频切分为 ${segmentCount} 段进行并发分析...`);
        
        // 步骤1: 先切分所有视频片段
        const segmentInfos = [];
        for (let i = 0; i < segmentCount; i++) {
            const startTime = i * segmentDuration;
            const endTime = Math.min((i + 1) * segmentDuration, videoDuration);
            const segmentPath = path.join(tempDir, `segment_${i}.mp4`);
            
            console.log(`   🎬 切分片段 ${i + 1}/${segmentCount}: ${startTime.toFixed(1)}s - ${endTime.toFixed(1)}s`);
            
            // 使用 FFmpeg 切分视频（带轻度压缩确保大小合适）
            try {
                await execPromise(
                    `"${ffmpegPath}" -ss ${startTime} -i "${videoPath}" -t ${segmentDuration} -c:v libx264 -preset fast -crf 28 -c:a aac -y "${segmentPath}"`,
                    { timeout: 120000 }
                );
            } catch (e) {
                // 如果失败，尝试 copy 模式
                console.log(`      重新尝试 copy 模式...`);
                try {
                    await execPromise(
                        `"${ffmpegPath}" -ss ${startTime} -i "${videoPath}" -t ${segmentDuration} -c copy -y "${segmentPath}"`,
                        { timeout: 60000 }
                    );
                } catch (e2) {
                    console.log(`      ⚠️ 片段 ${i + 1} 切分失败，跳过`);
                    continue;
                }
            }
            
            // 检查片段大小
            if (!fs.existsSync(segmentPath)) {
                console.log(`      ⚠️ 片段 ${i + 1} 创建失败，跳过`);
                continue;
            }
            
            const segmentStats = fs.statSync(segmentPath);
            const segmentSizeMB = segmentStats.size / (1024 * 1024);
            console.log(`      片段大小: ${segmentSizeMB.toFixed(2)} MB`);
            
            if (segmentSizeMB > 18) {
                console.log(`      ⚠️ 片段太大，进一步压缩...`);
                const compressedPath = path.join(tempDir, `segment_${i}_compressed.mp4`);
                await execPromise(
                    `"${ffmpegPath}" -i "${segmentPath}" -c:v libx264 -preset ultrafast -crf 35 -vf "scale=640:-2" -c:a aac -b:a 64k -y "${compressedPath}"`,
                    { timeout: 120000 }
                );
                fs.unlinkSync(segmentPath);
                fs.renameSync(compressedPath, segmentPath);
            }
            
            segmentInfos.push({
                index: i,
                path: segmentPath,
                startTime: startTime,
                endTime: endTime,
                duration: endTime - startTime
            });
        }
        
        console.log(`   🚀 开始并发分析 ${segmentInfos.length} 个片段...`);
        
        // 步骤2: 并发分析所有片段（每个请求间隔 3 秒启动）
        const analysisPromises = segmentInfos.map((info, idx) => {
            return new Promise(async (resolve) => {
                // 间隔 3 秒启动每个请求
                await new Promise(r => setTimeout(r, idx * 3000));
                
                console.log(`   📤 发送片段 ${info.index + 1}/${segmentCount} 分析请求...`);
                
                try {
                    const segmentAnalysis = await analyzeVideoSegmentWithGemini(
                        info.path, 
                        info.startTime, 
                        info.duration,
                        info.index + 1,
                        segmentCount,
                        apiKey, 
                        baseUrl, 
                        model,
                        projectSettings,
                        videoInfo
                    );
                    
                    if (segmentAnalysis && segmentAnalysis.segments && segmentAnalysis.segments.length > 0) {
                        // 调整时间戳（加上片段的起始时间）
                        const adjustedSegments = segmentAnalysis.segments.map(seg => ({
                            ...seg,
                            startTime: seg.startTime + info.startTime,
                            endTime: seg.endTime + info.startTime
                        }));
                        resolve({ 
                            index: info.index, 
                            segments: adjustedSegments, 
                            success: true,
                            startTime: info.startTime,
                            endTime: info.endTime
                        });
                    } else {
                        resolve({ 
                            index: info.index, 
                            segments: [], 
                            success: false,
                            startTime: info.startTime,
                            endTime: info.endTime
                        });
                    }
                } catch (error) {
                    console.log(`   ⚠️ 片段 ${info.index + 1} 分析失败: ${error.message}`);
                    resolve({ 
                        index: info.index, 
                        segments: [], 
                        success: false,
                        startTime: info.startTime,
                        endTime: info.endTime
                    });
                }
            });
        });
        
        // 等待所有分析完成
        const results = await Promise.all(analysisPromises);
        
        // 按索引排序
        results.sort((a, b) => a.index - b.index);
        
        // 统计成功和失败
        const successResults = results.filter(r => r.success);
        const failedResults = results.filter(r => !r.success);
        
        console.log(`   📊 分段分析完成: ${successResults.length} 成功, ${failedResults.length} 失败`);
        
        // 步骤3: 从原视频提取关键帧用于综合判断
        let finalSegments = results.flatMap(r => r.segments);
        
        // 如果有失败段或有多个成功段，进行综合判断
        if (failedResults.length > 0 || successResults.length > 1) {
            console.log(`   🖼️ 从原视频提取关键帧进行综合判断...`);
            
            // 计算关键帧数量（每 15-20 秒一张，最多 10 张）
            const keyframeCount = Math.min(Math.max(Math.ceil(videoDuration / 15), 6), 10);
            const keyframes = await extractKeyframes(videoPath, keyframeCount);
            
            console.log(`   ✅ 提取了 ${keyframes.length} 张关键帧`);
            
            // 步骤4: AI 综合判断
            console.log(`   🧠 AI 综合判断中...`);
            
            const synthesisResult = await synthesizeWithKeyframes(
                results,
                failedResults,
                keyframes,
                videoDuration,
                projectSettings,
                apiKey,
                baseUrl,
                model
            );
            
            if (synthesisResult && synthesisResult.segments && synthesisResult.segments.length > 0) {
                finalSegments = synthesisResult.segments;
                console.log(`   ✅ 综合判断完成: ${finalSegments.length} 个片段`);
                
                if (synthesisResult.optimizations && synthesisResult.optimizations.length > 0) {
                    synthesisResult.optimizations.forEach(opt => {
                        console.log(`      - ${opt}`);
                    });
                }
            } else {
                console.log(`   ⚠️ 综合判断未返回有效结果，使用原始分段结果`);
            }
            
            // 清理关键帧临时文件
            for (const kf of keyframes) {
                try { fs.unlinkSync(kf); } catch (e) {}
            }
        }
        
        // 清理临时文件
        for (const info of segmentInfos) {
            try { fs.unlinkSync(info.path); } catch (e) {}
        }
        
        // 清理临时目录
        try { fs.rmdirSync(tempDir); } catch (e) {}
        
        if (finalSegments.length > 0) {
            console.log(`   ✅ 最终结果: ${finalSegments.length} 个片段`);
            return {
                videoDescription: '视频智能分析结果',
                segments: finalSegments
            };
        }
        
        return null;
        
    } catch (error) {
        console.error(`   ❌ 分段分析失败: ${error.message}`);
        // 清理临时目录
        try { fs.rmdirSync(tempDir, { recursive: true }); } catch (e) {}
        return null;
    }
}

// 使用关键帧进行综合判断
async function synthesizeWithKeyframes(segmentResults, failedSegments, keyframes, videoDuration, projectSettings, apiKey, baseUrl, model) {
    try {
        // 构建综合判断 Prompt
        const prompt = createSynthesisPrompt(segmentResults, failedSegments, projectSettings, videoDuration);
        
        // 准备关键帧数据（最多 8 张，避免请求太大）
        const selectedKeyframes = keyframes.slice(0, 8);
        const keyframeParts = [];
        
        for (const kfPath of selectedKeyframes) {
            if (fs.existsSync(kfPath)) {
                try {
                    const imageBuffer = fs.readFileSync(kfPath);
                    const imageBase64 = imageBuffer.toString('base64');
                    keyframeParts.push({
                        inline_data: {
                            mime_type: 'image/jpeg',
                            data: imageBase64
                        }
                    });
                } catch (e) {
                    console.log(`      ⚠️ 读取关键帧失败: ${kfPath}`);
                }
            }
        }
        
        console.log(`      📤 发送综合判断请求 (${keyframeParts.length} 张关键帧)...`);
        
        // 构建请求
        const requestBody = {
            contents: [{
                parts: [
                    { text: prompt },
                    ...keyframeParts
                ]
            }],
            generationConfig: {
                temperature: 0.2,
                maxOutputTokens: 8000,
                responseMimeType: 'application/json'
            }
        };
        
        // 发送请求
        const result = await sendGeminiRequest(requestBody, apiKey, baseUrl, model);
        
        return result;
        
    } catch (error) {
        console.log(`   ⚠️ 综合判断失败: ${error.message}`);
        return null;
    }
}

// 创建综合判断 Prompt
function createSynthesisPrompt(segmentResults, failedSegments, projectSettings, videoDuration) {
    const topic = projectSettings.topic || '产品展示';
    
    // 构建片段分析摘要
    const segmentSummary = segmentResults.map((result) => {
        if (result.success && result.segments.length > 0) {
            return result.segments.map(seg => 
                `  - ${seg.startTime.toFixed(1)}s-${seg.endTime.toFixed(1)}s: [${seg.label}] ${seg.description || ''}`
            ).join('\n');
        } else {
            return `  - ${result.startTime.toFixed(1)}s-${result.endTime.toFixed(1)}s: [分析失败，需要根据关键帧补充]`;
        }
    }).join('\n');
    
    // 构建失败段信息
    const failedInfo = failedSegments.length > 0 
        ? `\n⚠️ 以下时间段分析失败，请根据关键帧补充标签：\n${failedSegments.map(f => `  - ${f.startTime.toFixed(1)}s-${f.endTime.toFixed(1)}s`).join('\n')}`
        : '';
    
    return `你是专业的视频内容分析师。我已经分段分析了一个完整视频，现在需要你综合判断并优化结果。

## 视频基本信息
- 总时长：${videoDuration.toFixed(1)} 秒
- 项目主题：${topic}

## 各段分析结果
${segmentSummary}
${failedInfo}

## 关键帧图片
[附带的图片是从视频中均匀提取的关键帧，覆盖整个视频时长]

## 你的任务

1. **理解整体内容**：根据关键帧和分析结果，理解整个视频的主题和结构

2. **补充失败段**：如果有分析失败的时间段，根据对应时间点的关键帧，补充合适的标签和描述

3. **优化标签一致性**：
   - 检查相邻片段的标签是否合理
   - 如果连续多个片段是同一场景，可以合并
   - 确保标签符合项目主题

4. **标签必须从以下选项中选择**：
   产品展示、使用场景、细节特写、真人出镜、环境展示、
   效果对比、包装展示、配件展示、功能演示、用户体验

## 返回格式

返回 JSON 格式，只返回 JSON，不要其他文字：

{
  "overallTheme": "整体主题描述",
  "videoType": "视频类型",
  "segments": [
    {
      "startTime": 0,
      "endTime": 10.5,
      "label": "产品展示",
      "description": "展示产品外观设计",
      "confidence": 0.9
    }
  ],
  "optimizations": [
    "优化说明1",
    "优化说明2"
  ]
}`;
}

// 分析单个视频片段
async function analyzeVideoSegmentWithGemini(segmentPath, startOffset, segmentDuration, segmentIndex, totalSegments, apiKey, baseUrl, model, projectSettings = {}, videoInfo = {}) {
    try {
        const videoBuffer = fs.readFileSync(segmentPath);
        const videoBase64 = videoBuffer.toString('base64');
        
        // 添加调试日志
        console.log(`      📤 片段 ${segmentIndex} 大小: ${(videoBuffer.length / 1024 / 1024).toFixed(2)} MB`);
        
        const prompt = createSegmentAnalysisPrompt(startOffset, segmentDuration, segmentIndex, totalSegments, projectSettings, videoInfo);

        const requestBody = {
            contents: [{
                parts: [
                    { text: prompt },
                    {
                        inline_data: {
                            mime_type: 'video/mp4',
                            data: videoBase64
                        }
                    }
                ]
            }],
            generationConfig: {
                temperature: 0.1,
                maxOutputTokens: 4000,
                responseMimeType: 'application/json'
            }
        };
        
        return await sendGeminiRequest(requestBody, apiKey, baseUrl, model);
        
    } catch (error) {
        console.log(`      ⚠️ 片段分析失败: ${error.message}`);
        console.log(`      📋 错误详情: ${error.stack}`);
        return null;
    }
}

// 创建片段分析 Prompt
function createSegmentAnalysisPrompt(startOffset, segmentDuration, segmentIndex, totalSegments, projectSettings = {}, videoInfo = {}) {
    // 支持新旧两种设置格式
    const { 
        topic, 
        materialTypes, 
        platform,  // 旧格式：单选
        platforms, // 新格式：多选数组
        style,
        targetAudience,    // 新增：目标用户画像
        contentDirection   // 新增：视频内容方向
    } = projectSettings;
    
    // 构建项目上下文
    let projectContext = '';
    if (topic) {
        projectContext += `\n【项目主题】${topic}`;
    }
    if (targetAudience) {
        projectContext += `\n【目标用户画像】${targetAudience}`;
    }
    if (contentDirection) {
        projectContext += `\n【视频内容方向】${contentDirection}`;
    }
    if (materialTypes && materialTypes.length > 0) {
        projectContext += `\n【参考素材类型】\n${materialTypes.map(t => `- ${t}`).join('\n')}`;
    }
    // 支持新旧平台格式
    const platformList = platforms && platforms.length > 0 ? platforms : (platform ? [platform] : []);
    if (platformList.length > 0) {
        projectContext += `\n【目标平台】${platformList.join('、')}`;
    }
    if (style) {
        projectContext += `\n【视频风格】${style}`;
    }
    
    // 构建视频信息
    let videoInfoText = '';
    if (videoInfo.width && videoInfo.height) {
        videoInfoText = `\n- 视频尺寸: ${videoInfo.width}x${videoInfo.height}
- 宽高比: ${videoInfo.aspectRatio}
- 视频类型: ${videoInfo.videoType}`;
    }
    
    // 构建标签说明（允许自定义标签）
    let labelsSection = `【标签规则】
1. 优先使用以下预设标签：
   产品展示、功能演示、细节特写、使用场景、效果对比、真人出镜、新闻报道、科普讲解、数据展示、专家访谈、用户反馈、品牌宣传、教程演示、对比测试`;
    
    if (materialTypes && materialTypes.length > 0) {
        labelsSection += `\n\n2. 项目特定标签（优先使用）：
   ${materialTypes.join('、')}`;
    }
    
    labelsSection += `\n\n3. 如果以上标签都不合适，可以创建简洁的描述性标签（不超过15个字）`;

    return `你是一个专业的视频内容分析师。这是一个长视频的第 ${segmentIndex}/${totalSegments} 段。
${projectContext}

【片段信息】
- 在原视频中的起始时间: ${startOffset.toFixed(1)}秒
- 片段时长: ${segmentDuration.toFixed(1)}秒${videoInfoText}

【任务】
1. 仔细观看这个视频片段，理解其中的画面和语音内容
2. 根据内容的语义完整性，将这个片段分成多个子片段
3. 每个子片段应该是一个完整的意思表达（5-30秒为宜）
4. 提供相对于这个片段开始的时间戳（从0开始）
5. 尽可能多地提取有价值的素材片段

${labelsSection}

【重要规则】
- 时间戳是相对于这个片段的开始（从0开始）
- 不要在说话中间切断
- 每个片段应该包含完整的信息点
- 尽量提取更多有价值的片段，不要遗漏重要内容
- 标签要具体准确，避免使用"其他"
- 只输出 JSON，不要输出其他内容

【输出格式】
{
  "segments": [
    {
      "startTime": 0,
      "endTime": 15.5,
      "label": "标签名称",
      "description": "详细描述这个片段的内容",
      "confidence": 0.9
    }
  ]
}`;
}

// 发送 Gemini 请求并解析响应（带超时和重试）
async function sendGeminiRequest(requestBody, apiKey, baseUrl, model, retryCount = 0) {
    const apiUrl = `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const maxRetries = 3;
    const timeoutMs = 180000; // 180秒超时（3分钟）
    
    console.log(`   🌐 发送请求到 Gemini API...${retryCount > 0 ? ` (重试 ${retryCount}/${maxRetries})` : ''}`);
    
    try {
        // 创建 AbortController 用于超时控制
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
        
        const response = await fetch(apiUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(requestBody),
            signal: controller.signal
        });
        
        clearTimeout(timeoutId);
        
        console.log(`   📡 API 响应状态: ${response.status} ${response.statusText}`);
        
        const result = await response.json();
        
        // 调试日志（简化）
        const resultStr = JSON.stringify(result);
        console.log(`   📋 API 响应长度: ${resultStr.length} 字符`);
        
        // 检查错误
        if (result.error) {
            console.log(`   ❌ API 错误: ${result.error.message || JSON.stringify(result.error)}`);
            // 如果是可重试的错误，尝试重试
            if (retryCount < maxRetries && (result.error.code === 503 || result.error.code === 429)) {
                console.log(`   🔄 等待 2 秒后重试...`);
                await new Promise(r => setTimeout(r, 2000));
                return sendGeminiRequest(requestBody, apiKey, baseUrl, model, retryCount + 1);
            }
            return null;
        }
        
        // 解析响应 - 增强版
        if (result.candidates && result.candidates[0]?.content?.parts) {
            const parts = result.candidates[0].content.parts;
            
            // 查找非思考过程的文本部分
            let text = '';
            for (const part of parts) {
                if (part.text && !part.thought) {
                    text = part.text;
                    break;
                }
            }
            
            // 如果没找到，使用第一个文本
            if (!text && parts[0]?.text) {
                text = parts[0].text;
            }
            
            console.log(`   📝 Gemini 返回文本 (前200字符): ${text.substring(0, 200)}`);
            
            // 尝试多种方式解析 JSON
            const parsed = parseGeminiResponse(text);
            if (parsed) {
                console.log(`   ✅ Gemini 分析成功: ${parsed.segments?.length || 0} 个片段`);
                return parsed;
            }
        } else {
            console.log('   ⚠️ 响应格式不符合预期');
        }
        
        return null;
    } catch (error) {
        // 处理超时和网络错误
        if (error.name === 'AbortError') {
            console.log(`   ⚠️ 请求超时 (${timeoutMs/1000}秒)`);
        } else {
            console.log(`   ⚠️ 请求失败: ${error.message}`);
        }
        
        // 重试
        if (retryCount < maxRetries) {
            console.log(`   🔄 等待 2 秒后重试...`);
            await new Promise(r => setTimeout(r, 2000));
            return sendGeminiRequest(requestBody, apiKey, baseUrl, model, retryCount + 1);
        }
        
        console.log(`   ❌ 已达到最大重试次数，放弃请求`);
        return null;
    }
}

// 解析 Gemini 响应（增强版）
function parseGeminiResponse(text) {
    // 方法1: 直接解析整个文本（如果是纯 JSON）
    try {
        const fixedText = fixJsonString(text);
        const parsed = JSON.parse(fixedText);
        if (parsed.segments) return parsed;
    } catch (e) {}
    
    // 方法2: 提取 JSON 块
    const jsonMatch = text.match(/\{[\s\S]*"segments"[\s\S]*\}/);
    if (jsonMatch) {
        try {
            const jsonStr = fixJsonString(jsonMatch[0]);
            const parsed = JSON.parse(jsonStr);
            if (parsed.segments) return parsed;
        } catch (e) {
            console.log(`   ⚠️ JSON 解析失败: ${e.message}`);
        }
    }
    
    // 方法3: 从思考过程中提取结构化信息
    const segments = extractSegmentsFromThinking(text);
    if (segments.length > 0) {
        console.log(`   ✅ 从思考过程提取: ${segments.length} 个片段`);
        return { segments };
    }
    
    // 方法4: 宽松正则匹配
    const looseSegments = extractSegmentsLoose(text);
    if (looseSegments.length > 0) {
        console.log(`   ✅ 宽松解析成功: ${looseSegments.length} 个片段`);
        return { segments: looseSegments };
    }
    
    console.log('   ⚠️ 无法解析响应');
    return null;
}

// 从思考过程中提取片段信息
function extractSegmentsFromThinking(text) {
    const segments = [];
    
    // 匹配类似 "from 0 to 26 seconds" 或 "0:00 - 0:26" 或 "0秒到26秒" 的模式
    const patterns = [
        // 英文模式: "from X to Y seconds"
        /from\s+(\d+(?:\.\d+)?)\s*(?:to|-)?\s*(\d+(?:\.\d+)?)\s*seconds?[^.]*?(?:label|category|type)?[:\s]*["']?([^"'\n,]+)["']?/gi,
        // 时间戳模式: "X:XX - Y:YY" 或 "X - Y seconds"
        /(\d+(?::\d+)?(?:\.\d+)?)\s*[-–to]+\s*(\d+(?::\d+)?(?:\.\d+)?)\s*(?:seconds?)?[^.]*?(?:label|标签)?[:\s]*["']?([^"'\n,]+)["']?/gi,
        // 中文模式: "X秒到Y秒"
        /(\d+(?:\.\d+)?)\s*秒?\s*(?:到|至|-)\s*(\d+(?:\.\d+)?)\s*秒[^。]*?(?:标签)?[：:\s]*["']?([^"'\n,。]+)["']?/gi,
    ];
    
    for (const pattern of patterns) {
        let match;
        while ((match = pattern.exec(text)) !== null) {
            const startTime = parseTimeString(match[1]);
            const endTime = parseTimeString(match[2]);
            const label = match[3]?.trim() || '其他';
            
            if (startTime >= 0 && endTime > startTime && endTime - startTime >= 3) {
                // 检查是否已存在类似的片段
                const exists = segments.some(s => 
                    Math.abs(s.startTime - startTime) < 2 && Math.abs(s.endTime - endTime) < 2
                );
                if (!exists) {
                    segments.push({
                        startTime,
                        endTime,
                        label: cleanLabel(label),
                        description: '',
                        confidence: 0.7
                    });
                }
            }
        }
    }
    
    // 按开始时间排序
    segments.sort((a, b) => a.startTime - b.startTime);
    
    return segments;
}

// 解析时间字符串
function parseTimeString(timeStr) {
    if (!timeStr) return -1;
    
    // 处理 "MM:SS" 格式
    if (timeStr.includes(':')) {
        const parts = timeStr.split(':');
        if (parts.length === 2) {
            return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
        }
    }
    
    return parseFloat(timeStr) || 0;
}

// 清理标签
function cleanLabel(label) {
    if (!label) return '其他';
    
    // 移除引号和多余空格
    label = label.replace(/["']/g, '').trim();
    
    // 映射常见英文标签到中文
    const labelMap = {
        'news report': '新闻报道',
        'news': '新闻报道',
        'science explanation': '科普讲解',
        'science': '科普讲解',
        'expert': '科普讲解',
        'data': '数据展示',
        'statistics': '数据展示',
        'product': '产品展示',
        'demo': '功能演示',
        'person': '真人出镜',
        'interview': '真人出镜',
    };
    
    const lowerLabel = label.toLowerCase();
    for (const [key, value] of Object.entries(labelMap)) {
        if (lowerLabel.includes(key)) {
            return value;
        }
    }
    
    return label;
}

// 保留原来的关键帧分析作为最后备选
async function analyzeVideoWithKeyframes(keyframes, videoDuration, apiKey, baseUrl, model) {
    if (!keyframes || keyframes.length === 0) {
        console.log('   ❌ 没有关键帧数据');
        return null;
    }
    
    const selectedFrames = keyframes.slice(0, 10);
    const imageParts = selectedFrames.map(kf => {
        const imageBuffer = fs.readFileSync(kf.path);
        return {
            inline_data: {
                mime_type: 'image/jpeg',
                data: imageBuffer.toString('base64')
            }
        };
    });
    
    const timestampInfo = selectedFrames.map(kf => 
        `帧${kf.index + 1}: ${kf.timestamp.toFixed(1)}秒`
    ).join('\n');
    
    const prompt = createKeyframeAnalysisPrompt(videoDuration, timestampInfo);
    
    const requestBody = {
        contents: [{
            parts: [
                { text: prompt },
                ...imageParts
            ]
        }],
        generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 4000
        }
    };
    
    return await sendGeminiRequest(requestBody, apiKey, baseUrl, model);
}

// 创建视频分析 Prompt（用于直接上传视频）
function createVideoAnalysisPrompt(videoDuration, projectSettings = {}, videoInfo = {}) {
    // 支持新旧两种设置格式
    const { 
        topic, 
        materialTypes, 
        platform,  // 旧格式：单选
        platforms, // 新格式：多选数组
        style,
        targetAudience,    // 新增：目标用户画像
        contentDirection   // 新增：视频内容方向
    } = projectSettings;
    
    // 构建项目上下文
    let projectContext = '';
    if (topic) {
        projectContext += `\n【项目主题】${topic}`;
    }
    if (targetAudience) {
        projectContext += `\n【目标用户画像】${targetAudience}`;
    }
    if (contentDirection) {
        projectContext += `\n【视频内容方向】${contentDirection}`;
    }
    if (materialTypes && materialTypes.length > 0) {
        projectContext += `\n【参考素材类型】\n${materialTypes.map(t => `- ${t}`).join('\n')}`;
    }
    // 支持新旧平台格式
    const platformList = platforms && platforms.length > 0 ? platforms : (platform ? [platform] : []);
    if (platformList.length > 0) {
        projectContext += `\n【目标平台】${platformList.join('、')}`;
    }
    if (style) {
        projectContext += `\n【视频风格】${style}`;
    }
    
    // 构建视频信息
    let videoInfoText = '';
    if (videoInfo.width && videoInfo.height) {
        videoInfoText = `
- 视频尺寸: ${videoInfo.width}x${videoInfo.height}
- 宽高比: ${videoInfo.aspectRatio}
- 视频类型: ${videoInfo.videoType}`;
    }
    
    // 构建标签说明（允许自定义标签）
    let labelsSection = `【标签规则】
1. 优先使用以下预设标签：
   - 产品展示：展示产品外观、整体形象
   - 功能演示：演示产品功能、操作方法
   - 细节特写：产品细节、材质、工艺
   - 使用场景：产品在实际环境中的使用
   - 效果对比：使用前后对比
   - 真人出镜：有人物出现
   - 新闻报道：新闻播报、采访内容
   - 科普讲解：知识讲解、科学说明
   - 数据展示：图表、数据、统计信息
   - 专家访谈：专家或权威人士的采访
   - 用户反馈：用户评价、使用体验
   - 品牌宣传：品牌介绍、企业形象
   - 教程演示：操作教程、使用指南
   - 对比测试：产品对比、性能测试`;

    if (materialTypes && materialTypes.length > 0) {
        labelsSection += `\n\n2. 项目特定标签（优先使用）：
   ${materialTypes.map(t => `- ${t}`).join('\n   ')}`;
    }
    
    labelsSection += `\n\n3. 如果以上标签都不合适，可以创建简洁的描述性标签（不超过15个字）`;

    return `你是一个专业的视频内容分析师。请仔细观看这个视频，理解其中的画面、语音和内容。
${projectContext}

【视频信息】
- 总时长: ${videoDuration.toFixed(1)}秒${videoInfoText}

【任务】
1. 仔细观看视频，理解视频的完整内容
2. 听取视频中的语音/对话内容
3. 根据内容的语义完整性，将视频分成多个片段
4. 每个片段应该是一个完整的意思表达（不要在句子中间切断）
5. 为每个片段提供精确的开始和结束时间戳
6. 尽可能多地提取有价值的素材片段，不要遗漏重要内容

${labelsSection}

【重要规则】
- 切分点必须在语义完整的位置（句子结束、话题转换）
- 不要在说话中间切断
- 每个片段时长建议 5-30 秒
- 尽量提取更多有价值的片段
- 标签要具体准确，避免使用"其他"
- 只输出 JSON，不要输出其他内容

【输出格式】
{
  "videoDescription": "视频整体描述",
  "segments": [
    {
      "startTime": 0,
      "endTime": 15.5,
      "label": "标签名称",
      "description": "详细描述这个片段的内容",
      "transcript": "该片段的语音内容摘要",
      "confidence": 0.9
    }
  ]
}`;
}

// 创建关键帧分析 Prompt（用于大视频回退模式）
function createKeyframeAnalysisPrompt(videoDuration, timestampInfo) {
    return `你是一个专业的视频内容分析师。请分析以下视频的关键帧序列。

【视频信息】
- 总时长: ${videoDuration.toFixed(1)}秒
- 关键帧时间戳:
${timestampInfo}

【任务】
1. 描述视频的整体内容
2. 识别视频中的不同场景/片段
3. 为每个场景建议切分点（开始和结束时间）
4. 为每个场景分配标签和描述

【标签类别】（必须使用以下标签之一）
- 产品展示、功能演示、细节特写、使用场景、效果对比
- 真人出镜、新闻报道、科普讲解、数据展示、其他

【输出格式】请严格按照以下 JSON 格式输出：
{
  "videoDescription": "视频整体描述",
  "segments": [
    {
      "startTime": 0,
      "endTime": 15.5,
      "label": "产品展示",
      "description": "展示产品外观",
      "confidence": 0.9
    }
  ]
}`;
}

// 宽松解析 segments
function extractSegmentsLoose(text) {
    const segments = [];
    try {
        const segmentMatches = text.matchAll(/"startTime"\s*:\s*([\d.]+)[\s\S]*?"endTime"\s*:\s*([\d.]+)[\s\S]*?"label"\s*:\s*"([^"]+)"[\s\S]*?"description"\s*:\s*"([^"]*)"/g);
        for (const match of segmentMatches) {
            segments.push({
                startTime: parseFloat(match[1]),
                endTime: parseFloat(match[2]),
                label: match[3],
                description: match[4],
                confidence: 0.8
            });
        }
    } catch (e) {
        console.log(`   ⚠️ 宽松解析失败: ${e.message}`);
    }
    return segments;
}

// 使用 FFmpeg 场景检测并创建切分点
async function detectScenesAndCreateSplitPoints(videoPath, duration, minLength, maxLength) {
    const ffmpegPath = getFFmpegPath();
    const splitPoints = [];
    
    try {
        // 尝试 FFmpeg 场景检测
        const sceneResult = await execPromise(
            `"${ffmpegPath}" -i "${videoPath}" -filter:v "select='gt(scene,0.3)',showinfo" -f null - 2>&1`,
            { timeout: 60000 }
        );
        
        const sceneMatches = sceneResult.stdout.match(/pts_time:(\d+\.?\d*)/g) || [];
        const sceneTimestamps = sceneMatches.map(m => parseFloat(m.replace('pts_time:', '')));
        
        if (sceneTimestamps.length > 0) {
            // 基于场景检测结果创建切分点
            let lastTime = 0;
            for (const timestamp of sceneTimestamps) {
                if (timestamp - lastTime >= minLength) {
                    splitPoints.push({
                        startTime: lastTime,
                        endTime: timestamp,
                        label: '视频片段',
                        description: `视频片段 ${Math.floor(lastTime)}s-${Math.floor(timestamp)}s`,
                        confidence: 0.5
                    });
                    lastTime = timestamp;
                }
            }
            // 添加最后一段
            if (duration - lastTime >= minLength) {
                splitPoints.push({
                    startTime: lastTime,
                    endTime: duration,
                    label: '视频片段',
                    description: `视频片段 ${Math.floor(lastTime)}s-${Math.floor(duration)}s`,
                    confidence: 0.5
                });
            }
        }
    } catch (e) {
        console.log('   场景检测失败，使用固定时长切分');
    }
    
    // 如果场景检测失败或结果太少，使用固定时长切分
    if (splitPoints.length < 2) {
        splitPoints.length = 0;
        const segmentDuration = Math.min(maxLength, Math.max(minLength, duration / 5));
        let currentTime = 0;
        let segmentIndex = 1;

        while (currentTime < duration) {
            const endTime = Math.min(currentTime + segmentDuration, duration);
            if (endTime - currentTime >= minLength / 2) {
                splitPoints.push({
                    startTime: currentTime,
                    endTime: endTime,
                    label: '视频片段',
                    description: `视频片段 ${segmentIndex} (${Math.floor(currentTime)}s-${Math.floor(endTime)}s)`,
                    confidence: 0.3
                });
                segmentIndex++;
            }
            currentTime = endTime;
        }
    }
    
    return splitPoints;
}

// 获取素材片段列表
function handleLibraryListSegments(req, res) {
    try {
        // 解析 URL 获取 projectPath 参数
        const urlObj = new URL(req.url, `http://${req.headers.host}`);
        const projectPath = urlObj.searchParams.get('projectPath');

        // 根据是否有 projectPath 决定从哪里读取索引
        const indexPath = projectPath
            ? path.join(projectPath, 'segments', '_index.json')
            : path.join(MATERIALS_ROOT, 'segments', '_index.json');

        console.log(`📂 读取素材索引: ${indexPath}`);

        let segments = [];

        // 1. 加载主素材库
        if (fs.existsSync(indexPath)) {
            const data = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
            segments = data.items || [];
            console.log(`✅ 找到 ${segments.length} 个主素材片段`);
        } else if (projectPath) {
            // 兼容旧格式：尝试从 analysis/segments_info.json 和 analysis/tags.json 读取
            const oldSegmentsPath = path.join(projectPath, 'analysis', 'segments_info.json');
            const oldTagsPath = path.join(projectPath, 'analysis', 'tags.json');

            if (fs.existsSync(oldSegmentsPath)) {
                console.log(`📂 使用旧格式素材索引: ${oldSegmentsPath}`);
                const segmentsData = JSON.parse(fs.readFileSync(oldSegmentsPath, 'utf-8'));
                let tagsData = {};

                if (fs.existsSync(oldTagsPath)) {
                    tagsData = JSON.parse(fs.readFileSync(oldTagsPath, 'utf-8'));
                }

                // 转换旧格式到新格式
                segments = (segmentsData.segments || []).map(seg => {
                    const segId = `segment_${String(seg.id).padStart(3, '0')}`;
                    const tagInfo = tagsData[segId] || {};

                    // 构建绝对路径
                    const absolutePath = path.isAbsolute(seg.path)
                        ? seg.path
                        : path.join(__dirname, seg.path);
                    const absoluteThumbnail = seg.thumbnail && (path.isAbsolute(seg.thumbnail)
                        ? seg.thumbnail
                        : path.join(__dirname, seg.thumbnail));

                    return {
                        id: segId,
                        path: absolutePath,
                        thumbnail: absoluteThumbnail || '',
                        duration: seg.duration || 0,
                        startTime: seg.startTime,
                        endTime: seg.endTime,
                        label: tagInfo.primary_tag || tagInfo.primaryTag || '未分类',
                        description: tagInfo.description || tagInfo.desc || '',
                        tags: tagInfo.tags || [],
                        width: 1920,
                        height: 1080,
                        aspectRatio: '16:9',
                        videoType: 'horizontal',
                        source: 'upload',
                        createdAt: new Date().toISOString()
                    };
                });

                console.log(`✅ 从旧格式转换了 ${segments.length} 个素材片段`);
            } else {
                console.log(`⚠️ 索引文件不存在: ${indexPath}`);
            }
        } else {
            console.log(`⚠️ 索引文件不存在: ${indexPath}`);
        }

        // 2. 加载小红书素材库（全局）
        const xhsLibraryPath = path.join(__dirname, 'data', 'materials', 'xhs', 'library', 'index.json');
        if (fs.existsSync(xhsLibraryPath)) {
            try {
                const xhsData = JSON.parse(fs.readFileSync(xhsLibraryPath, 'utf-8'));
                const xhsItems = Array.isArray(xhsData) ? xhsData : [];

                // 🔧 FIX: 转换小红书素材格式并修正文件路径
                const convertedSegments = xhsItems
                    .filter(item => item.type === 'video') // 只包含视频
                    .map(item => {
                        // 修正文件路径：将 F:\ 替换为当前项目根目录
                        let fixedPath = item.file_path;
                        if (fixedPath && fixedPath.includes('F:\\Video-Materials-AutoGEN-Workstation')) {
                            fixedPath = fixedPath.replace(
                                'F:\\Video-Materials-AutoGEN-Workstation',
                                __dirname
                            );
                        }

                        // 检查文件是否实际存在
                        const fileExists = fs.existsSync(fixedPath);
                        if (!fileExists) {
                            console.log(`   ⚠️ 文件不存在: ${fixedPath}`);
                        }

                        return {
                            id: `xhs_${item.id}`,
                            path: fixedPath,
                            url: `/api/library/segment-file?path=${encodeURIComponent(fixedPath)}`, // 使用正确的 URL
                            thumbnail: item.thumbnail || '',
                            duration: 0,
                            label: '小红书素材',
                            description: item.description || item.desc || item.title || '小红书素材', // 统一使用 description
                            source: 'xiaohongshu',
                            note_id: item.note_id,
                            title: item.title,
                            exists: fileExists
                        };
                    })
                    .filter(item => item.exists); // 只返回存在的文件

                segments = segments.concat(convertedSegments);
                console.log(`✅ 找到 ${convertedSegments.length} 个小红书视频素材（已过滤不存在的文件）`);
            } catch (e) {
                console.error(`⚠️ 读取小红书素材库失败: ${e.message}`);
            }
        }

        // 3. 项目小红书素材已经统一到主索引中，不需要单独读取
        // 旧的 materials/xhs_auto_crawled/_index.json 已废弃

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, segments }));
    } catch (error) {
        console.error(`❌ 读取素材列表失败: ${error.message}`);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    }
}

// 删除素材片段
function handleLibraryDeleteSegment(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
        try {
            const urlParts = req.url.split('/');
            const segmentId = urlParts[urlParts.length - 1].split('?')[0]; // 移除查询参数
            
            // 解析请求体获取 projectPath
            let projectPath = '';
            try {
                const data = body ? JSON.parse(body) : {};
                projectPath = data.projectPath || '';
            } catch (e) {}
            
            // 根据是否有 projectPath 决定从哪里读取索引
            const indexPath = projectPath 
                ? path.join(projectPath, 'segments', '_index.json')
                : path.join(MATERIALS_ROOT, 'segments', '_index.json');
            
            if (!fs.existsSync(indexPath)) {
                throw new Error('素材库索引不存在');
            }
            
            const data = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
            const segmentIndex = data.items.findIndex(s => s.id === segmentId);
            
            if (segmentIndex === -1) {
                throw new Error('片段不存在');
            }
            
            const segment = data.items[segmentIndex];
            
            // 删除文件
            if (segment.path && fs.existsSync(segment.path)) {
                fs.unlinkSync(segment.path);
            }
            if (segment.thumbnail && fs.existsSync(segment.thumbnail)) {
                fs.unlinkSync(segment.thumbnail);
            }
            
            // 从索引中移除
            data.items.splice(segmentIndex, 1);
            data.lastUpdated = new Date().toISOString();
            fs.writeFileSync(indexPath, JSON.stringify(data, null, 2));
            
            console.log(`🗑️ 已删除片段: ${segmentId}`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true }));
        } catch (error) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 获取片段文件
function handleLibrarySegmentFile(req, res) {
    try {
        const urlObj = new URL(req.url, `http://${req.headers.host}`);
        const segmentPath = urlObj.searchParams.get('path');
        
        if (!segmentPath || !fs.existsSync(segmentPath)) {
            res.writeHead(404);
            res.end('File not found');
            return;
        }
        
        const ext = path.extname(segmentPath).toLowerCase();
        const mimeTypes = {
            '.mp4': 'video/mp4',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png'
        };
        
        const contentType = mimeTypes[ext] || 'application/octet-stream';
        const stat = fs.statSync(segmentPath);
        
        res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Length': stat.size
        });
        
        fs.createReadStream(segmentPath).pipe(res);
    } catch (error) {
        res.writeHead(500);
        res.end(error.message);
    }
}

// 获取缩略图文件
function handleLibraryThumbnail(req, res) {
    try {
        const urlObj = new URL(req.url, `http://${req.headers.host}`);
        const thumbnailPath = urlObj.searchParams.get('path');
        
        if (!thumbnailPath || !fs.existsSync(thumbnailPath)) {
            // 返回默认占位图
            res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
            res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect fill="#333" width="160" height="90"/><text x="80" y="50" fill="#666" text-anchor="middle" font-size="12">无缩略图</text></svg>`);
            return;
        }
        
        const ext = path.extname(thumbnailPath).toLowerCase();
        const mimeTypes = {
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.gif': 'image/gif'
        };
        
        const contentType = mimeTypes[ext] || 'image/jpeg';
        const stat = fs.statSync(thumbnailPath);
        
        res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Length': stat.size,
            'Cache-Control': 'public, max-age=86400'
        });
        
        fs.createReadStream(thumbnailPath).pipe(res);
    } catch (error) {
        res.writeHead(500);
        res.end(error.message);
    }
}

// 获取声音文件
function handleLibraryVoiceFile(req, res) {
    try {
        const urlObj = new URL(req.url, `http://${req.headers.host}`);
        const voicePath = urlObj.searchParams.get('path');
        
        if (!voicePath || !fs.existsSync(voicePath)) {
            res.writeHead(404);
            res.end('File not found');
            return;
        }
        
        const ext = path.extname(voicePath).toLowerCase();
        const mimeTypes = {
            '.mp3': 'audio/mpeg',
            '.wav': 'audio/wav',
            '.m4a': 'audio/mp4',
            '.aac': 'audio/aac'
        };
        
        const contentType = mimeTypes[ext] || 'application/octet-stream';
        const stat = fs.statSync(voicePath);
        
        res.writeHead(200, {
            'Content-Type': contentType,
            'Content-Length': stat.size
        });
        
        fs.createReadStream(voicePath).pipe(res);
    } catch (error) {
        res.writeHead(500);
        res.end(error.message);
    }
}

// ==================== v4 创作 API 处理函数 ====================

// AI 生成脚本
function handleCreateGenerateScript(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { title, productInfo, platform, duration, style, availableLabels, materialStats, totalSegments, targetVideoType, segments, digitalHumans } = data;
            
            if (!title) {
                throw new Error('请提供营销标题');
            }
            
            console.log(`🤖 AI 生成脚本: ${title}`);
            console.log(`   目标视频类型: ${targetVideoType || '不限'}`);
            console.log(`   素材库: ${totalSegments || 0} 个片段, ${availableLabels?.length || 0} 种标签`);
            console.log(`   详细素材: ${segments?.length || 0} 个`);
            console.log(`   数字人: ${digitalHumans?.length || 0} 个`);
            
            // 调用 Gemini 生成脚本
            const script = await generateScriptWithGemini({
                title,
                productInfo: productInfo || '',
                platform: platform || 'douyin',
                duration: duration || 30,
                style: style || 'professional',
                availableLabels: availableLabels || ['产品展示', '功能演示', '细节特写', '使用场景'],
                materialStats: materialStats || {},
                totalSegments: totalSegments || 0,
                targetVideoType: targetVideoType || '',
                segments: segments || [],  // 传递详细素材信息
                digitalHumans: digitalHumans || []  // 传递数字人信息
            });
            
            if (script) {
                console.log(`✅ 脚本生成成功: ${script.scenes?.length || 0} 个场景`);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, script }));
            } else {
                throw new Error('脚本生成失败');
            }
            
        } catch (error) {
            console.error('❌ 脚本生成失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 素材驱动脚本生成（混剪真人视频专用）
function handleCreateGenerateScriptMaterialDriven(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { title, productInfo, platform, duration, style, availableLabels, materialStats, totalSegments, targetVideoType, segments, digitalHumans } = data;
            
            if (!title) {
                throw new Error('请提供营销标题');
            }
            
            // 检查素材库是否为空
            if (!segments || segments.length === 0) {
                throw new Error('素材库为空，请先在素材库中上传素材');
            }
            
            console.log(`🎬 素材驱动脚本生成: ${title}`);
            console.log(`   目标视频类型: ${targetVideoType || '不限'}`);
            console.log(`   素材库: ${totalSegments || segments.length} 个片段, ${availableLabels?.length || 0} 种标签`);
            console.log(`   数字人: ${digitalHumans?.length || 0} 个`);
            
            // 调用素材驱动专用的 Gemini 生成
            const script = await generateMaterialDrivenScriptWithGemini({
                title,
                productInfo: productInfo || '',
                platform: platform || 'douyin',
                duration: duration || 30,
                style: style || 'professional',
                availableLabels: availableLabels || [],
                materialStats: materialStats || {},
                totalSegments: totalSegments || segments.length,
                targetVideoType: targetVideoType || '',
                segments: segments,
                digitalHumans: digitalHumans || []
            });
            
            if (script) {
                console.log(`✅ 素材驱动脚本生成成功: ${script.scenes?.length || 0} 个场景`);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, script }));
            } else {
                throw new Error('脚本生成失败');
            }
            
        } catch (error) {
            console.error('❌ 素材驱动脚本生成失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 素材驱动专用的 Gemini 脚本生成
async function generateMaterialDrivenScriptWithGemini(params) {
    const { title, productInfo, platform, duration, style, availableLabels, materialStats, totalSegments, targetVideoType, segments, digitalHumans } = params;
    
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
    const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';
    
    if (!apiKey) {
        return generateMaterialDrivenMockScript(params);
    }
    
    const platformNames = { 'douyin': '抖音', 'xiaohongshu': '小红书', 'shipinhao': '视频号', 'bilibili': 'B站' };
    const styleNames = { 'lively': '活泼有趣', 'professional': '专业可信', 'emotional': '情感共鸣' };
    
    // 构建详细的素材库信息
    let materialInfo = '\n【🎯 素材库现有素材（必须使用）】\n';
    materialInfo += '⚠️ 这是素材驱动模式！你必须基于以下实际素材来设计脚本！\n\n';
    
    const groupedSegments = {};
    segments.forEach(seg => {
        const label = seg.label || '未分类';
        if (!groupedSegments[label]) groupedSegments[label] = [];
        groupedSegments[label].push(seg);
    });
    
    for (const [label, segs] of Object.entries(groupedSegments)) {
        materialInfo += `📁 【${label}】共 ${segs.length} 个素材:\n`;
        segs.slice(0, 5).forEach(seg => {
            materialInfo += `   - [${seg.id}] ${seg.description || '无描述'} (${(seg.duration || 0).toFixed(1)}秒, ${seg.videoType || '未知'})\n`;
        });
        if (segs.length > 5) materialInfo += `   ... 还有 ${segs.length - 5} 个素材\n`;
        materialInfo += '\n';
    }
    
    // 数字人信息
    let digitalHumanInfo = '';
    if (digitalHumans && digitalHumans.length > 0) {
        digitalHumanInfo = '\n【👤 可用数字人】\n';
        digitalHumanInfo += '建议在开场或结尾安排数字人出镜，增加视频真实感。\n';
        digitalHumans.forEach(dh => {
            digitalHumanInfo += `- ${dh.name}: ${dh.description || '真人数字人'}\n`;
        });
        digitalHumanInfo += '\n💡 数字人场景的 requiredLabel 设为 "真人出镜"\n';
    }
    
    const prompt = `你是一个专业的短视频编剧，擅长"素材驱动"的脚本创作。

【🎯 核心任务：素材驱动脚本生成】
这是"混剪真人视频"功能，核心原则是：
1. 先分析素材库中实际存在的素材
2. 基于这些素材设计脚本场景
3. 确保每个场景都能在素材库中找到匹配的素材
4. 预期素材匹配率 80%+

【营销目标】
- 标题：${title}
- 产品信息：${productInfo || '无'}
- 目标平台：${platformNames[platform] || platform}
- 目标时长：${duration}秒
- 视频风格：${styleNames[style] || style}
- 目标视频类型：${targetVideoType || '不限'}
${materialInfo}
${digitalHumanInfo}

【⚠️ 强制规则】
1. requiredLabel 必须从以下标签中选择：${availableLabels.join('、')}${digitalHumans.length > 0 ? '、真人出镜' : ''}
2. 不要使用素材库中不存在的标签！
3. 场景描述要与素材库中的实际素材内容匹配
4. 如果有数字人，安排 1-2 个"真人出镜"场景

【场景时长参考】
- 开场冲击：4-6秒
- 产品展示：6-10秒
- 功能演示：8-12秒
- 真人出镜：5-8秒
- 结尾CTA：4-6秒

【输出格式】严格按照 JSON 格式：
{
  "title": "视频标题",
  "hook": "开场文案（前3秒吸引注意力）",
  "scenes": [
    {
      "sceneNumber": 1,
      "duration": 6,
      "description": "场景描述（与素材库素材匹配）",
      "requiredLabel": "素材标签（必须从素材库已有标签选择）",
      "voiceover": "配音文案",
      "textOverlay": "画面文字",
      "leftEmphasis": "左侧强调（4-8字）",
      "rightEmphasis": "右侧强调（4-8字）",
      "isDigitalHuman": false
    }
  ],
  "cta": "结尾行动号召",
  "totalDuration": ${duration}
}`;

    try {
        const response = await fetch(
            `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0.7, maxOutputTokens: 16000 }
                })
            }
        );
        
        const result = await response.json();
        
        if (result.candidates && result.candidates[0]?.content?.parts?.[0]?.text) {
            const text = result.candidates[0].content.parts[0].text;
            console.log(`📝 素材驱动脚本 Gemini 返回 (前300字): ${text.substring(0, 300)}...`);
            
            const parsed = robustJsonParse(text, params);
            if (parsed) {
                // 验证场景标签是否来自素材库
                const validLabels = new Set([...availableLabels, '真人出镜', '数字人出镜']);
                if (parsed.scenes) {
                    parsed.scenes.forEach(scene => {
                        if (!validLabels.has(scene.requiredLabel)) {
                            console.log(`⚠️ 场景 ${scene.sceneNumber} 标签 "${scene.requiredLabel}" 不在素材库中，替换为最接近的标签`);
                            scene.requiredLabel = availableLabels[0] || '产品展示';
                        }
                    });
                }
                return parsed;
            }
        }
        
        console.log('Gemini 返回格式异常，使用模拟脚本');
        return generateMaterialDrivenMockScript(params);
        
    } catch (error) {
        console.error('素材驱动 Gemini 脚本生成失败:', error.message);
        return generateMaterialDrivenMockScript(params);
    }
}

// 素材驱动模拟脚本（无 API 时使用）
function generateMaterialDrivenMockScript(params) {
    const { title, productInfo, duration, availableLabels, digitalHumans } = params;

    const labels = availableLabels.length > 0 ? availableLabels : ['产品展示', '功能演示', '细节特写'];
    const hasDigitalHuman = digitalHumans && digitalHumans.length > 0;

    // 根据标签生成更有意义的配音文案
    const labelVoiceovers = {
        '产品展示': '这款产品的外观设计非常精致，做工细腻，品质感十足！',
        '功能演示': '来看看它的核心功能，操作简单，效果惊艳！',
        '细节特写': '细节决定品质，每一处都经过精心打磨！',
        '使用场景': '无论是日常使用还是特殊场合，都能完美胜任！',
        '效果对比': '使用前后对比明显，效果立竿见影！',
        '开箱展示': '开箱第一眼就被惊艳到了，包装精美，配件齐全！',
        '真人出镜': '大家好，今天给大家介绍一款我超喜欢的产品！',
        '数字人出镜': '大家好，今天给大家介绍一款超棒的产品！',
        '未分类': '这款产品真的太棒了，各方面表现都很出色！'
    };

    const scenes = [];
    let remainingDuration = duration;
    let sceneNumber = 1;

    // 开场场景
    const openingDuration = Math.min(6, remainingDuration);
    scenes.push({
        sceneNumber: sceneNumber++,
        duration: openingDuration,
        description: '开场吸引注意力',
        requiredLabel: labels[0],
        voiceover: `${title}，今天必须给大家安利一下！`,
        textOverlay: title,
        leftEmphasis: '必看',
        rightEmphasis: '',
        isDigitalHuman: false
    });
    remainingDuration -= openingDuration;

    // 数字人场景（如果有）
    if (hasDigitalHuman && remainingDuration > 8) {
        const dhDuration = Math.min(8, remainingDuration);
        scenes.push({
            sceneNumber: sceneNumber++,
            duration: dhDuration,
            description: '数字人介绍产品',
            requiredLabel: '真人出镜',
            voiceover: labelVoiceovers['真人出镜'],
            textOverlay: '',
            leftEmphasis: '',
            rightEmphasis: '',
            isDigitalHuman: true
        });
        remainingDuration -= dhDuration;
    }

    // 中间场景（使用素材库标签）
    const middleSceneCount = Math.max(1, Math.floor(remainingDuration / 8));
    const middleDuration = Math.floor(remainingDuration / (middleSceneCount + 1));

    for (let i = 0; i < middleSceneCount && remainingDuration > 6; i++) {
        const label = labels[i % labels.length];
        const sceneDuration = Math.min(middleDuration, remainingDuration - 5);
        // 使用预设的配音文案，如果没有则使用通用文案
        const voiceover = labelVoiceovers[label] || `这个${label}环节展示了产品的核心优势，真的很不错！`;
        scenes.push({
            sceneNumber: sceneNumber++,
            duration: sceneDuration,
            description: `${label}展示`,
            requiredLabel: label,
            voiceover: voiceover,
            textOverlay: label === '未分类' ? '产品亮点' : label,
            leftEmphasis: '亮点',
            rightEmphasis: '',
            isDigitalHuman: false
        });
        remainingDuration -= sceneDuration;
    }

    // 结尾场景
    if (remainingDuration > 0) {
        scenes.push({
            sceneNumber: sceneNumber++,
            duration: remainingDuration,
            description: '结尾行动号召',
            requiredLabel: labels[labels.length - 1] || labels[0],
            voiceover: '心动不如行动，点击下方链接立即购买，限时优惠不要错过！',
            textOverlay: '立即购买',
            leftEmphasis: '限时优惠',
            rightEmphasis: '',
            isDigitalHuman: false
        });
    }

    console.log(`📝 生成模拟脚本: ${scenes.length} 个场景, 标签: ${labels.join('、')}`);

    return {
        title: title,
        hook: `${title}，错过后悔！`,
        scenes: scenes,
        cta: '点击下方链接，立即购买！',
        totalDuration: duration
    };
}

// 使用 Gemini 生成脚本
async function generateScriptWithGemini(params) {
    const { title, productInfo, platform, duration, style, availableLabels, materialStats, totalSegments, targetVideoType, segments, digitalHumans } = params;
    
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
    const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';
    
    if (!apiKey) {
        // 如果没有 Gemini API，返回模拟脚本
        return generateMockScript(params);
    }
    
    const platformNames = {
        'douyin': '抖音',
        'xiaohongshu': '小红书',
        'shipinhao': '视频号'
    };
    
    const styleNames = {
        'lively': '活泼有趣',
        'professional': '专业可信',
        'emotional': '情感共鸣'
    };
    
    // 🔧 改进：构建详细的素材库信息（包含每个素材的描述）
    let materialInfo = '';
    if (segments && segments.length > 0) {
        materialInfo = '\n【⚠️ 重要：素材库现有素材详情】\n';
        materialInfo += '你必须基于以下实际存在的素材来设计脚本场景！\n\n';
        
        // 按标签分组显示素材
        const groupedSegments = {};
        segments.forEach((seg, index) => {
            const label = seg.label || '未分类';
            if (!groupedSegments[label]) {
                groupedSegments[label] = [];
            }
            groupedSegments[label].push({
                index,
                id: seg.id,
                description: seg.description || '无描述',
                duration: seg.duration || 0,
                videoType: seg.videoType || '未知'
            });
        });
        
        for (const [label, segs] of Object.entries(groupedSegments)) {
            materialInfo += `📁 【${label}】共 ${segs.length} 个素材:\n`;
            segs.slice(0, 5).forEach(seg => {  // 每类最多显示5个
                materialInfo += `   - [${seg.id}] ${seg.description} (${seg.duration.toFixed(1)}秒, ${seg.videoType})\n`;
            });
            if (segs.length > 5) {
                materialInfo += `   ... 还有 ${segs.length - 5} 个素材\n`;
            }
            materialInfo += '\n';
        }
        
        materialInfo += `\n⚠️ 素材驱动脚本规则：\n`;
        materialInfo += `1. 【强制】每个场景的 requiredLabel 必须从上述已有标签中选择\n`;
        materialInfo += `2. 【强制】场景描述要与素材库中实际存在的素材内容匹配\n`;
        materialInfo += `3. 【禁止】不要要求素材库中不存在的内容（如：专家访谈、新闻剪辑等）\n`;
        materialInfo += `4. 【建议】优先使用数量多、描述详细的素材类型\n`;
    } else if (materialStats && Object.keys(materialStats).length > 0) {
        materialInfo = '\n【素材库现有素材类型】\n';
        for (const [label, stats] of Object.entries(materialStats)) {
            materialInfo += `- ${label}: ${stats.count}个片段, 总时长${stats.totalDuration.toFixed(1)}秒`;
            if (stats.videoTypes && stats.videoTypes.length > 0) {
                materialInfo += ` (${stats.videoTypes.join('/')})`;
            }
            materialInfo += '\n';
        }
        materialInfo += `\n⚠️ requiredLabel 必须从上述已有素材类型中选择！\n`;
    } else {
        materialInfo = '\n【素材库状态】素材库为空，使用通用标签：产品展示、功能演示、细节特写、使用场景\n';
    }
    
    // 🔧 新增：数字人信息
    let digitalHumanInfo = '';
    if (digitalHumans && digitalHumans.length > 0) {
        digitalHumanInfo = '\n【可用数字人】\n';
        digitalHumanInfo += '你可以在脚本中安排数字人出镜场景，增加视频真实感和信任度。\n';
        digitalHumans.forEach(dh => {
            digitalHumanInfo += `- ${dh.name}: ${dh.description || '真人数字人'}\n`;
        });
        digitalHumanInfo += `\n💡 数字人使用建议：\n`;
        digitalHumanInfo += `1. 在开场或结尾安排数字人出镜，增加亲和力\n`;
        digitalHumanInfo += `2. 在产品讲解环节安排数字人，增加专业感\n`;
        digitalHumanInfo += `3. 数字人场景的 requiredLabel 设为 "数字人出镜"\n`;
        digitalHumanInfo += `4. 数字人场景建议时长 5-10 秒\n`;
    }
    
    // 计算配音字数要求（中文约3-4字/秒）
    const wordsPerSecond = 3.5;
    const totalWords = Math.round(duration * wordsPerSecond);
    const sceneCount = Math.max(3, Math.min(8, Math.ceil(duration / 10)));  // 每10秒一个场景
    const wordsPerScene = Math.round(totalWords / sceneCount);
    
    const prompt = `你是一个专业的短视频编剧。请根据以下信息生成一个营销短视频脚本。

【⚠️ 核心原则：素材驱动脚本】
这是一个"素材驱动"的脚本生成任务。你必须：
1. 先仔细阅读素材库中实际存在的素材
2. 基于这些实际素材来设计脚本场景
3. 确保每个场景都能在素材库中找到匹配的素材
4. 不要凭空想象素材库中不存在的内容

【营销目标】
- 标题：${title}
- 产品信息：${productInfo || '无'}
- 目标平台：${platformNames[platform] || platform}
- 目标时长：${duration}秒
- 视频风格：${styleNames[style] || style}
- 目标视频类型：${targetVideoType || '不限'}
${materialInfo}
${digitalHumanInfo}

【⚠️ 重要：配音驱动的场景时长分配】
- 不要平均分配时长！根据内容重要性自然分配
- 参考标准视频的场景时长分配规律：
  * 痛点冲击场景：4-7秒（短而有力，快速抓住注意力）
  * 产品亮相场景：5-8秒（中短时长，展示产品外观）
  * 功能演示场景：10-15秒（中等时长，展示核心功能）
  * 技术讲解场景：15-20秒（较长时长，深度讲解技术）
  * 数字人出镜场景：5-10秒（真人讲解，增加信任感）
  * 使用场景展示：8-12秒（中等时长，展示实际应用）
  * 总结CTA场景：5-7秒（短促有力，行动号召）

【任务】
1. 仔细分析素材库中的实际素材内容
2. 基于实际素材设计视频脚本（确保每个场景都有对应素材）
3. 如果有数字人，安排1-2个数字人出镜场景增加真实感
4. 为每个场景生成配音文案和强调字幕
5. 生成结尾文案和行动号召（CTA）

【输出格式】请严格按照以下 JSON 格式输出：
{
  "title": "视频标题",
  "hook": "开场文案（前3秒吸引注意力）",
  "scenes": [
    {
      "sceneNumber": 1,
      "duration": 10,
      "description": "场景描述（要与素材库中的实际素材匹配）",
      "requiredLabel": "素材标签（必须从素材库已有标签中选择，或使用'数字人出镜'）",
      "voiceover": "配音文案",
      "textOverlay": "画面文字（可选）",
      "leftEmphasis": "核心卖点（4-8字）",
      "rightEmphasis": "规格参数（4-8字）",
      "isDigitalHuman": false
    }
  ],
  "cta": "结尾行动号召",
  "totalDuration": ${duration},
  "highlightKeywords": ["关键词1", "关键词2", "关键词3"]
}

注意：
1. ⚠️ 最重要：requiredLabel 必须从素材库实际存在的标签中选择！
2. 如果是数字人场景，设置 requiredLabel 为 "数字人出镜"，isDigitalHuman 为 true
3. 场景描述要与素材库中的实际素材内容匹配
4. 不要要求素材库中不存在的内容
5. 根据内容重要性自然分配场景时长，不要平均分配`;

    try {
        const response = await fetch(
            `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.7,
                        maxOutputTokens: 16000
                    }
                })
            }
        );
        
        const result = await response.json();
        
        if (result.candidates && result.candidates[0]?.content?.parts?.[0]?.text) {
            const text = result.candidates[0].content.parts[0].text;
            
            // 调试：打印原始返回（截取前500字符）
            console.log(`📝 Gemini 原始返回 (前500字): ${text.substring(0, 500)}...`);
            
            // 增强 JSON 解析容错
            const parsed = robustJsonParse(text, params);
            if (parsed) {
                return parsed;
            }
        }
        
        console.log('Gemini 返回格式异常，使用模拟脚本');
        return generateMockScript(params);
        
    } catch (error) {
        console.error('Gemini 脚本生成失败:', error.message);
        return generateMockScript(params);
    }
}

// 🔧 强大的 JSON 解析函数 - 处理 Gemini 返回的各种格式问题
function robustJsonParse(text, params) {
    // 方法1: 直接提取 JSON 对象
    try {
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
            let jsonStr = jsonMatch[0];
            console.log(`   方法1: 提取到 JSON 长度 ${jsonStr.length} 字符`);
            jsonStr = fixJsonString(jsonStr);
            const parsed = JSON.parse(jsonStr);
            if (parsed.scenes && Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
                console.log(`✅ Gemini JSON 解析成功 (方法1): ${parsed.scenes.length} 个场景`);
                return parsed;
            } else {
                console.log(`   方法1: JSON 解析成功但没有 scenes 数组`);
            }
        } else {
            console.log(`   方法1: 没有匹配到 JSON 对象`);
        }
    } catch (e1) {
        console.log(`   方法1失败: ${e1.message}`);
    }
    
    // 方法2: 逐个提取场景对象
    try {
        const scenes = [];
        // 匹配每个场景对象 - 使用更宽松的正则
        const sceneRegex = /\{\s*"sceneNumber"\s*:\s*(\d+)[^}]*"duration"\s*:\s*(\d+)[^}]*"description"\s*:\s*"([^"]*)"[^}]*"requiredLabel"\s*:\s*"([^"]*)"[^}]*"voiceover"\s*:\s*"([^"]*)"/g;
        let match;
        while ((match = sceneRegex.exec(text)) !== null) {
            scenes.push({
                sceneNumber: parseInt(match[1]),
                duration: parseInt(match[2]),
                description: match[3],
                requiredLabel: match[4],
                voiceover: match[5],
                textOverlay: '',
                leftEmphasis: '',
                rightEmphasis: ''
            });
        }
        if (scenes.length > 0) {
            console.log(`✅ Gemini JSON 解析成功 (方法2-正则提取): ${scenes.length} 个场景`);
            return {
                title: params.title,
                hook: extractField(text, 'hook') || '',
                scenes: scenes,
                cta: extractField(text, 'cta') || '',
                totalDuration: params.duration,
                highlightKeywords: extractArrayField(text, 'highlightKeywords') || []
            };
        }
    } catch (e2) {
        console.log(`   方法2失败: ${e2.message}`);
    }
    
    // 方法3: 手动解析 scenes 数组
    try {
        const scenesStart = text.indexOf('"scenes"');
        if (scenesStart !== -1) {
            // 找到 scenes 数组的开始
            const arrayStart = text.indexOf('[', scenesStart);
            if (arrayStart !== -1) {
                // 找到匹配的结束括号
                let depth = 0;
                let arrayEnd = -1;
                for (let i = arrayStart; i < text.length; i++) {
                    if (text[i] === '[') depth++;
                    if (text[i] === ']') depth--;
                    if (depth === 0) {
                        arrayEnd = i;
                        break;
                    }
                }
                if (arrayEnd !== -1) {
                    let scenesStr = text.substring(arrayStart, arrayEnd + 1);
                    scenesStr = fixJsonString(scenesStr);
                    const scenes = JSON.parse(scenesStr);
                    if (scenes.length > 0) {
                        console.log(`✅ Gemini JSON 解析成功 (方法3-手动提取): ${scenes.length} 个场景`);
                        return {
                            title: params.title,
                            hook: extractField(text, 'hook') || '',
                            scenes: scenes,
                            cta: extractField(text, 'cta') || '',
                            totalDuration: params.duration,
                            highlightKeywords: extractArrayField(text, 'highlightKeywords') || []
                        };
                    }
                }
            }
        }
    } catch (e3) {
        console.log(`   方法3失败: ${e3.message}`);
    }
    
    // 方法4: 逐行解析场景
    try {
        const scenes = [];
        const lines = text.split('\n');
        let currentScene = null;
        
        for (const line of lines) {
            const sceneNumMatch = line.match(/"sceneNumber"\s*:\s*(\d+)/);
            if (sceneNumMatch) {
                if (currentScene) scenes.push(currentScene);
                currentScene = { sceneNumber: parseInt(sceneNumMatch[1]) };
            }
            if (currentScene) {
                const durationMatch = line.match(/"duration"\s*:\s*(\d+)/);
                if (durationMatch) currentScene.duration = parseInt(durationMatch[1]);
                
                const descMatch = line.match(/"description"\s*:\s*"([^"]*)"/);
                if (descMatch) currentScene.description = descMatch[1];
                
                const labelMatch = line.match(/"requiredLabel"\s*:\s*"([^"]*)"/);
                if (labelMatch) currentScene.requiredLabel = labelMatch[1];
                
                const voiceMatch = line.match(/"voiceover"\s*:\s*"([^"]*)"/);
                if (voiceMatch) currentScene.voiceover = voiceMatch[1];
            }
        }
        if (currentScene) scenes.push(currentScene);
        
        // 过滤有效场景
        const validScenes = scenes.filter(s => s.sceneNumber && s.duration && s.voiceover);
        if (validScenes.length > 0) {
            console.log(`✅ Gemini JSON 解析成功 (方法4-逐行解析): ${validScenes.length} 个场景`);
            return {
                title: params.title,
                hook: extractField(text, 'hook') || '',
                scenes: validScenes,
                cta: extractField(text, 'cta') || '',
                totalDuration: params.duration,
                highlightKeywords: extractArrayField(text, 'highlightKeywords') || []
            };
        }
    } catch (e4) {
        console.log(`   方法4失败: ${e4.message}`);
    }
    
    console.log(`⚠️ 所有 JSON 解析方法都失败了`);
    return null;
}

// 修复 JSON 字符串的常见问题
function fixJsonString(jsonStr) {
    // 1. 移除 markdown 代码块标记
    jsonStr = jsonStr.replace(/```json\s*/g, '').replace(/```\s*/g, '');
    
    // 2. 把中文引号替换成安全字符（使用 Unicode 精确匹配）
    // 中文左双引号 U+201C, 中文右双引号 U+201D
    jsonStr = jsonStr.replace(/\u201C/g, '「').replace(/\u201D/g, '」');
    // 中文左单引号 U+2018, 中文右单引号 U+2019
    jsonStr = jsonStr.replace(/\u2018/g, '『').replace(/\u2019/g, '』');
    
    // 3. 移除尾部多余逗号
    jsonStr = jsonStr.replace(/,(\s*[}\]])/g, '$1');
    
    // 4. 修复对象/数组后缺少逗号的情况 (但不在字符串内)
    jsonStr = jsonStr.replace(/([}\]])(\s*\n\s*)(")/g, '$1,$2$3');
    
    // 5. 移除注释
    jsonStr = jsonStr.replace(/\/\/.*$/gm, '');
    jsonStr = jsonStr.replace(/\/\*[\s\S]*?\*\//g, '');
    
    // 6. 修复单引号为双引号（但要小心中文内容）
    // 只替换作为 JSON 键值分隔符的单引号
    jsonStr = jsonStr.replace(/'([^']*)'(\s*:)/g, '"$1"$2');
    jsonStr = jsonStr.replace(/:\s*'([^']*)'/g, ': "$1"');
    
    // 7. 修复中文冒号和逗号
    jsonStr = jsonStr.replace(/：/g, ':');
    jsonStr = jsonStr.replace(/，/g, ',');
    
    // 8. 移除字符串内的换行符（可能导致解析失败）
    jsonStr = jsonStr.replace(/"([^"]*)\n([^"]*)"/g, '"$1 $2"');
    
    // 9. 修复数字后面直接跟字符串的情况（缺少逗号）
    jsonStr = jsonStr.replace(/(\d)(\s*\n\s*")/g, '$1,$2');
    
    return jsonStr;
}

// 从文本中提取单个字段值
function extractField(text, fieldName) {
    const regex = new RegExp(`"${fieldName}"\\s*:\\s*"([^"]*)"`, 'i');
    const match = text.match(regex);
    return match ? match[1] : null;
}

// 从文本中提取数组字段
function extractArrayField(text, fieldName) {
    const regex = new RegExp(`"${fieldName}"\\s*:\\s*\\[([^\\]]*)\\]`, 'i');
    const match = text.match(regex);
    if (match) {
        try {
            return JSON.parse(`[${match[1]}]`);
        } catch {
            // 尝试提取引号内的内容
            const items = match[1].match(/"([^"]*)"/g);
            return items ? items.map(s => s.replace(/"/g, '')) : [];
        }
    }
    return [];
}

// 从标题提取关键词（用于强调字幕）- 只提取纯中文词组
function extractKeywordsFromTitle(title) {
    if (!title) return ['品质保证', '核心功能', '精致做工', '强烈推荐'];
    
    // 按标点符号分割
    const parts = title.split(/[！!？?。.，,、\s：:]+/).filter(Boolean);
    
    // 提取2-6个字的纯中文词组
    const keywords = parts
        .filter(p => p.length >= 2 && p.length <= 6)
        .filter(p => /^[\u4e00-\u9fa5]+$/.test(p));  // 只保留纯中文
    
    // 过滤停用词
    const stopWords = ['的', '是', '在', '有', '和', '与', '或', '等', '了', '着', '过', '这个', '那个', '什么', '怎么', '为什么', '一个', '一款'];
    const filtered = keywords.filter(w => !stopWords.some(sw => w.includes(sw)));
    
    // 补充默认值
    const defaults = ['品质保证', '核心功能', '精致做工', '强烈推荐'];
    return [...filtered.slice(0, 4), ...defaults].slice(0, 4);
}

// 从产品信息提取关键词 - 只提取纯中文卖点词汇
function extractKeywordsFromProduct(productInfo) {
    if (!productInfo) return ['高效过滤', '安全健康', '品质保证', '值得信赖'];
    
    // 提取核心卖点词汇（4-6个字的中文词组）
    const sellingPoints = [];
    
    // 常见卖点关键词模式
    const pointPatterns = [
        /高精度[\u4e00-\u9fa5]{0,2}/g,
        /[\u4e00-\u9fa5]{0,2}过滤[\u4e00-\u9fa5]{0,2}/g,
        /[\u4e00-\u9fa5]{0,2}拦截[\u4e00-\u9fa5]{0,2}/g,
        /[\u4e00-\u9fa5]{2,4}技术/g,
        /[\u4e00-\u9fa5]{2,4}功能/g,
        /大通量/g,
        /即滤即饮/g,
        /长效[\u4e00-\u9fa5]{0,4}/g,
        /安全[\u4e00-\u9fa5]{0,2}/g,
        /健康[\u4e00-\u9fa5]{0,2}/g,
        /[\u4e00-\u9fa5]{2}保证/g,
        /[\u4e00-\u9fa5]{2}守护/g
    ];
    
    for (const pattern of pointPatterns) {
        const matches = productInfo.match(pattern) || [];
        sellingPoints.push(...matches);
    }
    
    // 过滤：只保留4-6个字的纯中文词组
    const stopWords = ['的', '是', '在', '有', '和', '与', '或', '等', '了', '可以', '能够', '具有', '采用', '同时'];
    const filtered = sellingPoints
        .filter(w => w.length >= 4 && w.length <= 6)
        .filter(w => /^[\u4e00-\u9fa5]+$/.test(w))  // 只保留纯中文
        .filter(w => !stopWords.some(sw => w.includes(sw)));
    
    // 去重
    const unique = [...new Set(filtered)];
    
    const defaults = ['高效过滤', '安全健康', '品质保证', '值得信赖'];
    return [...unique.slice(0, 4), ...defaults].slice(0, 4);
}

// 生成模拟脚本（当 Gemini 不可用时）- 根据素材动态分配场景
function generateMockScript(params) {
    const { title, duration, availableLabels, productInfo, materialStats } = params;
    
    const labels = availableLabels.length > 0 ? availableLabels : ['产品展示', '功能演示', '细节特写', '使用场景'];
    
    // 从标题和产品信息中提取关键词作为强调字幕
    const titleKeywords = extractKeywordsFromTitle(title);
    const productKeywords = extractKeywordsFromProduct(productInfo);
    
    // 根据素材库动态计算场景数量和时长
    let sceneCount = 4;  // 默认4个场景
    let sceneDurations = [];
    
    if (materialStats && Object.keys(materialStats).length > 0) {
        // 计算素材的平均时长
        const totalMaterialDuration = Object.values(materialStats)
            .reduce((sum, s) => sum + (s.totalDuration || 0), 0);
        const totalMaterialCount = Object.values(materialStats)
            .reduce((sum, s) => sum + (s.count || 0), 0);
        const avgDuration = totalMaterialCount > 0 ? totalMaterialDuration / totalMaterialCount : 10;
        
        // 根据目标时长和素材平均时长计算场景数量（2-8个场景）
        sceneCount = Math.max(2, Math.min(8, Math.round(duration / avgDuration)));
        
        console.log(`   📊 素材统计: ${totalMaterialCount}个片段, 平均${avgDuration.toFixed(1)}秒, 分配${sceneCount}个场景`);
    }
    
    // 计算每个场景的时长
    const baseDuration = Math.floor(duration / sceneCount);
    sceneDurations = Array(sceneCount).fill(baseDuration);
    // 最后一个场景补足剩余时长
    sceneDurations[sceneCount - 1] = duration - baseDuration * (sceneCount - 1);
    
    // 计算每个场景需要的配音字数（约3.5字/秒）
    const wordsPerSecond = 3.5;
    
    // 场景描述和配音模板 - 增强版，配音更长
    const sceneTemplates = [
        { 
            desc: '展示产品整体外观', 
            voice: '今天给大家介绍一款超棒的产品，它的外观设计非常精致，每一个细节都经过精心打磨，无论是材质还是工艺都达到了行业顶尖水平。'
        },
        { 
            desc: '演示产品核心功能', 
            voice: '接下来看看它的核心功能，这个功能真的太实用了，完全解决了我们日常生活中的痛点问题，使用起来非常方便快捷。'
        },
        { 
            desc: '展示产品细节', 
            voice: '再来看看细节做工，每一处都非常精致，用料扎实，品质感满满，这种细节处理在同价位产品中真的很少见。'
        },
        { 
            desc: '使用场景演示', 
            voice: '来看看实际使用效果，无论是在家里还是办公室，都能完美适配各种场景，真正做到了一机多用，性价比超高。'
        },
        { 
            desc: '产品优势对比', 
            voice: '和市面上其他产品相比，它的优势非常明显，不仅功能更强大，价格也更实惠，而且售后服务也特别到位。'
        },
        { 
            desc: '用户体验展示', 
            voice: '很多用户使用后都给出了非常好的反馈，大家都说这个产品真的很实用，完全超出了预期，强烈推荐给身边的朋友。'
        },
        { 
            desc: '产品特色介绍', 
            voice: '这个特色功能真的很贴心，设计团队充分考虑了用户的实际需求，让使用体验提升了一个档次，这才是真正的用心之作。'
        },
        { 
            desc: '真人推荐', 
            voice: '我自己用过之后真的很满意，无论是性能还是品质都非常出色，现在限时优惠中，有需要的朋友千万不要错过，强烈推荐！'
        }
    ];
    
    // 动态生成场景
    const scenes = [];
    for (let i = 0; i < sceneCount; i++) {
        const template = sceneTemplates[i % sceneTemplates.length];
        const isLastScene = i === sceneCount - 1;
        const sceneDuration = sceneDurations[i];
        
        // 根据场景时长调整配音长度
        const targetWords = Math.round(sceneDuration * wordsPerSecond);
        let voiceover = template.voice;
        
        // 如果配音太短，重复或扩展
        while (voiceover.length < targetWords) {
            voiceover += `，${template.voice}`;
        }
        // 如果太长，裁剪
        if (voiceover.length > targetWords * 1.2) {
            voiceover = voiceover.substring(0, Math.round(targetWords * 1.1));
        }
        
        scenes.push({
            sceneNumber: i + 1,
            duration: sceneDuration,
            description: template.desc,
            requiredLabel: isLastScene ? '真人出镜' : labels[i % labels.length],
            voiceover: voiceover,
            textOverlay: i === 0 ? title : (isLastScene ? '限时优惠' : null),
            leftEmphasis: titleKeywords[i % titleKeywords.length] || '品质保证',
            rightEmphasis: productKeywords[i % productKeywords.length] || '值得信赖'
        });
    }
    
    return {
        title: title,
        hook: `你还在为${title.replace(/[！!？?。.]/g, '')}发愁吗？`,
        scenes: scenes,
        cta: '点击下方链接，限时优惠中！',
        totalDuration: duration,
        highlightKeywords: [...titleKeywords, ...productKeywords].filter((v, i, a) => a.indexOf(v) === i).slice(0, 10)
    };
}

// AI 生成营销标题
function handleCreateGenerateTitles(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { productInfo, platform, topic, targetAudience, contentDirection } = data;
            
            if (!productInfo && !topic) {
                throw new Error('请提供产品信息或项目主题');
            }
            
            console.log(`🤖 AI 生成营销标题:`);
            console.log(`   主题: ${topic || '无'}`);
            console.log(`   产品信息: ${productInfo || '无'}`);
            console.log(`   目标用户: ${targetAudience || '无'}`);
            
            // 调用 Gemini 生成标题，传递完整信息
            const titles = await generateTitlesWithGemini(
                { productInfo, topic, targetAudience, contentDirection },
                productInfo || topic,
                platform || 'douyin'
            );
            
            if (titles && titles.length > 0) {
                console.log(`✅ 标题生成成功: ${titles.length} 个`);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, titles }));
            } else {
                // 如果 Gemini 失败，返回模拟标题
                const mockTitles = generateMockTitles(productInfo || topic, platform);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, titles: mockTitles }));
            }
            
        } catch (error) {
            console.error('❌ 标题生成失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 生成模拟标题（当 Gemini 不可用时）
function generateMockTitles(productInfo, platform) {
    const templates = {
        'douyin': [
            `这个${productInfo}太绝了！`,
            `${productInfo}的正确打开方式`,
            `被${productInfo}惊艳到了！`,
            `${productInfo}避坑指南`,
            `用了${productInfo}之后真香`,
            `${productInfo}测评来了`,
            `为什么都在买${productInfo}`,
            `${productInfo}值不值得买`,
            `${productInfo}使用心得`,
            `入手${productInfo}一周感受`
        ],
        'xiaohongshu': [
            `🔥 ${productInfo}真实测评`,
            `✨ 被${productInfo}种草了！`,
            `💯 ${productInfo}使用心得`,
            `🌟 ${productInfo}开箱分享`,
            `❤️ 安利${productInfo}`,
            `💎 ${productInfo}必买理由`,
            `🎯 ${productInfo}避坑指南`,
            `⭐ ${productInfo}一周体验`,
            `🔔 ${productInfo}值得入手`,
            `💡 ${productInfo}使用技巧`
        ],
        'shipinhao': [
            `${productInfo}深度解析`,
            `专业测评${productInfo}`,
            `${productInfo}使用指南`,
            `${productInfo}对比评测`,
            `${productInfo}选购攻略`,
            `${productInfo}优缺点分析`,
            `${productInfo}值得买吗`,
            `${productInfo}真实体验`,
            `${productInfo}购买建议`,
            `${productInfo}使用技巧`
        ]
    };
    
    return templates[platform] || templates['douyin'];
}

// 素材匹配
function handleCreateMatchMaterials(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { script, projectPath, targetVideoType, targetAspectRatio } = data;
            
            if (!script || !script.scenes) {
                throw new Error('请提供有效的脚本');
            }
            
            console.log(`🔍 开始素材匹配: ${script.scenes.length} 个场景`);
            console.log(`   目标视频类型: ${targetVideoType || '不限'}, 目标宽高比: ${targetAspectRatio || '不限'}`);
            
            // 加载素材库 - 优先使用项目路径，否则使用全局路径
            const indexPath = projectPath 
                ? path.join(projectPath, 'segments', '_index.json')
                : path.join(MATERIALS_ROOT, 'segments', '_index.json');
            
            console.log(`📂 素材索引路径: ${indexPath}`);
            
            let segments = [];
            if (fs.existsSync(indexPath)) {
                const indexData = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                segments = indexData.items || [];
                console.log(`📦 找到 ${segments.length} 个素材片段`);
            } else {
                console.log(`⚠️ 素材索引不存在: ${indexPath}`);
            }
            
            // 如果指定了目标视频类型，先过滤不兼容的素材
            let filteredSegments = segments;
            if (targetVideoType) {
                const compatibleSegments = segments.filter(seg => {
                    // 如果素材没有视频类型信息，暂时保留
                    if (!seg.videoType) return true;
                    return seg.videoType === targetVideoType;
                });
                
                if (compatibleSegments.length > 0) {
                    filteredSegments = compatibleSegments;
                    console.log(`📐 按视频类型过滤后: ${filteredSegments.length} 个兼容素材 (${targetVideoType})`);
                } else {
                    console.log(`⚠️ 没有找到 ${targetVideoType} 类型的素材，使用全部素材`);
                }
            }
            
            // 🚀 使用 Gemini AI 进行智能匹配
            console.log(`🤖 使用 Gemini AI 进行智能素材匹配...`);
            const aiMatchResult = await matchMaterialsWithGemini(script.scenes, filteredSegments, targetVideoType);
            
            if (aiMatchResult && aiMatchResult.success) {
                console.log(`✅ AI 匹配完成: ${aiMatchResult.matchedScenes.filter(m => m.status === 'matched').length} 匹配, ${aiMatchResult.gaps.length} 缺口`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    matchedScenes: aiMatchResult.matchedScenes,
                    gaps: aiMatchResult.gaps
                }));
                return;
            }
            
            // 如果 AI 匹配失败，回退到传统算法
            console.log(`⚠️ AI 匹配失败，使用传统算法...`);
            const fallbackResult = await matchMaterialsTraditional(script.scenes, filteredSegments, targetVideoType);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                matchedScenes: fallbackResult.matchedScenes,
                gaps: fallbackResult.gaps
            }));
            
        } catch (error) {
            console.error('❌ 素材匹配失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 🤖 使用 Gemini AI 进行智能素材匹配
async function matchMaterialsWithGemini(scenes, segments, targetVideoType) {
    try {
        const apiKey = config['Gemini-API-KEY'] || process.env.GEMINI_API_KEY;
        const baseUrl = config['Gemini-BASE-URL'] || process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com';
        const model = config['Gemini-MODEL'] || process.env.GEMINI_MODEL || 'gemini-1.5-flash';
        
        if (!apiKey) {
            console.log('   ⚠️ 未配置 Gemini API Key，跳过 AI 匹配');
            return null;
        }
        
        // 准备素材列表（简化版，只包含关键信息）
        const materialsInfo = segments.map((seg, index) => ({
            index: index,
            id: seg.id,
            label: seg.label,
            description: seg.description,
            duration: seg.duration,
            videoType: seg.videoType,
            confidence: seg.confidence,
            createdAt: seg.createdAt  // 用于判断新旧
        }));
        
        // 准备场景需求
        const scenesInfo = scenes.map(scene => ({
            sceneNumber: scene.sceneNumber,
            duration: scene.duration,
            description: scene.description,
            voiceover: scene.voiceover,
            requiredLabel: scene.requiredLabel
        }));
        
        // 构建 Prompt
        const prompt = `你是一个专业的视频素材匹配专家。请根据视频脚本的每个场景需求，从素材库中选择最合适的素材。

【场景需求】
${JSON.stringify(scenesInfo, null, 2)}

【可用素材库】
${JSON.stringify(materialsInfo, null, 2)}

【匹配规则】
1. 根据场景的 description 和 voiceover 理解场景含义
2. 从素材库中选择语义最匹配的素材（优先考虑 label 和 description 的语义相关性）
3. 优先选择较新的素材（createdAt 时间越近越好）
4. 每个场景选择不同的素材，避免重复使用
5. 考虑素材时长是否接近场景需求时长
6. 如果目标视频类型是 ${targetVideoType}，优先选择相同类型的素材
7. 如果没有合适的素材，标记为缺口（gap）

【输出格式】请严格按照以下 JSON 格式输出：
{
  "matches": [
    {
      "sceneNumber": 1,
      "selectedMaterialIndex": 0,
      "selectedMaterialId": "seg_xxx",
      "matchReason": "该素材展示了微塑料的显微镜特写，与场景需求完美匹配",
      "similarity": 0.95,
      "status": "matched"
    },
    {
      "sceneNumber": 2,
      "selectedMaterialIndex": null,
      "selectedMaterialId": null,
      "matchReason": "没有找到合适的产品展示素材",
      "similarity": 0,
      "status": "gap"
    }
  ]
}

注意：
1. selectedMaterialIndex 是素材在素材库数组中的索引（0开始）
2. 如果没有合适素材，selectedMaterialIndex 和 selectedMaterialId 设为 null，status 设为 "gap"
3. matchReason 要详细说明为什么选择这个素材
4. similarity 是匹配度（0-1之间）`;

        console.log(`   📤 发送 Gemini AI 匹配请求...`);
        console.log(`   场景数: ${scenes.length}, 素材数: ${segments.length}`);

        let response, result, text;

        // 判断是否为 GLM API
        if (baseUrl.includes('bigmodel.cn')) {
            const endpoint = `${baseUrl}/chat/completions`;
            response = await fetch(endpoint, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${apiKey}`
                },
                body: JSON.stringify({
                    model: model,
                    messages: [{ role: 'user', content: prompt }],
                    temperature: 0.3,
                    max_tokens: 16000
                })
            });

            if (!response.ok) {
                console.log(`   ❌ GLM API 请求失败: ${response.status}`);
                return null;
            }

            result = await response.json();
            text = result.choices?.[0]?.message?.content;

            if (!text) {
                console.log(`   ❌ GLM 返回格式异常`);
                return null;
            }

        } else {
            // Gemini API
            response = await fetch(
                `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: {
                            temperature: 0.3,
                            maxOutputTokens: 16000,
                            responseMimeType: 'application/json'
                        }
                    })
                }
            );

            if (!response.ok) {
                console.log(`   ❌ Gemini API 请求失败: ${response.status}`);
                return null;
            }

            result = await response.json();

            if (!result.candidates || !result.candidates[0]?.content?.parts?.[0]?.text) {
                console.log(`   ❌ Gemini 返回格式异常`);
                return null;
            }

            text = result.candidates[0].content.parts[0].text;
        }
        console.log(`   📥 Gemini 返回: ${text.substring(0, 200)}...`);
        
        // 🔧 使用增强的 JSON 解析（复用 robustJsonParse 的修复逻辑）
        let aiMatches;
        try {
            // 先尝试直接解析
            const jsonMatch = text.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                let jsonStr = jsonMatch[0];
                jsonStr = fixJsonString(jsonStr);  // 使用修复函数
                aiMatches = JSON.parse(jsonStr);
            } else {
                aiMatches = JSON.parse(fixJsonString(text));
            }
        } catch (e) {
            console.log(`   ❌ JSON 解析失败: ${e.message}`);
            
            // 🔧 改进的宽松解析 - 更健壮地提取每个匹配对象
            try {
                const matches = [];
                
                // 方法1: 按 sceneNumber 分割，逐个提取
                const sceneBlocks = text.split(/"sceneNumber"\s*:/);
                for (let i = 1; i < sceneBlocks.length; i++) {
                    const block = sceneBlocks[i];
                    try {
                        // 提取 sceneNumber
                        const sceneNumMatch = block.match(/^\s*(\d+)/);
                        if (!sceneNumMatch) continue;
                        const sceneNumber = parseInt(sceneNumMatch[1]);
                        
                        // 提取 selectedMaterialIndex
                        const indexMatch = block.match(/"selectedMaterialIndex"\s*:\s*(\d+|null)/);
                        const selectedMaterialIndex = indexMatch ? 
                            (indexMatch[1] === 'null' ? null : parseInt(indexMatch[1])) : null;
                        
                        // 提取 selectedMaterialId
                        const idMatch = block.match(/"selectedMaterialId"\s*:\s*"?([^",}\s]*)"?/);
                        const selectedMaterialId = idMatch ? 
                            (idMatch[1] === 'null' || idMatch[1] === '' ? null : idMatch[1]) : null;
                        
                        // 提取 matchReason (可能包含中文和特殊字符)
                        const reasonMatch = block.match(/"matchReason"\s*:\s*"((?:[^"\\]|\\.)*)"/);
                        const matchReason = reasonMatch ? reasonMatch[1].replace(/\\"/g, '"') : '匹配成功';
                        
                        // 提取 status
                        const statusMatch = block.match(/"status"\s*:\s*"([^"]*)"/);
                        const status = statusMatch ? statusMatch[1] : 
                            (selectedMaterialIndex !== null ? 'matched' : 'gap');
                        
                        // 提取 similarity
                        const simMatch = block.match(/"similarity"\s*:\s*([\d.]+)/);
                        const similarity = simMatch ? parseFloat(simMatch[1]) : 0.8;
                        
                        matches.push({
                            sceneNumber,
                            selectedMaterialIndex,
                            selectedMaterialId,
                            matchReason,
                            similarity,
                            status
                        });
                        
                        console.log(`   📦 提取场景 ${sceneNumber}: index=${selectedMaterialIndex}, status=${status}`);
                    } catch (blockError) {
                        console.log(`   ⚠️ 解析块 ${i} 失败: ${blockError.message}`);
                    }
                }
                
                if (matches.length > 0) {
                    console.log(`   ✅ 宽松解析成功: ${matches.length} 个匹配结果`);
                    aiMatches = { matches };
                } else {
                    // 方法2: 尝试原来的正则方式
                    const matchRegex = /"sceneNumber"\s*:\s*(\d+)[^}]*?"selectedMaterialIndex"\s*:\s*(\d+|null)[^}]*?"selectedMaterialId"\s*:\s*"?([^",}]*)"?[^}]*?"matchReason"\s*:\s*"([^"]*)"[^}]*?"status"\s*:\s*"([^"]*)"/g;
                    let match;
                    while ((match = matchRegex.exec(text)) !== null) {
                        matches.push({
                            sceneNumber: parseInt(match[1]),
                            selectedMaterialIndex: match[2] === 'null' ? null : parseInt(match[2]),
                            selectedMaterialId: match[3] === 'null' ? null : match[3],
                            matchReason: match[4],
                            similarity: 0.8,
                            status: match[5]
                        });
                    }
                    
                    if (matches.length > 0) {
                        console.log(`   ✅ 正则解析成功: ${matches.length} 个匹配结果`);
                        aiMatches = { matches };
                    } else {
                        console.log(`   ❌ 所有解析方法都失败`);
                        return null;
                    }
                }
            } catch (e2) {
                console.log(`   ❌ 宽松解析也失败: ${e2.message}`);
                return null;
            }
        }
        
        if (!aiMatches.matches || !Array.isArray(aiMatches.matches)) {
            console.log(`   ❌ AI 返回格式不正确`);
            return null;
        }
        
        // 🔧 验证解析结果完整性
        const parsedSceneNumbers = new Set(aiMatches.matches.map(m => m.sceneNumber));
        const missingScenes = scenes.filter(s => !parsedSceneNumbers.has(s.sceneNumber));
        
        if (missingScenes.length > 0) {
            console.log(`   ⚠️ 解析结果不完整，缺少 ${missingScenes.length} 个场景: ${missingScenes.map(s => s.sceneNumber).join(', ')}`);
            // 为缺失的场景添加 gap 状态
            for (const scene of missingScenes) {
                aiMatches.matches.push({
                    sceneNumber: scene.sceneNumber,
                    selectedMaterialIndex: null,
                    selectedMaterialId: null,
                    matchReason: 'AI 返回被截断，请手动选择素材',
                    similarity: 0,
                    status: 'gap'
                });
            }
            console.log(`   📝 已补充缺失场景为 gap 状态`);
        }
        
        // 转换为标准格式
        const matchedScenes = [];
        const gaps = [];
        
        for (const match of aiMatches.matches) {
            const scene = scenes.find(s => s.sceneNumber === match.sceneNumber);
            if (!scene) continue;
            
            if (match.status === 'matched' && match.selectedMaterialIndex !== null) {
                const segment = segments[match.selectedMaterialIndex];
                if (segment) {
                    matchedScenes.push({
                        sceneNumber: match.sceneNumber,
                        requiredLabel: scene.requiredLabel,
                        matchedSegment: segment,
                        similarity: match.similarity || 0.8,
                        matchDetails: [match.matchReason],
                        status: 'matched',
                        matchedBy: 'gemini-ai'
                    });
                    console.log(`   ✅ 场景 ${match.sceneNumber}: ${match.matchReason}`);
                } else {
                    console.log(`   ⚠️ 场景 ${match.sceneNumber}: 素材索引无效`);
                }
            } else {
                matchedScenes.push({
                    sceneNumber: match.sceneNumber,
                    requiredLabel: scene.requiredLabel,
                    matchedSegment: null,
                    status: 'gap'
                });
                
                gaps.push({
                    sceneNumber: match.sceneNumber,
                    requiredLabel: scene.requiredLabel,
                    voiceover: scene.voiceover,
                    suggestion: match.matchReason || '请上传相关素材',
                    targetVideoType: targetVideoType || '不限'
                });
                console.log(`   ⚠️ 场景 ${match.sceneNumber}: ${match.matchReason}`);
            }
        }
        
        return {
            success: true,
            matchedScenes,
            gaps
        };
        
    } catch (error) {
        console.log(`   ❌ Gemini AI 匹配失败: ${error.message}`);
        return null;
    }
}

// 传统素材匹配算法（作为备用）
async function matchMaterialsTraditional(scenes, segments, targetVideoType) {
    const matchedScenes = [];
    const gaps = [];
    const usedSegmentIds = new Set();  // 记录已使用的素材ID，避免重复
    
    for (const scene of scenes) {
        const sceneNumber = scene.sceneNumber;
        const requiredLabel = scene.requiredLabel;
        const sceneDescription = scene.description || '';
        const sceneVoiceover = scene.voiceover || '';
        
        // 排除已使用的素材
        const availableSegments = segments.filter(seg => !usedSegmentIds.has(seg.id));
                
        // 多维度匹配算法
        const scoredSegments = availableSegments.map(segment => {
                    let score = 0;
                    let matchDetails = [];
                    
            // 1. 标签匹配 (权重 35%)
            if (segment.label === requiredLabel) {
                score += 35;
                matchDetails.push('标签匹配');
            } else if (segment.secondary === requiredLabel) {
                score += 17;
                matchDetails.push('次要标签匹配');
            }
            
            // 2. 关键词匹配 (权重 25%)
            const segmentKeywords = segment.keywords || [];
            const sceneKeywords = extractKeywords(sceneDescription + ' ' + sceneVoiceover);
            const keywordMatches = segmentKeywords.filter(k => 
                sceneKeywords.some(sk => k.includes(sk) || sk.includes(k))
            );
            if (keywordMatches.length > 0) {
                score += Math.min(25, keywordMatches.length * 8);
                matchDetails.push(`关键词匹配: ${keywordMatches.join(', ')}`);
            }
            
            // 3. 视频尺寸匹配 (权重 20%)
            if (targetVideoType && segment.videoType) {
                if (segment.videoType === targetVideoType) {
                    score += 20;
                    matchDetails.push(`尺寸匹配: ${segment.videoType}`);
                } else {
                    // 尺寸不匹配，扣分
                    score -= 15;
                    matchDetails.push(`尺寸不匹配: ${segment.videoType} vs ${targetVideoType}`);
                }
            }
            
            // 4. 情绪/适合场景匹配 (权重 12%)
            const suitableFor = segment.suitableFor || [];
            const sceneType = detectSceneType(sceneDescription);
            if (suitableFor.includes(sceneType)) {
                score += 12;
                matchDetails.push(`场景类型匹配: ${sceneType}`);
            }
            
            // 5. 时长匹配 (权重 8%)
            const durationDiff = Math.abs((segment.duration || 0) - scene.duration);
            if (durationDiff < 2) {
                score += 8;
                matchDetails.push('时长匹配');
            } else if (durationDiff < 5) {
                score += 4;
                matchDetails.push('时长接近');
            }
            
            return {
                segment,
                score,
                matchDetails,
                similarity: Math.max(0, score) / 100
            };
        });
        
        // 按分数排序
        scoredSegments.sort((a, b) => b.score - a.score);
        
        // 选择最佳匹配（分数 > 25 才算匹配成功）
        const bestMatch = scoredSegments[0];
        
        if (bestMatch && bestMatch.score >= 25) {
            // 记录已使用的素材ID
            usedSegmentIds.add(bestMatch.segment.id);
            
            matchedScenes.push({
                sceneNumber,
                requiredLabel,
                matchedSegment: bestMatch.segment,
                similarity: bestMatch.similarity,
                matchDetails: bestMatch.matchDetails,
                status: 'matched'
            });
            console.log(`   场景 ${sceneNumber}: 匹配成功 (${bestMatch.score}分) - ${bestMatch.matchDetails.join(', ')}`);
        } else {
            // 没有匹配的素材
            matchedScenes.push({
                sceneNumber,
                requiredLabel,
                matchedSegment: null,
                status: 'gap'
            });
            
            gaps.push({
                sceneNumber,
                requiredLabel,
                voiceover: scene.voiceover,
                suggestion: requiredLabel === '真人出镜' ? '使用数字人填补' : '请上传相关素材',
                targetVideoType: targetVideoType || '不限'
            });
            console.log(`   场景 ${sceneNumber}: 缺口 - 需要 ${requiredLabel} (${targetVideoType || '不限'})`);
        }
    }
    
    console.log(`✅ 传统匹配完成: ${matchedScenes.filter(m => m.status === 'matched').length} 匹配, ${gaps.length} 缺口`);
    
    return { matchedScenes, gaps };
}

// 从文本中提取关键词
function extractKeywords(text) {
    if (!text) return [];
    // 简单的关键词提取：移除常见词，提取名词性词汇
    const stopWords = ['的', '了', '是', '在', '和', '与', '或', '这', '那', '有', '个', '一', '不', '也', '都', '就', '要', '会', '可以', '能', '让', '把', '被', '给', '从', '到', '对', '为', '以', '及', '等'];
    const words = text.split(/[\s,，。！？、；：""''（）\[\]【】]+/).filter(w => w.length >= 2 && !stopWords.includes(w));
    return [...new Set(words)].slice(0, 10);
}

// 检测场景类型
function detectSceneType(description) {
    if (!description) return '展示';
    const typeMap = {
        '开箱': ['开箱', '拆封', '包装', '快递'],
        '测评': ['测评', '评测', '体验', '试用', '对比'],
        '教程': ['教程', '教学', '步骤', '方法', '如何', '怎么'],
        '种草': ['推荐', '安利', '种草', '必买', '好物'],
        '对比': ['对比', '比较', 'vs', 'VS', '区别'],
        '科普': ['科普', '知识', '原理', '解释', '为什么'],
        '故事': ['故事', '经历', '分享', '日常'],
        '促销': ['促销', '优惠', '折扣', '活动', '限时']
    };
    
    for (const [type, keywords] of Object.entries(typeMap)) {
        if (keywords.some(k => description.includes(k))) {
            return type;
        }
    }
    return '展示';
}

// AI提取视频卖点处理函数
function handleExtractSellingPoints(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { videoPath, projectTheme = '' } = data;
            
            console.log(`🤖 AI提取视频卖点: ${videoPath || '无视频'}`);
            
            // 调用AI提取函数
            const result = await extractSellingPointsWithAI(videoPath, projectTheme);
            
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ 
                success: true, 
                ...result
            }));
            
        } catch (error) {
            console.error('AI提取卖点失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// ==================== PyCaps 动态字幕处理函数 ====================

// PyCaps 样式预设
const PYCAPS_STYLE_PRESETS = {
    marketing: { name: '营销通用', description: '适合产品营销视频' },
    douyin: { name: '抖音爆款', description: '高对比度、大字体' },
    xiaohongshu: { name: '小红书种草', description: '清新可爱风格' }
};

// 获取 PyCaps 状态
function handlePyCapsStatus(req, res) {
    // 检查 Python 和 PyCaps 是否可用
    const { spawn } = require('child_process');

    // 🔧 FIX: 使用动态 Python 路径
    const pythonPath = PYTHON311_PATH;
    const pythonCheck = spawn(pythonPath, ['-c', 'import pycaps; print("ok")']);

    let output = '';
    let errorOutput = '';

    pythonCheck.stdout.on('data', (data) => {
        output += data.toString();
    });

    pythonCheck.stderr.on('data', (data) => {
        errorOutput += data.toString();
    });

    // 语言选项
    const languages = {
        'zh-cn': { name: '简体中文', whisperLang: 'zh' },
        'zh-tw': { name: '繁体中文', whisperLang: 'zh' },
        'en': { name: 'English', whisperLang: 'en' }
    };

    pythonCheck.on('close', (code) => {
        const pycapsAvailable = code === 0 && output.includes('ok');

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
            success: true,
            pycapsAvailable,
            styles: PYCAPS_STYLE_PRESETS,
            languages,
            installCommand: 'pip install "pycaps[all] @ git+https://github.com/francozanardi/pycaps.git"',
            message: pycapsAvailable ? 'PyCaps 已就绪' : 'PyCaps 未安装，请先安装'
        }));
    });

    pythonCheck.on('error', () => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
            success: true,
            pycapsAvailable: false,
            styles: PYCAPS_STYLE_PRESETS,
            languages,
            installCommand: 'pip install "pycaps[all] @ git+https://github.com/francozanardi/pycaps.git"',
            message: 'Python 未安装或不可用'
        }));
    });
}

// 使用 PyCaps 生成动态字幕
function handlePyCapsGenerate(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { 
                videoPath, 
                outputPath, 
                style = 'marketing', 
                language = 'zh-cn',
                aiTagging = true,
                srtPath = null,
                subtitleData = null,
                whisperModel = 'base'
            } = data;
            
            if (!videoPath) {
                throw new Error('请提供视频路径');
            }
            
            console.log(`🎬 PyCaps 动态字幕生成...`);
            console.log(`   输入: ${videoPath}`);
            console.log(`   样式: ${style}`);
            console.log(`   语言: ${language}`);
            console.log(`   AI标记: ${aiTagging}`);
            console.log(`   Whisper模型: ${whisperModel}`);
            if (srtPath) console.log(`   SRT文件: ${srtPath}`);
            if (subtitleData) console.log(`   字幕数据: ${subtitleData.length} 条`);
            
            // 确定输出路径
            const finalOutputPath = outputPath || videoPath.replace('.mp4', '_pycaps.mp4');
            
            // 调用 Python PyCaps 模块
            const result = await runPyCapsGenerate(videoPath, finalOutputPath, style, language, aiTagging, srtPath, subtitleData, whisperModel);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(result));
            
        } catch (error) {
            console.error('❌ PyCaps 生成失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 运行 PyCaps Python 脚本
async function runPyCapsGenerate(videoPath, outputPath, style, language, aiTagging, srtPath, subtitleData, whisperModel) {
    return new Promise((resolve, reject) => {
        const { spawn } = require('child_process');

        // 🔧 FIX: 使用动态 Python 路径
        const pythonPath = PYTHON311_PATH;

        // Python 脚本路径
        const scriptPath = path.join(__dirname, 'ai_service', 'pycaps_subtitle.py');

        // 处理字幕数据
        let subtitleDataStr = 'None';
        if (subtitleData && Array.isArray(subtitleData) && subtitleData.length > 0) {
            subtitleDataStr = JSON.stringify(subtitleData).replace(/'/g, "\\'");
        }

        // 处理 SRT 路径
        const srtPathStr = srtPath ? `'${srtPath.replace(/\\/g, '/')}'` : 'None';

        // 构建 Python 命令
        const pythonCode = `
import sys
import json
sys.path.insert(0, '${path.join(__dirname, 'ai_service').replace(/\\/g, '/')}')
from pycaps_subtitle import PyCapsSubtitleGenerator

generator = PyCapsSubtitleGenerator()

# 解析字幕数据
subtitle_data = ${subtitleDataStr !== 'None' ? `json.loads('${subtitleDataStr}')` : 'None'}

result = generator.generate(
    video_path='${videoPath.replace(/\\/g, '/')}',
    output_path='${outputPath.replace(/\\/g, '/')}',
    style='${style}',
    language='${language}',
    ai_tagging=${aiTagging ? 'True' : 'False'},
    srt_path=${srtPathStr},
    subtitle_data=subtitle_data,
    whisper_model='${whisperModel}'
)
print(json.dumps(result))
`;
        
        const pythonProcess = spawn(pythonPath, ['-c', pythonCode]);
        
        let output = '';
        let errorOutput = '';
        
        pythonProcess.stdout.on('data', (data) => {
            output += data.toString();
        });
        
        pythonProcess.stderr.on('data', (data) => {
            errorOutput += data.toString();
            // 打印 Python 日志
            console.log(data.toString());
        });
        
        pythonProcess.on('close', (code) => {
            if (code === 0) {
                try {
                    // 尝试解析 JSON 输出
                    const lines = output.trim().split('\n');
                    const jsonLine = lines[lines.length - 1];
                    const result = JSON.parse(jsonLine);
                    resolve(result);
                } catch (e) {
                    // 如果解析失败，返回原始输出
                    resolve({
                        success: true,
                        output_path: outputPath,
                        message: output || 'PyCaps 执行完成'
                    });
                }
            } else {
                reject(new Error(errorOutput || `PyCaps 执行失败，退出码: ${code}`));
            }
        });
        
        pythonProcess.on('error', (err) => {
            reject(new Error(`无法启动 Python: ${err.message}`));
        });
    });
}

// 生成视频
function handleCreateGenerateVideo(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { script, matchedScenes, gaps, projectPath, options = {} } = data;
            
            if (!script || !matchedScenes) {
                throw new Error('请提供脚本和匹配结果');
            }
            
            const {
                platform = 'douyin',
                addSubtitles = true,
                addVoiceover = true,
                transitionEffect = 'fade',
                bgmPath = null,
                bgmVolume = 0.25,
                addBgm = false,
                voiceSpeed = 1.0,
                voiceId = null,
                edgeVoice = null,  // 🔧 Edge TTS 声音选择（已弃用）
                paddleVoice = 'female',  // 🔧 PaddleSpeech 声音选择（'male', 'female', 'female-aishell3'）
                ttsService = 'paddlespeech',  // 🔧 配音服务选择（默认 PaddleSpeech - 高质量中文）
                subtitleStyle = 'bottom',
                subtitleColor = '#ffffff',
                outputPlatforms = [platform],
                // 多层字幕参数
                subtitleStylePreset = 'douyin',
                leftEmphasis = [],
                rightEmphasis = [],
                highlightKeywords = [],
                videoWidth = 1080,
                videoHeight = 1920,
                // PyCaps 动态字幕参数
                usePyCaps = false,
                pycapsStyle = 'douyin',
                pycapsLanguage = 'zh-cn',
                pycapsAiTagging = true,
                // 🆕 用户自定义字幕配置
                subtitleConfig = null
            } = options;

            console.log(`🎬 开始生成视频...`);
            console.log(`   平台: ${platform}, 字幕: ${addSubtitles}, 配音: ${addVoiceover}`);
            console.log(`   配音服务: ${ttsService}, 声音: ${paddleVoice || 'female'}`);  // 🔧 显示PaddleSpeech声音
            console.log(`   多平台输出: ${outputPlatforms.join(', ')}`);
            console.log(`   项目路径: ${projectPath || '无（使用全局目录）'}`);
            
            // 确保输出目录存在 - 优先使用项目路径
            const outputDir = projectPath 
                ? path.join(projectPath, 'output')
                : path.join(MATERIALS_ROOT, 'output');
            const tempDir = path.join(outputDir, 'temp');
            
            console.log(`   输出目录: ${outputDir}`);
            
            if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
            if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
            
            const timestamp = Date.now();
            const scenes = script.scenes || script.script || [];
            
            // 步骤1: 收集所有视频片段
            console.log('   步骤1: 收集视频片段...');
            const videoClips = [];
            
            for (const scene of scenes) {
                const matched = matchedScenes.find(m => m.sceneNumber === scene.sceneNumber);
                const gap = gaps?.find(g => g.sceneNumber === scene.sceneNumber);
                
                if (matched && matched.status === 'matched' && matched.matchedSegment?.path) {
                    if (fs.existsSync(matched.matchedSegment.path)) {
                        videoClips.push({
                            sceneNumber: scene.sceneNumber,
                            path: matched.matchedSegment.path,
                            duration: scene.duration,
                            voiceover: scene.voiceover || '',
                            textOverlay: scene.textOverlay || ''
                        });
                    }
                } else if (gap && gap.generatedVideoPath && fs.existsSync(gap.generatedVideoPath)) {
                    videoClips.push({
                        sceneNumber: scene.sceneNumber,
                        path: gap.generatedVideoPath,
                        duration: scene.duration,
                        voiceover: scene.voiceover || '',
                        textOverlay: scene.textOverlay || ''
                    });
                }
            }
            
            if (videoClips.length === 0) {
                throw new Error('没有可用的视频片段');
            }
            
            console.log(`   找到 ${videoClips.length} 个视频片段`);
            
            // 步骤2: 为每个场景生成配音（配音驱动流程）
            let sceneAudios = [];
            let voiceoverPath = null;
            if (addVoiceover && script.scenes) {
                console.log('   步骤2: 为每个场景生成配音（配音驱动模式）...');
                sceneAudios = await generateVoiceoverForScenes(
                    scenes,
                    tempDir,
                    timestamp,
                    { voiceId, voiceSpeed, edgeVoice, ttsService, paddleVoice }  // 🔧 传递PaddleSpeech声音选择
                );
                
                if (sceneAudios.length > 0) {
                    // 根据真实配音时长调整场景duration
                    console.log('   🔄 根据真实配音时长调整场景时长...');
                    for (const sceneAudio of sceneAudios) {
                        const scene = scenes.find(s => s.sceneNumber === sceneAudio.sceneNumber);
                        if (scene) {
                            const oldDuration = scene.duration;
                            scene.duration = sceneAudio.duration;  // 使用真实配音时长
                            console.log(`      场景 ${scene.sceneNumber}: ${oldDuration}秒 → ${sceneAudio.duration.toFixed(1)}秒`);
                        }
                    }
                    
                    // 更新videoClips的duration
                    for (const clip of videoClips) {
                        const scene = scenes.find(s => s.sceneNumber === clip.sceneNumber);
                        if (scene) {
                            clip.duration = scene.duration;
                        }
                    }
                    
                    // 合并场景配音
                    voiceoverPath = path.join(tempDir, `voiceover_merged_${timestamp}.mp3`);
                    await mergeSceneAudios(sceneAudios, voiceoverPath);
                }
            }
            
            // 步骤3: 合并视频片段（使用调整后的时长）
            console.log('   步骤3: 合并视频片段（使用真实配音时长）...');
            const mergedVideoPath = path.join(tempDir, `merged_${timestamp}.mp4`);
            await mergeVideoClips(videoClips, mergedVideoPath, transitionEffect);
            
            // 步骤4: 添加配音和背景音乐
            let audioMixedPath = mergedVideoPath;
            if (voiceoverPath || (addBgm && bgmPath)) {
                console.log('   步骤4: 混合音频...');
                audioMixedPath = path.join(tempDir, `audio_mixed_${timestamp}.mp4`);
                await mixAudio(mergedVideoPath, voiceoverPath, addBgm ? bgmPath : null, bgmVolume, audioMixedPath);
            }
            
            // 步骤5: 生成字幕（如果启用）
            let subtitledPath = audioMixedPath;
            if (addSubtitles) {
                console.log('   步骤5: 生成字幕...');
                subtitledPath = path.join(tempDir, `subtitled_${timestamp}.mp4`);
                
                // 构建字幕数据（从配音信息中提取）
                let subtitleData = [];
                let currentTime = 0;
                
                if (sceneAudios.length > 0) {
                    for (const sceneAudio of sceneAudios) {
                        subtitleData.push({
                            text: sceneAudio.text,
                            start: currentTime,
                            end: currentTime + sceneAudio.duration
                        });
                        currentTime += sceneAudio.duration;
                    }
                }
                
                // 检查是否使用 PyCaps 动态字幕
                if (usePyCaps) {
                    console.log(`   🎬 使用 PyCaps 动态字幕: 样式=${pycapsStyle}, 语言=${pycapsLanguage}, AI标记=${pycapsAiTagging}`);
                    
                    try {
                        const pycapsResult = await generatePyCapsSubtitles(
                            audioMixedPath, 
                            subtitledPath, 
                            {
                                style: pycapsStyle,
                                language: pycapsLanguage,
                                aiTagging: pycapsAiTagging,
                                subtitleData: subtitleData
                            }
                        );
                        
                        if (pycapsResult.success) {
                            console.log(`   ✅ PyCaps 字幕生成成功`);
                        } else {
                            console.log(`   ⚠️ PyCaps 失败: ${pycapsResult.error}，回退到 FFmpeg 字幕`);
                            // 回退到 FFmpeg 字幕
                            await generateFfmpegSubtitles(audioMixedPath, subtitledPath, sceneAudios, scenes, videoClips, {
                                leftEmphasis, rightEmphasis, videoWidth, videoHeight,
                                subtitleStylePreset, highlightKeywords, subtitleStyle, subtitleColor, subtitleConfig
                            });
                        }
                    } catch (pycapsError) {
                        console.log(`   ⚠️ PyCaps 异常: ${pycapsError.message}，回退到 FFmpeg 字幕`);
                        await generateFfmpegSubtitles(audioMixedPath, subtitledPath, sceneAudios, scenes, videoClips, {
                            leftEmphasis, rightEmphasis, videoWidth, videoHeight,
                            subtitleStylePreset, highlightKeywords, subtitleStyle, subtitleColor, subtitleConfig
                        });
                    }
                } else {
                    // 使用原有的 FFmpeg 字幕系统
                    await generateFfmpegSubtitles(audioMixedPath, subtitledPath, sceneAudios, scenes, videoClips, {
                        leftEmphasis, rightEmphasis, videoWidth, videoHeight,
                        subtitleStylePreset, highlightKeywords, subtitleStyle, subtitleColor, subtitleConfig
                    });
                }
            }
            
            // 步骤6: 多平台输出
            console.log('   步骤6: 生成多平台版本...');
            const outputs = await generateMultiPlatformOutputs(subtitledPath, outputDir, timestamp, outputPlatforms);
            
            // 清理临时文件
            cleanupTempFiles(tempDir, timestamp);
            
            const mainOutput = outputs.find(o => o.platform === platform) || outputs[0];
            
            console.log(`✅ 视频生成成功: ${mainOutput.path}`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                videoPath: mainOutput.path,
                videoUrl: `/api/library/segment-file?path=${encodeURIComponent(mainOutput.path)}`,
                outputs: outputs
            }));
            
        } catch (error) {
            console.error('❌ 视频生成失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 🆕 生成字幕预览封面
function handleGenerateSubtitlePreview(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { videoPath, matchedScenes = [] } = data;

            // 尝试从匹配的素材中获取第一帧
            let coverUrl = '';

            // 方法1：从匹配的素材缩略图获取
            for (const matched of matchedScenes) {
                if (matched?.matchedSegment?.thumbnail) {
                    coverUrl = matched.matchedSegment.thumbnail;
                    break;
                }
            }

            // 方法2：如果有视频路径，从视频提取第一帧
            if (!coverUrl && videoPath && fs.existsSync(videoPath)) {
                const ffmpegPath = getFFmpegPath();
                const tempDir = path.join(MATERIALS_ROOT, 'temp');
                if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

                const coverPath = path.join(tempDir, `preview_cover_${Date.now()}.jpg`);

                try {
                    await execPromise(`"${ffmpegPath}" -i "${videoPath}" -ss 00:00:01 -vframes 1 -y "${coverPath}"`);
                    coverUrl = `/api/library/segment-file?path=${encodeURIComponent(coverPath)}`;
                } catch (e) {
                    console.log('提取视频封面失败:', e.message);
                }
            }

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                coverUrl: coverUrl
            }));

        } catch (error) {
            console.error('生成字幕预览失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 生成简单 SRT 字幕
function generateSimpleSrt(text, videoClips) {
    const lines = text.split('\n').filter(Boolean);
    let srtContent = '';
    let startTime = 0;

    lines.forEach((line, index) => {
        // 根据视频片段时长分配字幕时间
        const clip = videoClips[index];
        const duration = clip?.duration || 3;
        const endTime = startTime + duration;

        srtContent += `${index + 1}\n`;
        srtContent += `${formatSrtTime(startTime)} --> ${formatSrtTime(endTime)}\n`;
        srtContent += `${line}\n\n`;
        startTime = endTime;
    });

    return srtContent;
}

/**
 * 🔧 将按单词分割的 SRT 合并为按标点符号分割的句子
 * 规则：以句号、问号、感叹号、逗号、顿号、分号等标点符号分割
 * 🆕 完全分割：每个逗号、句号等都会产生一个新的字幕段
 * 🆕 去除每句末尾的标点符号（不展示）
 */
function mergeSrtBySentence(srtContent) {
    if (!srtContent || !srtContent.trim()) return srtContent;

    // 解析 SRT
    const srtBlocks = srtContent.trim().split(/\n\n+/);
    const words = [];

    for (const block of srtBlocks) {
        const lines = block.split('\n');
        if (lines.length < 3) continue;

        const timeMatch = lines[1].match(/(\d{2}):(\d{2}):(\d{2}),(\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2}),(\d{3})/);
        if (!timeMatch) continue;

        const startMs = parseInt(timeMatch[1]) * 3600000 + parseInt(timeMatch[2]) * 60000 + parseInt(timeMatch[3]) * 1000 + parseInt(timeMatch[4]);
        const endMs = parseInt(timeMatch[5]) * 3600000 + parseInt(timeMatch[6]) * 60000 + parseInt(timeMatch[7]) * 1000 + parseInt(timeMatch[8]);
        const text = lines.slice(2).join(' ');

        words.push({ text, startMs, endMs });
    }

    if (words.length === 0) return srtContent;

    // 🔧 分割标点符号（完全分割）
    // 包含：句号、问号、感叹号、逗号、顿号、分号（中英文）
    const sentenceEndPunctuation = /[。？！，、；.?!,;]/;
    // 用于去除末尾标点的正则
    const trailingPunctuation = /[。？！，、；.?!,;]+$/;
    // 纯标点符号检测（整个词都是标点）
    const isPurePunctuation = /^[。？！，、；.?!,;""''：:*#%（）()\s]+$/;

    const sentences = [];
    let currentSentence = { text: '', startMs: 0, endMs: 0, words: [] };

    for (let i = 0; i < words.length; i++) {
        const word = words[i];
        const wordText = word.text.trim();

        // 🔧 跳过纯标点符号的词（但记录时间）
        if (isPurePunctuation.test(wordText)) {
            // 如果当前句子有内容，标点符号标志着句子结束
            if (currentSentence.text.trim()) {
                currentSentence.endMs = word.endMs;  // 更新结束时间

                let cleanText = currentSentence.text.trim();
                cleanText = cleanText.replace(trailingPunctuation, '');

                if (cleanText) {
                    sentences.push({
                        text: cleanText,
                        startMs: currentSentence.startMs,
                        endMs: currentSentence.endMs
                    });
                }
                currentSentence = { text: '', startMs: 0, endMs: 0, words: [] };
            }
            continue;
        }

        // 开始新句子
        if (currentSentence.words.length === 0) {
            currentSentence.startMs = word.startMs;
        }

        currentSentence.text += wordText;
        currentSentence.endMs = word.endMs;
        currentSentence.words.push(word);

        // 🔧 检查词的最后一个字符是否是分割标点
        const lastChar = wordText.slice(-1);
        const shouldSplit = sentenceEndPunctuation.test(lastChar);

        if (shouldSplit) {
            // 句子结束，去除末尾标点符号后保存
            let cleanText = currentSentence.text.trim();
            cleanText = cleanText.replace(trailingPunctuation, '');

            if (cleanText) {
                sentences.push({
                    text: cleanText,
                    startMs: currentSentence.startMs,
                    endMs: currentSentence.endMs
                });
            }
            currentSentence = { text: '', startMs: 0, endMs: 0, words: [] };
        }
    }

    // 处理最后一个未完成的句子
    if (currentSentence.text.trim()) {
        let cleanText = currentSentence.text.trim();
        cleanText = cleanText.replace(trailingPunctuation, '');

        if (cleanText) {
            sentences.push({
                text: cleanText,
                startMs: currentSentence.startMs,
                endMs: currentSentence.endMs
            });
        }
    }

    // 生成新的 SRT
    let newSrtContent = '';
    sentences.forEach((sentence, index) => {
        newSrtContent += `${index + 1}\n`;
        newSrtContent += `${formatSrtTime(sentence.startMs / 1000)} --> ${formatSrtTime(sentence.endMs / 1000)}\n`;
        newSrtContent += `${sentence.text}\n\n`;
    });

    console.log(`   📝 字幕分割: ${words.length} 个单词 → ${sentences.length} 个片段（按标点完全分割）`);

    return newSrtContent;
}

// ==================== PyCaps 动态字幕生成 ====================

/**
 * 使用 PyCaps 生成动态字幕
 * @param {string} videoPath - 输入视频路径（已包含 Edge TTS 配音）
 * @param {string} outputPath - 输出视频路径
 * @param {object} options - 选项
 * @returns {object} 生成结果
 */
async function generatePyCapsSubtitles(videoPath, outputPath, options = {}) {
    const {
        style = 'douyin',
        language = 'zh-cn',
        aiTagging = true,
        subtitleData = [],
        leftEmphasis = [],
        rightEmphasis = [],
        bannerTexts = [],
        bannerConfig = null
    } = options;

    // 转换为绝对路径
    const absoluteVideoPath = path.resolve(__dirname, videoPath);
    const absoluteOutputPath = path.resolve(__dirname, outputPath);

    console.log(`   🎬 PyCaps 动态字幕生成...`);
    console.log(`      输入: ${absoluteVideoPath}`);
    console.log(`      输出: ${absoluteOutputPath}`);
    console.log(`      样式: ${style}, 语言: ${language}`);
    console.log(`      字幕数据: ${subtitleData.length} 条`);

    // 检查输入文件是否存在
    if (!fs.existsSync(absoluteVideoPath)) {
        console.log(`   ❌ 输入视频文件不存在: ${absoluteVideoPath}`);
        return { success: false, error: `输入视频文件不存在: ${absoluteVideoPath}` };
    }

    try {
        // 🔧 FIX: 直接调用 Python 脚本，不依赖 AI 服务（参考混剪真人视频实现）
        console.log(`   🔍 直接调用 PyCaps Python 模块...`);

        const result = await runPyCapsGenerate(
            absoluteVideoPath,
            absoluteOutputPath,
            style,
            language,
            aiTagging,
            null, // srtPath
            subtitleData,
            'base' // whisperModel
        );

        if (result.success) {
            console.log(`   ✅ PyCaps 字幕生成成功`);
            return result;
        } else {
            throw new Error(result.message || 'PyCaps 生成失败');
        }
    } catch (error) {
        console.error(`   ❌ PyCaps 生成失败: ${error.message}`);
        return { success: false, error: error.message };
    }
}

/**
 * 使用 FFmpeg 生成字幕（原有方案）- 🔧 修复：确保字幕时间戳连续，避免丢失
 */
async function generateFfmpegSubtitles(videoPath, outputPath, sceneAudios, scenes, videoClips, options = {}) {
    const {
        leftEmphasis = [],
        rightEmphasis = [],
        videoWidth = 1080,
        videoHeight = 1920,
        subtitleStylePreset = 'douyin',
        highlightKeywords = [],
        subtitleStyle = 'bottom',
        subtitleColor = '#ffffff',
        subtitleConfig = null  // 🆕 用户自定义字幕配置
    } = options;

    // 🔧 修复：使用按标点符号分割的字幕生成方式
    let srtContent = '';
    if (sceneAudios.length > 0) {
        console.log('   🎬 生成按标点符号分割的字幕...');
        srtContent = generateSrtFromScenes(sceneAudios);
        console.log(`   ✅ 字幕生成完成`);
    }

    if (!srtContent) {
        // 根据配音文案生成简单字幕
        console.log('   ⚠️ 没有场景配音数据，生成简单字幕...');
        const subtitleText = scenes.map(s => s.voiceover || '').filter(Boolean).join('\n');
        srtContent = generateSimpleSrt(subtitleText, videoClips);
    }

    // 检查是否有强调字幕，使用多层字幕系统
    if (leftEmphasis.length > 0 || rightEmphasis.length > 0) {
        console.log(`   使用多层字幕系统: 左侧${leftEmphasis.length}条, 右侧${rightEmphasis.length}条`);
        await addMultiLayerSubtitles(videoPath, outputPath, {
            srtContent,
            leftEmphasis,
            rightEmphasis,
            videoWidth,
            videoHeight,
            stylePreset: subtitleStylePreset,
            highlightKeywords,
            subtitleConfig  // 🆕 传递用户自定义配置
        });
    } else {
        // 使用原有的单层字幕
        await addSubtitlesToVideo(videoPath, srtContent, outputPath, {
            style: subtitleStyle,
            color: subtitleColor
        });
    }
}

// ==================== 配音生成 ====================
async function generateVoiceover(text, tempDir, timestamp, options = {}) {
    const { voiceId, voiceSpeed = 1.0, edgeVoice = null, ttsService = 'paddlespeech', paddleVoice = 'female' } = options;

    // 🎙️ 首选方案：使用 PaddleSpeech（高质量中文TTS，支持男声女声）
    console.log(`   🎙️ 使用 PaddleSpeech 生成配音...`);
    const speed = voiceSpeed || 1.0;
    const voice = paddleVoice || 'female';  // 默认女声

    try {
        const result = await paddleSpeechTTS.synthesize(text, voice, { speed });
        const audioPath = path.join(tempDir, `voiceover_${timestamp}.wav`);
        result.toFile(audioPath);
        console.log(`   ✅ PaddleSpeech 配音生成成功: ${audioPath}`);
        return { audioPath, srtContent: '' };
    } catch (paddleError) {
        console.error(`   ❌ PaddleSpeech 失败: ${paddleError.message}`);
        console.log(`   🔄 尝试使用 SystemTTS 备选方案...`);

        // 🔧 备选方案：SystemTTS（系统内置TTS）
        try {
            console.log(`   使用 SystemTTS 生成配音...`);
            const result = await systemTTS.synthesize(text, null, { speed });
            const audioPath = path.join(tempDir, `voiceover_${timestamp}.wav`);
            result.toFile(audioPath);
            console.log(`   ✅ SystemTTS 配音生成成功: ${audioPath}`);
            return { audioPath, srtContent: '' };
        } catch (systemError) {
            console.error(`   ❌ SystemTTS 也失败: ${systemError.message}`);
            throw new Error(`所有TTS方案都失败了: PaddleSpeech (${paddleError.message}), SystemTTS (${systemError.message})`);
        }
    }
}

// 获取音频时长 - 使用 ffmpeg 或 ffprobe
async function getAudioDuration(audioPath) {
    const ffprobePath = getFFprobePath();
    const ffmpegPath = getFFmpegPath();

    // 首先尝试使用 ffprobe
    try {
        const result = await execPromise(
            `"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${audioPath}"`
        );
        const duration = parseFloat(result.stdout.trim());
        if (duration > 0) return duration;
    } catch (error) {
        // ffprobe 失败，尝试使用 ffmpeg
    }

    // 备用方案：使用 ffmpeg -i 获取时长
    try {
        const result = await execPromise(
            `"${ffmpegPath}" -i "${audioPath}" -f null - 2>&1`,
            { shell: true }
        );
        // 从输出中解析时长，格式如：Duration: 00:00:03.45
        const output = result.stdout + result.stderr;
        const match = output.match(/Duration:\s*(\d+):(\d+):(\d+\.?\d*)/);
        if (match) {
            const hours = parseInt(match[1]);
            const minutes = parseInt(match[2]);
            const seconds = parseFloat(match[3]);
            return hours * 3600 + minutes * 60 + seconds;
        }
    } catch (error) {
        // ffmpeg 也失败了，尝试从错误输出中解析
        const output = error.stderr || error.stdout || '';
        const match = output.match(/Duration:\s*(\d+):(\d+):(\d+\.?\d*)/);
        if (match) {
            const hours = parseInt(match[1]);
            const minutes = parseInt(match[2]);
            const seconds = parseFloat(match[3]);
            return hours * 3600 + minutes * 60 + seconds;
        }
    }

    console.log(`   ⚠️ 无法获取音频时长: ${audioPath}`);
    return 0;
}

// 为每个场景生成配音（配音驱动流程的核心）
async function generateVoiceoverForScenes(scenes, tempDir, timestamp, options = {}) {
    const sceneAudios = [];

    console.log(`   🎙️ 开始为 ${scenes.length} 个场景生成配音...`);
    console.log(`   🔧 配音选项: 服务=${options.ttsService || 'paddlespeech'}, 声音=${options.paddleVoice || 'female'}, 语速=${options.voiceSpeed || 1.0}`);

    for (let i = 0; i < scenes.length; i++) {
        const scene = scenes[i];
        const voiceoverText = scene.voiceover || '';

        if (!voiceoverText) {
            console.log(`   ⚠️ 场景 ${i+1} 没有配音文案，跳过`);
            continue;
        }

        console.log(`   🎤 场景 ${i+1}/${scenes.length}: "${voiceoverText.substring(0, 30)}..." (${voiceoverText.length}字)`);

        // 为每个场景生成单独的配音文件
        const result = await generateVoiceover(
            voiceoverText,
            tempDir,
            `${timestamp}_scene${i+1}`,
            options
        );
        
        if (result && result.audioPath) {
            // 获取配音真实时长
            const audioDuration = await getAudioDuration(result.audioPath);
            
            sceneAudios.push({
                sceneNumber: scene.sceneNumber,
                audioPath: result.audioPath,
                duration: audioDuration,  // 真实时长
                originalDuration: scene.duration,  // 预设时长
                srtContent: result.srtContent,
                text: voiceoverText
            });
            
            const durationDiff = audioDuration - (scene.duration || 0);
            const diffPercent = scene.duration > 0 ? (durationDiff / scene.duration * 100).toFixed(0) : 0;
            console.log(`      ✅ 配音时长: ${audioDuration.toFixed(1)}秒 (预设: ${scene.duration}秒, 差异: ${durationDiff > 0 ? '+' : ''}${durationDiff.toFixed(1)}秒 / ${diffPercent}%)`);
        } else {
            console.log(`      ❌ 场景 ${i+1} 配音生成失败`);
        }
    }
    
    // 统计总时长
    const totalDuration = sceneAudios.reduce((sum, a) => sum + a.duration, 0);
    const totalOriginalDuration = sceneAudios.reduce((sum, a) => sum + (a.originalDuration || 0), 0);
    console.log(`   📊 配音总时长: ${totalDuration.toFixed(1)}秒 (预设: ${totalOriginalDuration.toFixed(1)}秒)`);
    
    return sceneAudios;
}

// 合并场景配音
async function mergeSceneAudios(sceneAudios, outputPath) {
    if (sceneAudios.length === 0) return null;

    if (sceneAudios.length === 1) {
        // 单个配音：转换为MP3格式
        const ffmpegPath = getFFmpegPath();
        const inputPath = sceneAudios[0].audioPath;

        console.log(`   只有1个场景配音，转换格式...`);

        try {
            // 转换为MP3格式
            await execPromise(`"${ffmpegPath}" -i "${inputPath}" -c:a libmp3lame -b:a 128k -y "${outputPath}"`);
            console.log(`   ✅ 配音转换完成`);
            return outputPath;
        } catch (error) {
            console.log(`   ❌ 配音转换失败: ${error.message}`);
            return null;
        }
    }

    const ffmpegPath = getFFmpegPath();
    const tempDir = path.dirname(outputPath);
    const timestamp = Date.now();

    // 按场景编号排序
    const sortedAudios = sceneAudios.sort((a, b) => a.sceneNumber - b.sceneNumber);

    console.log(`   🔗 合并 ${sortedAudios.length} 个场景配音...`);

    try {
        // 🔧 修复：使用 filter_complex 合并音频，支持WAV格式
        // 构建 FFmpeg 输入参数
        const inputs = sortedAudios.map(a => `-i "${a.audioPath}"`).join(' ');

        // 构建 filter_complex 参数
        const filterInputs = sortedAudios.map((_, i) => `[${i}:a]`).join('');
        const filterComplex = `${filterInputs}concat=n=${sortedAudios.length}:v=0:a=1[out]`;

        // 执行合并
        const cmd = `"${ffmpegPath}" ${inputs} -filter_complex "${filterComplex}" -map "[out]" -c:a libmp3lame -b:a 128k -y "${outputPath}"`;

        await execPromise(cmd);

        // 验证合并后的时长
        const mergedDuration = await getAudioDuration(outputPath);
        const expectedDuration = sortedAudios.reduce((sum, a) => sum + a.duration, 0);
        console.log(`   ✅ 配音合并完成: ${mergedDuration.toFixed(1)}秒 (预期: ${expectedDuration.toFixed(1)}秒)`);

        return outputPath;
    } catch (error) {
        console.log(`   ❌ 配音合并失败: ${error.message}`);
        return null;
    }
}

// 合并视频片段 - 🔧 修复：精确匹配配音时长，避免末尾丢失
async function mergeVideoClips(clips, outputPath, transitionEffect = 'fade') {
    const ffmpegPath = getFFmpegPath();
    const tempDir = path.dirname(outputPath);
    const timestamp = Date.now();

    if (clips.length === 0) {
        throw new Error('没有视频片段可合并');
    }

    // 预处理每个片段：确保时长精确匹配配音时长
    const processedClips = [];
    for (let i = 0; i < clips.length; i++) {
        const clip = clips[i];
        const targetDuration = clip.duration || 5;  // 目标时长（来自配音真实时长）
        const clipPath = path.isAbsolute(clip.path) ? clip.path : path.resolve(clip.path);

        // 获取素材实际时长
        let actualDuration = 0;
        try {
            const ffprobePath = getFFprobePath();
            const probeResult = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${clipPath}"`);
            actualDuration = parseFloat(probeResult.stdout.trim()) || 0;
        } catch (e) {
            actualDuration = targetDuration;  // 获取失败时使用目标时长
        }

        // 🔧 修复：始终处理视频片段以精确匹配配音时长（阈值从1秒改为0.1秒）
        const durationDiff = Math.abs(actualDuration - targetDuration);
        const processedPath = path.join(tempDir, `clip_${timestamp}_${i}.mp4`);

        if (actualDuration <= 0) {
            // 无法获取时长，直接使用原文件
            console.log(`   片段 ${i+1}: 无法获取时长，使用原文件`);
            processedClips.push({ ...clip, path: clipPath, processed: false, actualDuration: targetDuration });
        } else if (durationDiff < 0.1) {
            // 时长差距很小（<0.1秒），直接使用原文件
            console.log(`   片段 ${i+1}: 素材${actualDuration.toFixed(2)}秒 ≈ 目标${targetDuration.toFixed(2)}秒，无需处理`);
            processedClips.push({ ...clip, path: clipPath, processed: false, actualDuration });
        } else if (actualDuration < targetDuration) {
            // 素材太短：循环播放到目标时长，并添加少量余量确保不会短
            const loopCount = Math.ceil((targetDuration + 0.5) / actualDuration);  // 多循环一点
            console.log(`   片段 ${i+1}: 素材${actualDuration.toFixed(2)}秒 < 目标${targetDuration.toFixed(2)}秒，循环${loopCount}次后裁剪`);
            await execPromise(`"${ffmpegPath}" -stream_loop ${loopCount - 1} -i "${clipPath}" -t ${targetDuration} -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k -y "${processedPath}"`);
            processedClips.push({ ...clip, path: processedPath, processed: true, actualDuration: targetDuration });
        } else {
            // 素材太长：精确裁剪到目标时长
            console.log(`   片段 ${i+1}: 素材${actualDuration.toFixed(2)}秒 > 目标${targetDuration.toFixed(2)}秒，精确裁剪`);
            await execPromise(`"${ffmpegPath}" -i "${clipPath}" -t ${targetDuration} -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k -y "${processedPath}"`);
            processedClips.push({ ...clip, path: processedPath, processed: true, actualDuration: targetDuration });
        }
    }

    if (processedClips.length === 1) {
        // 只有一个片段，直接复制
        fs.copyFileSync(processedClips[0].path, outputPath);
        // 清理临时文件
        if (processedClips[0].processed) {
            try { fs.unlinkSync(processedClips[0].path); } catch (e) {}
        }
        return;
    }

    // 🔧 修复：使用 filter_complex 精确拼接，避免 concat demuxer 的时间戳问题
    // concat demuxer 可能导致片段之间的音频丢失或重叠
    const listPath = path.join(tempDir, `list_${timestamp}.txt`);

    try {
        // 🎬 检查是否使用转场特效
        const useTransition = transitionEffect && transitionEffect !== 'none' && processedClips.length > 1;

        if (useTransition) {
            console.log(`   🎬 使用转场特效: ${transitionEffect}，拼接 ${processedClips.length} 个片段...`);
            await mergeVideoClipsWithTransition(processedClips, outputPath, transitionEffect, tempDir, timestamp);
            return;
        }

        // 方案1: 使用 concat filter（更精确，但需要重新编码）
        console.log(`   🔗 使用 concat filter 精确拼接 ${processedClips.length} 个片段...`);

        // 🔧 修复：检查每个片段的视频和音频流
        const ffprobePath = getFFprobePath();
        const clipsWithStreams = [];

        for (let i = 0; i < processedClips.length; i++) {
            const clip = processedClips[i];
            try {
                // 检查视频流和音频流
                const probeCmd = `"${ffprobePath}" -v quiet -show_streams -select_streams v:0 "${clip.path}"`;
                const audioProbeCmd = `"${ffprobePath}" -v quiet -show_streams -select_streams a:0 "${clip.path}"`;

                const hasVideo = (await execPromise(probeCmd)).stdout.trim().length > 0;
                const hasAudio = (await execPromise(audioProbeCmd)).stdout.trim().length > 0;

                clipsWithStreams.push({ ...clip, hasVideo, hasAudio });
                console.log(`   片段 ${i+1}: 视频=${hasVideo}, 音频=${hasAudio}`);
            } catch (e) {
                // 检查失败，假设有视频和音频
                clipsWithStreams.push({ ...clip, hasVideo: true, hasAudio: true });
                console.log(`   片段 ${i+1}: 无法检查流，假设有视频和音频`);
            }
        }

        // 构建 FFmpeg 输入参数
        const inputs = clipsWithStreams.map(c => `-i "${c.path}"`).join(' ');

        // 🔧 修复：根据实际流构建 filter
        // 如果所有片段都有音频，使用 v=1:a=1；否则只处理视频
        const allHaveAudio = clipsWithStreams.every(c => c.hasAudio);

        if (allHaveAudio) {
            // 所有片段都有音频，使用标准 concat
            const streamFilters = clipsWithStreams.map((c, i) => `[${i}:v:0][${i}:a:0]`).join('');
            const filterComplex = `${streamFilters}concat=n=${clipsWithStreams.length}:v=1:a=1[outv][outa]`;
            await execPromise(`"${ffmpegPath}" ${inputs} -filter_complex "${filterComplex}" -map "[outv]" -map "[outa]" -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k -y "${outputPath}"`);
        } else {
            // 有些片段没有音频，只拼接视频，然后添加静音音频
            console.log(`   ⚠️ 部分片段无音频，只拼接视频流`);
            const streamFilters = clipsWithStreams.map((c, i) => `[${i}:v:0]`).join('');
            const filterComplex = `${streamFilters}concat=n=${clipsWithStreams.length}:v=1:a=0[outv]`;
            const tempVideoOnly = path.join(tempDir, `temp_video_only_${timestamp}.mp4`);
            await execPromise(`"${ffmpegPath}" ${inputs} -filter_complex "${filterComplex}" -map "[outv]" -c:v libx264 -preset fast -crf 23 -y "${tempVideoOnly}"`);

            // 添加静音音频
            await execPromise(`"${ffmpegPath}" -i "${tempVideoOnly}" -f lavfi -i anullsrc=r=44100:cl=stereo -c:v copy -c:a aac -b:a 128k -shortest -y "${outputPath}"`);
            try { fs.unlinkSync(tempVideoOnly); } catch (e) {}
        }

        // 验证输出视频时长
        const expectedDuration = processedClips.reduce((sum, c) => sum + c.actualDuration, 0);

        try {
            const probeResult = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${outputPath}"`);
            const outputDuration = parseFloat(probeResult.stdout.trim()) || 0;

            console.log(`   ✅ 合并完成: 预期${expectedDuration.toFixed(2)}秒, 实际${outputDuration.toFixed(2)}秒`);

            // 如果时长差距超过5%，记录警告
            const durationDiffPercent = Math.abs(outputDuration - expectedDuration) / expectedDuration * 100;
            if (outputDuration > 0 && durationDiffPercent > 5) {
                console.log(`   ⚠️ 警告: 视频时长与预期差距 ${durationDiffPercent.toFixed(1)}%！`);
                console.log(`      预期: ${expectedDuration.toFixed(2)}秒, 实际: ${outputDuration.toFixed(2)}秒`);
            }
        } catch (probeError) {
            console.log(`   ⚠️ 无法验证输出时长: ${probeError.message}`);
        }

    } catch (error) {
        console.log(`   ❌ concat filter 失败: ${error.message}`);
        console.log(`   🔄 回退到 concat demuxer...`);

        // 回退方案：使用 concat demuxer（可能有时间戳问题，但更快）
        const listContent = processedClips.map(c => {
            const absolutePath = path.isAbsolute(c.path) ? c.path : path.resolve(c.path);
            return `file '${absolutePath.replace(/\\/g, '/')}'`;
        }).join('\n');

        fs.writeFileSync(listPath, listContent);
        await execPromise(`"${ffmpegPath}" -f concat -safe 0 -i "${listPath}" -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k -y "${outputPath}"`);
    } finally {
        try { fs.unlinkSync(listPath); } catch (e) {}
        // 清理处理过的临时文件
        for (const clip of processedClips) {
            if (clip.processed) {
                try { fs.unlinkSync(clip.path); } catch (e) {}
            }
        }
    }
}

// 使用转场特效合并视频片段
async function mergeVideoClipsWithTransition(clips, outputPath, transitionEffect, tempDir, timestamp) {
    const ffmpegPath = getFFmpegPath();
    const ffprobePath = getFFprobePath();

    // FFmpeg xfade 支持的转场特效列表
    const xfadeTransitions = [
        'fade', 'fadeblack', 'fadewhite', 'distance', 'wipeleft', 'wiperight',
        'wipeup', 'wipedown', 'slideleft', 'slideright', 'slideup', 'slidedown',
        'circlecrop', 'rectcrop', 'circleclose', 'circleopen', 'horzclose', 'horzopen',
        'vertclose', 'vertopen', 'diagbl', 'diagbr', 'diagtl', 'diagtr',
        'hlslice', 'hrslice', 'vuslice', 'vdslice', 'dissolve', 'pixelize',
        'radial', 'smoothleft', 'smoothright', 'smoothup', 'smoothdown',
        'squeezeh', 'squeezev', 'zoomin', 'fadefast', 'fadeslow'
    ];

    // 如果指定的转场不在支持列表中，使用 fade
    const transition = xfadeTransitions.includes(transitionEffect) ? transitionEffect : 'fade';
    const transitionDuration = 0.5; // 转场时长（秒）

    console.log(`   🎬 应用转场特效: ${transition}, 时长: ${transitionDuration}秒`);

    // 检查每个片段的流信息
    const clipsWithStreams = [];
    for (let i = 0; i < clips.length; i++) {
        const clip = clips[i];
        try {
            const probeCmd = `"${ffprobePath}" -v quiet -show_streams -select_streams v:0 "${clip.path}"`;
            const audioProbeCmd = `"${ffprobePath}" -v quiet -show_streams -select_streams a:0 "${clip.path}"`;

            const hasVideo = (await execPromise(probeCmd)).stdout.trim().length > 0;
            const hasAudio = (await execPromise(audioProbeCmd)).stdout.trim().length > 0;

            clipsWithStreams.push({ ...clip, hasVideo, hasAudio });
            console.log(`   片段 ${i+1}: 视频=${hasVideo}, 音频=${hasAudio}, 时长=${clip.actualDuration.toFixed(2)}秒`);
        } catch (e) {
            clipsWithStreams.push({ ...clip, hasVideo: true, hasAudio: true });
            console.log(`   片段 ${i+1}: 无法检查流，假设有视频和音频`);
        }
    }

    // 构建 xfade 滤镜链
    // 策略：逐步应用转场，每次合并两个视频
    let currentVideo = clipsWithStreams[0].path;
    let currentAudio = clipsWithStreams[0].hasAudio ? clipsWithStreams[0].path : null;
    let currentDuration = clips[0].actualDuration; // 🔑 当前合并结果的总时长

    for (let i = 1; i < clipsWithStreams.length; i++) {
        const nextClip = clipsWithStreams[i];
        const isLastClip = i === clipsWithStreams.length - 1;
        const tempOutput = isLastClip ? outputPath : path.join(tempDir, `transition_${timestamp}_${i}.mp4`);

        // 🔑 修复：offset = 当前视频的总时长 - 转场时长
        // 这样转场会在当前视频结束前 transitionDuration 秒开始
        const offset = currentDuration - transitionDuration;

        console.log(`   🔗 合并片段 ${i} 和 ${i+1}, 当前时长: ${currentDuration.toFixed(2)}秒, 转场偏移: ${offset.toFixed(2)}秒`);

        try {
            // 构建视频转场滤镜 - 先统一分辨率和帧率再应用转场
            // 使用 scale 和 pad 确保两个视频有相同的分辨率（720x1280）
            // 使用 fps 确保两个视频有相同的帧率（30fps）
            const videoFilter = `[0:v]scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v0];[1:v]scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v1];[v0][v1]xfade=transition=${transition}:duration=${transitionDuration}:offset=${offset}[vout]`;

            // 处理音频
            let audioFilter = '';
            let mapAudio = '';

            if (clipsWithStreams[i - 1].hasAudio && nextClip.hasAudio) {
                // 两个片段都有音频，使用 acrossfade 进行音频交叉淡入淡出
                audioFilter = `;[0:a][1:a]acrossfade=d=${transitionDuration}:c1=tri:c2=tri[aout]`;
                mapAudio = '-map "[aout]"';
            } else if (clipsWithStreams[i - 1].hasAudio) {
                // 只有第一个片段有音频
                mapAudio = '-map 0:a';
            } else if (nextClip.hasAudio) {
                // 只有第二个片段有音频
                mapAudio = '-map 1:a';
            } else {
                // 都没有音频，添加静音
                audioFilter = ';anullsrc=r=44100:cl=stereo[aout]';
                mapAudio = '-map "[aout]"';
            }

            const filterComplex = `${videoFilter}${audioFilter}`;

            // 执行转场合并
            const cmd = `"${ffmpegPath}" -i "${currentVideo}" -i "${nextClip.path}" -filter_complex "${filterComplex}" -map "[vout]" ${mapAudio} -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k -y "${tempOutput}"`;

            await execPromise(cmd);

            // 🔑 更新当前时长：加上新片段的时长，减去转场重叠
            currentDuration = currentDuration + nextClip.actualDuration - transitionDuration;

            // 清理上一个临时文件（如果不是原始片段）
            if (i > 1 && currentVideo !== clipsWithStreams[0].path) {
                try { fs.unlinkSync(currentVideo); } catch (e) {}
            }

            currentVideo = tempOutput;

        } catch (error) {
            console.log(`   ❌ 转场合并失败: ${error.message}`);
            throw error;
        }
    }

    // 验证输出视频时长
    try {
        const probeResult = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${outputPath}"`);
        const outputDuration = parseFloat(probeResult.stdout.trim()) || 0;
        const expectedDuration = clips.reduce((sum, c) => sum + c.actualDuration, 0) - (transitionDuration * (clips.length - 1));

        console.log(`   ✅ 转场合并完成: 预期${expectedDuration.toFixed(2)}秒, 实际${outputDuration.toFixed(2)}秒`);
    } catch (probeError) {
        console.log(`   ⚠️ 无法验证输出时长: ${probeError.message}`);
    }
}

// 混合音频 - 🔧 修复：确保视频完整性，避免末尾丢失
async function mixAudio(videoPath, voiceoverPath, bgmPath, bgmVolume, outputPath) {
    const ffmpegPath = getFFmpegPath();
    const ffprobePath = getFFprobePath();

    if (!voiceoverPath || !fs.existsSync(voiceoverPath)) {
        // 没有配音，直接复制
        fs.copyFileSync(videoPath, outputPath);
        return;
    }

    try {
        // 获取视频时长
        const videoProbe = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${videoPath}"`);
        const videoDuration = parseFloat(videoProbe.stdout.trim()) || 0;

        // 获取配音时长
        const audioProbe = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${voiceoverPath}"`);
        const audioDuration = parseFloat(audioProbe.stdout.trim()) || 0;

        console.log(`   视频时长: ${videoDuration.toFixed(2)}秒, 配音时长: ${audioDuration.toFixed(2)}秒`);

        // 🔧 修复：以音频时长为准，确保音频和字幕完整播放
        if (audioDuration > 0 && audioDuration < videoDuration - 0.5) {
            // 配音比视频短：用静音填充配音到视频长度
            console.log(`   配音较短，用静音填充到视频长度...`);
            const paddedAudioPath = voiceoverPath.replace('.mp3', '_padded.mp3');

            // 生成静音并拼接到配音后面
            const silenceDuration = videoDuration - audioDuration + 1.0; // 多加1秒余量确保不会短
            await execPromise(`"${ffmpegPath}" -i "${voiceoverPath}" -f lavfi -t ${silenceDuration} -i anullsrc=r=44100:cl=stereo -filter_complex "[0:a][1:a]concat=n=2:v=0:a=1[out]" -map "[out]" -y "${paddedAudioPath}"`);

            // 使用填充后的配音混合，明确指定视频时长
            await execPromise(`"${ffmpegPath}" -i "${videoPath}" -i "${paddedAudioPath}" -c:v copy -map 0:v:0 -map 1:a:0 -t ${videoDuration} -y "${outputPath}"`);

            // 清理临时文件
            try { fs.unlinkSync(paddedAudioPath); } catch (e) {}
        } else if (audioDuration > videoDuration + 0.5) {
            // 配音比视频长：根据差值选择不同策略
            const timeDiff = audioDuration - videoDuration;
            const tempDir = path.dirname(outputPath);
            const extendedVideoPath = path.join(tempDir, `extended_${Date.now()}.mp4`);

            if (timeDiff > 3) {
                // 差值 >3秒：循环播放视频
                console.log(`   配音超出视频 ${timeDiff.toFixed(2)}秒 (>3秒)，循环播放视频...`);

                try {
                    // 计算需要循环的次数
                    const loopCount = Math.ceil(audioDuration / videoDuration);
                    console.log(`   视频将循环 ${loopCount} 次以匹配音频长度`);

                    // 使用 stream_loop 循环视频，然后裁剪到音频长度
                    await execPromise(`"${ffmpegPath}" -stream_loop ${loopCount - 1} -i "${videoPath}" -i "${voiceoverPath}" -map 0:v:0 -map 1:a:0 -c:v libx264 -preset fast -crf 23 -c:a copy -shortest -y "${outputPath}"`);

                } catch (loopError) {
                    console.log(`   ⚠️ 循环视频失败: ${loopError.message}，使用拼接方案...`);
                    // 回退：手动拼接视频
                    const concatListPath = path.join(tempDir, `concat_loop_${Date.now()}.txt`);
                    let concatContent = '';
                    for (let i = 0; i < loopCount; i++) {
                        concatContent += `file '${videoPath.replace(/\\/g, '/')}'\n`;
                    }
                    fs.writeFileSync(concatListPath, concatContent);

                    const loopedVideoPath = path.join(tempDir, `looped_${Date.now()}.mp4`);
                    await execPromise(`"${ffmpegPath}" -f concat -safe 0 -i "${concatListPath}" -c copy -y "${loopedVideoPath}"`);
                    await execPromise(`"${ffmpegPath}" -i "${loopedVideoPath}" -i "${voiceoverPath}" -c:v copy -map 0:v:0 -map 1:a:0 -shortest -y "${outputPath}"`);

                    // 清理临时文件
                    try { fs.unlinkSync(concatListPath); } catch (e) {}
                    try { fs.unlinkSync(loopedVideoPath); } catch (e) {}
                }

            } else {
                // 差值 ≤3秒：视频淡出到黑色背景
                console.log(`   配音超出视频 ${timeDiff.toFixed(2)}秒 (≤3秒)，视频淡出到黑色...`);

                try {
                    // 获取视频分辨率
                    const probeCmd = `"${ffprobePath}" -v quiet -select_streams v:0 -show_entries stream=width,height -of csv=p=0 "${videoPath}"`;
                    const probeResult = await execPromise(probeCmd);
                    const [width, height] = probeResult.stdout.trim().split(',').map(v => parseInt(v) || 1920);

                    // 淡出持续时间（最后1秒淡出）
                    const fadeOutDuration = Math.min(1.0, timeDiff / 2);
                    const fadeStartTime = videoDuration - fadeOutDuration;

                    // 黑色背景持续时间
                    const blackDuration = timeDiff + 0.5; // 多加0.5秒余量

                    console.log(`   视频将在 ${fadeStartTime.toFixed(2)}秒处开始淡出，淡出时长 ${fadeOutDuration.toFixed(2)}秒`);

                    // 创建黑色背景视频
                    const blackVideoPath = path.join(tempDir, `black_${Date.now()}.mp4`);
                    await execPromise(`"${ffmpegPath}" -f lavfi -i color=c=black:s=${width}x${height}:r=25 -f lavfi -i anullsrc=r=44100:cl=stereo -t ${blackDuration} -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k -pix_fmt yuv420p -y "${blackVideoPath}"`);

                    // 拼接原视频（带淡出）和黑色背景
                    const concatListPath = path.join(tempDir, `concat_fade_${Date.now()}.txt`);
                    fs.writeFileSync(concatListPath, `file '${videoPath.replace(/\\/g, '/')}'\nfile '${blackVideoPath.replace(/\\/g, '/')}'`);

                    // 使用 xfade 滤镜实现淡出过渡
                    const fadedVideoPath = path.join(tempDir, `faded_${Date.now()}.mp4`);
                    await execPromise(`"${ffmpegPath}" -i "${videoPath}" -i "${blackVideoPath}" -filter_complex "[0:v]fade=t=out:st=${fadeStartTime}:d=${fadeOutDuration}[v0];[v0][1:v]concat=n=2:v=1:a=0[outv]" -map "[outv]" -c:v libx264 -preset fast -crf 23 -pix_fmt yuv420p -y "${fadedVideoPath}"`);

                    // 混合音频
                    await execPromise(`"${ffmpegPath}" -i "${fadedVideoPath}" -i "${voiceoverPath}" -c:v copy -map 0:v:0 -map 1:a:0 -shortest -y "${outputPath}"`);

                    // 清理临时文件
                    try { fs.unlinkSync(blackVideoPath); } catch (e) {}
                    try { fs.unlinkSync(concatListPath); } catch (e) {}
                    try { fs.unlinkSync(fadedVideoPath); } catch (e) {}

                } catch (fadeError) {
                    console.log(`   ⚠️ 淡出效果失败: ${fadeError.message}，使用简化方案...`);
                    // 回退：直接添加黑色背景（无淡出）
                    const blackDuration = timeDiff + 0.5;
                    await execPromise(`"${ffmpegPath}" -i "${videoPath}" -i "${voiceoverPath}" -filter_complex "[0:v]tpad=stop_mode=black:stop_duration=${blackDuration}[v]" -map "[v]" -map 1:a -c:v libx264 -preset fast -crf 23 -c:a copy -shortest -y "${outputPath}"`);
                }
            }
        } else {
            // 配音时长与视频接近：直接混合，不限制时长
            console.log(`   配音时长与视频接近，直接混合...`);
            await execPromise(`"${ffmpegPath}" -i "${videoPath}" -i "${voiceoverPath}" -c:v copy -map 0:v:0 -map 1:a:0 -shortest -y "${outputPath}"`);
        }

        // 验证输出
        const outputProbe = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${outputPath}"`);
        const outputDuration = parseFloat(outputProbe.stdout.trim()) || 0;
        console.log(`   混合后视频时长: ${outputDuration.toFixed(2)}秒 (原视频: ${videoDuration.toFixed(2)}秒, 配音: ${audioDuration.toFixed(2)}秒)`);

        // 检查是否有音频时长丢失（以音频为准）
        const targetDuration = Math.max(videoDuration, audioDuration);
        const durationLoss = targetDuration - outputDuration;
        if (durationLoss > 0.5) {
            console.log(`   ⚠️ 警告: 输出时长丢失 ${durationLoss.toFixed(2)}秒！目标: ${targetDuration.toFixed(2)}秒, 实际: ${outputDuration.toFixed(2)}秒`);
        } else {
            console.log(`   ✅ 音频和视频时长匹配正常`);
        }

    } catch (error) {
        console.log(`   音频混合出错: ${error.message}，尝试简单复制...`);
        // 出错时回退：直接复制视频（无配音）
        fs.copyFileSync(videoPath, outputPath);
    }
}

// 添加字幕到视频
async function addSubtitlesToVideo(videoPath, srtContent, outputPath, options = {}) {
    const ffmpegPath = getFFmpegPath();
    const tempDir = path.dirname(outputPath);
    const timestamp = Date.now();
    
    const { style = 'bottom', color = '#ffffff', videoTheme = '' } = options;
    
    if (!srtContent || srtContent.trim() === '') {
        fs.copyFileSync(videoPath, outputPath);
        return;
    }
    
    // 动态选择高亮配色（根据视频主题）
    const highlightColor = selectHighlightColor(videoTheme);
    
    // 转换 SRT 为 ASS 格式（带动画和高亮）
    const fontPath = path.resolve(__dirname, 'fonts/NotoSansTC-Bold.ttf');

    const assContent = convertSrtToAss(srtContent, {
        style,
        primaryColor: color,
        highlightColor,
        fontPath: fontPath
    });
    
    // 保存 ASS 文件
    const assPath = path.join(tempDir, `subtitle_${timestamp}.ass`);
    fs.writeFileSync(assPath, assContent, 'utf-8');
    
    try {
        // 检查字体文件是否存在
        let ffmpegCmd = '';
        const assPathForFFmpeg = assPath.replace(/\\/g, '/');
        
        if (fs.existsSync(fontPath)) {
            const fontDir = path.dirname(fontPath).replace(/\\/g, '/');
            console.log(`   使用字体目录: ${fontDir}`);
            // Windows 上使用短路径格式避免冒号问题
            // 方案：将 ASS 文件复制到无冒号路径，或使用相对路径
            const assFileName = path.basename(assPath);
            const relativeAssPath = `./${assFileName}`;
            
            // 复制 ASS 文件到当前工作目录
            const workingAssPath = path.join(process.cwd(), assFileName);
            fs.copyFileSync(assPath, workingAssPath);
            
            // 使用相对路径执行 FFmpeg
            ffmpegCmd = `"${ffmpegPath}" -i "${videoPath}" -vf "ass='${assFileName}':fontsdir='${fontDir}'" -c:a copy -y "${outputPath}"`;
            
            try {
                await execPromise(ffmpegCmd);
                console.log(`   字幕添加成功 (ASS格式 + 动画效果 + 自定义字体)`);
            } finally {
                // 清理工作目录的 ASS 文件
                try { fs.unlinkSync(workingAssPath); } catch (e) {}
            }
        } else {
            console.log(`   字体文件不存在: ${fontPath}，使用默认字体`);
            // 没有自定义字体，使用简单的 ASS 命令
            const assFileName = path.basename(assPath);
            const workingAssPath = path.join(process.cwd(), assFileName);
            fs.copyFileSync(assPath, workingAssPath);
            
            ffmpegCmd = `"${ffmpegPath}" -i "${videoPath}" -vf "ass='${assFileName}'" -c:a copy -y "${outputPath}"`;
            
            try {
                await execPromise(ffmpegCmd);
                console.log(`   字幕添加成功 (ASS格式 + 动画效果)`);
            } finally {
                try { fs.unlinkSync(workingAssPath); } catch (e) {}
            }
        }
    } catch (error) {
        console.log(`   ASS字幕添加失败，尝试简单模式: ${error.message}`);
        // 回退到简单 SRT 模式
        try {
            const srtPath = path.join(tempDir, `subtitle_${timestamp}.srt`);
            fs.writeFileSync(srtPath, srtContent, 'utf-8');
            const assColor = color.replace('#', '&H').toUpperCase();
            const alignment = style === 'center' ? 'Alignment=5' : 'Alignment=2';
            const marginV = style === 'center' ? 'MarginV=0' : 'MarginV=30';
            // 🔧 修改：字幕大小统一为 12
            const forceStyle = `FontSize=12,PrimaryColour=${assColor},OutlineColour=&H000000,Outline=1,${alignment},${marginV}`;
            
            // 同样使用相对路径
            const srtFileName = path.basename(srtPath);
            const workingSrtPath = path.join(process.cwd(), srtFileName);
            fs.copyFileSync(srtPath, workingSrtPath);
            
            await execPromise(`"${ffmpegPath}" -i "${videoPath}" -vf "subtitles='${srtFileName}':force_style='${forceStyle}'" -c:a copy -y "${outputPath}"`);
            console.log(`   字幕添加成功 (SRT简单模式)`);
            
            try { fs.unlinkSync(workingSrtPath); } catch (e) {}
            try { fs.unlinkSync(srtPath); } catch (e) {}
        } catch (e2) {
            console.log(`   字幕添加失败，使用原视频: ${e2.message}`);
            fs.copyFileSync(videoPath, outputPath);
        }
    } finally {
        try { fs.unlinkSync(assPath); } catch (e) {}
    }
}

// 动态选择高亮配色
function selectHighlightColor(theme) {
    // 根据主题选择高亮色（都是醒目的高亮色）
    const colorSchemes = {
        '科技': '00FFFF',    // 青色
        '美食': 'FF6B6B',    // 珊瑚红
        '美妆': 'FF69B4',    // 粉色
        '健康': '7CFC00',    // 草绿色
        '教育': 'FFD700',    // 金色
        '旅游': '00CED1',    // 深青色
        '时尚': 'FF1493',    // 深粉色
        '运动': 'FF4500',    // 橙红色
        '家居': 'FFA500',    // 橙色
        '母婴': 'FFB6C1',    // 浅粉色
        '数码': '00BFFF',    // 深天蓝
        '汽车': 'DC143C',    // 深红色
        'default': '00FFFF'  // 默认黄色
    };
    
    if (!theme) return colorSchemes['default'];
    
    for (const [key, color] of Object.entries(colorSchemes)) {
        if (theme.includes(key)) {
            return color;
        }
    }
    
    // 随机选择一个高亮色
    const colors = Object.values(colorSchemes);
    return colors[Math.floor(Math.random() * (colors.length - 1))];
}

// 将 SRT 转换为 ASS 格式（带动画和关键词高亮）
// 将字幕按标点符号分割成更小的片段
function splitSubtitleByPunctuation(text, startTime, endTime) {
    // 按标点符号分割：句号、问号、叹号、逗号
    const punctuationRegex = /([^。？！，]+[。？！，])/g;
    const segments = [];
    let matches = text.match(punctuationRegex);

    if (!matches || matches.length === 0) {
        // 没有标点符号，返回原文本
        return [{ text, start: startTime, end: endTime }];
    }

    // 计算每个片段的时长
    const totalDuration = endTime - startTime;
    const totalLength = text.length;

    let currentTime = startTime;

    for (let i = 0; i < matches.length; i++) {
        const segment = matches[i].trim();
        if (!segment) continue;

        // 根据字符数比例分配时间
        const segmentDuration = (segment.length / totalLength) * totalDuration;
        const segmentEnd = currentTime + segmentDuration;

        segments.push({
            text: segment,
            start: currentTime,
            end: segmentEnd
        });

        currentTime = segmentEnd;
    }

    // 处理剩余文本（没有标点符号结尾的部分）
    const matchedText = matches.join('');
    if (matchedText.length < text.length) {
        const remaining = text.substring(matchedText.length).trim();
        if (remaining) {
            segments.push({
                text: remaining,
                start: currentTime,
                end: endTime
            });
        }
    }

    return segments;
}

// 生成SRT字幕内容（按标点符号分割）
function generateSrtFromScenes(sceneAudios) {
    let srtContent = '';
    let index = 1;
    let currentTime = 0;

    for (const sceneAudio of sceneAudios) {
        const text = sceneAudio.text || '';
        const duration = sceneAudio.duration || 0;

        // 按标点符号分割字幕
        const segments = splitSubtitleByPunctuation(text, currentTime, currentTime + duration);

        for (const segment of segments) {
            const startTime = formatSrtTime(segment.start);
            const endTime = formatSrtTime(segment.end);

            srtContent += `${index}\n`;
            srtContent += `${startTime} --> ${endTime}\n`;
            srtContent += `${segment.text}\n\n`;

            index++;
        }

        currentTime += duration;
    }

    return srtContent;
}

// 格式化时间为SRT格式 (HH:MM:SS,mmm)
function formatSrtTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const millis = Math.floor((seconds % 1) * 1000);

    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

function convertSrtToAss(srtContent, options = {}) {
    const { style = 'bottom', primaryColor = '#ffffff', highlightColor = '00FFFF' } = options;

    // ASS 颜色格式：&HBBGGRR（BGR顺序）
    const primaryColorAss = convertHexToAssColor(primaryColor);
    const highlightColorAss = highlightColor; // 已经是 BGR 格式

    // 字幕位置
    const alignment = style === 'center' ? 5 : 2;
    const marginV = style === 'center' ? 200 : 30;

    // ASS 文件头 - 🔧 增强黑色边框效果（Outline=3, Shadow=2）
    let assContent = `[Script Info]
Title: Auto Generated Subtitles
ScriptType: v4.00+
Collisions: Normal
PlayDepth: 0
Timer: 100.0000
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Noto Sans TC Bold,32,&H00${primaryColorAss},&H000000FF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,3,2,${alignment},20,20,${marginV},1
Style: Highlight,Noto Sans TC Bold,36,&H00${highlightColorAss},&H000000FF,&H00000000,&H80000000,1,0,0,0,105,105,0,0,1,3,2,${alignment},20,20,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

    // 解析 SRT 并转换
    const srtBlocks = srtContent.trim().split(/\n\n+/);

    // 🔧 扩展关键词列表（用于高亮）
    const highlightKeywords = [
        // 程度词
        '最', '超', '特别', '非常', '极其', '十分', '相当',
        // 情感词
        '爆', '绝', '神', '强', '好', '棒', '赞', '美', '妙',
        // 推荐词
        '推荐', '必买', '种草', '安利', '宝藏', '必看', '必学',
        // 重要词
        '重要', '关键', '注意', '核心', '必须', '一定', '千万',
        // 数字
        '第一', '唯一', '首选', '冠军'
    ];

    for (const block of srtBlocks) {
        const lines = block.split('\n');
        if (lines.length < 3) continue;

        // 解析时间
        const timeMatch = lines[1].match(/(\d{2}):(\d{2}):(\d{2}),(\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2}),(\d{3})/);
        if (!timeMatch) continue;

        const startTime = `${timeMatch[1]}:${timeMatch[2]}:${timeMatch[3]}.${timeMatch[4].substring(0, 2)}`;
        const endTime = `${timeMatch[5]}:${timeMatch[6]}:${timeMatch[7]}.${timeMatch[8].substring(0, 2)}`;

        // 获取字幕文本（保留标点符号）
        let text = lines.slice(2).join('\\N');

        if (!text.trim()) continue;  // 跳过空字幕

        // 🔧 增强动画效果：弹跳 + 淡入淡出 + 轻微缩放
        const animationTags = `{\\fad(150,150)\\t(0,80,\\fscx110\\fscy110)\\t(80,150,\\fscx100\\fscy100)}`;

        // 关键词高亮处理
        text = highlightKeywordsInText(text, highlightKeywords, highlightColorAss);

        // 添加到 ASS
        assContent += `Dialogue: 0,${startTime},${endTime},Default,,0,0,0,,${animationTags}${text}\n`;
    }

    return assContent;
}

// 将 HEX 颜色转换为 ASS 颜色格式 (BGR)
function convertHexToAssColor(hexColor) {
    const hex = hexColor.replace('#', '');
    if (hex.length === 6) {
        // RGB -> BGR
        return hex.substring(4, 6) + hex.substring(2, 4) + hex.substring(0, 2);
    }
    return 'FFFFFF';
}

// 高亮文本中的关键词 - 只匹配2字以上的词组
function highlightKeywordsInText(text, keywords, highlightColor) {
    let result = text;
    
    // 过滤掉单字关键词，只保留2字以上
    const validKeywords = keywords.filter(k => k && k.length >= 2);
    
    // 按长度降序排序，优先匹配长词（避免短词覆盖长词）
    validKeywords.sort((a, b) => b.length - a.length);
    
    for (const keyword of validKeywords) {
        const regex = new RegExp(`(${keyword})`, 'g');
        result = result.replace(regex, `{\\c&H${highlightColor}&}$1{\\c}`);
    }
    return result;
}

// ==================== 多层字幕系统 v1 ====================
// 支持主字幕 + 左侧强调 + 右侧强调，自适应视频比例

// 5种样式预设
const SUBTITLE_STYLE_PRESETS = {
    douyin: {
        name: '抖音爆款',
        main: { color: '#FFFFFF', outlineColor: '#000000' },
        leftEmphasis: { color: '#FFD700', bgColor: '#CC000000' },  // 金色
        rightEmphasis: { color: '#FF6B6B', bgColor: '#CC000000' }  // 珊瑚红
    },
    xiaohongshu: {
        name: '小红书种草',
        main: { color: '#FFFFFF', outlineColor: '#FF2442' },
        leftEmphasis: { color: '#FF2442', bgColor: '#EEFFFFFF' },  // 小红书红
        rightEmphasis: { color: '#FFB6C1', bgColor: '#EEFFFFFF' }  // 粉色
    },
    business: {
        name: '专业商务',
        main: { color: '#FFFFFF', outlineColor: '#1A1A1A' },
        leftEmphasis: { color: '#00CED1', bgColor: '#DD1A1A1A' },  // 深青色
        rightEmphasis: { color: '#87CEEB', bgColor: '#DD1A1A1A' }  // 天蓝色
    },
    youth: {
        name: '活力青春',
        main: { color: '#FFFFFF', outlineColor: '#FF69B4' },
        leftEmphasis: { color: '#00FF7F', bgColor: '#CCFF69B4' },  // 春绿色
        rightEmphasis: { color: '#FFD700', bgColor: '#CC00CED1' }  // 金色
    },
    minimalist: {
        name: '简约高级',
        main: { color: '#F5F5F5', outlineColor: '#333333' },
        leftEmphasis: { color: '#C0C0C0', bgColor: '#99000000' },  // 银色
        rightEmphasis: { color: '#A0A0A0', bgColor: '#99000000' }  // 灰色
    }
};

// 根据视频尺寸获取字幕参数
function getSubtitleParamsByVideoSize(width, height) {
    const ratio = width / height;
    
    // 判断视频类型
    let videoType;
    if (ratio < 0.7) {
        videoType = 'portrait';   // 9:16 竖屏
    } else if (ratio > 1.3) {
        videoType = 'landscape';  // 16:9 横屏
    } else {
        videoType = 'square';     // 1:1 方形
    }

    // 根据视频类型返回不同参数 - 🔧 字体缩小到原来的1/10
    const params = {
        portrait: {  // 9:16 竖屏 (1080x1920) - 修复：竖屏也使用竖排
            main: { fontSize: 18, marginV: 140, marginL: 60, marginR: 60 },  // 🔧 缩小到1/10: 180→18
            leftEmphasis: {
                fontSize: 21, marginL: 50, marginR: 20, marginV: 420,  // 🔧 缩小到1/10: 210→21
                alignment: 7,  // 左上
                angle: 0,      // 🔧 修复：改为竖排（角度0）
                posX: 110,
                posY: 520,
                slideFromX: -150,
                isVertical: true  // 🔧 修复：启用竖排
            },
            rightEmphasis: {
                fontSize: 20, marginL: 20, marginR: 50, marginV: 420,  // 🔧 缩小到1/10: 200→20
                alignment: 9,  // 右上
                angle: 0,      // 🔧 修复：改为竖排（角度0）
                posX: width - 110,
                posY: 520,
                slideFromX: width + 150,
                isVertical: true  // 🔧 修复：启用竖排
            },
            useVertical: true  // 🔧 修复：竖屏也用竖排
        },
        landscape: {  // 16:9 横屏 (1920x1080) - 修复：真正的竖排 + 缩小字体
            main: { fontSize: 22, marginV: 120, marginL: 150, marginR: 150 },  // 🔧 缩小到1/10: 220→22
            leftEmphasis: {
                fontSize: 20, marginL: 80, marginR: 20, marginV: 100,  // 🔧 缩小到1/10: 200→20
                alignment: 7,  // 左上角
                angle: 0,      // 不旋转（竖排）
                posX: 120,
                posY: 250,
                slideFromX: -200,
                isVertical: true
            },
            rightEmphasis: {
                fontSize: 19, marginL: 20, marginR: 80, marginV: 100,  // 🔧 缩小到1/10: 190→19
                alignment: 9,  // 右上角
                angle: 0,      // 不旋转（竖排）
                posX: width - 120,
                posY: 250,
                slideFromX: width + 200,
                isVertical: true
            },
            useVertical: true  // 横屏用竖排
        },
        square: {  // 1:1 方形 (1080x1080)
            main: { fontSize: 17, marginV: 100, marginL: 70, marginR: 70 },  // 🔧 缩小到1/10: 170→17
            leftEmphasis: {
                fontSize: 19, marginL: 50, marginR: 20, marginV: 240,  // 🔧 缩小到1/10: 190→19
                alignment: 7,
                angle: -10,
                posX: 110,
                posY: 370,
                slideFromX: -150
            },
            rightEmphasis: {
                fontSize: 18, marginL: 20, marginR: 50, marginV: 240,  // 🔧 缩小到1/10: 180→18
                alignment: 9,
                angle: 10,
                posX: width - 110,
                posY: 370,
                slideFromX: width + 150
            },
            useVertical: false
        }
    };
    
    return { videoType, params: params[videoType], width, height };
}

// 将文字转换为竖排（逐字换行）- 智能处理数字
function convertToVertical(text) {
    // 如果文本包含数字、小数点、百分号或英文，保持横排（数字竖排很丑）
    if (/[\d\.\%a-zA-Z]/.test(text)) {
        return text;  // 保持横排
    }
    // 纯中文才使用竖排
    return text.split('').join('\\N');
}

// 格式化ASS时间
function formatAssTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const cs = Math.floor((seconds % 1) * 100);  // ASS用百分秒
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
}

// 生成多层ASS字幕文件
function generateMultiLayerAss(options) {
    const {
        srtContent,           // 主字幕SRT内容
        leftEmphasis = [],    // 左侧强调字幕数组 [{text, startTime, endTime}, ...]
        rightEmphasis = [],   // 右侧强调字幕数组
        videoWidth = 1080,
        videoHeight = 1920,
        stylePreset = 'douyin',
        highlightKeywords = [],
        subtitleConfig = null  // 🆕 用户自定义字幕配置
    } = options;

    // 获取样式预设
    const preset = SUBTITLE_STYLE_PRESETS[stylePreset] || SUBTITLE_STYLE_PRESETS.douyin;

    // 获取视频比例对应的参数
    let { videoType, params, width, height } = getSubtitleParamsByVideoSize(videoWidth, videoHeight);

    // 🆕 如果有用户自定义配置，覆盖默认参数
    if (subtitleConfig) {
        console.log('📝 应用用户自定义字幕配置:', subtitleConfig);

        // 主字幕配置
        if (subtitleConfig.main) {
            params.main.fontSize = subtitleConfig.main.fontSize || params.main.fontSize;
            // 根据 Y 百分比计算 marginV
            params.main.marginV = Math.round((100 - subtitleConfig.main.y) / 100 * height);
        }

        // 左侧强调配置
        if (subtitleConfig.left) {
            params.leftEmphasis.fontSize = subtitleConfig.left.fontSize || params.leftEmphasis.fontSize;
            params.leftEmphasis.posX = Math.round(subtitleConfig.left.x / 100 * width);
            params.leftEmphasis.posY = Math.round(subtitleConfig.left.y / 100 * height);
        }

        // 右侧强调配置
        if (subtitleConfig.right) {
            params.rightEmphasis.fontSize = subtitleConfig.right.fontSize || params.rightEmphasis.fontSize;
            params.rightEmphasis.posX = Math.round(subtitleConfig.right.x / 100 * width);
            params.rightEmphasis.posY = Math.round(subtitleConfig.right.y / 100 * height);
        }
    }

    console.log(`📐 视频尺寸: ${videoWidth}x${videoHeight}`);
    console.log(`📐 宽高比: ${(videoWidth/videoHeight).toFixed(2)}`);
    console.log(`📐 识别类型: ${videoType}`);
    console.log(`📐 左侧字幕: 字体${params.leftEmphasis.fontSize}px, 角度${params.leftEmphasis.angle}°`);
    console.log(`📐 右侧字幕: 字体${params.rightEmphasis.fontSize}px, 角度${params.rightEmphasis.angle}°`);
    console.log(`📐 主字幕: 字体${params.main.fontSize}px, marginV=${params.main.marginV}`);

    console.log(`📝 生成多层字幕: ${videoType} (${width}x${height}), 样式: ${preset.name}`);
    
    // 转换颜色为ASS格式
    const mainColorAss = convertHexToAssColor(preset.main.color);
    const mainOutlineAss = convertHexToAssColor(preset.main.outlineColor);
    const leftColorAss = convertHexToAssColor(preset.leftEmphasis.color);
    const rightColorAss = convertHexToAssColor(preset.rightEmphasis.color);
    const leftBgAss = preset.leftEmphasis.bgColor.replace('#', '');
    const rightBgAss = preset.rightEmphasis.bgColor.replace('#', '');
    
    // ASS文件头
    let assContent = `[Script Info]
Title: Multi-Layer Subtitles
ScriptType: v4.00+
Collisions: Normal
PlayDepth: 0
PlayResX: ${width}
PlayResY: ${height}
Timer: 100.0000
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Main,Noto Sans TC Bold,${params.main.fontSize},&H00${mainColorAss},&H000000FF,&H00${mainOutlineAss},&H80000000,1,0,0,0,100,100,0,0,1,2,1,2,${params.main.marginL},${params.main.marginR},${params.main.marginV},1
Style: LeftEmphasis,Noto Sans TC Bold,${params.leftEmphasis.fontSize},&H00${leftColorAss},&H000000FF,&H00000000,&H${leftBgAss},1,0,0,0,100,100,0,${params.leftEmphasis.angle},3,3,0,${params.leftEmphasis.alignment},${params.leftEmphasis.marginL},${params.leftEmphasis.marginR},${params.leftEmphasis.marginV},1
Style: RightEmphasis,Noto Sans TC Bold,${params.rightEmphasis.fontSize},&H00${rightColorAss},&H000000FF,&H00000000,&H${rightBgAss},1,0,0,0,100,100,0,${params.rightEmphasis.angle},3,2,0,${params.rightEmphasis.alignment},${params.rightEmphasis.marginL},${params.rightEmphasis.marginR},${params.rightEmphasis.marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
    
    // 1. 添加主字幕（从SRT解析）
    if (srtContent && srtContent.trim()) {
        const srtBlocks = srtContent.trim().split(/\n\n+/);
        // 默认关键词 - 只保留2字以上有意义的词组，移除单字
        const defaultHighlightKeywords = [
            '微塑料', '过滤', '净水', '健康', '安全', '纯净', '去除', '拦截', '滤除', '保留',
            '矿物质', '推荐', '必买', '种草', '安利', '宝藏', '神器', '高效', '专业', '品质',
            '优质', '核心', '重要', '关键', '注意', '必须', '一定'
        ];
        const keywords = highlightKeywords.length > 0 ? highlightKeywords : defaultHighlightKeywords;

        // 🆕 用于去除末尾标点的正则
        const trailingPunctuation = /[。？！，、；.?!,;]+$/;

        for (const block of srtBlocks) {
            const lines = block.split('\n');
            if (lines.length < 3) continue;

            const timeMatch = lines[1].match(/(\d{2}):(\d{2}):(\d{2}),(\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2}),(\d{3})/);
            if (!timeMatch) continue;

            const startTime = `${timeMatch[1]}:${timeMatch[2]}:${timeMatch[3]}.${timeMatch[4].substring(0, 2)}`;
            const endTime = `${timeMatch[5]}:${timeMatch[6]}:${timeMatch[7]}.${timeMatch[8].substring(0, 2)}`;

            // 🆕 去除末尾标点符号
            let text = lines.slice(2).join('\\N');
            text = text.replace(trailingPunctuation, '');

            if (!text.trim()) continue;  // 跳过空字幕

            // 动画效果
            const animationTags = `{\\fad(200,200)\\t(0,100,\\fscx105\\fscy105)\\t(100,200,\\fscx100\\fscy100)}`;

            // 关键词高亮
            text = highlightKeywordsInText(text, keywords, leftColorAss);

            assContent += `Dialogue: 0,${startTime},${endTime},Main,,0,0,0,,${animationTags}${text}\n`;
        }
    }
    
    // 2. 添加左侧强调字幕 - 使用淡入淡出动画 + 精确位置控制
    for (const item of leftEmphasis) {
        const startTime = formatAssTime(item.startTime);
        const endTime = formatAssTime(item.endTime);

        // 处理文字：横屏用竖排，竖屏用斜排（原文）
        let text = params.useVertical ? convertToVertical(item.text) : item.text;

        // 🔧 使用 \pos 标签精确控制位置（如果有用户自定义配置）
        let positionTag = '';
        if (subtitleConfig && subtitleConfig.left && subtitleConfig.left.x !== undefined) {
            const posX = Math.round(subtitleConfig.left.x / 100 * width);
            const posY = Math.round(subtitleConfig.left.y / 100 * height);
            positionTag = `\\pos(${posX},${posY})`;
        }

        // 使用淡入淡出效果
        const animationTags = `{\\fad(400,300)${positionTag}}`;

        assContent += `Dialogue: 1,${startTime},${endTime},LeftEmphasis,,0,0,0,,${animationTags}${text}\n`;
    }

    // 3. 添加右侧强调字幕 - 使用淡入淡出动画 + 精确位置控制
    for (const item of rightEmphasis) {
        const startTime = formatAssTime(item.startTime);
        const endTime = formatAssTime(item.endTime);

        let text = params.useVertical ? convertToVertical(item.text) : item.text;

        // 🔧 使用 \pos 标签精确控制位置（如果有用户自定义配置）
        let positionTag = '';
        if (subtitleConfig && subtitleConfig.right && subtitleConfig.right.x !== undefined) {
            const posX = Math.round(subtitleConfig.right.x / 100 * width);
            const posY = Math.round(subtitleConfig.right.y / 100 * height);
            positionTag = `\\pos(${posX},${posY})`;
        }

        // 使用淡入淡出效果
        const animationTags = `{\\fad(400,300)${positionTag}}`;

        assContent += `Dialogue: 1,${startTime},${endTime},RightEmphasis,,0,0,0,,${animationTags}${text}\n`;
    }
    
    return assContent;
}

// 添加多层字幕到视频
async function addMultiLayerSubtitles(videoPath, outputPath, options = {}) {
    const ffmpegPath = getFFmpegPath();
    const tempDir = path.dirname(outputPath);
    const timestamp = Date.now();

    const {
        srtContent = '',
        leftEmphasis = [],
        rightEmphasis = [],
        videoWidth = 1080,
        videoHeight = 1920,
        stylePreset = 'douyin',
        highlightKeywords = [],
        subtitleConfig = null  // 🆕 用户自定义字幕配置
    } = options;

    // 如果没有任何字幕内容，直接复制视频
    if (!srtContent && leftEmphasis.length === 0 && rightEmphasis.length === 0) {
        fs.copyFileSync(videoPath, outputPath);
        return;
    }

    // 生成多层ASS内容
    const assContent = generateMultiLayerAss({
        srtContent,
        leftEmphasis,
        rightEmphasis,
        videoWidth,
        videoHeight,
        stylePreset,
        highlightKeywords,
        subtitleConfig  // 🆕 传递用户自定义配置
    });
    
    // 保存ASS文件
    const assPath = path.join(tempDir, `multilayer_subtitle_${timestamp}.ass`);
    fs.writeFileSync(assPath, assContent, 'utf-8');
    
    console.log(`📝 多层字幕ASS文件已生成: ${assPath}`);
    console.log(`   主字幕: ${srtContent ? '有' : '无'}`);
    console.log(`   左侧强调: ${leftEmphasis.length} 条`);
    console.log(`   右侧强调: ${rightEmphasis.length} 条`);
    
    try {
        // 检查字体文件
        const fontPath = path.resolve(__dirname, 'fonts/NotoSansTC-Bold.ttf');
        const assFileName = path.basename(assPath);
        const workingAssPath = path.join(process.cwd(), assFileName);
        fs.copyFileSync(assPath, workingAssPath);

        let ffmpegCmd;
        if (fs.existsSync(fontPath)) {
            const fontDir = path.dirname(fontPath).replace(/\\/g, '/');
            ffmpegCmd = `"${ffmpegPath}" -i "${videoPath}" -vf "ass='${assFileName}':fontsdir='${fontDir}'" -c:a copy -y "${outputPath}"`;
        } else {
            ffmpegCmd = `"${ffmpegPath}" -i "${videoPath}" -vf "ass='${assFileName}'" -c:a copy -y "${outputPath}"`;
        }
        
        await execPromise(ffmpegCmd);
        console.log(`✅ 多层字幕添加成功`);
        
        // 验证输出视频时长
        try {
            const ffprobePath = getFFprobePath();
            const inputProbe = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${videoPath}"`);
            const outputProbe = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${outputPath}"`);
            
            const inputDuration = parseFloat(inputProbe.stdout.trim()) || 0;
            const outputDuration = parseFloat(outputProbe.stdout.trim()) || 0;
            
            console.log(`   输入视频: ${inputDuration.toFixed(1)}秒, 输出视频: ${outputDuration.toFixed(1)}秒`);
            
            if (outputDuration > 0 && outputDuration < inputDuration * 0.5) {
                console.log(`   ⚠️ 警告: 字幕烧录后视频时长异常缩短！`);
            }
        } catch (probeError) {
            console.log(`   ⚠️ 无法验证输出时长: ${probeError.message}`);
        }
        
        // 清理临时文件
        try { fs.unlinkSync(workingAssPath); } catch (e) {}
        try { fs.unlinkSync(assPath); } catch (e) {}
        
    } catch (error) {
        console.log(`❌ 多层字幕添加失败: ${error.message}`);
        // 回退到原视频
        fs.copyFileSync(videoPath, outputPath);
        try { fs.unlinkSync(assPath); } catch (e) {}
    }
}

// AI提取视频卖点（用于自动生成强调字幕）
async function extractSellingPointsWithAI(videoPath, projectTheme = '') {
    try {
        const prompt = `分析这个产品视频，提取以下信息用于生成强调字幕：

1. 核心卖点（用于左侧强调，3-5个）
   - 每个卖点用4-8个字概括
   - 标注建议出现的时间点（秒）

2. 规格参数（用于右侧强调，2-4个）
   - 关键数据和参数
   - 标注建议出现的时间点（秒）

3. 高亮关键词（用于主字幕高亮）

产品主题: ${projectTheme || '未知'}

请用JSON格式返回：
{
    "leftEmphasis": [
        {"text": "去除99%微塑料", "startTime": 5, "endTime": 10}
    ],
    "rightEmphasis": [
        {"text": "0.01微米过滤", "startTime": 8, "endTime": 13}
    ],
    "highlightKeywords": ["微塑料", "过滤", "健康", "安全"]
}`;

        // 这里可以调用Gemini API分析视频
        // 暂时返回空结果，让用户手动输入
        console.log('📝 AI卖点提取功能待实现（需要视频分析）');
        
        return {
            leftEmphasis: [],
            rightEmphasis: [],
            highlightKeywords: []
        };
        
    } catch (error) {
        console.error('AI卖点提取失败:', error);
        return {
            leftEmphasis: [],
            rightEmphasis: [],
            highlightKeywords: []
        };
    }
}

// 获取可用的字幕样式预设列表
function getSubtitleStylePresets() {
    return Object.entries(SUBTITLE_STYLE_PRESETS).map(([key, value]) => ({
        id: key,
        name: value.name,
        preview: {
            mainColor: value.main.color,
            leftColor: value.leftEmphasis.color,
            rightColor: value.rightEmphasis.color
        }
    }));
}

// ==================== 多层字幕系统结束 ====================

// 格式化 SRT 时间
function formatSrtTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const ms = Math.floor((seconds % 1) * 1000);
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')},${ms.toString().padStart(3, '0')}`;
}

// 生成多平台输出
async function generateMultiPlatformOutputs(inputPath, outputDir, timestamp, platforms) {
    const ffmpegPath = getFFmpegPath();
    
    // 平台规格
    const platformSpecs = {
        douyin: { width: 1080, height: 1920, ratio: '9:16', name: '抖音' },
        xiaohongshu: { width: 1080, height: 1440, ratio: '3:4', name: '小红书' },
        shipinhao: { width: 1080, height: 1920, ratio: '9:16', name: '视频号' },
        kuaishou: { width: 1080, height: 1920, ratio: '9:16', name: '快手' },
        bilibili: { width: 1920, height: 1080, ratio: '16:9', name: 'B站' }
    };
    
    // 确保 platforms 是数组
    const platformList = Array.isArray(platforms) ? platforms : [platforms];
    
    const outputs = [];
    
    for (const platform of platformList) {
        const spec = platformSpecs[platform] || platformSpecs.douyin;
        const outputPath = path.join(outputDir, `video_${timestamp}_${platform}.mp4`);
        
        try {
            // 获取输入视频信息
            const ffprobePath = getFFprobePath();
            let inputWidth = 1920, inputHeight = 1080;
            
            try {
                const probeResult = await execPromise(`"${ffprobePath}" -v quiet -print_format json -show_streams "${inputPath}"`);
                const probeData = JSON.parse(probeResult.stdout);
                const videoStream = probeData.streams?.find(s => s.codec_type === 'video');
                inputWidth = videoStream?.width || 1920;
                inputHeight = videoStream?.height || 1080;
            } catch (e) {
                console.log(`   无法获取视频信息，使用默认尺寸`);
            }
            
            const targetWidth = spec.width;
            const targetHeight = spec.height;
            
            // 使用 scale 和 pad 滤镜适配目标尺寸
            const scaleFilter = `scale=${targetWidth}:${targetHeight}:force_original_aspect_ratio=decrease,pad=${targetWidth}:${targetHeight}:(ow-iw)/2:(oh-ih)/2:black`;
            
            await execPromise(`"${ffmpegPath}" -i "${inputPath}" -vf "${scaleFilter}" -c:v libx264 -c:a aac -y "${outputPath}"`);
            
            outputs.push({
                platform: platform,
                name: spec.name,
                path: outputPath,
                width: targetWidth,
                height: targetHeight,
                url: `/api/library/segment-file?path=${encodeURIComponent(outputPath)}`
            });
            
            console.log(`   ${spec.name} 版本生成成功: ${targetWidth}x${targetHeight}`);
            
        } catch (error) {
            console.log(`   ${platform} 平台适配失败: ${error.message}`);
            // 如果转换失败，直接复制原视频
            fs.copyFileSync(inputPath, outputPath);
            outputs.push({
                platform: platform,
                name: platformSpecs[platform]?.name || platform,
                path: outputPath,
                url: `/api/library/segment-file?path=${encodeURIComponent(outputPath)}`
            });
        }
    }
    
    return outputs;
}

// 清理临时文件
function cleanupTempFiles(tempDir, timestamp) {
    try {
        const files = fs.readdirSync(tempDir);
        files.forEach(file => {
            if (file.includes(String(timestamp))) {
                try {
                    fs.unlinkSync(path.join(tempDir, file));
                } catch (e) {}
            }
        });
    } catch (e) {}
}

// ==================== v4 创作 API 处理函数结束 ====================

// ==================== v4 新增 API 处理函数结束 ====================

// 列出产品
function handleLibraryListProducts(req, res) {
    try {
        const indexPath = path.join(MATERIALS_ROOT, 'products', '_index.json');
        const data = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, products: data.items || [] }));
    } catch (error) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    }
}

// 添加产品
function handleLibraryAddProduct(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { name, segments, tags } = data;
            
            if (!name) throw new Error('请提供产品名称');
            
            const productId = `prod_${Date.now()}`;
            const productDir = path.join(MATERIALS_ROOT, 'products', name);
            const segmentsDir = path.join(productDir, 'segments');
            
            fs.mkdirSync(segmentsDir, { recursive: true });
            
            // 复制片段文件
            let totalDuration = 0;
            const savedSegments = [];
            
            if (segments && segments.length > 0) {
                for (let i = 0; i < segments.length; i++) {
                    const seg = segments[i];
                    if (seg.path && fs.existsSync(seg.path)) {
                        const dstPath = path.join(segmentsDir, `seg_${i+1}.mp4`);
                        fs.copyFileSync(seg.path, dstPath);
                        totalDuration += seg.duration || 0;
                        savedSegments.push({
                            id: i + 1,
                            path: dstPath,
                            duration: seg.duration || 0
                        });
                    }
                }
            }
            
            // 保存元数据
            const metadata = {
                id: productId,
                name,
                segmentCount: savedSegments.length,
                totalDuration: Math.round(totalDuration * 100) / 100,
                tags: tags || [],
                segments: savedSegments,
                createdAt: new Date().toISOString()
            };
            
            fs.writeFileSync(path.join(productDir, 'metadata.json'), JSON.stringify(metadata, null, 2));
            
            // 更新索引
            const indexPath = path.join(MATERIALS_ROOT, 'products', '_index.json');
            const index = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
            index.items.push({
                id: productId,
                name,
                path: name,
                segmentCount: savedSegments.length,
                totalDuration: Math.round(totalDuration * 100) / 100,
                tags: tags || [],
                createdAt: new Date().toISOString()
            });
            index.lastUpdated = new Date().toISOString();
            fs.writeFileSync(indexPath, JSON.stringify(index, null, 2));
            
            console.log(`📦 产品已添加到素材库: ${name}`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, product: metadata }));
            
        } catch (error) {
            console.error('❌ 添加产品失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 列出数字人
function handleLibraryListDigitalHumans(req, res) {
    try {
        // 解析 URL 参数
        const urlObj = new URL(req.url, `http://${req.headers.host}`);
        const projectPath = urlObj.searchParams.get('projectPath');
        
        // 优先使用项目路径，否则使用全局路径
        const indexPath = projectPath 
            ? path.join(projectPath, 'digital_humans', '_index.json')
            : path.join(MATERIALS_ROOT, 'digital_humans', '_index.json');
        
        // 确保目录和索引文件存在
        const dhDir = path.dirname(indexPath);
        if (!fs.existsSync(dhDir)) {
            fs.mkdirSync(dhDir, { recursive: true });
        }
        
        if (!fs.existsSync(indexPath)) {
            fs.writeFileSync(indexPath, JSON.stringify({
                version: '1.0',
                items: [],
                lastUpdated: new Date().toISOString()
            }, null, 2));
        }
        
        const data = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
        
        console.log(`📂 加载数字人列表: ${indexPath}, 数量: ${(data.items || []).length}`);
        
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ 
            success: true, 
            digitalHumans: data.items || []
        }));
    } catch (error) {
        console.error('❌ 加载数字人列表失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    }
}

// 添加数字人
function handleLibraryAddDigitalHuman(req, res) {
    const contentType = req.headers['content-type'] || '';
    
    // 🆕 支持 FormData 文件上传（用于图片数字人）
    if (contentType.includes('multipart/form-data')) {
        // 🔧 修复：从 URL 参数获取 projectPath
        const urlObj = new URL(req.url, `http://${req.headers.host}`);
        const projectPathFromUrl = urlObj.searchParams.get('projectPath') || '';
        
        console.log(`🔍 URL 参数 projectPath: "${projectPathFromUrl}"`);
        
        let chunks = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', async () => {
            try {
                const buffer = Buffer.concat(chunks);
                const boundary = contentType.split('boundary=')[1];
                
                if (!boundary) {
                    throw new Error('无效的 multipart 请求格式');
                }
                
                const parts = parseMultipart(buffer, boundary);
                const imageFile = parts.find(p => p.name === 'image');
                const namePart = parts.find(p => p.name === 'name');
                const typePart = parts.find(p => p.name === 'type');
                
                // 🔧 改进: 更强的name提取逻辑
                let name = namePart?.data?.toString().trim() || '';
                const type = typePart?.data?.toString().trim() || 'voice';
                
                // 如果name是"undefined"或空,使用文件名
                if (!name || name === 'undefined') {
                    const filename = imageFile?.filename || '';
                    name = filename.replace(/\.[^/.]+$/, '') || '';
                    console.log(`⚠️ name字段无效("${namePart?.data?.toString().trim()}"),使用文件名: "${name}"`);
                }
                
                // 如果还是空,使用时间戳
                if (!name) {
                    name = `数字人_${Date.now()}`;
                    console.log(`⚠️ 无法获取名称,使用时间戳: ${name}`);
                }
                
                console.log(`🔍 解析到的 FormData 字段:`);
                parts.forEach(p => {
                    if (p.name !== 'image') {
                        console.log(`   - ${p.name}: "${p.data?.toString().trim()}"`);
                    } else {
                        console.log(`   - ${p.name}: [文件数据 ${p.data?.length} bytes]`);
                    }
                });
                
                // 🔧 修复：优先使用 URL 参数中的 projectPath
                const projectPath = projectPathFromUrl || 
                                   parts.find(p => p.name === 'projectPath')?.data?.toString().trim() || 
                                   '';
                
                if (!imageFile || !imageFile.data) {
                    throw new Error('请上传数字人图片');
                }
                
                console.log(`🖼️ 上传数字人图片: ${name}`);
                console.log(`   文件名: ${imageFile.filename}, 大小: ${imageFile.data.length} bytes`);
                console.log(`📍 projectPath 来源: ${projectPathFromUrl ? 'URL参数' : 'FormData'}`);
                console.log(`📍 projectPath 值: "${projectPath}"`);
                console.log(`📍 是否使用项目路径: ${!!projectPath}`);
                
                // 确定保存路径（与 handleLibraryListDigitalHumans 保持一致）
                const baseDir = projectPath 
                    ? path.join(projectPath, 'digital_humans')
                    : path.join(MATERIALS_ROOT, 'digital_humans');
                
                console.log(`📂 保存目录: ${baseDir}`);
                
                const dhId = `dh_img_${Date.now()}`;
                const dhDir = path.join(baseDir, name);
                fs.mkdirSync(dhDir, { recursive: true });
                
                // 保存图片
                const ext = path.extname(imageFile.filename) || '.jpg';
                const imagePath = path.join(dhDir, `image${ext}`);
                fs.writeFileSync(imagePath, imageFile.data);
                
                console.log(`   保存到: ${imagePath}`);
                
                // 🆕 AI分析图片内容
                console.log(`🤖 开始AI分析数字人图片...`);
                const imageAnalysis = await analyzeDigitalHumanImage(imagePath);
                console.log(`✅ AI分析完成:`, imageAnalysis);
                
                // 保存元数据(包含AI分析结果)
                const metadata = {
                    id: dhId,
                    name,
                    type: 'image',
                    imagePath: imagePath,
                    createdAt: new Date().toISOString(),
                    // 🆕 添加AI分析结果
                    analysis: imageAnalysis
                };
                fs.writeFileSync(path.join(dhDir, 'metadata.json'), JSON.stringify(metadata, null, 2));
                
                // 更新索引
                const indexPath = path.join(baseDir, '_index.json');
                console.log(`📄 索引文件: ${indexPath}`);
                
                if (!fs.existsSync(indexPath)) {
                    fs.writeFileSync(indexPath, JSON.stringify({
                        version: '1.0',
                        items: [],
                        lastUpdated: new Date().toISOString()
                    }, null, 2));
                }
                
                const index = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                index.items.push({
                    id: dhId,
                    name,
                    type: 'image',
                    path: name,
                    imagePath: imagePath,
                    createdAt: new Date().toISOString(),
                    // 🆕 添加AI分析结果到索引
                    analysis: imageAnalysis
                });
                index.lastUpdated = new Date().toISOString();
                fs.writeFileSync(indexPath, JSON.stringify(index, null, 2));
                
                console.log(`✅ 数字人图片已添加: ${name}`);
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, digitalHuman: metadata }));
                
            } catch (error) {
                console.error('❌ 上传数字人图片失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            }
        });
        return;
    }
    
    // 原有的 JSON 模式（声音+场景克隆）
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { name, sceneTaskId, voiceId, sceneVideoPath, voiceSamplePath, projectPath } = data;
            
            if (!name) throw new Error('请提供数字人名称');
            
            // 确定保存路径：优先使用项目路径，否则使用全局路径
            const baseDir = projectPath 
                ? path.join(projectPath, 'digital_humans')
                : path.join(MATERIALS_ROOT, 'digital_humans');
            
            console.log(`📂 数字人保存路径: ${baseDir}`);
            
            const dhId = `dh_${Date.now()}`;
            const dhDir = path.join(baseDir, name);
            fs.mkdirSync(dhDir, { recursive: true });
            
            // 复制文件
            if (sceneVideoPath && fs.existsSync(sceneVideoPath)) {
                fs.copyFileSync(sceneVideoPath, path.join(dhDir, 'scene_video.mp4'));
            }
            if (voiceSamplePath && fs.existsSync(voiceSamplePath)) {
                const ext = path.extname(voiceSamplePath);
                fs.copyFileSync(voiceSamplePath, path.join(dhDir, `voice_sample${ext}`));
            }
            
            // 保存 ID
            if (sceneTaskId) {
                fs.writeFileSync(path.join(dhDir, 'scene_task_id.txt'), String(sceneTaskId));
            }
            if (voiceId) {
                fs.writeFileSync(path.join(dhDir, 'voice_id.txt'), voiceId);
            }
            
            // 保存元数据
            const metadata = {
                id: dhId,
                name,
                type: 'voice',
                sceneTaskId: sceneTaskId || '',
                voiceId: voiceId || '',
                createdAt: new Date().toISOString()
            };
            fs.writeFileSync(path.join(dhDir, 'metadata.json'), JSON.stringify(metadata, null, 2));
            
            // 更新索引 - 使用与保存相同的路径
            const indexPath = path.join(baseDir, '_index.json');
            
            // 确保索引文件存在
            if (!fs.existsSync(indexPath)) {
                fs.writeFileSync(indexPath, JSON.stringify({
                    version: '1.0',
                    items: [],
                    lastUpdated: new Date().toISOString()
                }, null, 2));
            }
            
            const index = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
            index.items.push({
                id: dhId,
                name,
                type: 'voice',
                path: name,
                sceneTaskId: sceneTaskId || '',
                voiceId: voiceId || '',
                createdAt: new Date().toISOString()
            });
            index.lastUpdated = new Date().toISOString();
            fs.writeFileSync(indexPath, JSON.stringify(index, null, 2));
            
            console.log(`🧑 数字人已添加到素材库: ${name} (索引: ${indexPath})`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, digitalHuman: metadata }));
            
        } catch (error) {
            console.error('❌ 添加数字人失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 列出声音
function handleLibraryListVoices(req, res) {
    try {
        const indexPath = path.join(MATERIALS_ROOT, 'voices', '_index.json');
        const data = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, voices: data.items || [] }));
    } catch (error) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    }
}

// ==================== 项目管理函数 ====================

/**
 * 获取项目列表 - 从服务器目录扫描，包含完整设置信息
 */
function handleProjectsList(req, res) {
    try {
        const projects = [];

        // 扫描项目目录
        if (fs.existsSync(PROJECTS_ROOT)) {
            const dirs = fs.readdirSync(PROJECTS_ROOT, { withFileTypes: true });

            for (const dir of dirs) {
                if (dir.isDirectory()) {
                    const projectPath = path.join(PROJECTS_ROOT, dir.name);
                    const metaPath = path.join(projectPath, 'project.json');

                    let projectInfo = {
                        name: dir.name,
                        path: `./data/projects/${dir.name}`,
                        createdAt: null,
                        settings: {},
                        description: ''
                    };

                    // 读取项目元数据（包含设置信息）
                    if (fs.existsSync(metaPath)) {
                        try {
                            const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
                            projectInfo = {
                                ...projectInfo,
                                ...meta,
                                // 确保 settings 字段存在
                                settings: meta.settings || {},
                                // 从 settings.topic 提取 description
                                description: meta.settings?.topic || meta.description || ''
                            };
                        } catch (e) {
                            console.error(`读取项目元数据失败: ${dir.name}`, e);
                        }
                    }

                    // 如果没有创建时间，使用目录创建时间
                    if (!projectInfo.createdAt) {
                        const stats = fs.statSync(projectPath);
                        projectInfo.createdAt = stats.birthtime.toISOString();
                    }

                    projects.push(projectInfo);
                }
            }
        }

        // 按创建时间倒序排列
        projects.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, projects }));

    } catch (error) {
        console.error('获取项目列表失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    }
}

/**
 * 创建新项目
 */
function handleProjectCreate(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
        try {
            const { name, path: customPath, settings } = JSON.parse(body);
            
            if (!name) {
                throw new Error('项目名称不能为空');
            }
            
            // 确定项目路径
            let projectPath;
            if (customPath && !customPath.startsWith('./data/projects/')) {
                // 使用自定义路径
                projectPath = customPath;
            } else {
                // 使用默认项目目录
                projectPath = path.join(PROJECTS_ROOT, name);
            }
            
            // 检查项目是否已存在
            if (fs.existsSync(projectPath)) {
                throw new Error('项目已存在');
            }
            
            // 创建项目目录结构
            fs.mkdirSync(projectPath, { recursive: true });
            fs.mkdirSync(path.join(projectPath, 'segments'), { recursive: true });
            fs.mkdirSync(path.join(projectPath, 'thumbnails'), { recursive: true });
            fs.mkdirSync(path.join(projectPath, 'output'), { recursive: true });
            
            // 创建项目元数据
            const projectMeta = {
                name: name,
                path: projectPath.startsWith(PROJECTS_ROOT) 
                    ? `./data/projects/${name}` 
                    : projectPath,
                createdAt: new Date().toISOString(),
                settings: settings || {}
            };
            
            fs.writeFileSync(
                path.join(projectPath, 'project.json'),
                JSON.stringify(projectMeta, null, 2),
                'utf-8'
            );
            
            // 创建空的素材索引
            fs.writeFileSync(
                path.join(projectPath, 'segments', '_index.json'),
                JSON.stringify({ version: '1.0', lastUpdated: new Date().toISOString(), items: [] }, null, 2),
                'utf-8'
            );
            
            console.log(`✅ 项目创建成功: ${name}`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, project: projectMeta }));
            
        } catch (error) {
            console.error('创建项目失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 删除项目
 */
function handleProjectDelete(req, res) {
    try {
        const urlParams = new URLSearchParams(req.url.split('?')[1]);
        const projectName = urlParams.get('name');
        const projectPath = urlParams.get('path');
        
        if (!projectName && !projectPath) {
            throw new Error('请提供项目名称或路径');
        }
        
        // 确定要删除的路径
        let targetPath;
        if (projectPath) {
            // 如果是相对路径，转换为绝对路径
            if (projectPath.startsWith('./data/projects/')) {
                targetPath = path.join(__dirname, projectPath.substring(2));
            } else {
                targetPath = projectPath;
            }
        } else {
            targetPath = path.join(PROJECTS_ROOT, projectName);
        }
        
        // 安全检查：确保路径在允许的范围内
        const resolvedPath = path.resolve(targetPath);
        const resolvedRoot = path.resolve(PROJECTS_ROOT);
        
        if (!resolvedPath.startsWith(resolvedRoot)) {
            throw new Error('不允许删除此路径');
        }
        
        if (!fs.existsSync(targetPath)) {
            throw new Error('项目不存在');
        }
        
        // 递归删除目录
        fs.rmSync(targetPath, { recursive: true, force: true });
        
        console.log(`✅ 项目删除成功: ${projectName || projectPath}`);
        
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, message: '项目已删除' }));
        
    } catch (error) {
        console.error('删除项目失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    }
}

/**
 * 更新项目设置
 */
function handleProjectUpdateSettings(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
        try {
            const { name, projectPath, settings } = JSON.parse(body);

            console.log('收到更新请求:', { name, projectPath, settings });

            if (!projectPath) {
                throw new Error('请提供项目路径');
            }

            // 确定项目路径
            let targetPath;
            if (projectPath.startsWith('./data/projects/')) {
                targetPath = path.join(__dirname, projectPath.substring(2));
            } else {
                targetPath = projectPath;
            }

            console.log('目标路径:', targetPath);
            console.log('路径是否存在:', fs.existsSync(targetPath));

            if (!fs.existsSync(targetPath)) {
                throw new Error('项目不存在');
            }

            // 读取现有的 project.json（如果存在）
            const metaPath = path.join(targetPath, 'project.json');
            let projectMeta = {
                name: path.basename(targetPath),
                path: projectPath,
                createdAt: new Date().toISOString()
            };

            if (fs.existsSync(metaPath)) {
                try {
                    projectMeta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
                } catch (e) {
                    // 忽略解析错误
                }
            }

            // 更新名称（如果提供）
            if (name) {
                projectMeta.name = name;
            }

            // 更新设置
            if (settings) {
                projectMeta.settings = settings;
            }

            projectMeta.updatedAt = new Date().toISOString();

            // 保存 project.json
            fs.writeFileSync(metaPath, JSON.stringify(projectMeta, null, 2), 'utf-8');

            console.log(`✅ 项目设置已更新: ${projectMeta.name}`);

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, project: projectMeta }));

        } catch (error) {
            console.error('更新项目设置失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// ==================== 一键自动发布 API 处理函数 ====================

/**
 * 检查小红书登录状态
 */
async function handleCheckXHSLoginStatus(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { type } = JSON.parse(body); // type: 'explore' 或 'creator'
            console.log(`[${type}] 开始检查登录状态...`);

            // 添加25秒超时保护
            const timeoutPromise = new Promise((_, reject) => {
                setTimeout(() => reject(new Error('检查登录状态超时(25秒)')), 25000);
            });

            const result = await Promise.race([
                xhsQRService.checkLoginStatus(type),
                timeoutPromise
            ]);

            console.log(`[${type}] 登录状态检查完成:`, result);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(result));

        } catch (error) {
            console.error('检查登录状态失败:', error);
            console.error('错误堆栈:', error.stack);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: false,
                message: error.message,
                isLoggedIn: false
            }));
        }
    });
}

/**
 * 获取小红书登录二维码
 */
async function handleGetXHSQRCode(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { type } = JSON.parse(body); // type: 'explore' 或 'creator'

            console.log(`[${type}] 开始获取二维码...`);

            // 添加25秒超时保护
            const timeoutPromise = new Promise((_, reject) => {
                setTimeout(() => reject(new Error('获取二维码超时(25秒)')), 25000);
            });

            const result = await Promise.race([
                xhsQRService.getQRCode(type),
                timeoutPromise
            ]);

            console.log(`[${type}] 二维码获取完成:`, result.success ? '成功' : '失败');
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(result));

        } catch (error) {
            console.error('获取二维码失败:', error);
            console.error('错误堆栈:', error.stack);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: false,
                message: error.message
            }));
        }
    });
}

/**
 * 保存小红书登录cookies
 */
async function handleSaveXHSCookies(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { type, cookies, cookiesData } = JSON.parse(body); // type: 'explore' 或 'creator'

            console.log(`[${type}] 开始保存cookies...`);

            const result = await xhsQRService.saveCookies(type, cookies, cookiesData);

            console.log(`[${type}] cookies保存完成:`, result.success ? '成功' : '失败');
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(result));

        } catch (error) {
            console.error('保存cookies失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: false,
                message: error.message
            }));
        }
    });
}

/**
 * 根据项目名称生成标题
 */
async function handleGenerateTitleFromProject(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { projectName, projectSettings } = JSON.parse(body);

            const apiKey = config['Gemini-API-KEY'];
            if (!apiKey) {
                // 如果没有API Key，使用项目名称作为标题
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, title: projectName }));
                return;
            }

            const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
            const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';

            const prompt = `根据以下项目信息，生成一个吸引人的小红书视频标题（15-25字）：

项目名称：${projectName}
${projectSettings.topic ? `主题：${projectSettings.topic}` : ''}
${projectSettings.targetAudience ? `目标用户：${projectSettings.targetAudience}` : ''}
${projectSettings.contentDirection ? `内容方向：${projectSettings.contentDirection}` : ''}

要求：
1. 标题要有吸引力，能引起用户点击
2. 包含关键词和情感元素
3. 适合小红书平台风格
4. 15-25字之间

只返回标题文本，不要其他内容。`;

            let title;

            // 判断是否为 GLM API（OpenAI 格式）
            if (baseUrl.includes('bigmodel.cn')) {
                const endpoint = `${baseUrl}/chat/completions`;
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${apiKey}`
                    },
                    body: JSON.stringify({
                        model: model,
                        messages: [{ role: 'user', content: prompt }],
                        temperature: 0.8,
                        max_tokens: 100
                    })
                });

                if (!response.ok) {
                    throw new Error(`API请求失败: ${response.status}`);
                }

                const result = await response.json();
                title = result.choices[0].message.content.trim();

            } else {
                // Gemini API 格式
                const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;
                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: {
                        'x-goog-api-key': apiKey,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: { temperature: 0.8, maxOutputTokens: 100 }
                    })
                });

                if (!response.ok) {
                    throw new Error(`API请求失败: ${response.status}`);
                }

                const result = await response.json();
                title = result.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || projectName;
            }

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, title }));

        } catch (error) {
            console.error('生成标题失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 根据项目设置生成文案
 */
async function handleGenerateCopywritingFromProject(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { projectName, settings } = JSON.parse(body);

            console.log('📝 开始生成文案...');
            console.log(`   项目名称: ${projectName}`);
            console.log(`   项目设置:`, settings);

            // 使用 LLM API 生成文案（支持 GLM/Gemini）
            const apiKey = config['Gemini-API-KEY'];
            const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
            const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';

            if (!apiKey) {
                throw new Error('API Key 未配置，请在 env.yaml 中配置');
            }

            // 构建提示词
            const topic = settings?.topic || projectName;
            const style = settings?.style || '轻松有趣';
            const targetAudience = settings?.targetAudience || '年轻人';

            const prompt = `请为小红书视频生成一段文案，要求：
1. 主题：${topic}
2. 风格：${style}
3. 目标受众：${targetAudience}
4. 必须包含至少5句话，每句话独立成段
5. 适合配音朗读，语言口语化、生动有趣
6. 每句话长度适中（15-30字），方便配合视频素材
7. 第一句要吸引注意力，最后一句要有行动号召

请直接返回文案内容，每句话一行，不要添加序号或其他标记。`;

            let generatedText;

            // 判断是否为 GLM API（OpenAI 格式）
            if (baseUrl.includes('bigmodel.cn')) {
                console.log('   调用 GLM API 生成文案...');
                const endpoint = `${baseUrl}/chat/completions`;

                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${apiKey}`
                    },
                    body: JSON.stringify({
                        model: model,
                        messages: [{ role: 'user', content: prompt }],
                        temperature: 0.8,
                        max_tokens: 500
                    })
                });

                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(`GLM API 调用失败: ${response.status} ${errorText}`);
                }

                const result = await response.json();
                generatedText = result.choices[0].message.content;

            } else {
                // Gemini API 格式
                console.log('   调用 Gemini API 生成文案...');
                const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`;

                const response = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: { temperature: 0.8, maxOutputTokens: 500 }
                    })
                });

                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(`Gemini API 调用失败: ${response.status} ${errorText}`);
                }

                const result = await response.json();
                generatedText = result.candidates[0].content.parts[0].text;
            }
            console.log('   ✓ 文案生成成功');
            console.log('   生成的文案:');
            console.log(generatedText);

            // 分割文案为句子（按换行符分割）
            const sentences = generatedText
                .split('\n')
                .map(s => s.trim())
                .filter(s => s.length > 0 && !s.match(/^[\d.、]+$/)); // 过滤空行和纯数字序号

            // 确保至少有5句话
            if (sentences.length < 5) {
                console.log(`   ⚠️ 生成的句子数量不足（${sentences.length}句），补充默认句子`);
                while (sentences.length < 5) {
                    sentences.push(`关于${projectName}的更多精彩内容，记得关注我哦！`);
                }
            }

            console.log(`   ✓ 最终文案包含 ${sentences.length} 句话`);

            const copywriting = {
                title: sentences[0].substring(0, 20), // 使用第一句的前20字作为标题
                sentences: sentences,
                fullText: sentences.join('\n')
            };

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, copywriting }));

        } catch (error) {
            console.error('生成文案失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 从素材库获取素材
 */
async function handleGetMaterialsForProject(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { projectPath } = JSON.parse(body);

            console.log(`[素材库] 项目路径: ${projectPath}`);

            const materialsPath = path.join(projectPath, 'materials');
            console.log(`[素材库] 素材路径: ${materialsPath}`);

            const materials = [];

            if (fs.existsSync(materialsPath)) {
                console.log(`[素材库] 素材文件夹存在`);
                const files = fs.readdirSync(materialsPath);
                console.log(`[素材库] 找到 ${files.length} 个文件`);

                for (const file of files) {
                    const filePath = path.join(materialsPath, file);
                    const stat = fs.statSync(filePath);
                    if (stat.isFile() && /\.(mp4|mov|avi)$/i.test(file)) {
                        materials.push({
                            name: file,
                            path: filePath,
                            size: stat.size
                        });
                        console.log(`[素材库] ✓ 添加素材: ${file} (${stat.size} bytes)`);
                    } else {
                        console.log(`[素材库] ✗ 跳过文件: ${file} (不是视频文件或是文件夹)`);
                    }
                }
            } else {
                console.log(`[素材库] ✗ 素材文件夹不存在: ${materialsPath}`);
            }

            console.log(`[素材库] 最终找到 ${materials.length} 个视频素材`);

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, materials }));

        } catch (error) {
            console.error('[素材库] 获取素材失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 搜索并下载小红书素材
 */
async function handleXHSSearchAndDownload(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { keyword, limit = 10, downloadPath } = JSON.parse(body);

            console.log(`搜索小红书素材: ${keyword}, 限制: ${limit}`);

            // 确保下载目录存在
            if (!fs.existsSync(downloadPath)) {
                fs.mkdirSync(downloadPath, { recursive: true });
            }

            // 🔑 使用 GetCreator 的搜索功能（使用小红书主站cookies）
            const { XHSClient, XHSCreatorCollector } = await import('./GetCreator/RedBook/get_creator_id.js');

            // 创建 collector 实例
            const collector = new XHSCreatorCollector();
            await collector.launchBrowser();
            await collector.checkLogin();
            await collector.initClient();

            // 搜索笔记
            console.log(`使用 GetCreator 搜索笔记: ${keyword}`);
            const searchResult = await collector.searchNotes(keyword, 1);

            if (!searchResult || !searchResult.items || searchResult.items.length === 0) {
                await collector.close();
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, materials: [], message: '未找到相关素材' }));
                return;
            }

            console.log(`找到 ${searchResult.items.length} 个笔记`);

            // 下载视频素材
            const materials = [];
            const downloadLimit = Math.min(limit, searchResult.items.length);

            for (let i = 0; i < downloadLimit; i++) {
                const note = searchResult.items[i];
                const noteType = note.note_card?.type || 'unknown';
                const noteId = note.id || note.note_card?.note_id;

                console.log(`[笔记 ${i + 1}/${downloadLimit}] ID=${noteId}, type=${noteType}`);

                // 只处理视频笔记
                if (noteType === 'video') {
                    try {
                        // 🔧 关键修复：优先使用搜索结果中的视频信息
                        let videoUrl = note.note_card?.video?.media?.stream?.h264?.[0]?.master_url ||
                                      note.note_card?.video?.media?.stream?.h264?.[0]?.backup_urls?.[0] ||
                                      note.video?.media?.stream?.h264?.[0]?.master_url;

                        console.log(`   搜索结果中的视频URL: ${videoUrl ? '找到' : '未找到'}`);

                        // 如果搜索结果中没有视频URL，尝试获取笔记详情
                        if (!videoUrl) {
                            console.log(`   获取笔记详情以获取视频URL...`);

                            // 🔧 修复：添加错误处理和HTML fallback
                            let noteDetail = null;
                            try {
                                noteDetail = await collector.client.getNoteById(noteId, 'pc_search', '');
                            } catch (e) {
                                console.log(`   Feed API 调用失败 (${e.message})，尝试从HTML获取...`);
                            }

                            // 如果Feed API失败，尝试从HTML获取
                            if (!noteDetail) {
                                console.log(`   调用 getNoteByIdFromHtml 从页面获取完整笔记详情...`);
                                try {
                                    noteDetail = await collector.client.getNoteByIdFromHtml(noteId, 'pc_search', '', true);
                                } catch (htmlError) {
                                    console.log(`   HTML获取也失败: ${htmlError.message}`);
                                }
                            }

                            if (noteDetail) {
                                // 尝试多种可能的数据结构
                                videoUrl = noteDetail?.video?.media?.stream?.h264?.[0]?.master_url ||
                                          noteDetail?.video?.media?.stream?.h264?.[0]?.backup_urls?.[0] ||
                                          noteDetail?.data?.items?.[0]?.note_card?.video?.media?.stream?.h264?.[0]?.master_url;

                                console.log(`   从详情中提取视频URL: ${videoUrl ? '成功' : '失败'}`);
                            }
                        }

                        // 🔧 最后的fallback：如果还是没有URL，尝试使用collectPostDetailFromSearch
                        if (!videoUrl) {
                            console.log(`   尝试使用完整爬取流程...`);
                            try {
                                const postData = await collector.collectPostDetailFromSearch(note, note.note_card?.user?.user_id || '', 0);
                                if (postData) {
                                    console.log(`   ✅ 完整流程执行成功`);
                                    // 视频已经下载到 GetCreator/creator_resource/xhs/ 目录
                                    // 扫描该目录找到刚下载的视频
                                    const resourceDir = path.resolve(__dirname, 'GetCreator', 'creator_resource', 'xhs');
                                    if (fs.existsSync(resourceDir)) {
                                        const files = fs.readdirSync(resourceDir);
                                        // 查找包含noteId或标题的视频文件
                                        const videoFiles = files.filter(f =>
                                            f.endsWith('.mp4') &&
                                            (f.includes(noteId) || f.includes(postData.post_info?.title?.substring(0, 10)))
                                        );

                                        if (videoFiles.length > 0) {
                                            // 使用最新的文件（按修改时间排序）
                                            const latestVideo = videoFiles
                                                .map(f => ({
                                                    name: f,
                                                    path: path.join(resourceDir, f),
                                                    mtime: fs.statSync(path.join(resourceDir, f)).mtime
                                                }))
                                                .sort((a, b) => b.mtime - a.mtime)[0];

                                            console.log(`   ✅ 找到已下载的视频: ${latestVideo.name}`);

                                            // 🔧 关键修复：复制视频到目标下载目录
                                            const targetFileName = `${noteId}_${Date.now()}.mp4`;
                                            const targetPath = path.join(downloadPath, targetFileName);
                                            fs.copyFileSync(latestVideo.path, targetPath);
                                            console.log(`   ✅ 视频已复制到: ${targetPath}`);

                                            materials.push({
                                                noteId: noteId,
                                                title: postData.post_info?.title || note.note_card?.display_title || '',
                                                path: targetPath,  // 使用目标路径
                                                url: `https://www.xiaohongshu.com/explore/${noteId}`
                                            });
                                            console.log(`   ✅ 已添加到素材列表`);
                                            // 🔧 找到一个视频就够了，立即退出循环
                                            break;
                                        }
                                    }
                                }
                            } catch (collectError) {
                                console.log(`   完整流程失败: ${collectError.message}`);
                            }
                        }

                        if (!videoUrl) {
                            console.log(`   ⚠️ 笔记 ${noteId} 没有视频URL，跳过`);
                            continue;
                        }

                        const fileName = `${noteId}.mp4`;
                        const filePath = path.join(downloadPath, fileName);

                        // 🔧 使用 collector 的 downloadMedia 方法（自动携带 cookies 和 headers）
                        console.log(`   正在下载: ${fileName}`);
                        const success = await collector.downloadMedia(collector.client, videoUrl, filePath);

                        if (!success) {
                            console.log(`   ⚠️ 下载失败，跳过`);
                            continue;
                        }

                        materials.push({
                            noteId: noteId,
                            title: note.note_card?.display_title || '',
                            path: filePath,
                            url: `https://www.xiaohongshu.com/explore/${noteId}`
                        });

                        console.log(`   ✅ 下载成功: ${fileName}`);
                        // 🔧 找到一个视频就够了，立即退出循环
                        break;
                    } catch (error) {
                        console.error(`   下载失败 ${noteId}:`, error.message);
                    }
                }
            }

            await collector.close();

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, materials, total: materials.length }));

        } catch (error) {
            console.error('搜索小红书素材失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 下载文件辅助函数
 */
function downloadFile(url, filePath) {
    return new Promise((resolve, reject) => {
        const protocol = url.startsWith('https') ? https : http;
        const file = fs.createWriteStream(filePath);

        protocol.get(url, (response) => {
            if (response.statusCode !== 200) {
                reject(new Error(`下载失败: ${response.statusCode}`));
                return;
            }

            response.pipe(file);

            file.on('finish', () => {
                file.close();
                resolve();
            });

            file.on('error', (err) => {
                fs.unlink(filePath, () => {});
                reject(err);
            });
        }).on('error', (err) => {
            fs.unlink(filePath, () => {});
            reject(err);
        });
    });
}

/**
 * 生成混剪视频
 */
async function handleGenerateMixedVideo(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { projectPath, config } = JSON.parse(body);

            // 这里应该调用视频生成逻辑
            const videoPath = path.join(projectPath, 'output', 'final_video.mp4');

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, videoPath }));

        } catch (error) {
            console.error('生成视频失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 生成混剪视频（增强版 - 支持 PyCaps、转场、配音、BGM）
 */
async function handleGenerateMixedVideoEnhanced(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const config = JSON.parse(body);
            const { projectPath } = config;

            console.log('');
            console.log('========================================');
            console.log('🎬 一键自动生成并发布 - 增强版视频生成');
            console.log('========================================');
            console.log(`📁 项目路径: ${projectPath}`);
            console.log(`🎨 PyCaps 字幕: ${config.use_pycaps ? '✓' : '✗'}`);
            console.log(`🎞️ 转场效果: ${config.enable_transitions ? '✓' : '✗'}`);
            console.log(`🎤 AI 配音: ${config.add_voiceover ? '✓' : '✗'}`);
            console.log(`🎵 背景音乐: ${config.add_bgm ? '✓' : '✗'}`);
            console.log('');

            // 1. 获取素材列表
            console.log('步骤1: 获取素材列表...');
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
            console.log(`✓ 找到 ${materials.length} 个素材`);

            // 2. 选择素材
            console.log('\n步骤2: 选择素材...');
            const selectedMaterials = [];
            const priorityOrder = ['xhs_library', 'global_materials', 'project_xhs', 'project_materials'];

            for (const source of priorityOrder) {
                const sourceMaterials = materials.filter(m => m.source === source);
                selectedMaterials.push(...sourceMaterials);
                if (selectedMaterials.length >= 5) break;
            }

            const finalMaterials = selectedMaterials.slice(0, 5);
            console.log(`✓ 选择了 ${finalMaterials.length} 个素材用于混剪`);

            // 3. 准备视频片段数据
            const video_clips = finalMaterials.map((m, i) => ({
                path: m.path,
                duration: 0,  // 将由 FFmpeg 自动检测
                index: i
            }));

            // 4. 准备脚本数据（用于配音）
            const script_data = {
                full_text: config.script_text || '精彩内容分享',
                segments: []
            };

            // 5. 调用增强版合并函数
            console.log('\n步骤3: 调用增强版视频合并...');
            const mergeResult = await new Promise((resolve, reject) => {
                const mergeReq = {
                    on: (event, handler) => {
                        if (event === 'data') {
                            const mergeConfig = {
                                video_clips,
                                script_data,
                                bgm_name: config.bgm_name || '',
                                bgm_volume: config.bgm_volume || 0.25,
                                transition: config.transition || 'auto',
                                content_type: config.content_type || 'general',
                                add_subtitles: config.add_subtitles !== false,
                                subtitle_style: config.subtitle_style || 'xiaohongshu',
                                use_pycaps: config.use_pycaps !== false,
                                pycaps_style: config.pycaps_style || 'xiaohongshu',
                                pycaps_language: config.pycaps_language || 'zh-cn',
                                pycaps_ai_tagging: config.pycaps_ai_tagging !== false,
                                add_voiceover: config.add_voiceover || false,
                                tts_service: config.tts_service || 'paddle',
                                voice_name: config.voice_name || 'female'
                            };
                            handler(JSON.stringify(mergeConfig));
                        } else if (event === 'end') {
                            handler();
                        }
                    }
                };
                const mergeRes = {
                    writeHead: () => {},
                    end: (data) => {
                        try {
                            const result = JSON.parse(data);
                            if (result.success) {
                                // 🔧 FIX: 提取 data 对象中的字段
                                resolve(result.data || result);
                            } else {
                                reject(new Error(result.error || '视频合并失败'));
                            }
                        } catch (e) {
                            reject(e);
                        }
                    }
                };
                handleHotMixerMergeEnhanced(mergeReq, mergeRes);
            });

            console.log('✓ 视频生成成功');
            console.log(`📹 输出路径: ${mergeResult.output_path}`);
            console.log('');
            console.log('========================================');
            console.log('✅ 增强版视频生成完成！');
            console.log('========================================');

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                videoPath: mergeResult.output_path,
                materialsUsed: finalMaterials.length,
                duration: mergeResult.duration,
                features: {
                    pycaps: config.use_pycaps,
                    transitions: config.enable_transitions,
                    voiceover: config.add_voiceover,
                    bgm: config.add_bgm
                }
            }));

        } catch (error) {
            console.error('增强版视频生成失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// ==================== 小红书发布辅助函数 ====================

/**
 * 读取项目设置
 * @param {string} projectPath - 项目路径（相对或绝对）
 * @returns {Object|null} 项目设置对象，如果读取失败返回null
 */
function getProjectSettings(projectPath) {
    try {
        // 处理相对路径和绝对路径
        const absolutePath = path.isAbsolute(projectPath)
            ? projectPath
            : path.resolve(__dirname, projectPath);

        const projectJsonPath = path.join(absolutePath, 'project.json');

        if (!fs.existsSync(projectJsonPath)) {
            console.log(`⚠️ 项目配置文件不存在: ${projectJsonPath}`);
            return null;
        }

        const projectData = JSON.parse(fs.readFileSync(projectJsonPath, 'utf-8'));
        return projectData.settings || {};
    } catch (error) {
        console.error('读取项目设置失败:', error.message);
        return null;
    }
}

/**
 * 构建发布参数（合并用户参数、项目设置和默认值）
 * @param {Object} params - 用户传入的参数
 * @param {Object} projectSettings - 项目设置
 * @returns {Object} 完整的发布参数
 */
function buildPublishParams(params, projectSettings) {
    // 参数优先级：params > projectSettings > 默认值
    const topics = params.topics
        || projectSettings?.topics
        || projectSettings?.topic
        || '生活分享,好物推荐';

    const location = params.location
        || projectSettings?.location
        || '';

    // 将topics转换为hashtags并追加到content末尾（如果content中还没有）
    let finalContent = params.content || '';
    if (topics && !finalContent.includes('#')) {
        const hashtags = topics.split(',').map(t => `#${t.trim()}`).join(' ');
        finalContent = `${finalContent}\n\n${hashtags}`;
    }

    return {
        title: params.title,
        content: finalContent,
        videoPath: params.videoPath,
        topics: topics,
        location: location
    };
}

/**
 * 使用xhs_toolkit.py发布到小红书
 * @param {Object} params - 发布参数
 * @param {string} params.projectPath - 项目路径（可选，用于读取设置）
 * @param {string} params.title - 标题
 * @param {string} params.content - 内容
 * @param {string} params.videoPath - 视频路径
 * @param {string} params.topics - 话题（可选）
 * @param {string} params.location - 位置（可选）
 * @returns {Promise<Object>} 发布结果
 */
async function publishToXHSWithToolkit(params) {
    return new Promise(async (resolve, reject) => {
        try {
            // 1. 读取项目设置（如果提供了projectPath）
            let projectSettings = null;
            if (params.projectPath) {
                projectSettings = getProjectSettings(params.projectPath);
            }

            // 2. 构建完整参数
            const publishParams = buildPublishParams(params, projectSettings);

            // 3. 验证必需参数
            if (!publishParams.title || !publishParams.content || !publishParams.videoPath) {
                reject(new Error('缺少必需参数: title, content, videoPath'));
                return;
            }

            // 4. 验证视频文件存在
            const absoluteVideoPath = path.isAbsolute(publishParams.videoPath)
                ? publishParams.videoPath
                : path.resolve(__dirname, publishParams.videoPath);

            if (!fs.existsSync(absoluteVideoPath)) {
                reject(new Error(`视频文件不存在: ${absoluteVideoPath}`));
                return;
            }

            console.log('');
            console.log('========================================');
            console.log('🚀 使用xhs_toolkit.py发布到小红书');
            console.log('========================================');
            console.log(`📹 视频路径: ${absoluteVideoPath}`);
            console.log(`📝 标题: ${publishParams.title}`);
            console.log(`📄 内容: ${publishParams.content.substring(0, 100)}...`);
            console.log(`🏷️  话题: ${publishParams.topics}`);
            console.log(`📍 位置: ${publishParams.location || '(未设置)'}`);
            console.log('========================================');

            // 5. 执行Python命令
            const { spawn } = require('child_process');
            const toolkitPath = path.resolve(__dirname, 'xhs-toolkit-main');

            const args = [
                'xhs_toolkit.py',
                'publish',
                publishParams.title,
                publishParams.content,
                '--videos',
                absoluteVideoPath
            ];

            // 添加可选参数
            // 注意：不传递 --topics 参数，避免触发话题自动化
            // 话题已经作为hashtags包含在content中了
            if (publishParams.location) {
                args.push('--location', publishParams.location);
            }

            console.log(`执行命令: python ${args.join(' ')}`);

            // 设置PYTHONPATH以便Python能找到src模块
            const pythonEnv = { ...process.env };
            pythonEnv.PYTHONPATH = toolkitPath;

            // 使用portable的Python（如果存在）
            const portablePython = path.resolve(__dirname, 'portable', 'python', 'python.exe');
            const pythonCmd = fs.existsSync(portablePython) ? portablePython : 'python';

            const pythonProcess = spawn(pythonCmd, args, {
                cwd: toolkitPath,
                env: pythonEnv
            });

            let stdout = '';
            let stderr = '';

            pythonProcess.stdout.on('data', (data) => {
                const output = data.toString();
                stdout += output;
                console.log('[Python输出]', output);
            });

            pythonProcess.stderr.on('data', (data) => {
                const output = data.toString();
                stderr += output;
                console.error('[Python错误]', output);
            });

            pythonProcess.on('close', (code) => {
                console.log('');
                console.log('========================================');
                console.log(`Python进程退出，退出码: ${code}`);
                console.log('========================================');

                if (code === 0) {
                    console.log('✅ 发布成功！');
                    resolve({
                        success: true,
                        message: '发布成功',
                        title: publishParams.title,
                        content: publishParams.content,
                        videoPath: absoluteVideoPath,
                        topics: publishParams.topics,
                        location: publishParams.location,
                        stdout: stdout,
                        stderr: stderr
                    });
                } else {
                    console.error('❌ 发布失败，退出码:', code);
                    reject(new Error(`发布失败，退出码: ${code}\n${stderr}`));
                }
            });

            pythonProcess.on('error', (error) => {
                console.error('❌ Python进程启动失败:', error);
                reject(new Error(`Python进程启动失败: ${error.message}`));
            });

        } catch (error) {
            console.error('❌ 发布失败:', error);
            reject(error);
        }
    });
}

/**
 * 自动发布到小红书
 */
async function handleXHSAutoPublish(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { projectPath, title, content, videoPath } = JSON.parse(body);

            console.log('开始发布到小红书...');
            console.log('项目路径:', projectPath);
            console.log('视频路径:', videoPath);

            // ⚠️ 已弃用 - 以下AutoSubmit代码已被xhs_toolkit.py替代
            // 保留仅供参考和回退
            //
            // 旧的实现方式：
            // 1. 创建草稿目录 (AutoSubmit/drafts/draft_xxx)
            // 2. 复制视频到草稿目录
            // 3. 创建text.json文件
            // 4. 调用AutoSubmit/Auto_Submit.js的submitDraft()
            //
            // 新的实现方式：
            // 直接调用publishToXHSWithToolkit()，使用xhs_toolkit.py发布
            // 优势：更稳定、支持更多参数（topics、location）、无需Playwright
            //
            // 如需回退到AutoSubmit，取消注释以下代码：
            /*
            // 创建草稿目录
            const draftId = `draft_${Date.now()}`;
            const draftsDir = path.join(__dirname, 'AutoSubmit', 'drafts');
            const draftDir = path.join(draftsDir, draftId);

            if (!fs.existsSync(draftDir)) {
                fs.mkdirSync(draftDir, { recursive: true });
            }

            // 复制视频到草稿目录
            const videoFileName = path.basename(videoPath);
            const draftVideoPath = path.join(draftDir, videoFileName);
            fs.copyFileSync(videoPath, draftVideoPath);

            // 创建文本文件
            const textData = {
                title: title || '精彩视频分享',
                content: content || '快来看看这个精彩的视频！'
            };
            fs.writeFileSync(path.join(draftDir, 'text.json'), JSON.stringify(textData, null, 2), 'utf-8');

            console.log('草稿已创建:', draftId);

            // 调用AutoSubmit发布
            const { submitDraft } = await import('./AutoSubmit/Auto_Submit.js');
            const result = await submitDraft(draftId);

            if (result.success) {
                console.log('✅ 发布成功');
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, message: '发布成功', draftId }));
            } else {
                throw new Error(result.error || '发布失败');
            }
            */

            // 🔑 新实现：使用xhs_toolkit.py发布
            const result = await publishToXHSWithToolkit({
                projectPath,
                title,
                content,
                videoPath
            });

            console.log('✅ 发布成功');
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(result));

        } catch (error) {
            console.error('发布失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// ==================== 一键自动生成并发布 辅助函数 ====================

/**
 * 生成至少指定句数的文案
 */
async function generateContentWithMinSentences(title, keywords, minSentences = 5) {
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
    const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';

    if (!apiKey) {
        throw new Error('Gemini API Key 未配置');
    }

    const prompt = `请为小红书视频生成一段文案，要求：
1. 主题：${title}
2. 关键词：${keywords || title}
3. 必须包含至少${minSentences}句话，每句话独立成段
4. 适合配音朗读，语言口语化、生动有趣
5. 每句话长度适中（15-30字），方便配合视频素材
6. 第一句要吸引注意力，最后一句要有行动号召

请直接返回文案内容，每句话一行，不要添加序号或其他标记。`;

    try {
        let endpoint;
        let requestBody;

        if (baseUrl.includes('googleapis.com')) {
            // Google 官方 API
            endpoint = `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`;
            requestBody = {
                contents: [{
                    parts: [{ text: prompt }]
                }],
                generationConfig: {
                    temperature: 0.8,
                    maxOutputTokens: 500
                }
            };
        } else {
            // 第三方代理 (OpenAI 兼容格式)
            endpoint = `${baseUrl}/v1/chat/completions`;
            requestBody = {
                model: model,
                messages: [{ role: 'user', content: prompt }],
                temperature: 0.8,
                max_tokens: 500
            };
        }

        console.log(`调用 AI API: ${endpoint}`);

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 30000); // 30秒超时

        const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(baseUrl.includes('googleapis.com') ? {} : { 'Authorization': `Bearer ${apiKey}` })
            },
            body: JSON.stringify(requestBody),
            signal: controller.signal
        });

        clearTimeout(timeout);

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`API 调用失败: ${response.status} ${errorText}`);
        }

        const result = await response.json();
        let generatedText;

        if (baseUrl.includes('googleapis.com')) {
            generatedText = result.candidates?.[0]?.content?.parts?.[0]?.text;
        } else {
            generatedText = result.choices?.[0]?.message?.content;
        }

        if (!generatedText) {
            throw new Error('API 未返回有效内容');
        }

        // 分割文案为句子
        const sentences = generatedText
            .split('\n')
            .map(s => s.trim())
            .filter(s => s.length > 0 && !s.match(/^[\d.、]+$/));

        // 确保至少有指定句数
        while (sentences.length < minSentences) {
            sentences.push(`关于${title}的更多精彩内容，记得关注我哦！`);
        }

        return {
            title: sentences[0].substring(0, 20),
            sentences: sentences,
            fullText: sentences.join('\n')
        };

    } catch (error) {
        console.error('AI 文案生成失败，使用默认文案:', error.message);

        // 回退方案：使用默认文案
        const defaultSentences = [
            `今天给大家分享关于${title}的精彩内容`,
            `这个话题最近非常火爆，大家都在讨论`,
            `我整理了一些实用的技巧和经验`,
            `希望能够帮助到正在学习的你`,
            `记得点赞关注，我们下期再见`
        ];

        return {
            title: title.substring(0, 20),
            sentences: defaultSentences,
            fullText: defaultSentences.join('\n')
        };
    }
}

/**
 * 为句子智能匹配素材
 * 优先级：1. 项目segments文件夹 2. 项目小红书素材 3. 全局小红书素材库 4. 实时搜索小红书
 */
async function findMaterialForSentence(sentence, projectPath) {
    console.log(`  [素材匹配] 为句子匹配素材: ${sentence.substring(0, 30)}...`);

    // 提取关键词
    const extractKeywords = (text) => {
        return text.replace(/[，。！？、；：""''（）《》【】\s]/g, ' ')
            .split(/\s+/)
            .filter(w => w.length >= 2);
    };

    const keywords = extractKeywords(sentence);
    console.log(`  [关键词] ${keywords.slice(0, 5).join(', ')}`);

    // 智能打分函数
    const scoreMaterial = (material, keywords, sentence) => {
        let score = 0;
        const description = (material.description || '').toLowerCase();
        const label = (material.label || '').toLowerCase();
        const sourceVideo = (material.sourceVideo || '').toLowerCase();
        const sentenceLower = sentence.toLowerCase();

        // 完整句子匹配
        if (description.includes(sentenceLower)) score += 50;
        if (label.includes(sentenceLower)) score += 40;

        // 关键词匹配
        keywords.forEach(keyword => {
            const kw = keyword.toLowerCase();
            if (description.includes(kw)) score += 15;
            if (label.includes(kw)) score += 12;
            if (sourceVideo.includes(kw)) score += 8;
        });

        // 语义相关性
        const semanticMap = {
            '产品': ['展示', '介绍', '功能', '特点', '优势'],
            '使用': ['操作', '演示', '教程', '方法', '步骤'],
            '效果': ['对比', '前后', '改善', '提升', '变化'],
            '场景': ['环境', '地点', '背景', '氛围'],
            '人物': ['真人', '出镜', '用户', '体验']
        };

        Object.keys(semanticMap).forEach(key => {
            if (sentenceLower.includes(key)) {
                semanticMap[key].forEach(synonym => {
                    if (description.includes(synonym) || label.includes(synonym)) {
                        score += 5;
                    }
                });
            }
        });

        // 惩罚项
        if (label.includes('未分类') || label.includes('未命名')) score -= 10;
        if (!description || description.trim() === '') score -= 15;

        return Math.max(0, score);
    };

    // 收集所有本地素材并打分
    const allMaterials = [];

    // 1. 项目 segments 素材
    const segmentsIndexPath = path.join(projectPath, 'segments', '_index.json');
    if (fs.existsSync(segmentsIndexPath)) {
        try {
            const indexData = JSON.parse(fs.readFileSync(segmentsIndexPath, 'utf-8'));
            const materials = indexData.items || [];
            materials.forEach(m => {
                if (m.path && fs.existsSync(m.path)) {
                    allMaterials.push({
                        ...m,
                        source: 'project-segments',
                        score: scoreMaterial(m, keywords, sentence)
                    });
                }
            });
        } catch (e) {}
    }

    // 2. 全局素材库
    const globalIndexPath = path.join(__dirname, '..', 'materials', 'segments', '_index.json');
    if (fs.existsSync(globalIndexPath)) {
        try {
            const indexData = JSON.parse(fs.readFileSync(globalIndexPath, 'utf-8'));
            const materials = indexData.items || [];
            materials.forEach(m => {
                if (m.path && fs.existsSync(m.path)) {
                    allMaterials.push({
                        ...m,
                        source: 'global-segments',
                        score: scoreMaterial(m, keywords, sentence)
                    });
                }
            });
        } catch (e) {}
    }

    // 3. 项目小红书素材
    const xhsPath = path.join(projectPath, 'materials', 'xhs_auto_crawled');
    const xhsIndexPath = path.join(xhsPath, '_index.json');
    if (fs.existsSync(xhsIndexPath)) {
        try {
            const indexData = JSON.parse(fs.readFileSync(xhsIndexPath, 'utf-8'));
            const materials = indexData.items || [];
            materials.forEach(m => {
                if (m.path && fs.existsSync(m.path)) {
                    allMaterials.push({
                        ...m,
                        source: 'xhs-project',
                        score: scoreMaterial(m, keywords, sentence)
                    });
                }
            });
        } catch (e) {
            // 回退：直接读取文件夹
            if (fs.existsSync(xhsPath)) {
                const xhsFiles = fs.readdirSync(xhsPath);
                const xhsVideos = xhsFiles.filter(f => /\.(mp4|mov|avi|webm|mkv)$/i.test(f));
                xhsVideos.forEach(file => {
                    allMaterials.push({
                        path: path.join(xhsPath, file),
                        description: '小红书素材',
                        label: '小红书',
                        sourceVideo: file,
                        source: 'xhs-project',
                        score: scoreMaterial({ description: '小红书素材', label: '小红书', sourceVideo: file }, keywords, sentence)
                    });
                });
            }
        }
    }

    // 4. 全局小红书素材库
    const globalXhsIndexPath = path.join(__dirname, 'data', 'materials', 'xhs', 'library', 'index.json');
    if (fs.existsSync(globalXhsIndexPath)) {
        try {
            const indexData = JSON.parse(fs.readFileSync(globalXhsIndexPath, 'utf-8'));
            const materials = Array.isArray(indexData) ? indexData : [];
            materials.forEach(m => {
                if (m.file_path && fs.existsSync(m.file_path)) {
                    allMaterials.push({
                        path: m.file_path,
                        description: m.description || m.title || '小红书素材',
                        label: m.label || '小红书',
                        sourceVideo: path.basename(m.file_path),
                        source: 'xhs-global',
                        score: scoreMaterial({
                            description: m.description || m.title || '小红书素材',
                            label: m.label || '小红书',
                            sourceVideo: path.basename(m.file_path)
                        }, keywords, sentence)
                    });
                }
            });
        } catch (e) {
            // 回退：直接读取文件夹
            const globalXhsPath = path.join(__dirname, 'data', 'materials', 'xhs', 'library', 'videos');
            if (fs.existsSync(globalXhsPath)) {
                const files = fs.readdirSync(globalXhsPath);
                const videoFiles = files.filter(f => /\.(mp4|mov|avi|webm|mkv)$/i.test(f));
                videoFiles.forEach(file => {
                    allMaterials.push({
                        path: path.join(globalXhsPath, file),
                        description: '小红书素材',
                        label: '小红书',
                        sourceVideo: file,
                        source: 'xhs-global',
                        score: scoreMaterial({ description: '小红书素材', label: '小红书', sourceVideo: file }, keywords, sentence)
                    });
                });
            }
        }
    }

    console.log(`  [素材总数] ${allMaterials.length} 个可用素材`);

    // 按分数排序
    allMaterials.sort((a, b) => b.score - a.score);

    // 显示前3个素材的分数
    if (allMaterials.length > 0) {
        console.log(`  [匹配分数] 前3个素材:`);
        allMaterials.slice(0, 3).forEach((m, i) => {
            console.log(`    ${i + 1}. ${m.score.toFixed(1)}分 - ${m.label || '无标签'} - ${(m.description || '').substring(0, 20)}`);
        });
    }

    const bestScore = allMaterials.length > 0 ? allMaterials[0].score : 0;
    const hasEnoughMaterials = allMaterials.length >= 3;

    // 判断是否需要去小红书搜索
    if (bestScore < 30 && !hasEnoughMaterials) {
        console.log(`  ⚠️ 最高分 ${bestScore.toFixed(1)} < 30 且素材不足（${allMaterials.length}个），尝试小红书搜索`);
        // 继续执行小红书搜索逻辑（保持原有代码）
    } else if (allMaterials.length === 0) {
        console.log(`  ⚠️ 没有任何本地素材，尝试小红书搜索`);
        // 继续执行小红书搜索逻辑
    } else {
        // 有足够的本地素材，从高分中选择
        let selectionPool;
        if (bestScore >= 30) {
            const topCount = Math.max(1, Math.ceil(allMaterials.length * 0.3));
            selectionPool = allMaterials.slice(0, topCount);
            console.log(`  [选择策略] 最高分 ${bestScore.toFixed(1)} >= 30，从前${topCount}个中随机选择`);
        } else {
            const topCount = Math.max(1, Math.ceil(allMaterials.length * 0.5));
            selectionPool = allMaterials.slice(0, topCount);
            console.log(`  [选择策略] 最高分 ${bestScore.toFixed(1)} < 30但素材够用，从前${topCount}个中随机选择`);
        }

        const selected = selectionPool[Math.floor(Math.random() * selectionPool.length)];
        console.log(`  ✓ 选中: ${path.basename(selected.path)} (${selected.score.toFixed(1)}分)`);

        return {
            source: selected.source,
            path: selected.path,
            name: path.basename(selected.path)
        };
    }

    // 以下是原有的小红书搜索逻辑
    console.log(`  [小红书搜索] 开始搜索...`);
    try {
        // 尝试多个关键词策略
        const keywords = [
            sentence.substring(0, 10),  // 原始关键词
            sentence.substring(0, 5),   // 更短的关键词
            '生活',                      // 通用关键词1
            '日常'                       // 通用关键词2
        ];

        for (const keyword of keywords) {
            console.log(`  [小红书搜索] 尝试关键词: ${keyword}`);

            // 确保下载目录存在
            if (!fs.existsSync(xhsPath)) {
                fs.mkdirSync(xhsPath, { recursive: true });
            }

            // 使用 GetCreator 的搜索功能
            const { XHSCreatorCollector } = await import('./GetCreator/RedBook/get_creator_id.js');

            const collector = new XHSCreatorCollector();
            await collector.launchBrowser();
            await collector.checkLogin();
            await collector.initClient();

            // 搜索笔记
            console.log(`  [小红书搜索] 正在搜索笔记...`);
            const searchResult = await collector.searchNotes(keyword, 1);

            if (!searchResult || !searchResult.items || searchResult.items.length === 0) {
                await collector.close();
                console.log(`  [小红书搜索] 关键词 "${keyword}" 未找到相关笔记，尝试下一个...`);
                continue;
            }

            // 过滤出视频笔记
            const videoNotes = searchResult.items.filter(note => {
                const noteCard = note.note_card || note;
                return noteCard.type === 'video';
            });

            console.log(`  [小红书搜索] 关键词 "${keyword}" 找到 ${videoNotes.length} 个视频笔记`);

            if (videoNotes.length > 0) {
                // 获取第一个视频笔记的完整信息
                const note = videoNotes[0];
                const noteId = note.id;

                console.log(`  [小红书搜索] 从HTML获取笔记详情: ${noteId}`);

                // 🔧 使用 HTML 方式获取笔记详情（避免 406 错误）
                const noteDetail = await collector.client.getNoteByIdFromHtml(noteId, 'pc_search', '');

                if (!noteDetail || !noteDetail.video) {
                    console.log(`  [小红书搜索] 笔记详情中没有视频，尝试下一个...`);
                    await collector.close();
                    continue;
                }

                // 提取视频URL
                const h264Streams = noteDetail.video?.media?.stream?.h264;
                if (!h264Streams || h264Streams.length === 0) {
                    console.log(`  [小红书搜索] 没有可用的视频流，尝试下一个...`);
                    await collector.close();
                    continue;
                }

                const videoUrl = h264Streams[0].master_url || h264Streams[0].backup_url;
                if (!videoUrl) {
                    console.log(`  [小红书搜索] 视频URL为空，尝试下一个...`);
                    await collector.close();
                    continue;
                }

                const noteTitle = noteDetail.display_title || noteDetail.title || note.note_card?.display_title || `video_${Date.now()}`;

                // 清理文件名
                const safeTitle = noteTitle.replace(/[<>:"/\\|?*]/g, '').substring(0, 50);
                const videoFileName = `${safeTitle}_${Date.now()}.mp4`;
                const videoPath = path.join(xhsPath, videoFileName);

                console.log(`  [小红书下载] 下载: ${noteTitle}`);

                // 🔧 关键修复：使用 collector.downloadMedia() 方法（带 cookies 和正确的 headers）
                const downloadSuccess = await collector.downloadMedia(collector.client, videoUrl, videoPath);

                if (!downloadSuccess) {
                    throw new Error('视频下载失败');
                }

                const stat = fs.statSync(videoPath);
                console.log(`  ✓ 下载成功: ${(stat.size / 1024 / 1024).toFixed(2)} MB`);

                // 同时保存到全局小红书素材库
                const globalLibraryPath = path.join(__dirname, 'data', 'materials', 'xhs', 'library');
                if (!fs.existsSync(globalLibraryPath)) {
                    fs.mkdirSync(globalLibraryPath, { recursive: true });
                }

                const globalFilePath = path.join(globalLibraryPath, videoFileName);
                fs.copyFileSync(videoPath, globalFilePath);
                console.log(`  ✓ 已复制到全局素材库`);

                // 更新索引文件
                const indexPath = path.join(globalLibraryPath, 'index.json');
                let libraryIndex = [];
                if (fs.existsSync(indexPath)) {
                    try {
                        libraryIndex = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                        if (!Array.isArray(libraryIndex)) libraryIndex = [];
                    } catch (e) {
                        libraryIndex = [];
                    }
                }

                libraryIndex.push({
                    note_id: noteId,
                    title: noteTitle,
                    description: noteDetail.desc || noteTitle || '小红书视频素材', // 🔧 添加描述字段用于匹配
                    label: '小红书素材',
                    type: 'video',
                    file_path: globalFilePath,
                    url: videoUrl,
                    size: stat.size,
                    added_at: new Date().toISOString(),
                    keyword: keyword,
                    sentence: sentence,
                    metadata: {
                        source: 'auto_search',
                        download_path: xhsPath
                    }
                });

                fs.writeFileSync(indexPath, JSON.stringify(libraryIndex, null, 2), 'utf-8');

                await collector.close();

                return {
                    source: 'xhs-downloaded',
                    path: videoPath,
                    name: videoFileName
                };
            }

            await collector.close();
            console.log(`  [小红书搜索] 关键词 "${keyword}" 未找到视频，尝试下一个...`);
        }

        console.log(`  [小红书搜索] 所有关键词都未找到视频`);
    } catch (error) {
        console.error(`  [小红书搜索] 搜索下载失败: ${error.message}`);
    }

    // 所有方法都失败
    const errorMsg = `未找到可用的视频素材。已尝试：
1. 项目segments文件夹: ${segmentsPath}
2. 项目小红书素材: ${xhsPath}
3. 全局小红书素材库: ${globalXhsPath}
4. 实时搜索小红书（失败）

建议：确保项目的 segments 文件夹中有视频文件。`;

    throw new Error(errorMsg);
}
/**
 * 拼接视频（字幕+音频+转场）- 使用 PyCaps 动态字幕
 */
async function stitchVideoWithSubtitles(params) {
    const { projectPath, audioFiles, materials, sentences, title } = params;

    const outputDir = path.join(projectPath, 'output');
    if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
    }

    const timestamp = Date.now();
    const tempVideoPath = path.join(outputDir, `temp_no_subtitle_${timestamp}.mp4`);
    const outputPath = path.join(outputDir, `final_${timestamp}.mp4`);

    // 构建FFmpeg命令
    const ffmpegPath = path.join(__dirname, 'asr', 'ffmpeg.exe');

    // 创建临时文件列表
    const tempListPath = path.join(outputDir, `concat_${timestamp}.txt`);
    let concatContent = '';

    // 步骤1: 为每个片段创建视频+音频（不加字幕）
    const segmentPaths = [];
    let currentTime = 0;
    const subtitleData = [];

    for (let i = 0; i < audioFiles.length; i++) {
        const audio = audioFiles[i];
        const material = materials[i];
        const sentence = sentences[i];

        const segmentPath = path.join(outputDir, `segment_${timestamp}_${i}.mp4`);

        // 使用FFmpeg合并视频和音频（不加字幕）
        const ffmpegCmd = `"${ffmpegPath}" -i "${material.path}" -i "${audio.audioPath}" -c:v libx264 -c:a aac -shortest -y "${segmentPath}"`;

        console.log(`  生成片段 ${i + 1}/${audioFiles.length}...`);
        await execPromise(ffmpegCmd);

        segmentPaths.push(segmentPath);
        concatContent += `file '${path.basename(segmentPath)}'\n`;

        // 收集字幕数据（记录每句话的时间）
        const duration = audio.duration || 3.0;
        subtitleData.push({
            text: sentence,
            start: currentTime,
            end: currentTime + duration
        });
        currentTime += duration;
    }

    // 步骤2: 拼接所有片段（无字幕）
    console.log('  拼接所有片段（无字幕）...');
    fs.writeFileSync(tempListPath, concatContent, 'utf-8');
    const concatCmd = `"${ffmpegPath}" -f concat -safe 0 -i "${tempListPath}" -c copy -y "${tempVideoPath}"`;
    await execPromise(concatCmd);

    // 步骤3: 使用 PyCaps 添加动态字幕
    console.log('  使用 PyCaps 添加动态字幕...');
    console.log(`  字幕数据: ${subtitleData.length} 条`);

    try {
        const pycapsResult = await generatePyCapsSubtitles(
            tempVideoPath,
            outputPath,
            {
                style: 'douyin',
                language: 'zh-cn',
                aiTagging: true,
                subtitleData: subtitleData
            }
        );

        if (!pycapsResult.success) {
            throw new Error(`PyCaps 字幕生成失败: ${pycapsResult.error}`);
        }
        console.log('  ✅ PyCaps 字幕添加成功');
    } catch (error) {
        console.error('  ❌ PyCaps 字幕失败，回退到简单字幕:', error.message);

        // 回退方案：使用 FFmpeg drawtext
        console.log('  使用 FFmpeg 简单字幕作为回退...');
        const subtitleFilter = subtitleData.map((sub, idx) => {
            const escapedText = sub.text.replace(/'/g, "\\'").replace(/:/g, "\\:");
            return `drawtext=text='${escapedText}':fontfile='C\\:/Windows/Fonts/msyh.ttc':fontsize=32:fontcolor=white:x=(w-text_w)/2:y=h-100:borderw=2:bordercolor=black:enable='between(t,${sub.start},${sub.end})'`;
        }).join(',');

        const fallbackCmd = `"${ffmpegPath}" -i "${tempVideoPath}" -vf "${subtitleFilter}" -c:a copy -y "${outputPath}"`;
        await execPromise(fallbackCmd);
    }

    // 清理临时文件
    segmentPaths.forEach(p => {
        if (fs.existsSync(p)) fs.unlinkSync(p);
    });
    if (fs.existsSync(tempListPath)) fs.unlinkSync(tempListPath);
    if (fs.existsSync(tempVideoPath)) fs.unlinkSync(tempVideoPath);

    return outputPath;
}

/**
 * 一键自动生成并发布处理函数
 */
async function handleAutoGeneratePublish(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { projectPath, title, keywords } = JSON.parse(body);

            console.log('========================================');
            console.log('🚀 开始一键自动生成并发布流程');
            console.log('========================================');

            // 步骤1: 生成文案（确保至少5句话）
            console.log('\n📝 步骤1: 生成文案...');
            const content = await generateContentWithMinSentences(title, keywords, 5);
            console.log(`✅ 文案生成成功 (${content.sentences.length}句话)`);
            console.log('文案内容:', content.fullText);

            // 步骤2: 为每句话生成PaddleSpeech配音
            console.log('\n🎙️ 步骤2: 生成配音...');
            const audioFiles = [];
            for (let i = 0; i < content.sentences.length; i++) {
                const sentence = content.sentences[i];
                console.log(`  配音 ${i + 1}/${content.sentences.length}: ${sentence}`);

                const audioResult = await paddleSpeechTTS.synthesize(sentence, 'female', { speed: 1.0 });
                audioFiles.push({
                    index: i,
                    sentence: sentence,
                    audioPath: audioResult.audioPath,
                    duration: audioResult.duration || 3.0
                });
                console.log(`  ✓ 音频已生成: ${audioResult.audioPath}`);
            }
            console.log(`✅ 所有配音生成完成 (${audioFiles.length}个音频)`);

            // 步骤3: 为每句话智能匹配素材
            console.log('\n🎬 步骤3: 智能匹配素材...');
            const matchedMaterials = [];
            for (let i = 0; i < content.sentences.length; i++) {
                const sentence = content.sentences[i];
                console.log(`  匹配素材 ${i + 1}/${content.sentences.length}: ${sentence}`);

                // 尝试从素材库匹配
                const material = await findMaterialForSentence(sentence, projectPath);
                matchedMaterials.push(material);
                console.log(`  ✓ 素材: ${material.source} - ${material.path}`);
            }
            console.log(`✅ 素材匹配完成 (${matchedMaterials.length}个素材)`);

            // 步骤4: 拼接视频（字幕+音频+转场）
            console.log('\n🎞️ 步骤4: 拼接视频...');
            const outputVideoPath = await stitchVideoWithSubtitles({
                projectPath,
                audioFiles,
                materials: matchedMaterials,
                sentences: content.sentences,
                title
            });
            console.log(`✅ 视频生成成功: ${outputVideoPath}`);

            // 步骤5: 发布到小红书
            console.log('\n📤 步骤5: 发布到小红书...');
            const publishResult = await publishToXHS({
                projectPath,
                title,
                content: content.fullText,
                videoPath: outputVideoPath
            });
            console.log('✅ 发布成功!');

            console.log('\n========================================');
            console.log('🎉 一键自动生成并发布完成！');
            console.log('========================================');

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                message: '一键生成并发布成功',
                data: {
                    content: content.fullText,
                    sentences: content.sentences,
                    audioFiles: audioFiles.length,
                    videoPath: outputVideoPath,
                    publishResult
                }
            }));

        } catch (error) {
            console.error('❌ 一键生成发布失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: false,
                message: error.message,
                stack: error.stack
            }));
        }
    });
}

// ==================== 服务器启动 ====================

server.listen(PORT, () => {
    console.log('========================================');
    console.log('🎬 视频生成工作站服务器已启动！');
    console.log(`📡 服务运行在: http://localhost:${PORT}`);
    console.log('========================================');
    console.log('\n按 Ctrl+C 停止服务器\n');
});

// 优雅关闭
process.on('SIGINT', () => {
    console.log('\n\n👋 服务器正在关闭...');
    server.close(() => {
        console.log('✅ 服务器已关闭');
        process.exit(0);
    });
});


// ========== B站字幕获取功能 ==========

// HTTP/HTTPS 请求封装
function httpRequest(url, options = {}) {
    return new Promise((resolve, reject) => {
        const urlObj = new URL(url);
        const protocol = urlObj.protocol === 'https:' ? https : http;
        
        const reqOptions = {
            hostname: urlObj.hostname,
            port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
            path: urlObj.pathname + urlObj.search,
            method: options.method || 'GET',
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Referer': 'https://www.bilibili.com',
                ...options.headers
            }
        };
        
        const req = protocol.request(reqOptions, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                try {
                    resolve({ status: res.statusCode, data: JSON.parse(data) });
                } catch (e) {
                    resolve({ status: res.statusCode, data: data });
                }
            });
        });
        
        req.on('error', reject);
        
        if (options.body) {
            req.write(options.body);
        }
        
        req.end();
    });
}

// 从B站链接提取 BV 号或 AV 号
function extractBilibiliId(url) {
    // BV号
    const bvMatch = url.match(/BV[a-zA-Z0-9]+/i);
    if (bvMatch) {
        return { type: 'bv', id: bvMatch[0] };
    }
    
    // AV号
    const avMatch = url.match(/av(\d+)/i);
    if (avMatch) {
        return { type: 'av', id: avMatch[1] };
    }
    
    return null;
}

// 获取B站视频信息
async function getBilibiliVideoInfo(videoId) {
    let apiUrl;
    if (videoId.type === 'bv') {
        apiUrl = `https://api.bilibili.com/x/web-interface/view?bvid=${videoId.id}`;
    } else {
        apiUrl = `https://api.bilibili.com/x/web-interface/view?aid=${videoId.id}`;
    }
    
    const response = await httpRequest(apiUrl);
    
    if (response.data.code !== 0) {
        throw new Error('获取视频信息失败: ' + (response.data.message || '未知错误'));
    }
    
    return response.data.data;
}

// 获取B站字幕
async function getBilibiliSubtitle(url) {
    try {
        // 1. 提取视频ID
        const videoId = extractBilibiliId(url);
        if (!videoId) {
            return { success: false, message: '无法识别B站视频链接' };
        }
        
        // 2. 获取视频信息
        const videoInfo = await getBilibiliVideoInfo(videoId);
        const cid = videoInfo.cid;
        const aid = videoInfo.aid;
        const title = videoInfo.title;
        
        // 3. 获取字幕列表
        const playerUrl = `https://api.bilibili.com/x/player/v2?aid=${aid}&cid=${cid}`;
        const playerResponse = await httpRequest(playerUrl);
        
        if (playerResponse.data.code !== 0) {
            return { success: false, message: '获取播放器信息失败' };
        }
        
        const subtitleInfo = playerResponse.data.data.subtitle;
        
        if (!subtitleInfo || !subtitleInfo.subtitles || subtitleInfo.subtitles.length === 0) {
            // 没有CC字幕，尝试使用AI字幕
            return await getBilibiliAISubtitle(aid, cid, title);
        }
        
        // 4. 下载字幕内容
        const subtitleItems = [];
        
        for (const sub of subtitleInfo.subtitles) {
            let subtitleUrl = sub.subtitle_url;
            if (subtitleUrl.startsWith('//')) {
                subtitleUrl = 'https:' + subtitleUrl;
            }
            
            const subtitleResponse = await httpRequest(subtitleUrl);
            const subtitleData = subtitleResponse.data;
            
            if (subtitleData && subtitleData.body) {
                const texts = subtitleData.body.map(item => ({
                    text: item.content,
                    withTimestamp: `[${formatTime(item.from)}] ${item.content}`,
                    from: item.from,
                    to: item.to
                }));
                
                subtitleItems.push({
                    language: sub.lan_doc || sub.lan,
                    texts: texts
                });
            }
        }
        
        if (subtitleItems.length === 0) {
            return { success: false, message: '未找到字幕内容' };
        }
        
        // 返回第一个语言的字幕
        const primarySubtitle = subtitleItems[0];
        
        return {
            success: true,
            data: {
                status: '成功',
                title: title,
                vid: videoId.id,
                subtitleItemVoList: primarySubtitle.texts.map((t, i) => ({
                    index: i,
                    text: t.text,
                    withTimestamp: t.withTimestamp,
                    language: primarySubtitle.language
                }))
            }
        };
        
    } catch (error) {
        console.error('获取B站字幕错误:', error);
        return { success: false, message: error.message };
    }
}

// 获取B站AI生成字幕
async function getBilibiliAISubtitle(aid, cid, title) {
    try {
        // 尝试获取AI字幕
        const aiSubUrl = `https://aisubtitle.hdslb.com/bfs/ai_subtitle/prod/${aid}${cid}zh-Hans.json`;
        const response = await httpRequest(aiSubUrl);
        
        if (response.status === 200 && response.data && response.data.body) {
            const texts = response.data.body.map(item => ({
                text: item.content,
                withTimestamp: `[${formatTime(item.from)}] ${item.content}`,
                from: item.from,
                to: item.to
            }));
            
            return {
                success: true,
                data: {
                    status: '成功',
                    title: title,
                    vid: aid,
                    subtitleItemVoList: texts.map((t, i) => ({
                        index: i,
                        text: t.text,
                        withTimestamp: t.withTimestamp,
                        language: 'AI字幕'
                    }))
                }
            };
        }
        
        return { success: false, message: '该视频没有字幕' };
        
    } catch (error) {
        return { success: false, message: '该视频没有字幕' };
    }
}

// 格式化时间
function formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

// ========== Gemini 文案生成功能 ==========

async function generateCopywritingWithGemini(subtitleText, videoTitle) {
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
    const model = config['Gemini-MODEL'] || 'gemini-pro';
    
    if (!apiKey) {
        throw new Error('未配置 Gemini API Key，请在 env.yaml 中设置 Gemini-API-KEY');
    }
    
    const prompt = `你是一个专业的短视频文案创作者。请根据以下视频字幕内容，生成适合短视频的文案。

视频标题：${videoTitle}

字幕内容：
${subtitleText}

请按以下格式输出：

## TTS文案
（将字幕内容改写成适合语音播报的文案，分成多个段落，每段不超过100字，语言流畅自然）

## 图像提示词
（为每个TTS段落生成对应的图像描述提示词，用于AI绘图，使用英文）

请确保：
1. TTS文案要口语化，适合朗读
2. 图像提示词要具体、有画面感
3. 保持原视频的核心信息和风格`;

    // 构建请求
    let endpoint;
    if (baseUrl.includes('googleapis.com')) {
        endpoint = `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`;
    } else {
        // 第三方代理
        endpoint = `${baseUrl}/v1/chat/completions`;
    }
    
    const requestBody = baseUrl.includes('googleapis.com') 
        ? {
            contents: [{
                parts: [{ text: prompt }]
            }]
        }
        : {
            model: model,
            messages: [{ role: 'user', content: prompt }]
        };
    
    return new Promise((resolve, reject) => {
        const urlObj = new URL(endpoint);
        const protocol = urlObj.protocol === 'https:' ? https : http;
        
        const reqOptions = {
            hostname: urlObj.hostname,
            port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
            path: urlObj.pathname + urlObj.search,
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(baseUrl.includes('googleapis.com') ? {} : { 'Authorization': `Bearer ${apiKey}` })
            }
        };
        
        const req = protocol.request(reqOptions, (res) => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                try {
                    const result = JSON.parse(data);
                    
                    let content;
                    if (baseUrl.includes('googleapis.com')) {
                        // Google API 格式
                        content = result.candidates?.[0]?.content?.parts?.[0]?.text;
                    } else {
                        // OpenAI 兼容格式
                        content = result.choices?.[0]?.message?.content;
                    }
                    
                    if (!content) {
                        reject(new Error('AI 返回内容为空'));
                        return;
                    }
                    
                    // 解析文案
                    const parsed = parseCopywriting(content);
                    resolve(parsed);
                    
                } catch (e) {
                    reject(new Error('解析AI响应失败: ' + e.message));
                }
            });
        });
        
        req.on('error', reject);
        req.write(JSON.stringify(requestBody));
        req.end();
    });
}

// 解析文案内容
function parseCopywriting(content) {
    const ttsMatch = content.match(/## TTS文案\s*([\s\S]*?)(?=## 图像提示词|$)/i);
    const imageMatch = content.match(/## 图像提示词\s*([\s\S]*?)$/i);
    
    const ttsContent = ttsMatch ? ttsMatch[1].trim() : content;
    const imageContent = imageMatch ? imageMatch[1].trim() : '';
    
    // 分割TTS文案为段落
    const ttsParagraphs = ttsContent
        .split(/\n\n+/)
        .map(p => p.trim())
        .filter(p => p && !p.startsWith('#'));
    
    // 分割图像提示词
    const imagePrompts = imageContent
        .split(/\n\n+|\d+\.\s*/)
        .map(p => p.trim())
        .filter(p => p && !p.startsWith('#'));
    
    return {
        tts: ttsParagraphs.map((text, index) => ({
            index: index + 1,
            text: text,
            imagePrompt: imagePrompts[index] || ''
        })),
        raw: content
    };
}

// ========== AI视频模仿辅助函数 ==========

// 解析 multipart/form-data
function parseMultipart(buffer, boundary) {
    const parts = [];
    const boundaryBuffer = Buffer.from('--' + boundary);
    const endBoundary = Buffer.from('--' + boundary + '--');
    
    let start = buffer.indexOf(boundaryBuffer) + boundaryBuffer.length + 2;
    
    while (start < buffer.length) {
        const end = buffer.indexOf(boundaryBuffer, start);
        if (end === -1) break;
        
        const part = buffer.slice(start, end - 2);
        const headerEnd = part.indexOf('\r\n\r\n');
        
        if (headerEnd !== -1) {
            const headers = part.slice(0, headerEnd).toString();
            const data = part.slice(headerEnd + 4);
            
            const nameMatch = headers.match(/name="([^"]+)"/);
            const filenameMatch = headers.match(/filename="([^"]+)"/);
            
            // 🔧 改进: 处理data为空或"undefined"的情况
            let parsedData = data;
            const dataStr = data.toString().trim();
            
            // 如果data是字符串"undefined",转换为空字符串
            if (dataStr === 'undefined') {
                parsedData = Buffer.from('');
                console.log(`⚠️ 字段 ${nameMatch?.[1]} 的值是字符串"undefined",已转换为空`);
            }
            
            parts.push({
                name: nameMatch ? nameMatch[1] : '',
                filename: filenameMatch ? filenameMatch[1] : null,
                data: parsedData
            });
        }
        
        start = end + boundaryBuffer.length + 2;
    }
    
    return parts;
}

// 获取视频元数据
async function getVideoMetadata(videoPath) {
    return new Promise((resolve, reject) => {
        const ffprobePath = path.join(__dirname, '..', 'ffmpeg-binary', 'bin', 'ffprobe.exe');
        const ffprobeCmd = fs.existsSync(ffprobePath) ? ffprobePath : 'ffprobe';
        
        const args = [
            '-v', 'quiet',
            '-print_format', 'json',
            '-show_format',
            '-show_streams',
            videoPath
        ];
        
        exec(`"${ffprobeCmd}" ${args.join(' ')}`, (error, stdout, stderr) => {
            if (error) {
                console.error('ffprobe error:', error);
                resolve({ duration: 0, width: 0, height: 0, format: 'unknown' });
                return;
            }
            
            try {
                const info = JSON.parse(stdout);
                const videoStream = info.streams?.find(s => s.codec_type === 'video');
                
                resolve({
                    duration: parseFloat(info.format?.duration || 0),
                    width: videoStream?.width || 0,
                    height: videoStream?.height || 0,
                    format: info.format?.format_name || 'unknown'
                });
            } catch (e) {
                resolve({ duration: 0, width: 0, height: 0, format: 'unknown' });
            }
        });
    });
}

// 直接分析视频（小于20MB）
async function analyzeVideoDirectly(videoPath, projectPath) {
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'];
    const model = config['Gemini-MODEL'] || 'gemini-2.0-flash-exp';
    
    // 读取视频并转为 base64
    const videoBuffer = fs.readFileSync(videoPath);
    const base64Video = videoBuffer.toString('base64');
    const mimeType = 'video/mp4';
    
    const prompt = `请分析这个视频，并提供以下信息：

1. 视频摘要：简要描述视频的主要内容（100字以内）
2. 场景分解：列出视频中的主要场景，每个场景包含时间戳和描述
3. 视频风格：描述视频的整体风格（如：专业、幽默、情感等）
4. 情感基调：描述视频传达的情感基调

请以JSON格式返回：
{
  "summary": "视频摘要",
  "scenes": [{"timestamp": "0:00-0:10", "description": "场景描述"}],
  "style": "视频风格",
  "tone": "情感基调"
}`;

    const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`;
    
    const requestBody = {
        contents: [{
            parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: base64Video } }
            ]
        }]
    };
    
    return new Promise((resolve, reject) => {
        const urlObj = new URL(endpoint);
        const protocol = urlObj.protocol === 'https:' ? https : http;
        
        const req = protocol.request({
            hostname: urlObj.hostname,
            port: urlObj.port || 443,
            path: urlObj.pathname + urlObj.search,
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            timeout: 120000
        }, (res) => {
            const chunks = [];
            res.on('data', chunk => { chunks.push(chunk); });
            res.on('end', () => {
                try {
                    const data = Buffer.concat(chunks).toString('utf8');
                    const result = JSON.parse(data);
                    const content = result.candidates?.[0]?.content?.parts?.[0]?.text;
                    
                    if (!content) {
                        reject(new Error('AI返回内容为空'));
                        return;
                    }
                    
                    // 尝试解析JSON
                    const jsonMatch = content.match(/\{[\s\S]*\}/);
                    if (jsonMatch) {
                        const jsonStr = fixJsonString(jsonMatch[0]);
                        resolve(JSON.parse(jsonStr));
                    } else {
                        resolve({ summary: content, scenes: [], style: '未识别', tone: '未识别' });
                    }
                } catch (e) {
                    reject(new Error('解析响应失败: ' + e.message));
                }
            });
        });
        
        req.on('error', reject);
        req.on('timeout', () => reject(new Error('请求超时')));
        req.write(JSON.stringify(requestBody));
        req.end();
    });
}

// 通过关键帧分析视频（大于20MB）
async function analyzeVideoByFrames(videoPath, projectPath) {
    const framesDir = path.join(projectPath, 'analysis', 'frames');
    if (!fs.existsSync(framesDir)) {
        fs.mkdirSync(framesDir, { recursive: true });
    }
    
    // 使用 FFmpeg 提取关键帧
    const ffmpegPath = path.join(__dirname, '..', 'ffmpeg-binary', 'bin', 'ffmpeg.exe');
    const ffmpegCmd = fs.existsSync(ffmpegPath) ? ffmpegPath : 'ffmpeg';
    
    await new Promise((resolve, reject) => {
        exec(`"${ffmpegCmd}" -i "${videoPath}" -vf "fps=1/5" -frames:v 10 "${framesDir}/frame_%03d.jpg"`, 
            (error) => error ? reject(error) : resolve());
    });
    
    // 读取提取的帧
    const frames = fs.readdirSync(framesDir)
        .filter(f => f.endsWith('.jpg'))
        .slice(0, 5)
        .map(f => {
            const framePath = path.join(framesDir, f);
            const buffer = fs.readFileSync(framePath);
            return { mime_type: 'image/jpeg', data: buffer.toString('base64') };
        });
    
    if (frames.length === 0) {
        throw new Error('无法提取视频帧');
    }
    
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'];
    const model = config['Gemini-MODEL'] || 'gemini-2.0-flash-exp';
    
    const prompt = `这些是一个视频的关键帧截图。请分析这些帧，推断视频内容：

1. 视频摘要：根据这些帧推断视频的主要内容
2. 场景分解：根据帧的变化识别不同场景
3. 视频风格：描述视频的整体风格
4. 情感基调：描述视频传达的情感

请以JSON格式返回：
{
  "summary": "视频摘要",
  "scenes": [{"timestamp": "场景1", "description": "场景描述"}],
  "style": "视频风格",
  "tone": "情感基调"
}`;

    const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`;
    
    const parts = [{ text: prompt }];
    frames.forEach(frame => {
        parts.push({ inline_data: frame });
    });
    
    const requestBody = { contents: [{ parts }] };
    
    return new Promise((resolve, reject) => {
        const urlObj = new URL(endpoint);
        const protocol = urlObj.protocol === 'https:' ? https : http;
        
        const req = protocol.request({
            hostname: urlObj.hostname,
            port: urlObj.port || 443,
            path: urlObj.pathname + urlObj.search,
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
            timeout: 120000
        }, (res) => {
            const chunks = [];
            res.on('data', chunk => { chunks.push(chunk); });
            res.on('end', () => {
                try {
                    const data = Buffer.concat(chunks).toString('utf8');
                    const result = JSON.parse(data);
                    const content = result.candidates?.[0]?.content?.parts?.[0]?.text;
                    const jsonMatch = content?.match(/\{[\s\S]*\}/);
                    if (jsonMatch) {
                        const jsonStr = fixJsonString(jsonMatch[0]);
                        resolve(JSON.parse(jsonStr));
                    } else {
                        resolve({ summary: content || '', scenes: [], style: '', tone: '' });
                    }
                } catch (e) {
                    reject(new Error('解析响应失败'));
                }
            });
        });
        
        req.on('error', reject);
        req.write(JSON.stringify(requestBody));
        req.end();
    });
}

// 生成视频脚本
async function generateVideoScript(videoAnalysis, userRequirements, style) {
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'];
    const model = config['Gemini-MODEL'] || 'gemini-2.0-flash-exp';
    
    const styleMap = {
        professional: '专业正式，语言严谨',
        humorous: '幽默轻松，语言活泼',
        emotional: '情感共鸣，语言感性',
        educational: '科普教育，语言通俗易懂'
    };
    
    const prompt = `基于以下视频分析结果，生成一个新的视频脚本：

视频分析：
${JSON.stringify(videoAnalysis, null, 2)}

用户需求：${userRequirements || '无特殊需求'}

风格要求：${styleMap[style] || '专业正式'}

请生成一个包含多个场景的脚本，每个场景包含：
1. 旁白文本（适合TTS朗读）
2. 预计时长（秒）
3. 角色描述（用于生成角色图片的提示词）
4. 背景描述（用于生成背景图片的提示词）

请以JSON格式返回：
{
  "scenes": [
    {
      "id": 1,
      "text": "旁白文本",
      "duration": 5,
      "character": "角色描述提示词",
      "background": "背景描述提示词"
    }
  ],
  "totalDuration": 30
}`;

    const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`;
    
    return new Promise((resolve, reject) => {
        const urlObj = new URL(endpoint);
        const protocol = urlObj.protocol === 'https:' ? https : http;
        
        const req = protocol.request({
            hostname: urlObj.hostname,
            port: urlObj.port || 443,
            path: urlObj.pathname + urlObj.search,
            method: 'POST',
            headers: { 'Content-Type': 'application/json; charset=utf-8' }
        }, (res) => {
            const chunks = [];
            res.on('data', chunk => { chunks.push(chunk); });
            res.on('end', () => {
                try {
                    const data = Buffer.concat(chunks).toString('utf8');
                    const result = JSON.parse(data);
                    const content = result.candidates?.[0]?.content?.parts?.[0]?.text;
                    const jsonMatch = content?.match(/\{[\s\S]*\}/);
                    
                    if (jsonMatch) {
                        const jsonStr = fixJsonString(jsonMatch[0]);
                        const script = JSON.parse(jsonStr);
                        script.generatedAt = new Date().toISOString();
                        resolve(script);
                    } else {
                        reject(new Error('无法解析脚本'));
                    }
                } catch (e) {
                    reject(new Error('生成脚本失败: ' + e.message));
                }
            });
        });
        
        req.on('error', reject);
        req.write(JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }));
        req.end();
    });
}

// 生成词级字幕
async function generateWordLevelSubtitle(audioPath, projectPath, sceneId, language) {
    const subtitlesDir = path.join(projectPath, 'subtitles');
    if (!fs.existsSync(subtitlesDir)) {
        fs.mkdirSync(subtitlesDir, { recursive: true });
    }
    
    const srtPath = path.join(subtitlesDir, `${sceneId}.srt`);
    const assPath = path.join(subtitlesDir, `${sceneId}.ass`);
    
    // 尝试使用 Faster-Whisper
    const whisperModelPath = path.join(__dirname, '..', 'no-code-architects-toolkit', 'models', 'models--Systran--faster-whisper-small');
    
    if (fs.existsSync(whisperModelPath)) {
        // 使用本地 Whisper 模型
        try {
            const pythonScript = `
import sys
sys.path.insert(0, '${path.join(__dirname, '..', 'no-code-architects-toolkit').replace(/\\/g, '/')}')
from faster_whisper import WhisperModel
import json

model = WhisperModel("${whisperModelPath.replace(/\\/g, '/')}", device="cpu")
segments, info = model.transcribe("${audioPath.replace(/\\/g, '/')}", word_timestamps=True, language="${language || 'zh'}")

words = []
for segment in segments:
    for word in segment.words:
        words.append({"word": word.word, "start": word.start, "end": word.end})

print(json.dumps(words))
`;
            
            const result = await new Promise((resolve, reject) => {
                exec(`python -c "${pythonScript.replace(/"/g, '\\"')}"`, (error, stdout, stderr) => {
                    if (error) reject(error);
                    else resolve(JSON.parse(stdout));
                });
            });
            
            // 生成 ASS 字幕
            const assContent = generateASSContent(result);
            fs.writeFileSync(assPath, assContent);
            
            return { srtPath, assPath, words: result };
        } catch (e) {
            console.error('Whisper处理失败，使用简单字幕:', e);
        }
    }
    
    // 回退：生成简单字幕
    const simpleAss = generateSimpleASS(audioPath, sceneId);
    fs.writeFileSync(assPath, simpleAss);
    
    return { srtPath: null, assPath, words: [] };
}

// 生成 ASS 字幕内容
function generateASSContent(words) {
    let ass = `[Script Info]
Title: Generated Subtitle
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,48,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,10,10,50,1
Style: Highlight,Arial,48,&H0000FFFF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,2,1,2,10,10,50,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

    words.forEach((word, index) => {
        const start = formatASSTime(word.start);
        const end = formatASSTime(word.end);
        ass += `Dialogue: 0,${start},${end},Highlight,,0,0,0,,${word.word}\n`;
    });
    
    return ass;
}

// 格式化 ASS 时间
function formatASSTime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const cs = Math.floor((seconds % 1) * 100);
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${cs.toString().padStart(2, '0')}`;
}

// 生成简单 ASS 字幕
function generateSimpleASS(audioPath, sceneId) {
    return `[Script Info]
Title: Scene ${sceneId}
ScriptType: v4.00+

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,48,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,10,10,50,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
}

// 合成视频
async function composeVideo(projectPath, scenes, output) {
    const outputDir = path.join(projectPath, 'output');
    if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
    }
    
    const ffmpegPath = path.join(__dirname, '..', 'ffmpeg-binary', 'bin', 'ffmpeg.exe');
    const ffmpegCmd = fs.existsSync(ffmpegPath) ? `"${ffmpegPath}"` : 'ffmpeg';
    
    const [width, height] = output.resolution.split('x').map(Number);
    const fps = output.fps || 30;
    
    const sceneVideos = [];
    
    // 为每个场景生成视频
    for (const scene of scenes) {
        const sceneOutput = path.join(outputDir, `scene_${scene.id}.mp4`);
        
        // 构建 FFmpeg 命令
        let cmd = ffmpegCmd;
        
        // 输入背景图片
        if (scene.background && fs.existsSync(scene.background)) {
            cmd += ` -loop 1 -i "${scene.background}"`;
        } else {
            // 使用黑色背景
            cmd += ` -f lavfi -i color=c=black:s=${width}x${height}:d=10`;
        }
        
        // 输入音频
        if (scene.audio && fs.existsSync(scene.audio)) {
            cmd += ` -i "${scene.audio}"`;
        }
        
        // 输出设置
        cmd += ` -c:v libx264 -c:a aac -shortest`;
        cmd += ` -vf "scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2"`;
        
        // 添加字幕
        if (scene.subtitle && fs.existsSync(scene.subtitle)) {
            cmd += ` -vf "ass=${scene.subtitle.replace(/\\/g, '/')}"`;
        }
        
        cmd += ` -r ${fps} -y "${sceneOutput}"`;
        
        await new Promise((resolve, reject) => {
            exec(cmd, (error, stdout, stderr) => {
                if (error) {
                    console.error('场景合成错误:', stderr);
                    reject(error);
                } else {
                    sceneVideos.push(sceneOutput);
                    resolve();
                }
            });
        });
    }
    
    // 合并所有场景
    const finalOutput = path.join(outputDir, 'final_video.mp4');
    
    if (sceneVideos.length > 1) {
        // 创建合并列表
        const listFile = path.join(outputDir, 'concat_list.txt');
        const listContent = sceneVideos.map(v => `file '${v.replace(/\\/g, '/')}'`).join('\n');
        fs.writeFileSync(listFile, listContent);
        
        await new Promise((resolve, reject) => {
            exec(`${ffmpegCmd} -f concat -safe 0 -i "${listFile}" -c copy -y "${finalOutput}"`, 
                (error) => error ? reject(error) : resolve());
        });
    } else if (sceneVideos.length === 1) {
        fs.copyFileSync(sceneVideos[0], finalOutput);
    }
    
    return {
        videoPath: finalOutput,
        duration: 0 // TODO: 计算实际时长
    };
}


// ==================== 智能混剪 API 处理函数 ====================

// 智能混剪状态存储
const remixState = {
    currentVideo: null,
    segments: [],
    projectPath: null
};

// 处理视频上传
function handleRemixUploadVideo(req, res) {
    const chunks = [];
    let totalSize = 0;
    const maxSize = 500 * 1024 * 1024; // 500MB
    
    req.on('data', chunk => {
        totalSize += chunk.length;
        if (totalSize > maxSize) {
            res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: '文件大小超过 500MB 限制' }));
            req.destroy();
            return;
        }
        chunks.push(chunk);
    });
    
    req.on('end', async () => {
        try {
            const buffer = Buffer.concat(chunks);
            
            // 解析 multipart/form-data
            const contentType = req.headers['content-type'];
            if (!contentType || !contentType.includes('multipart/form-data')) {
                throw new Error('请使用 multipart/form-data 格式上传');
            }
            
            const boundary = contentType.split('boundary=')[1];
            const parts = parseMultipart(buffer, boundary);
            
            const videoFile = parts.find(p => p.name === 'video');
            const projectPath = parts.find(p => p.name === 'projectPath')?.value || '';
            
            if (!videoFile || !videoFile.data) {
                throw new Error('未找到视频文件');
            }
            
            if (!projectPath) {
                throw new Error('未指定项目路径');
            }
            
            // 验证文件类型
            const allowedTypes = ['.mp4', '.mov', '.avi', '.mkv'];
            const ext = path.extname(videoFile.filename || '').toLowerCase();
            if (!allowedTypes.includes(ext)) {
                throw new Error('不支持的视频格式，请上传 MP4, MOV, AVI 或 MKV 文件');
            }
            
            // 创建上传目录
            const uploadsDir = path.join(projectPath, 'uploads');
            if (!fs.existsSync(uploadsDir)) {
                fs.mkdirSync(uploadsDir, { recursive: true });
            }
            
            // 保存视频文件
            const filename = `source_video${ext}`;
            const videoPath = path.join(uploadsDir, filename);
            fs.writeFileSync(videoPath, videoFile.data);
            
            console.log(`✅ 视频上传成功: ${videoPath}`);
            
            // 获取视频元数据
            const metadata = await getVideoMetadata(videoPath);
            
            // 更新状态
            remixState.currentVideo = videoPath;
            remixState.projectPath = projectPath;
            
            // 检查时长警告
            const durationWarning = metadata.duration < 300; // 小于5分钟
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                videoPath: videoPath,
                metadata: metadata,
                durationWarning: durationWarning,
                message: durationWarning ? '视频时长较短，可能影响拆分效果' : '上传成功'
            }));
            
        } catch (error) {
            console.error('❌ 视频上传失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
    
    req.on('error', (error) => {
        console.error('上传请求错误:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: '上传失败' }));
    });
}

// 解析 multipart/form-data
function parseMultipart(buffer, boundary) {
    const parts = [];
    const boundaryBuffer = Buffer.from('--' + boundary);
    const endBoundary = Buffer.from('--' + boundary + '--');
    
    let start = 0;
    let pos = buffer.indexOf(boundaryBuffer, start);
    
    while (pos !== -1) {
        const nextPos = buffer.indexOf(boundaryBuffer, pos + boundaryBuffer.length);
        if (nextPos === -1) break;
        
        const partData = buffer.slice(pos + boundaryBuffer.length + 2, nextPos - 2);
        const headerEnd = partData.indexOf('\r\n\r\n');
        
        if (headerEnd !== -1) {
            const headers = partData.slice(0, headerEnd).toString();
            const content = partData.slice(headerEnd + 4);
            
            const nameMatch = headers.match(/name="([^"]+)"/);
            const filenameMatch = headers.match(/filename="([^"]+)"/);
            
            if (nameMatch) {
                const part = {
                    name: nameMatch[1],
                    filename: filenameMatch ? filenameMatch[1] : null
                };
                
                if (filenameMatch) {
                    part.data = content;
                } else {
                    part.value = content.toString().trim();
                }
                
                parts.push(part);
            }
        }
        
        pos = nextPos;
    }
    
    return parts;
}

// 获取视频元数据
async function getVideoMetadata(videoPath) {
    return new Promise((resolve, reject) => {
        const ffprobePath = getFFprobePath();
        const cmd = `"${ffprobePath}" -v quiet -print_format json -show_format -show_streams "${videoPath}"`;
        
        exec(cmd, { maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
            if (error) {
                console.error('ffprobe 错误:', stderr);
                // 返回默认值
                resolve({
                    duration: 0,
                    width: 1920,
                    height: 1080,
                    fps: 30,
                    format: 'unknown',
                    size: fs.existsSync(videoPath) ? fs.statSync(videoPath).size : 0
                });
                return;
            }
            
            try {
                const data = JSON.parse(stdout);
                const videoStream = data.streams?.find(s => s.codec_type === 'video') || {};
                const format = data.format || {};
                
                const fpsStr = videoStream.r_frame_rate || '30/1';
                const fpsParts = fpsStr.split('/');
                const fps = fpsParts.length === 2 ? 
                    parseFloat(fpsParts[0]) / parseFloat(fpsParts[1]) : 30;
                
                resolve({
                    duration: parseFloat(format.duration || 0),
                    width: parseInt(videoStream.width || 1920),
                    height: parseInt(videoStream.height || 1080),
                    fps: Math.round(fps * 100) / 100,
                    format: format.format_name || 'unknown',
                    size: parseInt(format.size || 0),
                    filename: path.basename(videoPath)
                });
            } catch (e) {
                console.error('解析 ffprobe 输出失败:', e);
                resolve({
                    duration: 0,
                    width: 1920,
                    height: 1080,
                    fps: 30,
                    format: 'unknown',
                    size: 0
                });
            }
        });
    });
}

// 获取 FFprobe 路径
function getFFprobePath() {
    // 优先使用 asr 目录下的 ffprobe
    const asrPath = path.join(__dirname, 'asr', 'ffprobe.exe');
    if (fs.existsSync(asrPath)) {
        return asrPath;
    }
    // 其次检查 ffmpeg-binary 目录
    const localPath = path.join(__dirname, '..', 'ffmpeg-binary', 'bin', 'ffprobe.exe');
    if (fs.existsSync(localPath)) {
        return localPath;
    }
    return 'ffprobe';
}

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

// 处理获取视频元数据请求
function handleRemixVideoMetadata(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { videoPath } = data;
            
            if (!videoPath || !fs.existsSync(videoPath)) {
                throw new Error('视频文件不存在');
            }
            
            const metadata = await getVideoMetadata(videoPath);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: true, metadata }));
            
        } catch (error) {
            console.error('获取元数据失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 处理视频拆分请求
function handleRemixSplitVideo(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { videoPath, projectPath, threshold, minSceneLength, maxSceneLength } = data;
            
            if (!videoPath || !fs.existsSync(videoPath)) {
                throw new Error('视频文件不存在');
            }
            
            if (!projectPath) {
                throw new Error('未指定项目路径');
            }
            
            console.log(`🎬 开始拆分视频: ${videoPath}`);
            console.log(`   阈值: ${threshold}, 最小时长: ${minSceneLength}s, 最大时长: ${maxSceneLength}s`);
            
            // 创建输出目录
            const segmentsDir = path.join(projectPath, 'segments');
            if (!fs.existsSync(segmentsDir)) {
                fs.mkdirSync(segmentsDir, { recursive: true });
            }
            
            // 获取视频元数据
            const metadata = await getVideoMetadata(videoPath);
            const duration = metadata.duration;
            
            // 使用 FFmpeg 进行场景检测和切分
            const segments = await splitVideoWithFFmpeg(
                videoPath, 
                segmentsDir, 
                threshold || 27, 
                minSceneLength || 5, 
                maxSceneLength || 15,
                duration
            );
            
            // 保存片段信息
            const analysisDir = path.join(projectPath, 'analysis');
            if (!fs.existsSync(analysisDir)) {
                fs.mkdirSync(analysisDir, { recursive: true });
            }
            
            const segmentsInfo = {
                videoPath: videoPath,
                totalDuration: duration,
                threshold: threshold,
                segments: segments
            };
            
            fs.writeFileSync(
                path.join(analysisDir, 'segments_info.json'),
                JSON.stringify(segmentsInfo, null, 2),
                'utf-8'
            );
            
            // 更新状态
            remixState.segments = segments;
            
            const totalSegmentDuration = segments.reduce((sum, s) => sum + s.duration, 0);
            const avgDuration = segments.length > 0 ? totalSegmentDuration / segments.length : 0;
            
            console.log(`✅ 视频拆分完成: ${segments.length} 个片段`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                segments: segments,
                totalSegments: segments.length,
                totalDuration: Math.round(totalSegmentDuration * 100) / 100,
                averageDuration: Math.round(avgDuration * 100) / 100
            }));
            
        } catch (error) {
            console.error('❌ 视频拆分失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 使用 FFmpeg 拆分视频（支持真正的场景检测）
async function splitVideoWithFFmpeg(videoPath, outputDir, threshold, minLength, maxLength, totalDuration) {
    const ffmpegPath = getFFmpegPath();
    const segments = [];
    
    console.log(`🎬 开始场景检测...`);
    console.log(`   灵敏度: ${threshold}, 最小片段: ${minLength}s, 最大片段: ${maxLength}s`);
    
    // 尝试使用 FFmpeg 场景检测
    let sceneTimestamps = [];
    try {
        sceneTimestamps = await detectScenesWithFFmpeg(videoPath, threshold);
        console.log(`   检测到 ${sceneTimestamps.length} 个场景变化点`);
    } catch (err) {
        console.log(`   ⚠️ 场景检测失败，使用固定时长切分: ${err.message}`);
    }
    
    // 如果场景检测成功且有结果，使用场景点切分
    if (sceneTimestamps.length > 0) {
        // 添加起始点和结束点
        if (sceneTimestamps[0] > 0.5) {
            sceneTimestamps.unshift(0);
        }
        if (sceneTimestamps[sceneTimestamps.length - 1] < totalDuration - 0.5) {
            sceneTimestamps.push(totalDuration);
        }
        
        // 根据场景点生成片段
        let segmentId = 1;
        for (let i = 0; i < sceneTimestamps.length - 1; i++) {
            const startTime = sceneTimestamps[i];
            let endTime = sceneTimestamps[i + 1];
            let duration = endTime - startTime;
            
            // 跳过太短的片段
            if (duration < minLength / 2) {
                continue;
            }
            
            // 如果片段太长，需要再次切分
            if (duration > maxLength) {
                const subSegments = splitLongSegment(startTime, endTime, maxLength, minLength);
                for (const sub of subSegments) {
                    const seg = await cutAndSaveSegment(ffmpegPath, videoPath, outputDir, segmentId, sub.start, sub.end);
                    if (seg) {
                        segments.push(seg);
                        segmentId++;
                    }
                }
            } else {
                const seg = await cutAndSaveSegment(ffmpegPath, videoPath, outputDir, segmentId, startTime, endTime);
                if (seg) {
                    segments.push(seg);
                    segmentId++;
                }
            }
        }
    } else {
        // 备用方案：基于时长的切分
        const avgLength = (minLength + maxLength) / 2;
        let currentTime = 0;
        let segmentId = 1;
        
        while (currentTime < totalDuration) {
            const segmentDuration = Math.min(avgLength, totalDuration - currentTime);
            
            if (segmentDuration < minLength / 2) {
                break;
            }
            
            const seg = await cutAndSaveSegment(ffmpegPath, videoPath, outputDir, segmentId, currentTime, currentTime + segmentDuration);
            if (seg) {
                segments.push(seg);
                segmentId++;
            }
            
            currentTime += segmentDuration;
        }
    }
    
    console.log(`✅ 拆分完成: ${segments.length} 个片段`);
    return segments;
}

// 使用 FFmpeg 检测场景变化
async function detectScenesWithFFmpeg(videoPath, threshold) {
    const ffmpegPath = getFFmpegPath();
    
    // 将用户输入的灵敏度 (15-40) 转换为 FFmpeg 的场景阈值 (0.1-0.5)
    // 用户值越低 = 越敏感 = FFmpeg 阈值越低
    const sceneThreshold = (threshold / 100).toFixed(2);
    
    return new Promise((resolve, reject) => {
        // 使用 FFmpeg 的 select 滤镜检测场景变化
        const cmd = `"${ffmpegPath}" -i "${videoPath}" -vf "select='gt(scene,${sceneThreshold})',showinfo" -f null - 2>&1`;
        
        exec(cmd, { maxBuffer: 100 * 1024 * 1024, timeout: 300000 }, (error, stdout, stderr) => {
            const output = stdout + stderr;
            const timestamps = [];
            
            // 解析输出，提取时间戳
            // 格式: [Parsed_showinfo_1 @ ...] n:123 pts:12345 pts_time:12.345
            const regex = /pts_time:(\d+\.?\d*)/g;
            let match;
            
            while ((match = regex.exec(output)) !== null) {
                const time = parseFloat(match[1]);
                if (!isNaN(time) && time > 0) {
                    timestamps.push(time);
                }
            }
            
            // 去重并排序
            const uniqueTimestamps = [...new Set(timestamps)].sort((a, b) => a - b);
            resolve(uniqueTimestamps);
        });
    });
}

// 切分过长的片段
function splitLongSegment(startTime, endTime, maxLength, minLength) {
    const segments = [];
    let current = startTime;
    
    while (current < endTime) {
        const remaining = endTime - current;
        let segDuration = Math.min(maxLength, remaining);
        
        // 如果剩余时间太短，合并到上一个片段
        if (remaining < minLength && segments.length > 0) {
            break;
        }
        
        segments.push({
            start: current,
            end: current + segDuration
        });
        
        current += segDuration;
    }
    
    return segments;
}

// 切割并保存单个片段
async function cutAndSaveSegment(ffmpegPath, videoPath, outputDir, segmentId, startTime, endTime) {
    const duration = endTime - startTime;
    const segmentFilename = `segment_${String(segmentId).padStart(3, '0')}.mp4`;
    const segmentPath = path.join(outputDir, segmentFilename);
    const thumbnailFilename = `segment_${String(segmentId).padStart(3, '0')}_thumb.jpg`;
    const thumbnailPath = path.join(outputDir, thumbnailFilename);
    
    try {
        // 切割视频片段
        await new Promise((resolve, reject) => {
            const cmd = `"${ffmpegPath}" -y -ss ${startTime} -i "${videoPath}" -t ${duration} -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k -movflags +faststart "${segmentPath}"`;
            
            exec(cmd, { maxBuffer: 50 * 1024 * 1024, timeout: 120000 }, (error, stdout, stderr) => {
                if (error) {
                    console.error(`   片段 ${segmentId} 切割失败`);
                    reject(error);
                } else {
                    resolve();
                }
            });
        });
        
        // 生成缩略图
        await new Promise((resolve) => {
            const thumbTime = startTime + duration / 2;
            const cmd = `"${ffmpegPath}" -y -ss ${thumbTime} -i "${videoPath}" -vframes 1 -vf "scale=320:-1" "${thumbnailPath}"`;
            
            exec(cmd, { timeout: 30000 }, (error) => {
                if (error) {
                    console.error(`   缩略图 ${segmentId} 生成失败`);
                }
                resolve();
            });
        });
        
        return {
            id: segmentId,
            path: segmentPath,
            thumbnail: thumbnailPath,
            startTime: Math.round(startTime * 1000) / 1000,
            endTime: Math.round(endTime * 1000) / 1000,
            duration: Math.round(duration * 1000) / 1000,
            keyframeAligned: true
        };
    } catch (err) {
        return null;
    }
}

// 处理缩略图请求
function handleRemixThumbnail(req, res) {
    try {
        const urlParts = req.url.split('/');
        const encodedPath = urlParts.slice(4).join('/');
        const thumbnailPath = decodeURIComponent(encodedPath);
        
        if (!fs.existsSync(thumbnailPath)) {
            res.writeHead(404);
            res.end('缩略图不存在');
            return;
        }
        
        const content = fs.readFileSync(thumbnailPath);
        res.writeHead(200, { 'Content-Type': 'image/jpeg' });
        res.end(content);
        
    } catch (error) {
        console.error('获取缩略图失败:', error);
        res.writeHead(500);
        res.end('获取缩略图失败');
    }
}

// 处理视频片段请求
function handleRemixSegment(req, res) {
    try {
        const urlParts = req.url.split('/');
        const encodedPath = urlParts.slice(4).join('/');
        const segmentPath = decodeURIComponent(encodedPath);
        
        console.log(`📹 请求视频: ${segmentPath}`);
        console.log(`   文件存在: ${fs.existsSync(segmentPath)}`);
        
        if (!fs.existsSync(segmentPath)) {
            console.log(`   ❌ 文件不存在，尝试绝对路径...`);
            // 尝试使用绝对路径
            const absolutePath = path.resolve(segmentPath);
            console.log(`   绝对路径: ${absolutePath}`);
            console.log(`   绝对路径存在: ${fs.existsSync(absolutePath)}`);
            
            if (!fs.existsSync(absolutePath)) {
                res.writeHead(404);
                res.end('视频片段不存在');
                return;
            }
            // 使用绝对路径
            return serveVideoFile(absolutePath, req, res);
        }
        
        serveVideoFile(segmentPath, req, res);
        
    } catch (error) {
        console.error('获取视频片段失败:', error);
        res.writeHead(500);
        res.end('获取视频片段失败');
    }
}

// 提供视频文件服务
function serveVideoFile(filePath, req, res) {
    const stat = fs.statSync(filePath);
    const range = req.headers.range;
    
    if (range) {
        // 支持范围请求（视频播放需要）
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
        const chunkSize = end - start + 1;
        
        const stream = fs.createReadStream(filePath, { start, end });
        
        res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunkSize,
            'Content-Type': 'video/mp4'
        });
        
        stream.pipe(res);
    } else {
        res.writeHead(200, {
            'Content-Length': stat.size,
            'Content-Type': 'video/mp4',
            'Accept-Ranges': 'bytes'
        });
        
        fs.createReadStream(filePath).pipe(res);
    }
}


// 处理语义标注请求
function handleRemixTagSegments(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { projectPath, segmentPaths } = data;
            
            if (!projectPath) {
                throw new Error('未指定项目路径');
            }
            
            if (!segmentPaths || segmentPaths.length === 0) {
                throw new Error('未指定片段路径');
            }
            
            console.log(`🏷️ 开始语义标注: ${segmentPaths.length} 个片段`);
            
            // 读取拆分时保存的片段信息（包含真实时长）
            const segmentsInfoFile = path.join(projectPath, 'analysis', 'segments_info.json');
            let segmentsInfo = [];
            if (fs.existsSync(segmentsInfoFile)) {
                const infoData = JSON.parse(fs.readFileSync(segmentsInfoFile, 'utf-8'));
                segmentsInfo = infoData.segments || [];
            }
            
            // 使用简化版标注（基于规则，不依赖 CLIP）
            const result = await tagSegmentsSimple(projectPath, segmentPaths, segmentsInfo);
            
            console.log(`✅ 语义标注完成`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                ...result
            }));
            
        } catch (error) {
            console.error('❌ 语义标注失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 简化版语义标注（支持 Gemini API 或规则标注）
async function tagSegmentsSimple(projectPath, segmentPaths, segmentsInfo = []) {
    const labels = [
        "产品展示",
        "使用场景",
        "细节特写",
        "真人出镜",
        "环境展示",
        "效果对比",
        "包装展示",
        "配件展示",
        "功能演示",
        "用户体验"
    ];
    
    const taggedSegments = [];
    const tagCounts = {};
    labels.forEach(l => tagCounts[l] = 0);
    
    // 检查是否配置了 Gemini API
    const useGemini = config['Gemini-API-KEY'] && config['Gemini-API-KEY'].length > 10;
    
    if (useGemini) {
        console.log('   使用 Gemini API 进行智能标注...');
    } else {
        console.log('   使用规则标注（未配置 Gemini API）...');
    }
    
    for (let i = 0; i < segmentPaths.length; i++) {
        const segPath = segmentPaths[i];
        
        // 从 segmentsInfo 中查找对应片段的详细信息
        const segInfo = segmentsInfo.find(s => s.path === segPath) || segmentsInfo[i] || {};
        const segDuration = segInfo.duration || 10;
        const segThumbnail = segInfo.thumbnail || '';
        
        let primaryLabel = '';
        let confidence = 0.5;
        let description = '';
        let secondaryLabel = '';
        
        // 尝试使用 Gemini API 分析缩略图
        if (useGemini && segThumbnail && fs.existsSync(segThumbnail)) {
            try {
                const analysis = await analyzeImageWithGemini(segThumbnail);
                if (analysis && analysis.primary) {
                    // 确保返回的标签在我们的标签列表中
                    const matchedLabel = labels.find(l => analysis.primary.includes(l) || l.includes(analysis.primary));
                    if (matchedLabel) {
                        primaryLabel = matchedLabel;
                        confidence = analysis.confidence || 0.7;
                        description = analysis.description || '';
                        secondaryLabel = analysis.secondary || '';
                    }
                }
            } catch (err) {
                console.log(`   片段 ${i + 1} Gemini 分析失败，使用规则标注`);
            }
        }
        
        // 如果 Gemini 没有返回有效结果，使用规则标注
        if (!primaryLabel) {
            const segNum = i + 1;
            const totalSegs = segmentPaths.length;
            let primaryIdx;
            
            // 基于位置的规则
            if (segNum <= totalSegs * 0.2) {
                primaryIdx = 0; // 产品展示
            } else if (segNum <= totalSegs * 0.4) {
                primaryIdx = 8; // 功能演示
            } else if (segNum <= totalSegs * 0.6) {
                primaryIdx = 2; // 细节特写
            } else if (segNum <= totalSegs * 0.8) {
                primaryIdx = 1; // 使用场景
            } else {
                primaryIdx = 4; // 环境展示
            }
            
            // 添加一些随机性
            if (Math.random() > 0.7) {
                primaryIdx = Math.floor(Math.random() * labels.length);
            }
            
            primaryLabel = labels[primaryIdx];
            confidence = Math.round((0.5 + Math.random() * 0.3) * 100) / 100;
        }
        
        // 生成 top-3 标签
        const primaryIdx = labels.indexOf(primaryLabel);
        const otherIndices = labels.map((_, idx) => idx).filter(idx => idx !== primaryIdx);
        shuffleArray(otherIndices);
        
        const tags = [
            { label: primaryLabel, confidence: confidence },
            { label: labels[otherIndices[0]], confidence: Math.round((0.2 + Math.random() * 0.2) * 100) / 100 },
            { label: labels[otherIndices[1]], confidence: Math.round((0.1 + Math.random() * 0.1) * 100) / 100 }
        ];
        
        taggedSegments.push({
            id: i + 1,
            path: segPath,
            thumbnail: segThumbnail,
            duration: segDuration,
            startTime: segInfo.startTime || 0,
            endTime: segInfo.endTime || segDuration,
            tags: tags,
            primaryTag: primaryLabel,
            description: description
        });
        
        tagCounts[primaryLabel]++;
        
        // 显示进度
        if ((i + 1) % 5 === 0 || i === segmentPaths.length - 1) {
            console.log(`   已标注 ${i + 1}/${segmentPaths.length} 个片段`);
        }
    }
    
    // 计算标签分布
    const total = taggedSegments.length || 1;
    const tagDistribution = {};
    for (const [label, count] of Object.entries(tagCounts)) {
        if (count > 0) {
            tagDistribution[label] = Math.round(count / total * 1000) / 10;
        }
    }
    
    // 保存结果
    const analysisDir = path.join(projectPath, 'analysis');
    if (!fs.existsSync(analysisDir)) {
        fs.mkdirSync(analysisDir, { recursive: true });
    }
    
    fs.writeFileSync(
        path.join(analysisDir, 'tags.json'),
        JSON.stringify({ taggedSegments, tagDistribution, useGemini }, null, 2),
        'utf-8'
    );
    
    return {
        taggedSegments,
        tagDistribution,
        totalSegments: taggedSegments.length,
        useGemini
    };
}

// 数组随机打乱
function shuffleArray(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

// 处理素材匹配请求
function handleRemixMatchMaterials(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { projectPath, marketingTitle, marketingDirection, targetDuration, targetPlatform } = data;
            
            if (!projectPath) {
                throw new Error('未指定项目路径');
            }
            
            if (!marketingTitle) {
                throw new Error('请输入营销标题');
            }
            
            console.log(`🎯 开始素材匹配: ${marketingTitle}`);
            
            // 读取标注结果
            const tagsFile = path.join(projectPath, 'analysis', 'tags.json');
            if (!fs.existsSync(tagsFile)) {
                throw new Error('请先完成语义标注');
            }
            
            const tagsData = JSON.parse(fs.readFileSync(tagsFile, 'utf-8'));
            const taggedSegments = tagsData.taggedSegments || [];
            
            // 执行素材匹配
            const result = matchMaterialsSimple(
                taggedSegments,
                marketingTitle,
                marketingDirection || '产品介绍',
                targetDuration || 30,
                targetPlatform || 'douyin'
            );
            
            // 保存匹配结果
            fs.writeFileSync(
                path.join(projectPath, 'analysis', 'match_result.json'),
                JSON.stringify(result, null, 2),
                'utf-8'
            );
            
            console.log(`✅ 素材匹配完成: ${result.matchedMaterials.length} 个匹配, ${result.gaps.length} 个缺口`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                ...result
            }));
            
        } catch (error) {
            console.error('❌ 素材匹配失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 简化版素材匹配
function matchMaterialsSimple(taggedSegments, marketingTitle, direction, targetDuration, platform) {
    // 根据营销方向确定优先标签
    const directionPriority = {
        '产品介绍': ['产品展示', '细节特写', '包装展示'],
        '功能演示': ['功能演示', '效果对比', '使用场景'],
        '用户见证': ['真人出镜', '用户体验', '使用场景'],
        '促销活动': ['产品展示', '包装展示', '效果对比']
    };
    
    const priorityLabels = directionPriority[direction] || directionPriority['产品介绍'];
    
    // 计算每个片段的匹配分数
    const scoredSegments = taggedSegments.map(seg => {
        let score = 0;
        
        // 主标签匹配
        if (priorityLabels.includes(seg.primaryTag)) {
            score += 0.5;
        }
        
        // 标签置信度
        if (seg.tags && seg.tags.length > 0) {
            score += seg.tags[0].confidence * 0.3;
        }
        
        // 添加一些随机性模拟相似度计算
        score += Math.random() * 0.2;
        
        return {
            ...seg,
            similarity: Math.round(score * 100) / 100
        };
    });
    
    // 按分数排序
    scoredSegments.sort((a, b) => b.similarity - a.similarity);
    
    // 选择素材直到达到目标时长的 70%
    const targetCoverage = targetDuration * 0.7;
    let currentDuration = 0;
    const matchedMaterials = [];
    
    // 使用真实的片段时长
    for (const seg of scoredSegments) {
        if (currentDuration >= targetCoverage) break;
        
        // 使用片段的真实时长，如果没有则默认 10 秒
        const segDuration = seg.duration || 10;
        
        // 验证文件是否存在
        const fileExists = seg.path && fs.existsSync(seg.path);
        if (!fileExists) {
            console.warn(`⚠️ 片段文件不存在: ${seg.path}`);
            continue;  // 跳过不存在的文件
        }
        
        matchedMaterials.push({
            id: seg.id,
            path: seg.path,
            thumbnail: seg.thumbnail || '',
            duration: segDuration,
            startTime: seg.startTime || 0,
            endTime: seg.endTime || segDuration,
            similarity: seg.similarity,
            primaryTag: seg.primaryTag,
            suggestedOrder: matchedMaterials.length + 1,
            role: matchedMaterials.length === 0 ? 'opening' : 
                  currentDuration + segDuration >= targetCoverage ? 'closing' : 'body'
        });
        
        currentDuration += segDuration;
    }
    
    // 计算缺口
    const gaps = [];
    const gapDuration = targetDuration - currentDuration;
    
    if (gapDuration > 3) {
        // 需要数字人填补
        gaps.push({
            type: 'digital_human',
            description: '需要数字人口播介绍产品亮点',
            suggestedDuration: Math.min(gapDuration, 15),
            suggestedOrder: Math.ceil(matchedMaterials.length / 2),
            promptSuggestion: `请介绍${marketingTitle}的核心卖点`
        });
    }
    
    // 检查是否缺少某些类型的内容
    const hasCloseup = matchedMaterials.some(m => m.primaryTag === '细节特写');
    if (!hasCloseup && gapDuration > 0) {
        gaps.push({
            type: 'product_closeup',
            description: '缺少产品细节特写镜头',
            suggestedDuration: 5,
            suggestedOrder: 2,
            promptSuggestion: '产品细节特写'
        });
    }
    
    const totalMatchedDuration = matchedMaterials.reduce((sum, m) => sum + m.duration, 0);
    const totalGapDuration = gaps.reduce((sum, g) => sum + g.suggestedDuration, 0);
    const coverageRate = Math.round(totalMatchedDuration / targetDuration * 100);
    
    console.log(`📊 素材匹配结果: ${matchedMaterials.length} 个片段, 总时长 ${totalMatchedDuration}s, 覆盖率 ${coverageRate}%`);
    
    return {
        marketingTitle,
        marketingDirection: direction,
        targetDuration,
        targetPlatform: platform,
        matchedMaterials,
        gaps,
        totalMatchedDuration,
        totalGapDuration,
        coverageRate
    };
}


// ==================== Phase 5-7: 数字人、混剪、字幕、平台适配 ====================

// 处理数字人生成请求 - 调用 yidevs.com 真实 API
function handleRemixGenerateDigitalHuman(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { projectPath, text, avatarId, digitalHumanId, voiceId, sceneTaskId, options } = data;
            
            if (!projectPath) {
                throw new Error('未指定项目路径');
            }
            
            if (!text || text.trim().length === 0) {
                throw new Error('请输入口播文案');
            }
            
            if (text.length > 500) {
                throw new Error('文案长度不能超过 500 字符');
            }
            
            console.log(`🎭 开始生成数字人视频: ${text.substring(0, 30)}...`);
            
            // 获取 API Key
            const apiKey = config['YIDEVS-API-KEY'] || process.env.YIDEVS_API_KEY;
            const callbackUrl = config['YIDEVS-CALLBACK-URL'] || process.env.YIDEVS_CALLBACK_URL || 'https://example.com/callback';
            
            // 创建输出目录
            const generatedDir = path.join(projectPath, 'generated');
            if (!fs.existsSync(generatedDir)) {
                fs.mkdirSync(generatedDir, { recursive: true });
            }
            
            const timestamp = Date.now();
            const outputPath = path.join(generatedDir, `digital_human_${timestamp}.mp4`);
            
            // 如果没有 API Key，使用模拟模式
            if (!apiKey) {
                console.log(`⚠️ 未配置 YIDEVS_API_KEY，使用模拟模式`);
                return handleDigitalHumanMockMode(res, outputPath, text, avatarId, options);
            }
            
            // 获取数字人的 voice_id 和 scene_task_id
            let finalVoiceId = voiceId;
            let finalSceneTaskId = sceneTaskId;
            
            // 如果提供了 digitalHumanId，从素材库读取
            if (digitalHumanId && !finalVoiceId && !finalSceneTaskId) {
                const dhInfo = await getDigitalHumanInfo(projectPath, digitalHumanId);
                if (dhInfo) {
                    finalVoiceId = dhInfo.voiceId || finalVoiceId;
                    finalSceneTaskId = dhInfo.sceneTaskId || finalSceneTaskId;
                    console.log(`   📂 从素材库加载数字人: voiceId=${finalVoiceId}, sceneTaskId=${finalSceneTaskId}`);
                }
            }
            
            if (!finalVoiceId) {
                throw new Error('请提供 voice_id（声音克隆ID）或选择已配置的数字人');
            }
            
            if (!finalSceneTaskId) {
                throw new Error('请提供 scene_task_id（场景克隆ID）或选择已配置的数字人');
            }
            
            console.log(`   🔑 API Key: ${apiKey.substring(0, 10)}...`);
            console.log(`   🎤 Voice ID: ${finalVoiceId}`);
            console.log(`   🎬 Scene Task ID: ${finalSceneTaskId}`);
            
            // 调用 yidevs.com API 生成数字人视频
            const result = await generateDigitalHumanWithYidevs(
                apiKey,
                callbackUrl,
                text,
                finalVoiceId,
                finalSceneTaskId,
                outputPath
            );
            
            if (result.success) {
                console.log(`✅ 数字人生成成功: ${result.videoPath}`);
                
                // 保存生成信息
                const infoPath = outputPath.replace('.mp4', '_info.json');
                fs.writeFileSync(infoPath, JSON.stringify({
                    text: text,
                    voiceId: finalVoiceId,
                    sceneTaskId: finalSceneTaskId,
                    duration: result.duration,
                    videoUrl: result.videoUrl,
                    coverUrl: result.coverUrl,
                    taskId: result.taskId,
                    createdAt: new Date().toISOString(),
                    mock: false
                }, null, 2), 'utf-8');
                
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    videoPath: result.videoPath,
                    videoUrl: result.videoUrl,
                    duration: result.duration,
                    coverUrl: result.coverUrl,
                    resolution: options?.resolution || '1080x1920',
                    mock: false,
                    message: '数字人视频生成成功'
                }));
            } else {
                throw new Error(result.error || '数字人生成失败');
            }
            
        } catch (error) {
            console.error('❌ 数字人生成失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 数字人模拟模式
function handleDigitalHumanMockMode(res, outputPath, text, avatarId, options) {
    const estimatedDuration = text.length / 4;
    
    const infoPath = outputPath.replace('.mp4', '_info.json');
    fs.writeFileSync(infoPath, JSON.stringify({
        text: text,
        avatarId: avatarId || 'avatar_female_01',
        options: options || {},
        estimatedDuration: estimatedDuration,
        createdAt: new Date().toISOString(),
        mock: true
    }, null, 2), 'utf-8');
    
    console.log(`✅ 数字人生成完成（模拟模式）`);
    
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
        success: true,
        videoPath: outputPath,
        duration: estimatedDuration,
        resolution: options?.resolution || '1080x1920',
        mock: true,
        message: '模拟模式：请配置 YIDEVS_API_KEY 环境变量以生成真实视频'
    }));
}

// 从素材库获取数字人信息
async function getDigitalHumanInfo(projectPath, digitalHumanId) {
    try {
        // 尝试项目路径
        let indexPath = path.join(projectPath, 'digital_humans', '_index.json');
        if (!fs.existsSync(indexPath)) {
            // 尝试全局路径
            indexPath = path.join(MATERIALS_ROOT, 'digital_humans', '_index.json');
        }
        
        if (!fs.existsSync(indexPath)) {
            return null;
        }
        
        const data = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
        const dh = (data.items || []).find(item => item.id === digitalHumanId || item.name === digitalHumanId);
        
        if (dh) {
            return {
                voiceId: dh.voiceId || '',
                sceneTaskId: dh.sceneTaskId || ''
            };
        }
        
        return null;
    } catch (error) {
        console.error('获取数字人信息失败:', error);
        return null;
    }
}

// 调用 yidevs.com API 生成数字人视频（根据 GenHuman_API_完整調用文檔.md）
async function generateDigitalHumanWithYidevs(apiKey, callbackUrl, text, voiceId, sceneTaskId, outputPath) {
    // 新版 API 端点（根据文档）
    const API_ENDPOINTS = {
        voice_synthesis: "https://api.yidevs.com/api/voice-synthesis",
        character_synthesis: "https://api.yidevs.com/api/character-synthesis"
    };
    
    const headers = {
        "Accept": "application/json",
        "Content-Type": "application/json"
    };
    
    try {
        // Step 1: 语音合成（使用已克隆的 voice_id）
        console.log(`   📢 Step 1: 语音合成 (${text.length} 字)...`);
        console.log(`   🔑 使用 voice_id: ${voiceId}`);
        
        const voiceResponse = await fetch(API_ENDPOINTS.voice_synthesis, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({
                token: apiKey,
                voice_id: voiceId,
                text: text,
                language: 'zh',
                speed: 1.0,
                pitch: 1.0
            })
        });
        
        const voiceResult = await voiceResponse.json();
        console.log(`   📢 语音合成响应:`, JSON.stringify(voiceResult).substring(0, 300));
        
        if (!voiceResult.success) {
            throw new Error(`语音合成失败: ${voiceResult.message || voiceResult.error || '未知错误'}`);
        }
        
        const audioUrl = voiceResult.data?.audio_url;
        if (!audioUrl) {
            throw new Error('语音合成未返回音频 URL');
        }
        
        console.log(`   ✅ 语音合成成功: ${audioUrl.substring(0, 60)}...`);
        console.log(`   ⏱️ 音频时长: ${voiceResult.data?.duration || '未知'}秒`);
        
        // Step 2: 数字人合成（使用已克隆的 character_id/scene_task_id）
        console.log(`   🎬 Step 2: 数字人合成...`);
        console.log(`   🔑 使用 character_id: ${sceneTaskId}`);
        
        const createResponse = await fetch(API_ENDPOINTS.character_synthesis, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify({
                token: apiKey,
                character_id: String(sceneTaskId),
                audio_url: audioUrl,
                callback_url: callbackUrl
            })
        });
        
        const createResult = await createResponse.json();
        console.log(`   🎬 数字人合成响应:`, JSON.stringify(createResult).substring(0, 300));
        
        if (!createResult.success) {
            throw new Error(`数字人合成失败: ${createResult.message || createResult.error || '未知错误'}`);
        }
        
        // 检查是否直接返回了视频 URL（同步完成）
        if (createResult.data?.video_url) {
            const videoUrl = createResult.data.video_url;
            console.log(`   ✅ 数字人合成完成: ${videoUrl.substring(0, 60)}...`);
            
            // 下载视频
            console.log(`   📥 下载视频...`);
            await downloadFile(videoUrl, outputPath);
            console.log(`   ✅ 视频已保存: ${outputPath}`);
            
            return {
                success: true,
                videoPath: outputPath,
                videoUrl: videoUrl,
                duration: createResult.data?.duration || voiceResult.data?.duration || 0,
                taskId: createResult.data?.task_id
            };
        }
        
        // 如果是异步任务，需要轮询等待
        const taskId = createResult.data?.task_id;
        if (!taskId) {
            throw new Error('数字人合成未返回任务 ID 或视频 URL');
        }
        
        console.log(`   ✅ 任务已提交: task_id=${taskId}`);
        console.log(`   ⏳ Step 3: 等待视频生成完成（异步任务）...`);
        
        // 轮询等待完成（如果 API 是异步的）
        const pollInterval = 5000;  // 5秒
        const maxWaitTime = 300000; // 5分钟
        const startTime = Date.now();
        
        while (Date.now() - startTime < maxWaitTime) {
            await new Promise(resolve => setTimeout(resolve, pollInterval));
            
            // 注意：根据文档，可能需要通过回调获取结果
            // 这里假设有查询接口，如果没有则依赖回调
            const elapsed = Math.round((Date.now() - startTime) / 1000);
            console.log(`   ⏳ 等待中... 已等待 ${elapsed}秒`);
            
            // 如果超过预估时间，返回任务信息让用户通过回调获取
            if (elapsed > 180) {
                console.log(`   ⚠️ 任务仍在处理中，请通过回调获取结果`);
                return {
                    success: true,
                    videoPath: outputPath,
                    taskId: taskId,
                    status: 'processing',
                    message: '任务正在处理中，视频将通过回调返回'
                };
            }
        }
        
        throw new Error('任务超时（超过5分钟）');
        
    } catch (error) {
        console.error(`   ❌ GenHuman API 错误:`, error.message);
        return {
            success: false,
            error: error.message
        };
    }
}

// 处理视频混剪请求
function handleRemixMixVideo(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { projectPath, clips, bgmPath, bgmVolume, transitionType, transitionDuration, fps } = data;
            
            if (!projectPath) {
                throw new Error('未指定项目路径');
            }
            
            if (!clips || clips.length === 0) {
                throw new Error('没有可混剪的片段');
            }
            
            console.log(`🎬 开始混剪视频: ${clips.length} 个片段`);
            
            // 验证所有片段文件是否存在
            const invalidClips = clips.filter(clip => !clip.path || !fs.existsSync(clip.path));
            if (invalidClips.length > 0) {
                console.error('❌ 无效的片段路径:', invalidClips.map(c => c.path));
                throw new Error(`${invalidClips.length} 个片段文件不存在，请重新执行视频拆分`);
            }
            
            // 创建输出目录
            const outputDir = path.join(projectPath, 'output');
            if (!fs.existsSync(outputDir)) {
                fs.mkdirSync(outputDir, { recursive: true });
            }
            
            const outputPath = path.join(outputDir, 'mixed_video.mp4');
            
            // 使用 FFmpeg 进行混剪
            const result = await mixVideosWithFFmpeg(
                clips,
                outputPath,
                bgmPath,
                bgmVolume || 0.25,
                fps || 30
            );
            
            console.log(`✅ 视频混剪完成: ${outputPath}`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                outputPath: result.outputPath,
                duration: result.duration,
                resolution: result.resolution || 'unknown'
            }));
            
        } catch (error) {
            console.error('❌ 视频混剪失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 使用 FFmpeg 混剪视频
async function mixVideosWithFFmpeg(clips, outputPath, bgmPath, bgmVolume, fps) {
    const ffmpegPath = getFFmpegPath();
    const outputDir = path.dirname(outputPath);
    const listFile = path.join(outputDir, 'concat_list.txt');
    
    // 过滤有效片段并记录日志
    const validClips = [];
    const invalidClips = [];
    
    for (const clip of clips) {
        if (clip.path && fs.existsSync(clip.path)) {
            validClips.push(clip);
            console.log(`  ✓ 有效片段: ${clip.path}`);
        } else {
            invalidClips.push(clip);
            console.warn(`  ✗ 无效片段: ${clip.path}`);
        }
    }
    
    if (validClips.length === 0) {
        throw new Error('没有有效的视频片段，请检查文件路径');
    }
    
    if (invalidClips.length > 0) {
        console.warn(`⚠️ 跳过 ${invalidClips.length} 个无效片段`);
    }
    
    // 写入文件列表 - 使用绝对路径
    const listContent = validClips.map(clip => {
        // 转换为绝对路径，并将反斜杠替换为正斜杠
        const absolutePath = path.resolve(clip.path).replace(/\\/g, '/');
        return `file '${absolutePath}'`;
    }).join('\n');
    
    console.log('📝 concat_list.txt 内容:');
    console.log(listContent);
    
    fs.writeFileSync(listFile, listContent, 'utf-8');
    
    // 构建 FFmpeg 命令
    let cmd = `"${ffmpegPath}" -y -f concat -safe 0 -i "${listFile}"`;
    
    // 添加 BGM（如果有）
    if (bgmPath && fs.existsSync(bgmPath)) {
        cmd += ` -i "${bgmPath}"`;
        cmd += ` -filter_complex "[0:a][1:a]amix=inputs=2:duration=first:dropout_transition=2[aout]"`;
        cmd += ` -map 0:v -map "[aout]"`;
    }
    
    cmd += ` -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k -r ${fps} "${outputPath}"`;
    
    // 执行命令
    await new Promise((resolve, reject) => {
        exec(cmd, { maxBuffer: 50 * 1024 * 1024, timeout: 600000 }, (error, stdout, stderr) => {
            if (error) {
                console.error('FFmpeg 混剪错误:', stderr);
                reject(new Error('混剪失败'));
            } else {
                resolve();
            }
        });
    });
    
    // 清理临时文件
    if (fs.existsSync(listFile)) {
        fs.unlinkSync(listFile);
    }
    
    // 获取输出视频时长
    const duration = await getVideoDuration(outputPath);
    
    return {
        outputPath: outputPath,
        duration: duration,
        resolution: 'unknown'
    };
}

// 检查视频是否有音频流
async function checkVideoHasAudio(videoPath) {
    return new Promise((resolve) => {
        const ffprobePath = getFFprobePath();
        const cmd = `"${ffprobePath}" -v quiet -show_streams -select_streams a -of json "${videoPath}"`;

        exec(cmd, (error, stdout) => {
            if (error) {
                resolve(false);
                return;
            }
            try {
                const data = JSON.parse(stdout);
                resolve(data.streams && data.streams.length > 0);
            } catch (e) {
                resolve(false);
            }
        });
    });
}

// 获取视频时长
async function getVideoDuration(videoPath) {
    return new Promise((resolve) => {
        const ffprobePath = getFFprobePath();
        const cmd = `"${ffprobePath}" -v quiet -show_entries format=duration -of json "${videoPath}"`;

        exec(cmd, (error, stdout) => {
            if (error) {
                resolve(0);
                return;
            }
            try {
                const data = JSON.parse(stdout);
                resolve(parseFloat(data.format?.duration || 0));
            } catch (e) {
                resolve(0);
            }
        });
    });
}

// 获取视频信息（宽度、高度、宽高比）
async function getVideoInfo(videoPath) {
    return new Promise((resolve) => {
        const ffprobePath = getFFprobePath();
        const cmd = `"${ffprobePath}" -v quiet -select_streams v:0 -show_entries stream=width,height -of json "${videoPath}"`;
        
        exec(cmd, (error, stdout) => {
            if (error) {
                console.log(`   ⚠️ 获取视频信息失败: ${error.message}`);
                resolve({ width: 0, height: 0, aspectRatio: '0', videoType: '未知' });
                return;
            }
            try {
                const data = JSON.parse(stdout);
                const stream = data.streams?.[0];
                if (!stream) {
                    resolve({ width: 0, height: 0, aspectRatio: '0', videoType: '未知' });
                    return;
                }
                
                const width = stream.width || 0;
                const height = stream.height || 0;
                const aspectRatio = height > 0 ? (width / height).toFixed(2) : '0';
                
                // 判断视频类型
                let videoType = '横屏';
                if (width < height) {
                    videoType = '竖屏';
                } else if (Math.abs(width - height) < 50) {
                    videoType = '方形';
                }
                
                resolve({ width, height, aspectRatio, videoType });
            } catch (e) {
                resolve({ width: 0, height: 0, aspectRatio: '0', videoType: '未知' });
            }
        });
    });
}

// ==================== 自动工作流辅助函数 ====================

/**
 * 从描述中提取关键词
 * @param {string} description - 场景描述
 * @returns {string} 关键词字符串
 */
function extractKeywords(description) {
    if (!description) return '';

    // 简单的关键词提取：分词并取前3个有意义的词
    const words = description.split(/[，。、\s]+/).filter(w => w.length > 1);
    return words.slice(0, 3).join(' ');
}

/**
 * 处理视频片段时长（截断或循环）
 * @param {Array} matchedScenes - 匹配的场景
 * @param {Array} scenes - 原始场景数组
 * @param {string} tempDir - 临时目录
 * @returns {Promise<Array>} 处理后的视频片段数组
 */
async function processVideoClips(matchedScenes, scenes, tempDir) {
    const processedClips = [];
    const ffmpegPath = getFFmpegPath();

    for (const matched of matchedScenes) {
        if (matched.status !== 'matched' || !matched.matchedSegment?.path) {
            continue;
        }

        const scene = scenes.find(s => s.sceneNumber === matched.sceneNumber);
        if (!scene) continue;

        const clipPath = matched.matchedSegment.path;
        const targetDuration = scene.duration;

        // 获取视频实际时长
        const actualDuration = await getVideoDuration(clipPath);

        let processedPath = clipPath;

        // 如果时长不匹配，需要处理
        if (Math.abs(actualDuration - targetDuration) > 0.5) {
            const timestamp = Date.now();
            processedPath = path.join(tempDir, `processed_${matched.sceneNumber}_${timestamp}.mp4`);

            if (actualDuration > targetDuration) {
                // 视频太长：截断
                console.log(`   场景 ${matched.sceneNumber}: 截断 ${actualDuration}秒 -> ${targetDuration}秒`);
                await execPromise(`"${ffmpegPath}" -i "${clipPath}" -t ${targetDuration} -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k -y "${processedPath}"`);
            } else {
                // 视频太短：循环播放
                const loopCount = Math.ceil((targetDuration + 0.5) / actualDuration);
                console.log(`   场景 ${matched.sceneNumber}: 循环 ${loopCount} 次，${actualDuration}秒 -> ${targetDuration}秒`);
                await execPromise(`"${ffmpegPath}" -stream_loop ${loopCount - 1} -i "${clipPath}" -t ${targetDuration} -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k -y "${processedPath}"`);
            }
        }

        processedClips.push({
            sceneNumber: matched.sceneNumber,
            path: processedPath,
            duration: targetDuration
        });
    }

    return processedClips;
}

/**
 * 检查匹配度并补充素材
 * @param {Array} matchedScenes - 匹配的场景
 * @param {Array} gaps - 缺口场景
 * @param {string} projectPath - 项目路径
 * @param {number} threshold - 匹配度阈值
 * @param {Function} sendProgress - 进度回调函数
 * @returns {Promise<Object>} 更新后的匹配结果
 */
async function checkMatchScoreAndFillGaps(matchedScenes, gaps, projectPath, threshold, sendProgress) {
    const needsCrawl = [];

    // 检查匹配度
    for (const matched of matchedScenes) {
        if (matched.matchScore < threshold) {
            needsCrawl.push(matched);
        }
    }

    // 如果有需要爬取的场景
    if (needsCrawl.length > 0 || gaps.length > 0) {
        sendProgress(4, `发现 ${needsCrawl.length + gaps.length} 个场景需要补充素材`, 51);

        // 创建下载目录（适配一键自动生成并发布模块）
        const xhsMaterialsDir = path.join(projectPath, 'materials', 'xhs_auto_crawled');
        if (!fs.existsSync(xhsMaterialsDir)) {
            fs.mkdirSync(xhsMaterialsDir, { recursive: true });
        }

        // 合并需要爬取的场景
        const scenesToCrawl = [...needsCrawl, ...gaps];

        for (let i = 0; i < scenesToCrawl.length; i++) {
            const sceneItem = scenesToCrawl[i];

            // 处理不同的场景数据结构
            const scene = sceneItem.scene || sceneItem;
            const description = scene.description || scene.voiceover || '';
            const keywords = extractKeywords(description);

            const searchKeywords = keywords || `视频素材 ${scene.sceneNumber || i+1}`;
            sendProgress(4, `正在爬取场景 ${i+1}/${scenesToCrawl.length}: ${searchKeywords}`, 51 + Math.floor((i / scenesToCrawl.length) * 4));

            try {
                // 🔑 直接调用混剪真人视频的搜索下载函数
                const searchResult = await new Promise((resolve, reject) => {
                    const mockReq = {
                        on: (event, handler) => {
                            if (event === 'data') {
                                handler(JSON.stringify({
                                    keyword: searchKeywords,
                                    limit: 5,
                                    downloadPath: xhsMaterialsDir
                                }));
                            } else if (event === 'end') {
                                handler();
                            }
                        }
                    };
                    const mockRes = {
                        writeHead: () => {},
                        end: (data) => {
                            try {
                                resolve(JSON.parse(data));
                            } catch (e) {
                                reject(e);
                            }
                        }
                    };
                    handleXHSSearchAndDownload(mockReq, mockRes);
                });

                if (searchResult.success && searchResult.materials && searchResult.materials.length > 0) {
                    // 使用第一个下载成功的视频
                    const material = searchResult.materials[0];

                    // 🔑 关键修改1：立即裁剪视频到配音时长
                    let finalVideoPath = material.path;
                    const sceneDuration = scene.duration;

                    if (sceneDuration && sceneDuration > 0) {
                        try {
                            const ffmpegPath = getFFmpegPath();
                            const trimmedFileName = `trimmed_scene${scene.sceneNumber}_${Date.now()}.mp4`;
                            const trimmedVideoPath = path.join(xhsMaterialsDir, trimmedFileName);

                            // 裁剪视频到配音时长
                            const trimCmd = `"${ffmpegPath}" -i "${material.path}" -t ${sceneDuration} -c:v libx264 -c:a aac -y "${trimmedVideoPath}"`;
                            await execPromise(trimCmd);

                            finalVideoPath = trimmedVideoPath;
                            console.log(`   ✅ 视频已裁剪到 ${sceneDuration}秒: ${trimmedVideoPath}`);
                        } catch (trimError) {
                            console.error(`   ⚠️ 裁剪视频失败，使用原始视频: ${trimError.message}`);
                            // 裁剪失败，使用原始视频
                        }
                    }

                    // 🔑 关键修改2：确保所有情况都正确设置 sceneNumber
                    // 更新场景数据
                    if (sceneItem.scene) {
                        // 这是一个 gap 对象
                        sceneItem.matchedSegment = {
                            path: finalVideoPath,
                            label: searchKeywords,
                            description: material.title || searchKeywords
                        };
                        sceneItem.status = 'matched';
                        sceneItem.matchScore = 1.0;
                        sceneItem.sceneNumber = scene.sceneNumber;

                        // 将 gap 转换为 matchedScene
                        matchedScenes.push(sceneItem);
                    } else {
                        // 这是一个 matchedScene 对象
                        sceneItem.matchedSegment = {
                            path: finalVideoPath,
                            label: searchKeywords,
                            description: material.title || searchKeywords
                        };
                        sceneItem.status = 'matched';
                        sceneItem.matchScore = 1.0;
                        sceneItem.sceneNumber = scene.sceneNumber; // 🔑 修复：添加 sceneNumber
                    }

                    console.log(`   ✅ 场景 ${scene.sceneNumber} 爬取成功并已裁剪: ${finalVideoPath}`);
                } else {
                    console.error(`   ❌ 场景 ${i+1} 未找到相关视频`);
                    sendProgress(4, `场景 ${i+1} 未找到视频，继续下一个`, 51 + Math.floor((i / scenesToCrawl.length) * 4));
                }
            } catch (error) {
                console.error(`   爬取场景 ${i+1} 失败:`, error.message);
                sendProgress(4, `场景 ${i+1} 爬取失败: ${error.message}`, 51 + Math.floor((i / scenesToCrawl.length) * 4));
            }
        }
    }

    return { matchedScenes, gaps };
}

/**
 * 创建草稿
 * @param {string} videoPath - 视频路径
 * @param {Object} script - 脚本对象
 * @param {string} projectPath - 项目路径
 * @returns {Promise<string>} 草稿ID
 */
async function createDraft(videoPath, script, projectPath) {
    const draftId = `draft_${Date.now()}`;
    const draftDir = path.join(__dirname, 'drafts_hot', draftId);

    if (!fs.existsSync(draftDir)) {
        fs.mkdirSync(draftDir, { recursive: true });
    }

    // 复制视频到草稿目录
    const videoFileName = `video_${Date.now()}.mp4`;
    const draftVideoPath = path.join(draftDir, videoFileName);
    fs.copyFileSync(videoPath, draftVideoPath);

    // 生成封面（从视频第一帧）
    const ffmpegPath = getFFmpegPath();
    const coverPath = path.join(draftDir, 'cover.jpg');
    try {
        await execPromise(`"${ffmpegPath}" -i "${videoPath}" -ss 00:00:01 -vframes 1 -y "${coverPath}"`);
    } catch (error) {
        console.log('   ⚠️ 生成封面失败，跳过');
    }

    // 生成文案
    const title = script.hook || '精彩视频';
    const content = script.scenes ? script.scenes.map(s => s.voiceover).join('\n') : '';
    const tags = ['视频', '分享', '推荐'];

    const textData = {
        title: title,
        content: content,
        tags: tags
    };

    fs.writeFileSync(path.join(draftDir, 'text.json'), JSON.stringify(textData, null, 2), 'utf-8');

    return draftId;
}

/**
 * 合并场景音频
 * @param {Array} sceneAudios - 场景音频数组
 * @param {string} outputPath - 输出路径
 * @returns {Promise<string>} 合并后的音频路径
 */
// ==================== 字幕生成相关函数 ====================

// 🔧 FIX: 动态查找 Python 路径
function findPythonPath() {
    const { execSync } = require('child_process');
    const possiblePaths = [
        'D:\\ruanjian\\python\\python.exe', // 🔧 实际的 Python 路径
        'C:\\Users\\DELL\\Desktop\\AIVIDEO\\Python311\\python.exe', // 原始路径（兼容）
        'python',
        'python3',
        'py -3',
        process.env.PYTHON_PATH // 环境变量
    ].filter(Boolean);

    for (const pythonCmd of possiblePaths) {
        try {
            const version = execSync(`"${pythonCmd}" --version`, {
                encoding: 'utf-8',
                timeout: 3000,
                stdio: ['pipe', 'pipe', 'pipe']
            }).trim();
            console.log(`✓ 找到 Python: ${pythonCmd} (${version})`);
            return pythonCmd;
        } catch (e) {
            // 继续尝试下一个
        }
    }

    console.warn('⚠️ 未找到 Python，使用默认值 "python"');
    return 'python';
}

// Python 3.11 路径（用于 faster-whisper）
const PYTHON311_PATH = findPythonPath();

/**
 * 从视频提取音频
 */
async function extractAudioFromVideo(videoPath, outputPath) {
    const ffmpegPath = getFFmpegPath();
    const absoluteVideoPath = path.resolve(videoPath);
    const absoluteOutputPath = path.resolve(outputPath);
    
    const cmd = `"${ffmpegPath}" -y -i "${absoluteVideoPath}" -vn -acodec pcm_s16le -ar 16000 -ac 1 "${absoluteOutputPath}"`;
    
    console.log(`🔊 提取音频: ${path.basename(absoluteVideoPath)}`);
    
    return new Promise((resolve, reject) => {
        exec(cmd, { maxBuffer: 50 * 1024 * 1024, timeout: 120000 }, (error, stdout, stderr) => {
            if (error) {
                console.error('❌ 提取音频失败:', stderr);
                reject(error);
            } else {
                console.log('✅ 音频提取完成');
                resolve(absoluteOutputPath);
            }
        });
    });
}

/**
 * 使用 Python faster-whisper 进行语音识别
 */
async function transcribeWithFasterWhisper(audioPath, outputDir, language, options) {
    const transcribeScript = path.join(__dirname, 'transcribe.py');
    const absoluteAudioPath = path.resolve(audioPath);
    const absoluteOutputDir = path.resolve(outputDir);
    
    // 检查脚本是否存在
    if (!fs.existsSync(transcribeScript)) {
        console.log('⚠️ transcribe.py 不存在，使用模拟模式');
        return null;
    }
    
    // 检查 Python 3.11 是否存在
    if (!fs.existsSync(PYTHON311_PATH)) {
        console.log('⚠️ Python 3.11 不存在，使用模拟模式');
        return null;
    }
    
    const fontSize = options?.fontSize || 48;
    const fontColor = options?.fontColor || '#FFFFFF';
    const outlineColor = options?.outlineColor || '#000000';
    
    const cmd = `"${PYTHON311_PATH}" "${transcribeScript}" "${absoluteAudioPath}" "${absoluteOutputDir}" --language ${language} --font-size ${fontSize} --font-color "${fontColor}" --outline-color "${outlineColor}"`;
    
    console.log(`🎤 开始语音识别 (faster-whisper)...`);
    
    return new Promise((resolve) => {
        exec(cmd, { 
            maxBuffer: 100 * 1024 * 1024, 
            timeout: 600000,
            encoding: 'utf8'
        }, (error, stdout, stderr) => {
            if (stderr) {
                console.log(`   ${stderr.trim()}`);
            }
            
            if (error) {
                console.error('❌ 语音识别失败');
                resolve(null);
                return;
            }
            
            try {
                const result = JSON.parse(stdout);
                if (result.success) {
                    console.log(`✅ 语音识别成功: ${result.word_count} 个词/句, 语言: ${result.language}`);
                    resolve(result);
                } else {
                    console.error('❌ 语音识别错误:', result.error);
                    resolve(null);
                }
            } catch (e) {
                console.error('❌ 解析转录结果失败:', e.message);
                resolve(null);
            }
        });
    });
}

/**
 * 提取关键词
 */
function extractKeywordsFromText(text) {
    const keywords = [];
    // 从文本提取 2-4 字的词组
    for (let len = 4; len >= 2; len--) {
        for (let i = 0; i <= text.length - len; i++) {
            const word = text.substring(i, i + len);
            if (!keywords.includes(word) && !/[\s\n]/.test(word)) {
                keywords.push(word);
            }
        }
    }
    return keywords.slice(0, 10);
}

// 处理字幕生成请求
function handleRemixGenerateSubtitles(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { projectPath, videoPath, marketingTitle, options } = data;
            
            if (!projectPath) {
                throw new Error('未指定项目路径');
            }
            
            if (!videoPath || !fs.existsSync(videoPath)) {
                throw new Error('视频文件不存在');
            }
            
            console.log(`\n${'='.repeat(50)}`);
            console.log(`📝 开始生成字幕`);
            console.log(`   视频: ${path.basename(videoPath)}`);
            console.log(`   标题: ${marketingTitle || '(无)'}`);
            console.log(`${'='.repeat(50)}`);
            
            // 创建输出目录
            const subtitlesDir = path.join(projectPath, 'subtitles');
            const outputDir = path.join(projectPath, 'output');
            
            if (!fs.existsSync(subtitlesDir)) {
                fs.mkdirSync(subtitlesDir, { recursive: true });
            }
            if (!fs.existsSync(outputDir)) {
                fs.mkdirSync(outputDir, { recursive: true });
            }
            
            const audioPath = path.join(subtitlesDir, 'audio.wav');
            const srtPath = path.join(subtitlesDir, 'final.srt');
            const assPath = path.join(subtitlesDir, 'final.ass');
            const outputVideoPath = path.join(outputDir, 'final_with_subtitles.mp4');

            // 🔧 获取视频实际分辨率
            let videoWidth = options?.videoWidth || 1920;
            let videoHeight = options?.videoHeight || 1080;

            try {
                const ffprobePath = getFFprobePath();
                const probeCmd = `"${ffprobePath}" -v quiet -print_format json -show_streams "${videoPath}"`;
                const probeResult = await execPromise(probeCmd);
                const probeData = JSON.parse(probeResult.stdout);
                const videoStream = probeData.streams?.find(s => s.codec_type === 'video');

                if (videoStream) {
                    videoWidth = videoStream.width || videoWidth;
                    videoHeight = videoStream.height || videoHeight;
                    console.log(`   视频分辨率: ${videoWidth}x${videoHeight}`);
                }
            } catch (err) {
                console.log(`   ⚠️ 无法获取视频分辨率，使用默认值: ${videoWidth}x${videoHeight}`);
            }

            let transcriptionResult = null;
            let transcriptionMode = 'mock';
            let keywords = [];
            
            // 步骤 1: 提取音频并尝试语音识别
            try {
                console.log(`\n[步骤 1/3] 提取音频...`);
                await extractAudioFromVideo(videoPath, audioPath);
                
                console.log(`\n[步骤 2/3] 语音识别...`);
                transcriptionResult = await transcribeWithFasterWhisper(audioPath, subtitlesDir, 'zh', options);
                
                if (transcriptionResult && transcriptionResult.success) {
                    transcriptionMode = 'faster-whisper';
                    keywords = extractKeywordsFromText(transcriptionResult.text || marketingTitle || '');
                }
            } catch (err) {
                console.log(`⚠️ 语音识别过程出错: ${err.message}`);
            }
            
            // 步骤 2: 如果语音识别失败，使用模拟字幕
            if (!transcriptionResult || !transcriptionResult.success) {
                console.log(`\n[步骤 2/3] 使用模拟字幕模式...`);

                const subtitleResult = generateMockSubtitles(
                    marketingTitle || '产品介绍视频',
                    srtPath,
                    assPath,
                    { ...options, videoWidth, videoHeight }  // 🔧 传递视频分辨率
                );

                keywords = subtitleResult.keywords;
                transcriptionResult = { word_count: subtitleResult.wordCount };
            }
            
            // 🆕 步骤 4: 如果启用了Banner，生成Banner文字并添加到字幕
            let bannerTexts = [];
            if (options?.topBannerConfig?.enabled) {
                console.log(`\n[步骤 4/5] 生成顶部Banner文字...`);
                const bannerCount = options.topBannerConfig.count || 5;
                bannerTexts = await generateBannerTexts(marketingTitle, keywords, bannerCount);

                // 将Banner添加到ASS字幕文件
                addBannerToAssSubtitle(assPath, bannerTexts, options.topBannerConfig);
            }

            // 步骤 5: 烧录字幕到视频（包含Banner）
            console.log(`\n[步骤 ${options?.topBannerConfig?.enabled ? '5/5' : '3/3'}] 烧录字幕到视频...`);
            const burnSuccess = await burnSubtitlesToVideoSafe(videoPath, assPath, outputVideoPath);

            console.log(`\n${'='.repeat(50)}`);
            console.log(`✅ 字幕生成完成`);
            console.log(`   模式: ${transcriptionMode}`);
            console.log(`   词数: ${transcriptionResult?.word_count || 0}`);
            console.log(`   烧录: ${burnSuccess ? '成功' : '失败（已回退）'}`);
            if (bannerTexts.length > 0) {
                console.log(`   Banner: ${bannerTexts.length} 条`);
            }
            console.log(`${'='.repeat(50)}\n`);

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                srtPath: srtPath,
                assPath: assPath,
                keywords: keywords,
                wordCount: transcriptionResult?.word_count || 0,
                outputVideoPath: outputVideoPath,
                transcriptionMode: transcriptionMode,
                burnSuccess: burnSuccess,
                bannerTexts: bannerTexts  // 🆕 返回Banner文字
            }));
            
        } catch (error) {
            console.error('❌ 字幕生成失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 🆕 使用AI生成Banner文字
async function generateBannerTexts(marketingTitle, keywords, count = 5) {
    console.log(`\n🎪 开始生成Banner文字...`);
    console.log(`   主题: ${marketingTitle}`);
    console.log(`   关键词: ${keywords.join(', ')}`);
    console.log(`   数量: ${count}`);

    try {
        // 使用 Gemini API 生成相关的Banner文字
        const prompt = `请根据以下视频主题和关键词，生成${count}条简短的、吸引眼球的Banner文字（每条3-8个字）。
主题：${marketingTitle}
关键词：${keywords.join('、')}

要求：
1. 每条文字要简短有力，适合在视频顶部轮播显示
2. 文字要与主题高度相关
3. 使用感叹号、问号等标点增强吸引力
4. 每条文字独立成行
5. 只返回文字内容，不要编号

示例格式：
限时优惠！
立即抢购
品质保证
全网最低价
今日特惠`;

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-exp:generateContent?key=${process.env.GEMINI_API_KEY}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{
                    parts: [{ text: prompt }]
                }],
                generationConfig: {
                    temperature: 0.9,
                    maxOutputTokens: 500
                }
            })
        });

        if (!response.ok) {
            throw new Error(`Gemini API 错误: ${response.status}`);
        }

        const result = await response.json();
        const generatedText = result.candidates?.[0]?.content?.parts?.[0]?.text || '';

        // 解析生成的文字
        const bannerTexts = generatedText
            .split('\n')
            .map(line => line.trim())
            .filter(line => line && !line.match(/^\d+[.、]/))  // 过滤空行和编号
            .slice(0, count);

        console.log(`   ✅ 生成了 ${bannerTexts.length} 条Banner文字:`);
        bannerTexts.forEach((text, i) => console.log(`      ${i + 1}. ${text}`));

        return bannerTexts;

    } catch (error) {
        console.log(`   ⚠️ AI生成失败，使用默认Banner: ${error.message}`);

        // 如果AI生成失败，使用关键词作为Banner
        const defaultBanners = keywords.slice(0, count);
        while (defaultBanners.length < count) {
            defaultBanners.push(marketingTitle);
        }
        return defaultBanners.slice(0, count);
    }
}

// 生成模拟字幕
function generateMockSubtitles(marketingTitle, srtPath, assPath, options) {
    const text = marketingTitle;
    const words = [];
    let currentTime = 0.5;

    // 🔧 使用实际视频分辨率
    const videoWidth = options?.videoWidth || 1920;
    const videoHeight = options?.videoHeight || 1080;

    console.log(`   生成字幕分辨率: ${videoWidth}x${videoHeight}`);

    // 生成词级时间戳
    for (const char of text) {
        if (char.trim()) {
            words.push({
                text: char,
                start: currentTime,
                end: currentTime + 0.3
            });
            currentTime += 0.35;
        }
    }
    
    // 提取关键词（简单实现）
    const keywords = [];
    for (let i = 0; i < text.length - 1; i += 2) {
        keywords.push(text.substring(i, i + 2));
    }
    
    // 生成 SRT
    let srtContent = '';
    words.forEach((word, i) => {
        const startTime = formatSrtTime(word.start);
        const endTime = formatSrtTime(word.end);
        srtContent += `${i + 1}\n${startTime} --> ${endTime}\n${word.text}\n\n`;
    });
    fs.writeFileSync(srtPath, srtContent, 'utf-8');
    
    // 生成 ASS - 顶部显示，醒目样式
    // 🔧 根据视频宽度自动调整字体大小（缩小到原来的1/3）
    let fontSize = options.fontSize;
    if (!fontSize) {
        // 根据视频宽度计算合适的字体大小，缩小到原来的1/3
        // 720px -> 12, 1080px -> 18, 1920px -> 32
        fontSize = Math.round(videoWidth * 0.05 / 3);  // 视频宽度的5%再除以3
        fontSize = Math.max(12, Math.min(fontSize, 32));  // 限制在12-32之间
    }

    console.log(`   字体大小: ${fontSize}px (视频宽度: ${videoWidth}px)`);

    const fontColor = options.fontColor || '#FFFF00';  // 黄色更醒目
    const outlineColor = options.outlineColor || '#000000';
    
    const primaryColor = hexToAssColor(fontColor);
    const outlineAss = hexToAssColor(outlineColor);
    
    // Alignment=8 顶部居中, MarginV=30 距顶部30px, Outline=3 粗描边, Shadow=2 阴影, Bold=1 粗体
    let assContent = `[Script Info]
Title: AI Smart Remix Subtitles
ScriptType: v4.00+
PlayResX: ${videoWidth}
PlayResY: ${videoHeight}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Microsoft YaHei,${fontSize},${primaryColor},&H000000FF,${outlineAss},&H80000000,1,0,0,0,100,100,0,0,1,3,2,8,10,10,30,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
    
    words.forEach(word => {
        const start = formatAssTime(word.start);
        const end = formatAssTime(word.end);
        assContent += `Dialogue: 0,${start},${end},Default,,0,0,0,,${word.text}\n`;
    });
    
    fs.writeFileSync(assPath, assContent, 'utf-8');
    
    return {
        keywords: keywords.slice(0, 10),
        wordCount: words.length
    };
}

// 🆕 将Banner文字添加到ASS字幕文件
function addBannerToAssSubtitle(assPath, bannerTexts, bannerConfig) {
    if (!bannerTexts || bannerTexts.length === 0) {
        return;
    }

    console.log(`\n🎪 添加Banner到字幕文件...`);
    console.log(`   文件: ${path.basename(assPath)}`);
    console.log(`   Banner数量: ${bannerTexts.length}`);

    try {
        // 读取现有的ASS文件
        let assContent = fs.readFileSync(assPath, 'utf-8');

        // 解析配置
        const speed = bannerConfig.speed || 'medium';
        const style = bannerConfig.style || 'gradient';
        const position = bannerConfig.position || 'top';

        // 根据速度计算每个Banner的显示时长
        const durationMap = {
            'slow': 3.0,
            'medium': 2.0,
            'fast': 1.0
        };
        const duration = durationMap[speed] || 2.0;

        // 根据样式设置Banner样式
        let bannerStyle = '';
        switch (style) {
            case 'gradient':
                bannerStyle = 'Style: Banner,Microsoft YaHei,48,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,2,0,8,10,10,50,1';
                break;
            case 'solid':
                bannerStyle = 'Style: Banner,Microsoft YaHei,48,&H00FFFF00,&H000000FF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,2,0,8,10,10,50,1';
                break;
            case 'outline':
                bannerStyle = 'Style: Banner,Microsoft YaHei,48,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,1,0,0,0,100,100,0,0,1,4,0,8,10,10,50,1';
                break;
            case 'shadow':
                bannerStyle = 'Style: Banner,Microsoft YaHei,48,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,2,3,8,10,10,50,1';
                break;
            default:
                bannerStyle = 'Style: Banner,Microsoft YaHei,48,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,2,0,8,10,10,50,1';
        }

        // 在[V4+ Styles]部分添加Banner样式
        assContent = assContent.replace(
            /(\[V4\+ Styles\][^\n]*\n[^\n]*\n[^\n]*\n)/,
            `$1${bannerStyle}\n`
        );

        // 生成Banner事件
        let bannerEvents = '';
        let currentTime = 0.5;

        for (let i = 0; i < bannerTexts.length; i++) {
            const text = bannerTexts[i];
            const start = formatAssTime(currentTime);
            const end = formatAssTime(currentTime + duration);

            // 添加淡入淡出效果
            const fadeEffect = `{\\fad(200,200)}`;
            bannerEvents += `Dialogue: 1,${start},${end},Banner,,0,0,0,,${fadeEffect}${text}\n`;

            currentTime += duration;
        }

        // 在[Events]部分添加Banner事件
        assContent = assContent.replace(
            /(\[Events\][^\n]*\n[^\n]*\n)/,
            `$1${bannerEvents}`
        );

        // 写回文件
        fs.writeFileSync(assPath, assContent, 'utf-8');

        console.log(`   ✅ Banner添加成功`);

    } catch (error) {
        console.error(`   ❌ Banner添加失败: ${error.message}`);
    }
}

// 格式化 SRT 时间
function formatSrtTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const millis = Math.floor((seconds % 1) * 1000);
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

// 格式化 ASS 时间
function formatAssTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = (seconds % 60).toFixed(2);
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(5, '0')}`;
}

// 颜色转换
function hexToAssColor(hexColor) {
    const hex = hexColor.replace('#', '');
    if (hex.length === 6) {
        const r = hex.substring(0, 2);
        const g = hex.substring(2, 4);
        const b = hex.substring(4, 6);
        return `&H${b}${g}${r}&`;
    }
    return '&HFFFFFF&';
}

// 烧录字幕到视频（安全版本，修复中文路径问题）
async function burnSubtitlesToVideoSafe(videoPath, assPath, outputPath) {
    const ffmpegPath = getFFmpegPath();
    
    const absoluteVideoPath = path.resolve(videoPath);
    const absoluteAssPath = path.resolve(assPath);
    const absoluteOutputPath = path.resolve(outputPath);
    
    console.log(`🎬 烧录字幕:`);
    console.log(`   输入: ${path.basename(absoluteVideoPath)}`);
    console.log(`   字幕: ${path.basename(absoluteAssPath)}`);
    
    // 检查文件
    if (!fs.existsSync(absoluteVideoPath)) {
        console.error('❌ 输入视频不存在');
        return false;
    }
    if (!fs.existsSync(absoluteAssPath)) {
        console.error('❌ 字幕文件不存在');
        return false;
    }
    
    // 复制 ASS 到临时文件（避免中文路径问题）
    const tempAssPath = path.join(path.dirname(absoluteAssPath), 'temp_subtitle.ass');
    fs.copyFileSync(absoluteAssPath, tempAssPath);
    
    // 转换路径格式
    const assPathForFFmpeg = tempAssPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    
    const cmd = `"${ffmpegPath}" -y -i "${absoluteVideoPath}" -vf "ass='${assPathForFFmpeg}'" -c:v libx264 -preset fast -crf 23 -c:a copy "${absoluteOutputPath}"`;
    
    return new Promise((resolve) => {
        exec(cmd, { maxBuffer: 100 * 1024 * 1024, timeout: 600000 }, (error, stdout, stderr) => {
            // 清理临时文件
            if (fs.existsSync(tempAssPath)) {
                try { fs.unlinkSync(tempAssPath); } catch (e) {}
            }
            
            if (error) {
                console.error('❌ 烧录字幕失败，尝试备用方案...');
                
                // 备用方案：直接复制视频
                exec(`"${ffmpegPath}" -y -i "${absoluteVideoPath}" -c copy "${absoluteOutputPath}"`, (err2) => {
                    if (err2) {
                        console.error('❌ 备用方案也失败');
                    } else {
                        console.log('⚠️ 使用备用方案（视频无字幕）');
                    }
                    resolve(false);
                });
            } else {
                console.log('✅ 字幕烧录成功');
                resolve(true);
            }
        });
    });
}

// 保留旧函数名以兼容
async function burnSubtitlesToVideo(videoPath, assPath, outputPath) {
    return burnSubtitlesToVideoSafe(videoPath, assPath, outputPath);
}

// 处理多平台适配请求
function handleRemixAdaptPlatforms(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const data = JSON.parse(body);
            const { projectPath, videoPath, platforms } = data;
            
            if (!projectPath) {
                throw new Error('未指定项目路径');
            }
            
            if (!videoPath || !fs.existsSync(videoPath)) {
                throw new Error('视频文件不存在');
            }
            
            if (!platforms || platforms.length === 0) {
                throw new Error('请选择至少一个平台');
            }
            
            console.log(`📱 开始多平台适配: ${platforms.join(', ')}`);
            
            // 创建输出目录
            const outputDir = path.join(projectPath, 'output');
            if (!fs.existsSync(outputDir)) {
                fs.mkdirSync(outputDir, { recursive: true });
            }
            
            // 获取源视频信息
            const sourceInfo = await getVideoInfo(videoPath);
            
            // 平台规格
            const platformSpecs = {
                douyin: { width: 1080, height: 1920, name: '抖音' },
                xiaohongshu: { width: 1080, height: 1440, name: '小红书' },
                shipinhao: { width: 1920, height: 1080, name: '视频号' },
                kuaishou: { width: 1080, height: 1920, name: '快手' }
            };
            
            const outputs = {};
            
            for (const platform of platforms) {
                const spec = platformSpecs[platform];
                if (!spec) continue;
                
                const outputPath = path.join(outputDir, `${platform}_version.mp4`);
                
                console.log(`   适配 ${spec.name}: ${spec.width}x${spec.height}`);
                
                const success = await adaptVideoToPlatform(
                    videoPath,
                    outputPath,
                    spec,
                    sourceInfo
                );
                
                if (success) {
                    outputs[platform] = {
                        path: outputPath,
                        resolution: `${spec.width}x${spec.height}`,
                        fileSize: fs.existsSync(outputPath) ? fs.statSync(outputPath).size : 0
                    };
                } else {
                    outputs[platform] = { error: '适配失败' };
                }
            }
            
            console.log(`✅ 多平台适配完成`);
            
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                outputs: outputs
            }));
            
        } catch (error) {
            console.error('❌ 多平台适配失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

// 注意：getVideoInfo 函数已在第 7214 行定义，此处不再重复定义
// 该函数返回 { width, height, aspectRatio, videoType }

// 适配视频到指定平台
async function adaptVideoToPlatform(inputPath, outputPath, spec, sourceInfo) {
    const ffmpegPath = getFFmpegPath();
    
    const targetWidth = spec.width;
    const targetHeight = spec.height;
    const sourceWidth = sourceInfo.width;
    const sourceHeight = sourceInfo.height;
    
    // 计算裁剪/缩放参数
    const sourceRatio = sourceWidth / sourceHeight;
    const targetRatio = targetWidth / targetHeight;
    
    let filterStr;
    if (Math.abs(sourceRatio - targetRatio) < 0.01) {
        filterStr = `scale=${targetWidth}:${targetHeight}`;
    } else if (sourceRatio > targetRatio) {
        const newWidth = Math.floor(sourceHeight * targetRatio);
        const cropX = Math.floor((sourceWidth - newWidth) / 2);
        filterStr = `crop=${newWidth}:${sourceHeight}:${cropX}:0,scale=${targetWidth}:${targetHeight}`;
    } else {
        const newHeight = Math.floor(sourceWidth / targetRatio);
        const cropY = Math.floor((sourceHeight - newHeight) / 2);
        filterStr = `crop=${sourceWidth}:${newHeight}:0:${cropY},scale=${targetWidth}:${targetHeight}`;
    }
    
    const cmd = `"${ffmpegPath}" -y -i "${inputPath}" -vf "${filterStr}" -c:v libx264 -preset fast -crf 23 -c:a aac -b:a 128k "${outputPath}"`;
    
    return new Promise((resolve) => {
        exec(cmd, { maxBuffer: 50 * 1024 * 1024, timeout: 600000 }, (error) => {
            resolve(!error);
        });
    });
}


// 🆕 获取数字人图片
function handleLibraryDigitalHumanImage(req, res) {
    try {
        const url = new URL(req.url, `http://${req.headers.host}`);
        const imagePath = url.searchParams.get('path');
        
        if (!imagePath) {
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('Missing path parameter');
            return;
        }
        
        const fullPath = path.isAbsolute(imagePath) ? imagePath : path.join(__dirname, imagePath);
        
        if (!fs.existsSync(fullPath)) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('Image not found');
            return;
        }
        
        // 确定 MIME 类型
        const ext = path.extname(fullPath).toLowerCase();
        const mimeTypes = {
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.gif': 'image/gif',
            '.webp': 'image/webp'
        };
        const mimeType = mimeTypes[ext] || 'image/jpeg';
        
        // 读取并返回图片
        const imageBuffer = fs.readFileSync(fullPath);
        res.writeHead(200, {
            'Content-Type': mimeType,
            'Content-Length': imageBuffer.length,
            'Cache-Control': 'public, max-age=86400'
        });
        res.end(imageBuffer);
        
    } catch (error) {
        console.error('❌ 获取数字人图片失败:', error);
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Internal server error');
    }
}

// ==================== 小红书爬虫 API ====================

/**
 * 检查登录状态
 */
function handleXHSLoginStatus(req, res) {
    if (!xhsService) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: 'XHS 服务未初始化' }));
        return;
    }

    xhsService.checkLoginStatus().then(isLoggedIn => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, isLoggedIn }));
    }).catch(error => {
        console.error('检查登录状态失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    });
}

/**
 * 启动登录流程（获取二维码）
 */
function handleXHSLoginStart(req, res) {
    if (!xhsService || !xhsTaskManager) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: 'XHS 服务未初始化' }));
        return;
    }

    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
        try {
            const data = body ? JSON.parse(body) : {};

            // 创建登录任务
            const taskId = xhsTaskManager.createTask({});

            // 获取二维码
            xhsService.getLoginQRCode().then(result => {
                if (result.success) {
                    // 启动登录监听
                    xhsService.startLoginMonitor(taskId);

                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: true,
                        taskId,
                        qrcode: result.qrcode
                    }));
                } else {
                    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ success: false, message: result.error }));
                }
            }).catch(error => {
                console.error('获取二维码失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            });
        } catch (error) {
            console.error('启动登录失败:', error);
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 取消登录
 */
function handleXHSLoginCancel(req, res) {
    if (!xhsService) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: 'XHS 服务未初始化' }));
        return;
    }

    xhsService.cancelLogin().then(result => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
    }).catch(error => {
        console.error('取消登录失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    });
}

/**
 * 启动爬虫任务
 */
function handleXHSTaskStart(req, res) {
    if (!xhsService || !xhsTaskManager) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: 'XHS 服务未初始化' }));
        return;
    }

    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
        try {
            const config = JSON.parse(body);

            // 验证参数
            if (!config.keyword) {
                throw new Error('请输入搜索关键词');
            }

            // 创建任务
            const taskId = xhsTaskManager.createTask(config);

            // 异步执行任务
            xhsService.executeCrawlTask(taskId).catch(error => {
                console.error('执行爬虫任务失败:', error);
            });

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                taskId,
                message: '任务已启动'
            }));

        } catch (error) {
            console.error('启动爬虫任务失败:', error);
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 停止爬虫任务
 */
function handleXHSTaskStop(req, res) {
    if (!xhsService) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: 'XHS 服务未初始化' }));
        return;
    }

    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
        try {
            const { taskId } = JSON.parse(body);

            xhsService.stopTask(taskId).then(result => {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify(result));
            }).catch(error => {
                console.error('停止任务失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            });
        } catch (error) {
            console.error('停止任务请求失败:', error);
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 获取任务状态
 */
function handleXHSTaskStatus(req, res) {
    if (!xhsTaskManager) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: 'XHS 服务未初始化' }));
        return;
    }

    try {
        const url = new URL(req.url, `http://${req.headers.host}`);
        const taskId = url.searchParams.get('taskId');

        if (!taskId) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: '缺少 taskId 参数' }));
            return;
        }

        const task = xhsTaskManager.getTask(taskId);

        if (!task) {
            res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: '任务不存在' }));
            return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, task }));

    } catch (error) {
        console.error('获取任务状态失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    }
}

/**
 * SSE 任务进度推送
 */
function handleXHSTaskProgress(req, res) {
    if (!xhsTaskManager) {
        res.writeHead(503, { 'Content-Type': 'text/plain' });
        res.end('XHS 服务未初始化');
        return;
    }

    try {
        const url = new URL(req.url, `http://${req.headers.host}`);
        const taskId = url.searchParams.get('taskId');

        if (!taskId) {
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('缺少 taskId 参数');
            return;
        }

        // 设置 SSE 响应头
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*'
        });

        // 发送当前状态
        const task = xhsTaskManager.getTask(taskId);
        if (task) {
            res.write(`data: ${JSON.stringify(task)}\n\n`);
        }

        // 监听进度更新
        const unsubscribe = xhsTaskManager.addProgressListener(taskId, (task) => {
            try {
                res.write(`data: ${JSON.stringify(task)}\n\n`);
            } catch (error) {
                // 连接已关闭
                unsubscribe();
            }
        });

        // 客户端断开连接时取消监听
        req.on('close', () => {
            unsubscribe();
        });

        // 发送心跳
        const heartbeat = setInterval(() => {
            try {
                res.write(': heartbeat\n\n');
            } catch (error) {
                clearInterval(heartbeat);
                unsubscribe();
            }
        }, 30000);

    } catch (error) {
        console.error('任务进度推送失败:', error);
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(error.message);
    }
}

/**
 * 获取任务结果
 */
function handleXHSTaskResults(req, res) {
    if (!xhsTaskManager) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: 'XHS 服务未初始化' }));
        return;
    }

    try {
        const url = new URL(req.url, `http://${req.headers.host}`);
        const taskId = url.searchParams.get('taskId');

        if (!taskId) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: '缺少 taskId 参数' }));
            return;
        }

        const task = xhsTaskManager.getTask(taskId);

        if (!task) {
            res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: '任务不存在' }));
            return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: true, results: task.results || {} }));

    } catch (error) {
        console.error('获取任务结果失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    }
}

/**
 * 导入到素材库
 */
function handleXHSImportToLibrary(req, res) {
    if (!xhsService) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: 'XHS 服务未初始化' }));
        return;
    }

    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
        try {
            const { taskId, selections, projectPath } = JSON.parse(body);

            if (!taskId || !selections || !Array.isArray(selections)) {
                throw new Error('缺少必要参数');
            }

            xhsService.importToLibrary(taskId, selections, projectPath).then(result => {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify(result));
            }).catch(error => {
                console.error('导入素材失败:', error);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: error.message }));
            });

        } catch (error) {
            console.error('导入素材请求失败:', error);
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 提取文案 - 从小红书视频提取音频并转录文字
 */
async function handleXHSExtractText(req, res) {
    if (!xhsService || !xhsTaskManager) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: 'XHS 服务未初始化' }));
        return;
    }

    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const { taskId, selections } = JSON.parse(body);

            if (!taskId || !selections || !Array.isArray(selections)) {
                throw new Error('缺少必要参数');
            }

            // 获取任务结果
            const task = xhsTaskManager.getTask(taskId);
            if (!task || !task.results || !task.results.notes) {
                throw new Error('任务结果不存在');
            }

            const selectedNotes = task.results.notes.filter(n => selections.includes(n.id));

            // 创建临时目录用于提取和转录
            const tempDir = path.join(__dirname, 'data', 'materials', 'xhs', 'temp');
            fs.mkdirSync(tempDir, { recursive: true });

            const transcribedTexts = [];
            let hasVideoTranscription = false;

            console.log(`🎤 开始提取 ${selections.length} 个帖子的文案...`);

            // 遍历选中的笔记
            for (let i = 0; i < selections.length; i++) {
                const noteId = selections[i];
                const note = selectedNotes.find(n => n.id === noteId);
                if (!note) continue;

                console.log(`\n[${i + 1}/${selections.length}] 处理: ${note.title || '无标题'}`);

                // 检查是否有视频文件
                const videoMedia = note.media_files?.find(m => m.type === 'video');
                if (videoMedia && videoMedia.local_path && fs.existsSync(videoMedia.local_path)) {
                    console.log(`   📹 找到视频: ${path.basename(videoMedia.local_path)}`);

                    // 提取音频
                    const audioPath = path.join(tempDir, `audio_${noteId}.wav`);
                    try {
                        await extractAudioFromVideo(videoMedia.local_path, audioPath);

                        // 转录音频
                        const outputDir = path.join(tempDir, `transcribe_${noteId}`);
                        fs.mkdirSync(outputDir, { recursive: true });

                        const transcribeResult = await transcribeWithFasterWhisper(audioPath, outputDir, 'zh', {});

                        if (transcribeResult && transcribeResult.success && transcribeResult.text) {
                            transcribedTexts.push({
                                noteId: note.id,
                                title: note.title,
                                text: transcribeResult.text,
                                source: 'video_transcription'
                            });
                            hasVideoTranscription = true;
                            console.log(`   ✅ 转录成功: ${transcribeResult.text.substring(0, 50)}...`);
                        } else {
                            console.log(`   ⚠️ 转录失败，使用原标题和描述`);
                            // 转录失败，使用原标题和描述作为备用
                            transcribedTexts.push({
                                noteId: note.id,
                                title: note.title,
                                text: `${note.title || ''} ${note.desc || ''}`,
                                source: 'note_text'
                            });
                        }
                    } catch (err) {
                        console.log(`   ⚠️ 音频处理失败: ${err.message}，使用原标题和描述`);
                        transcribedTexts.push({
                            noteId: note.id,
                            title: note.title,
                            text: `${note.title || ''} ${note.desc || ''}`,
                            source: 'note_text'
                        });
                    }
                } else {
                    console.log(`   📄 无视频文件，使用原标题和描述`);
                    // 没有视频文件，使用原标题和描述
                    transcribedTexts.push({
                        noteId: note.id,
                        title: note.title,
                        text: `${note.title || ''} ${note.desc || ''}`,
                        source: 'note_text'
                    });
                }
            }

            // 合并所有转录文本
            let combinedText = '';
            for (const item of transcribedTexts) {
                if (item.title) {
                    combinedText += `【${item.title}】\n`;
                }
                combinedText += `${item.text}\n\n`;
            }

            // 清理文案
            combinedText = combinedText
                .replace(/\n{3,}/g, '\n\n')  // 多个空行压缩为两个
                .trim();

            console.log(`\n✅ 文案提取完成: ${combinedText.length} 字, 来源: ${hasVideoTranscription ? '视频转录' : '帖子文本'}`);

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                text: combinedText,
                sourceCount: selections.length,
                hasVideoTranscription: hasVideoTranscription
            }));

        } catch (error) {
            console.error('提取文案请求失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 文案切分 API
 */
async function handleTextSplit(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', () => {
        try {
            const { text, options = {} } = JSON.parse(body);

            if (!text) {
                throw new Error('请提供要切分的文案');
            }

            // 配置选项
            const config = {
                strategy: options.strategy || 'smart',        // smart, sentence, fixed, semantic
                maxSegmentLength: options.maxSegmentLength || 200,
                minSegmentLength: options.minSegmentLength || 30,
                targetSegmentLength: options.targetSegmentLength || 100,
                totalDuration: options.totalDuration || 30,
                speakingRate: options.speakingRate || 4    // characters per second
            };

            console.log(`📝 文案切分: ${text.length} 字, 策略: ${config.strategy}`);

            // 创建切分器并切分
            const splitter = new TextSplitter(config);
            const segments = splitter.split(text);

            // 计算时间轴
            const segmentsWithTiming = splitter.calculateSegmentTiming(segments, config.totalDuration, config.speakingRate);

            // 格式化输出
            let output;
            let outputFormat = options.outputFormat || 'json';

            if (outputFormat === 'srt') {
                output = {
                    format: 'srt',
                    content: splitter.toSRT(segmentsWithTiming),
                    segmentCount: segments.length,
                    totalDuration: segmentsWithTiming[segmentsWithTiming.length - 1]?.endTime || 0
                };
            } else {
                output = {
                    format: 'json',
                    segmentCount: segments.length,
                    totalDuration: segmentsWithTiming[segmentsWithTiming.length - 1]?.endTime || 0,
                    segments: segmentsWithTiming
                };
            }

            console.log(`✅ 切分完成: ${segments.length} 个片段, 总时长: ${output.totalDuration}秒`);

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                result: output
            }));

        } catch (error) {
            console.error('文案切分失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, message: error.message }));
        }
    });
}

/**
 * 获取素材库列表
 */
function handleXHSLibraryList(req, res) {
    if (!xhsService) {
        res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: 'XHS 服务未初始化' }));
        return;
    }

    xhsService.getLibraryList().then(result => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
    }).catch(error => {
        console.error('获取素材库列表失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, message: error.message }));
    });
}

/**
 * 获取素材库文件
 */
function handleXHSLibraryFile(req, res) {
    if (!xhsService) {
        res.writeHead(503, { 'Content-Type': 'text/plain' });
        res.end('XHS 服务未初始化');
        return;
    }

    try {
        const filePath = req.url.split('/api/xhs/library/file/')[1];

        if (!filePath) {
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('Missing file path');
            return;
        }

        // 解码 URL 编码的文件名（处理中文等特殊字符）
        // 首先尝试标准 UTF-8 解码
        let decodedPath = filePath;
        try {
            decodedPath = decodeURIComponent(filePath);
        } catch (e) {
            // UTF-8 解码失败，可能是 GBK 编码（Windows 中文系统）
            try {
                // 将 %XX 格式的编码逐个转换为字节，然后用 iconv-lite 解码
                // 但需要保留路径中的非编码部分
                const parts = [];
                let i = 0;
                while (i < filePath.length) {
                    if (filePath[i] === '%' && i + 2 < filePath.length) {
                        // 这是一个 URL 编码字符
                        const hex = filePath.substr(i + 1, 2);
                        if (hex.match(/^[0-9A-Fa-f]{2}$/)) {
                            parts.push(parseInt(hex, 16));
                            i += 3;
                        } else {
                            // 不是有效的编码，保留原字符
                            parts.push(filePath[i].charCodeAt(0));
                            i++;
                        }
                    } else {
                        // 普通字符（ASCII）
                        parts.push(filePath[i].charCodeAt(0));
                        i++;
                    }
                }

                // 尝试用 GBK 解码整个字节序列
                const buffer = Buffer.from(parts);
                decodedPath = iconv.decode(buffer, 'gbk');
                console.log('GBK 解码后的路径:', decodedPath);
            } catch (e2) {
                console.warn('GBK 解码也失败，使用原始路径:', e2.message);
                decodedPath = filePath;
            }
        }

        const fullPath = xhsService.getLibraryFile(decodedPath);

        if (!fullPath || !fs.existsSync(fullPath)) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('File not found');
            return;
        }

        // 确定文件类型
        const ext = path.extname(fullPath).toLowerCase();
        const mimeTypes = {
            '.mp4': 'video/mp4',
            '.mov': 'video/quicktime',
            '.avi': 'video/x-msvideo',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.gif': 'image/gif',
            '.webp': 'image/webp'
        };
        const mimeType = mimeTypes[ext] || 'application/octet-stream';

        const stat = fs.statSync(fullPath);
        const fileStream = fs.createReadStream(fullPath);

        res.writeHead(200, {
            'Content-Type': mimeType,
            'Content-Length': stat.size,
            'Cache-Control': 'public, max-age=86400'
        });

        fileStream.pipe(res);

    } catch (error) {
        console.error('获取文件失败:', error);
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Internal server error');
    }
}

/**
 * 获取爬虫下载的原始文件（未导入素材库）
 */
function handleXHSCrawlerFile(req, res) {
    try {
        const filePath = req.url.split('/api/xhs/crawler/file/')[1];

        if (!filePath) {
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('Missing file path');
            return;
        }

        // 解码 URL 编码的文件名（处理中文等特殊字符）
        // 首先尝试标准 UTF-8 解码
        let decodedPath = filePath;
        try {
            decodedPath = decodeURIComponent(filePath);
        } catch (e) {
            // UTF-8 解码失败，可能是 GBK 编码（Windows 中文系统）
            try {
                // 将 %XX 格式的编码逐个转换为字节，然后用 iconv-lite 解码
                // 但需要保留路径中的非编码部分
                const parts = [];
                let i = 0;
                while (i < filePath.length) {
                    if (filePath[i] === '%' && i + 2 < filePath.length) {
                        // 这是一个 URL 编码字符
                        const hex = filePath.substr(i + 1, 2);
                        if (hex.match(/^[0-9A-Fa-f]{2}$/)) {
                            parts.push(parseInt(hex, 16));
                            i += 3;
                        } else {
                            // 不是有效的编码，保留原字符
                            parts.push(filePath[i].charCodeAt(0));
                            i++;
                        }
                    } else {
                        // 普通字符（ASCII）
                        parts.push(filePath[i].charCodeAt(0));
                        i++;
                    }
                }

                // 尝试用 GBK 解码整个字节序列
                const buffer = Buffer.from(parts);
                decodedPath = iconv.decode(buffer, 'gbk');
                console.log('GBK 解码后的路径:', decodedPath);
            } catch (e2) {
                console.warn('GBK 解码也失败，使用原始路径:', e2.message);
                decodedPath = filePath;
            }
        }

        // 爬虫文件存储在 GetCreator/creator_resource/xhs 目录
        const crawlerBaseDir = path.join(__dirname, 'GetCreator', 'creator_resource', 'xhs');
        const fullPath = path.join(__dirname, decodedPath);

        // 安全检查：确保文件路径在允许的目录内
        const relativePath = path.relative(crawlerBaseDir, fullPath);
        if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end('Access denied');
            return;
        }

        if (!fs.existsSync(fullPath)) {
            res.writeHead(404, { 'Content-Type': 'text/plain' });
            res.end('File not found');
            return;
        }

        // 确定文件类型
        const ext = path.extname(fullPath).toLowerCase();
        const mimeTypes = {
            '.mp4': 'video/mp4',
            '.mov': 'video/quicktime',
            '.avi': 'video/x-msvideo',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.gif': 'image/gif',
            '.webp': 'image/webp'
        };
        const mimeType = mimeTypes[ext] || 'application/octet-stream';

        const stat = fs.statSync(fullPath);
        const fileStream = fs.createReadStream(fullPath);

        res.writeHead(200, {
            'Content-Type': mimeType,
            'Content-Length': stat.size,
            'Cache-Control': 'public, max-age=86400'
        });

        fileStream.pipe(res);

    } catch (error) {
        console.error('获取爬虫文件失败:', error);
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Internal server error');
    }
}

// ==================== 爆款内容混剪器 API 处理函数 (Hot Content Mixer) ====================

/**
 * 调用 Python hot_content_mixer API
 */
async function callHotMixerAPI(endpoint, data = {}) {
    const axios = require('axios');
    const pythonPort = 8766; // FastAPI 端口

    try {
        const response = await axios.post(`http://localhost:${pythonPort}${endpoint}`, data, {
            headers: { 'Content-Type': 'application/json' },
            timeout: 300000 // 5分钟超时
        });
        return response.data;
    } catch (error) {
        console.error(`调用 HotMixer API 失败 (${endpoint}):`, error.message);
        throw error;
    }
}

/**
 * 搜索爆款笔记 - 使用小红书爬虫服务数据（与素材库共享数据源）
 */
async function handleHotMixerSearchHot(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const { keyword, limit = 20, min_likes = 1000, use_cache = true } = JSON.parse(body || '{}');

            if (!keyword) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少关键词参数' }));
                return;
            }

            console.log(`[HotMixer] 开始搜索爆款笔记: ${keyword} (最小点赞数: ${min_likes})`);

            const path = require('path');
            const fs = require('fs');

            // 从小红书素材库读取数据（与素材库使用同一数据源）
            const xhsLibraryPath = path.join(__dirname, 'data', 'materials', 'xhs', 'library', 'index.json');

            if (!fs.existsSync(xhsLibraryPath)) {
                console.warn('[HotMixer] 小红书素材库不存在，请先使用小红书爬虫搜索并导入素材');
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    data: {
                        notes: [],
                        totalNotes: 0,
                        message: '素材库为空，请先使用"小红书爬虫"功能搜索并下载内容'
                    }
                }));
                return;
            }

            // 读取小红书素材库
            const xhsData = JSON.parse(fs.readFileSync(xhsLibraryPath, 'utf-8'));
            const xhsItems = Array.isArray(xhsData) ? xhsData : [];

            console.log(`[HotMixer] 素材库共有 ${xhsItems.length} 个素材`);

            // 转换并筛选符合条件的笔记
            const notes = [];
            const keywordLower = keyword.toLowerCase();

            for (const item of xhsItems) {
                // 只处理视频素材
                if (item.type !== 'video') continue;

                // 关键词匹配：搜索标题、描述或元数据中的关键词
                const title = (item.title || '').toLowerCase();
                const desc = (item.desc || '').toLowerCase();
                const metadataKeyword = (item.metadata?.keyword || '').toLowerCase();

                if (!title.includes(keywordLower) &&
                    !desc.includes(keywordLower) &&
                    !metadataKeyword.includes(keywordLower)) {
                    continue;
                }

                // 获取点赞数（优先使用 liked_count，回退到 likes）
                const likedCount = parseInt(item.liked_count || item.likes || item.metadata?.liked_count || 0) || 0;
                const collectedCount = parseInt(item.collected_count || item.collects || item.metadata?.collected_count || 0) || 0;
                const commentCount = parseInt(item.comment_count || item.comments || item.metadata?.comment_count || 0) || 0;

                // 筛选高互动内容
                if (likedCount >= min_likes || (likedCount + collectedCount + commentCount) >= min_likes) {
                    notes.push({
                        note_id: item.note_id || item.id || '',
                        title: item.title || '',
                        desc: item.desc || '',
                        liked_count: likedCount,
                        collected_count: collectedCount,
                        comment_count: commentCount,
                        share_count: parseInt(item.share_count || item.shares || 0) || 0,
                        nickname: item.author_name || item.nickname || '',
                        avatar: item.avatar || '',
                        note_url: item.note_url || item.url || '',
                        type: 'video',
                        video_url: item.url || '',  // 小红书原始视频 URL
                        local_video_path: item.file_path || '',  // 本地下载路径
                        cover_url: item.thumbnail || item.cover || ''
                    });
                }
            }

            console.log(`[HotMixer] 找到 ${notes.length} 条符合条件的笔记`);

            // 按互动量排序
            notes.sort((a, b) => (b.liked_count + b.collected_count + b.comment_count) - (a.liked_count + a.collected_count + a.comment_count));

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                data: {
                    notes: notes.slice(0, limit),
                    totalNotes: notes.length
                }
            }));

        } catch (error) {
            console.error('搜索爆款笔记失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

/**
 * 提取文案（ASR）- 使用本地 transcribe.py
 */
async function handleHotMixerExtractScript(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const { video_path, language = 'zh', extract_keywords = true } = JSON.parse(body || '{}');
            if (!video_path) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少 video_path 参数' }));
                return;
            }

            // 创建临时输出目录
            const tempDir = path.join(__dirname, 'temp', 'asr');
            if (!fs.existsSync(tempDir)) {
                fs.mkdirSync(tempDir, { recursive: true });
            }

            // 处理视频路径
            console.log('🎥 原始视频路径:', video_path);
            let actualVideoPath = video_path;
            let tempVideoFile = null;

            // 情况1：API路径 /api/xhs/library/file/videos/xxx.mp4
            if (video_path.startsWith('/api/xhs/library/file/videos/')) {
                const filename = video_path.split('/').pop();
                actualVideoPath = path.join(__dirname, 'data', 'materials', 'xhs', 'library', 'videos', decodeURIComponent(filename));
                console.log('📂 转换为实际路径:', actualVideoPath);
            }
            // 情况2：绝对路径且包含中文 - 需要复制到临时文件
            else if (video_path.includes(':') && /[\u4e00-\u9fa5]/.test(video_path)) {
                // 已经是绝对路径，但包含中文
                if (!fs.existsSync(video_path)) {
                    throw new Error(`视频文件不存在: ${video_path}`);
                }
                tempVideoFile = path.join(tempDir, 'temp_video_' + Date.now() + '.mp4');
                console.log('📋 复制视频到临时文件（处理中文路径）');
                console.log('  源文件:', video_path);
                console.log('  目标文件:', tempVideoFile);
                fs.copyFileSync(video_path, tempVideoFile);
                actualVideoPath = tempVideoFile;
            }
            // 情况3：其他路径 - 直接检查文件是否存在，如果不存在尝试从data目录查找
            else {
                // 检查文件是否存在
                if (!fs.existsSync(video_path)) {
                    console.log('⚠️ 文件不存在，尝试从data目录查找');
                    // 可能是相对路径，尝试添加data目录前缀
                    const altPath = path.join(__dirname, 'data', 'materials', 'xhs', 'library', 'videos', path.basename(video_path));
                    if (fs.existsSync(altPath)) {
                        actualVideoPath = altPath;
                        console.log('✅ 找到文件:', actualVideoPath);
                    } else {
                        throw new Error(`视频文件不存在: ${video_path}`);
                    }
                }
                // 如果包含中文，复制到临时文件
                if (/[\u4e00-\u9fa5]/.test(actualVideoPath)) {
                    tempVideoFile = path.join(tempDir, 'temp_video_' + Date.now() + '.mp4');
                    console.log('📋 复制视频到临时文件（中文路径）');
                    fs.copyFileSync(actualVideoPath, tempVideoFile);
                    actualVideoPath = tempVideoFile;
                }
            }

            // 调用本地 transcribe.py
            const transcribePath = path.join(__dirname, 'transcribe.py');
            const command = `python "${transcribePath}" "${actualVideoPath}" "${tempDir}" --language ${language}`;

            console.log('🎤 执行 ASR:', command);
            const { stdout, stderr } = await execPromise(command);

            // 清理临时文件
            if (tempVideoFile && fs.existsSync(tempVideoFile)) {
                try {
                    fs.unlinkSync(tempVideoFile);
                    console.log('🗑️ 已清理临时视频文件');
                } catch (e) {
                    console.warn('⚠️ 清理临时文件失败:', e.message);
                }
            }

            // 解析结果
            const result = JSON.parse(stdout);

            if (result.success) {
                // 提取关键词（简单实现：按频率提取）
                let keywords = [];
                if (extract_keywords && result.text) {
                    // 简单分词并统计词频
                    const words = result.text.split(/[\s,。！？.!?]+/).filter(w => w.length >= 2);
                    const wordCount = {};
                    words.forEach(w => wordCount[w] = (wordCount[w] || 0) + 1);
                    keywords = Object.entries(wordCount)
                        .sort((a, b) => b[1] - a[1])
                        .slice(0, 10)
                        .map(([word]) => word);
                }

                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    data: {
                        full_text: result.text || '',
                        keywords: keywords,
                        segments: result.words || [],
                        language: result.language,
                        duration: result.duration,
                        srt_path: result.srt_path,
                        ass_path: result.ass_path
                    }
                }));
            } else {
                throw new Error(result.error || 'ASR 转录失败');
            }
        } catch (error) {
            console.error('提取文案失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

/**
 * 选择视频片段 - 使用本地素材库
 */
async function handleHotMixerSelectVideos(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const { tags, category, target_duration = 30, max_clips = 10, script_text } = JSON.parse(body || '{}');

            // 读取素材库索引
            const indexPath = path.join(MATERIALS_ROOT, 'segments', '_index.json');

            let allSegments = [];

            // 加载主素材库
            if (fs.existsSync(indexPath)) {
                const data = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                allSegments = data.items || [];
            }

            // 加载小红书素材库
            const xhsLibraryPath = path.join(__dirname, 'data', 'materials', 'xhs', 'library', 'index.json');
            if (fs.existsSync(xhsLibraryPath)) {
                try {
                    const xhsData = JSON.parse(fs.readFileSync(xhsLibraryPath, 'utf-8'));
                    const xhsItems = Array.isArray(xhsData) ? xhsData : (xhsData.items || []);
                    allSegments = allSegments.concat(xhsItems);
                } catch (e) {
                    console.log('⚠️ 加载小红书素材库失败:', e.message);
                }
            }

            if (allSegments.length === 0) {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: true,
                    data: {
                        clips: [],
                        total_duration: 0,
                        message: '素材库为空，请先上传并分析视频'
                    }
                }));
                return;
            }

            // 随机选择片段（简化版本）
            const shuffled = [...allSegments].sort(() => Math.random() - 0.5);

            // 按目标时长选择片段
            let selectedClips = [];
            let totalDuration = 0;

            for (const segment of shuffled) {
                if (selectedClips.length >= max_clips) break;

                const clipDuration = segment.duration || 0;
                if (totalDuration + clipDuration <= target_duration * 1.2) { // 允许超出20%
                    selectedClips.push({
                        path: segment.path || segment.video_path,
                        duration: clipDuration,
                        id: segment.id,
                        thumbnail: segment.thumbnail
                    });
                    totalDuration += clipDuration;
                }

                if (totalDuration >= target_duration * 0.8) break; // 达到80%即可
            }

            // 如果时长不足，循环使用片段
            if (totalDuration < target_duration * 0.5 && selectedClips.length > 0) {
                const loopCount = Math.ceil((target_duration - totalDuration) / totalDuration);
                for (let i = 0; i < loopCount && selectedClips.length < max_clips; i++) {
                    const clip = { ...selectedClips[i % selectedClips.length] };
                    clip.loop = true;
                    selectedClips.push(clip);
                    totalDuration += clip.duration;
                }
            }

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                data: {
                    clips: selectedClips,
                    total_duration: totalDuration,
                    target_duration: target_duration
                }
            }));
        } catch (error) {
            console.error('选择视频失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

/**
 * 合并内容 - 使用本地 FFmpeg
 */
async function handleHotMixerMerge(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const { video_clips, script_data, bgm_name = '', bgm_volume = 0.25, transition = 'fade', add_subtitles = true, subtitle_style } = JSON.parse(body || '{}');

            if (!video_clips || video_clips.length === 0) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少 video_clips 参数' }));
                return;
            }

            // 创建输出目录
            const outputDir = path.join(__dirname, 'output', 'hot-mixer');
            if (!fs.existsSync(outputDir)) {
                fs.mkdirSync(outputDir, { recursive: true });
            }

            const timestamp = Date.now();
            const mergedPath = path.join(outputDir, `merged_${timestamp}.mp4`);
            const subtitledPath = path.join(outputDir, `final_${timestamp}.mp4`);

            // 准备视频片段
            const preparedClips = [];
            for (const clip of video_clips) {
                const clipPath = clip.path;
                if (!fs.existsSync(clipPath)) {
                    console.warn(`⚠️ 片段不存在: ${clipPath}`);
                    continue;
                }

                // 如果需要循环，使用 FFmpeg 处理
                if (clip.loop) {
                    const processedPath = path.join(outputDir, `clip_loop_${preparedClips.length}_${timestamp}.mp4`);
                    const ffmpegPath = getFFmpegPath();
                    await execPromise(`"${ffmpegPath}" -stream_loop 2 -i "${clipPath}" -c:v libx264 -c:a aac -y "${processedPath}"`);
                    preparedClips.push({ path: processedPath, duration: clip.duration });
                } else {
                    preparedClips.push({ path: clipPath, duration: clip.duration });
                }
            }

            if (preparedClips.length === 0) {
                throw new Error('没有有效的视频片段');
            }

            // 合并视频片段
            console.log('🎬 合并视频片段...');
            await mergeVideoClips(preparedClips, mergedPath, transition);

            // 添加字幕
            let finalPath = mergedPath;
            if (add_subtitles && script_data && (script_data.full_text || (script_data.segments && script_data.segments.length > 0))) {
                console.log('📝 添加字幕...');

                // 生成 SRT 字幕文件
                const srtPath = path.join(outputDir, `subtitle_${timestamp}.srt`);
                const segments = script_data.segments || script_data.words || [];

                if (segments.length > 0) {
                    // 使用时间戳生成 SRT
                    let srtContent = '';
                    segments.forEach((seg, i) => {
                        const startTime = formatSRTTime(seg.start);
                        const endTime = formatSRTTime(seg.end);
                        srtContent += `${i + 1}\n${startTime} --> ${endTime}\n${seg.text}\n\n`;
                    });
                    fs.writeFileSync(srtPath, srtContent, 'utf-8');
                } else if (script_data.full_text) {
                    // 整体字幕（整个视频）
                    const srtContent = `1\n00:00:00,000 --> 00:10:00,000\n${script_data.full_text}\n\n`;
                    fs.writeFileSync(srtPath, srtContent, 'utf-8');
                }

                // 添加字幕到视频 - 🔧 字体大小统一为 12
                const ffmpegPath = getFFmpegPath();
                const subtitleCmd = `"${ffmpegPath}" -i "${mergedPath}" -vf "subtitles='${srtPath}':force_style='FontSize=12,PrimaryColour=&HFFFFFF&,OutlineColour=&H000000&,BorderStyle=1,Outline=1'" -c:a copy -y "${subtitledPath}"`;
                await execPromise(subtitleCmd);

                finalPath = subtitledPath;
            }

            // 添加 BGM（如果需要）
            if (bgm_name) {
                console.log('🎵 添加 BGM...');
                const bgmPath = path.join(__dirname, 'bgm', `${bgm_name}.mp3`);
                if (fs.existsSync(bgmPath)) {
                    const withBgmPath = path.join(outputDir, `with_bgm_${timestamp}.mp4`);
                    const ffmpegPath = getFFmpegPath();

                    // 获取视频时长
                    const ffprobePath = path.join(__dirname, '..', 'ffmpeg-binary', 'bin', 'ffprobe.exe');
                    const { stdout: probeOut } = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${finalPath}"`);
                    const videoDuration = parseFloat(probeOut.trim()) || 30;

                    // 混合音频
                    const mixCmd = `"${ffmpegPath}" -i "${finalPath}" -stream_loop -1 -i "${bgmPath}" -filter_complex "[1:a]volume=${bgm_volume}[bgm];[0:a][bgm]amix=inputs=2:duration=first:dropout_transition=2" -c:v copy -y "${withBgmPath}"`;
                    await execPromise(mixCmd);
                    finalPath = withBgmPath;
                }
            }

            // 获取输出视频信息
            const ffprobePath = path.join(__dirname, '..', 'ffmpeg-binary', 'bin', 'ffprobe.exe');
            let duration = 0;
            try {
                const { stdout } = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${finalPath}"`);
                duration = parseFloat(stdout.trim()) || 0;
            } catch (e) {
                console.warn('⚠️ 无法获取视频时长');
            }

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                data: {
                    output_path: finalPath,
                    duration: duration,
                    clips_count: preparedClips.length,
                    subtitles_added: add_subtitles
                }
            }));
        } catch (error) {
            console.error('合并内容失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

// ==================== 增强版合并函数 ====================

/**
 * 合并内容 - 增强版
 * 集成 PyCaps 配音、动态字幕、智能转场和自动发布
 */
async function handleHotMixerMergeEnhanced(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const {
                video_clips,
                script_data,
                bgm_name = '',
                bgm_volume = 0.25,
                transition = 'auto',
                content_type = 'general',
                add_subtitles = true,
                subtitle_style = 'xiaohongshu',
                use_pycaps = true,
                pycaps_style = 'xiaohongshu',
                pycaps_language = 'zh-cn',
                pycaps_ai_tagging = true,
                add_voiceover = false,
                tts_service = 'paddlespeech',  // 🔧 FIX: 默认使用 PaddleSpeech
                voice_name = 'female'  // 🔧 FIX: 默认女声
            } = JSON.parse(body || '{}');

            if (!video_clips || video_clips.length === 0) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少 video_clips 参数' }));
                return;
            }

            console.log('');
            console.log('========================================');
            console.log('🎬 爆款内容混剪 - 增强版');
            console.log('========================================');
            console.log(`📹 片段数量: ${video_clips.length}`);
            console.log(`🎨 转场效果: ${transition}`);
            console.log(`📝 字幕: ${add_subtitles ? (use_pycaps ? 'PyCaps动态' : 'FFmpeg静态') : '无'}`);
            console.log(`🎤 配音: ${add_voiceover ? tts_service : '无'}`);
            console.log(`🎵 BGM: ${bgm_name || '无'}`);
            console.log('');

            const outputDir = path.join(__dirname, 'output', 'hot-mixer');
            if (!fs.existsSync(outputDir)) {
                fs.mkdirSync(outputDir, { recursive: true });
            }

            const timestamp = Date.now();
            const mergedPath = path.join(outputDir, `merged_${timestamp}.mp4`);
            const voiceoverPath = path.join(outputDir, `voiceover_${timestamp}.mp3`);
            const withVoicePath = path.join(outputDir, `with_voice_${timestamp}.mp4`);
            const subtitledPath = path.join(outputDir, `subtitled_${timestamp}.mp4`);
            const finalPath = path.join(outputDir, `final_${timestamp}.mp4`);

            // 步骤1: 生成配音（如果需要）- 必须先生成配音才能知道目标时长
            let voiceoverDuration = 0;
            if (add_voiceover && script_data && script_data.full_text) {
                console.log('🎤 步骤1: 生成配音...');
                try {
                    console.log(`   文本: ${script_data.full_text.substring(0, 50)}...`);
                    console.log(`   TTS服务: ${tts_service}`);
                    console.log(`   声音: ${voice_name}`);
                    console.log(`   输出路径: ${voiceoverPath}`);

                    // 🔧 FIX: 强制使用 PaddleSpeech，参考混剪真人视频实现
                    const tempDir = path.dirname(voiceoverPath);
                    const timestamp = Date.now();
                    const voiceoverResult = await generateVoiceover(
                        script_data.full_text,
                        tempDir,
                        timestamp,
                        {
                            ttsService: 'paddlespeech',
                            paddleVoice: voice_name || 'female',
                            voiceSpeed: 1.0
                        }
                    );

                    // generateVoiceover 返回 WAV 文件，需要转换为 MP3
                    const wavPath = voiceoverResult.audioPath;

                    if (!fs.existsSync(wavPath)) {
                        throw new Error(`配音文件未生成: ${wavPath}`);
                    }

                    console.log(`   ✓ PaddleSpeech WAV 生成成功: ${wavPath}`);

                    // 转换为 MP3
                    const ffmpegPath = getFFmpegPath();
                    const cmd = `"${ffmpegPath}" -i "${wavPath}" -codec:a libmp3lame -qscale:a 2 -y "${voiceoverPath}"`;
                    await execPromise(cmd);

                    // 清理临时 WAV 文件
                    try { fs.unlinkSync(wavPath); } catch (e) {}

                    // 验证 MP3 文件
                    if (!fs.existsSync(voiceoverPath)) {
                        throw new Error(`MP3 转换失败: ${voiceoverPath}`);
                    }

                    const stats = fs.statSync(voiceoverPath);
                    console.log(`   ✓ MP3 转换成功 (${(stats.size / 1024).toFixed(2)} KB)`);

                    // 获取配音时长
                    voiceoverDuration = await getAudioDuration(voiceoverPath);
                    console.log(`   ✓ 配音时长: ${voiceoverDuration.toFixed(2)}秒`);
                    console.log(`✅ 配音生成完成`);
                } catch (error) {
                    console.error(`⚠️ 配音失败: ${error.message}`);
                    console.error(`   详细错误: ${error.stack}`);
                    // 配音失败不影响后续流程，使用默认时长
                    voiceoverDuration = 0;
                }
            }

            // 步骤2: 准备视频片段 - 根据配音时长计算每个片段的目标时长
            console.log('📦 步骤2: 准备视频片段...');
            const preparedClips = [];

            // 计算每个片段的目标时长
            let clipDuration = 5;  // 默认5秒
            if (voiceoverDuration > 0) {
                // 如果有配音，平均分配时长给每个片段
                clipDuration = voiceoverDuration / video_clips.length;
                console.log(`   配音时长 ${voiceoverDuration.toFixed(2)}秒 ÷ ${video_clips.length} 个片段 = 每片段 ${clipDuration.toFixed(2)}秒`);
            }

            for (let i = 0; i < video_clips.length; i++) {
                const clip = video_clips[i];
                if (!fs.existsSync(clip.path)) {
                    console.warn(`⚠️ 片段不存在: ${clip.path}`);
                    continue;
                }

                let clipTransition = transition;
                if (transition === 'auto') {
                    clipTransition = selectTransitionByContent(i, video_clips.length, content_type);
                }

                preparedClips.push({
                    path: clip.path,
                    transition: clipTransition,
                    duration: clipDuration  // 使用计算出的目标时长
                });

                console.log(`  ✓ 片段 ${i + 1}: ${path.basename(clip.path)} (时长: ${clipDuration.toFixed(2)}秒, 转场: ${clipTransition || '无'})`);
            }

            if (preparedClips.length === 0) {
                throw new Error('没有有效的视频片段');
            }

            // 步骤3: 合并视频片段
            console.log('🎬 步骤3: 合并视频片段...');
            await mergeVideoClips(preparedClips.map(c => ({ path: c.path, duration: c.duration })), mergedPath, transition);
            console.log(`✅ 视频合并完成`);

            let currentVideoPath = mergedPath;

            // 步骤4: 添加配音到视频（如果已生成）
            if (add_voiceover && voiceoverDuration > 0 && fs.existsSync(voiceoverPath)) {
                console.log('🎤 步骤4: 添加配音到视频...');
                try {
                    await addVoiceoverToVideo(currentVideoPath, voiceoverPath, withVoicePath);
                    currentVideoPath = withVoicePath;
                    console.log(`✅ 配音已添加`);
                } catch (error) {
                    console.error(`⚠️ 添加配音失败: ${error.message}`);
                    // 添加配音失败不影响后续流程
                }
            }

            // 步骤5: 添加字幕
            if (add_subtitles && script_data) {
                console.log('📝 步骤5: 添加字幕...');

                // 🔧 FIX: 确保有字幕数据
                let subtitleSegments = script_data.segments || [];

                // 如果没有 segments 但有 full_text，生成简单的字幕
                if (subtitleSegments.length === 0 && script_data.full_text) {
                    console.log('   ⚠️ 没有字幕片段，使用完整文本生成字幕');
                    subtitleSegments = [{
                        start: 0,
                        end: 10,
                        text: script_data.full_text
                    }];
                }

                console.log(`   字幕片段数: ${subtitleSegments.length}`);

                if (use_pycaps && subtitleSegments.length > 0) {
                    try {
                        const pycapsResult = await generatePyCapsSubtitles(currentVideoPath, subtitledPath, {
                            style: pycaps_style,
                            language: pycaps_language,
                            aiTagging: pycaps_ai_tagging,
                            subtitleData: subtitleSegments
                        });

                        if (pycapsResult.success) {
                            currentVideoPath = subtitledPath;
                            console.log(`✅ PyCaps 字幕添加成功`);
                        } else {
                            throw new Error('PyCaps 失败');
                        }
                    } catch (error) {
                        console.error(`⚠️ PyCaps 失败，回退到 FFmpeg`);
                        await addFFmpegSubtitlesEnhanced(currentVideoPath, subtitledPath, { segments: subtitleSegments, full_text: script_data.full_text }, subtitle_style);
                        currentVideoPath = subtitledPath;
                    }
                } else {
                    await addFFmpegSubtitlesEnhanced(currentVideoPath, subtitledPath, { segments: subtitleSegments, full_text: script_data.full_text }, subtitle_style);
                    currentVideoPath = subtitledPath;
                }
            }

            // 步骤6: 添加 BGM
            if (bgm_name) {
                console.log('🎵 步骤6: 添加 BGM...');
                const bgmPath = path.join(__dirname, 'bgm', `${bgm_name}.mp3`);
                if (fs.existsSync(bgmPath)) {
                    await addBGMToVideoEnhanced(currentVideoPath, bgmPath, finalPath, bgm_volume);
                    currentVideoPath = finalPath;
                    console.log(`✅ BGM 添加成功`);
                }
            }

            // 获取视频信息
            const videoInfo = await getVideoInfoEnhanced(currentVideoPath);

            console.log('');
            console.log('✅ 视频生成完成！');
            console.log(`📹 输出: ${currentVideoPath}`);
            console.log(`⏱️ 时长: ${videoInfo.duration.toFixed(2)}秒`);
            console.log('');

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                data: {
                    output_path: currentVideoPath,
                    duration: videoInfo.duration,
                    width: videoInfo.width,
                    height: videoInfo.height,
                    clips_count: preparedClips.length,
                    subtitles_added: add_subtitles,
                    voiceover_added: add_voiceover,
                    bgm_added: !!bgm_name,
                    transitions_used: preparedClips.map(c => c.transition).filter(Boolean)
                }
            }));

        } catch (error) {
            console.error('❌ 视频生成失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

// 辅助函数：智能选择转场
function selectTransitionByContent(clipIndex, totalClips, contentType) {
    const transitions = {
        'product': ['fade', 'dissolve'],
        'action': ['wipeleft', 'wiperight'],
        'tutorial': ['fade'],
        'general': ['fade', 'wipeleft']
    };

    const available = transitions[contentType] || transitions['general'];
    if (clipIndex === 0) return null;
    if (clipIndex === totalClips - 1) return 'fade';
    return available[clipIndex % available.length];
}

// 辅助函数：生成配音
async function generateVoiceoverEnhanced(text, outputPath, service, voiceName) {
    console.log(`   🎤 使用 ${service} TTS 生成配音...`);

    if (service === 'edge') {
        const edgeTtsPath = path.join(__dirname, 'edge-tts-enhanced.js');
        return new Promise((resolve, reject) => {
            const proc = spawn('node', [edgeTtsPath, '--text', text, '--voice', voiceName, '--output', outputPath]);

            proc.on('close', (code) => {
                if (code === 0) {
                    console.log(`   ✓ Edge TTS 配音生成成功: ${outputPath}`);
                    resolve();
                } else {
                    reject(new Error('Edge TTS 失败'));
                }
            });

            proc.on('error', (err) => {
                reject(new Error(`Edge TTS 进程错误: ${err.message}`));
            });
        });
    } else if (service === 'paddle' || service === 'paddlespeech') {
        // 🔧 FIX: 使用与混剪真人视频相同的 PaddleSpeech 实现
        console.log(`   🎙️ 使用 PaddleSpeech 生成配音...`);
        const voice = voiceName || 'female';  // 默认女声

        try {
            const result = await paddleSpeechTTS.synthesize(text, voice, { speed: 1.0 });

            // PaddleSpeech 生成的是 WAV 文件，需要转换为 MP3
            const wavPath = result.audioPath;

            // 检查 WAV 文件是否生成
            if (!fs.existsSync(wavPath)) {
                throw new Error(`PaddleSpeech 未生成音频文件: ${wavPath}`);
            }

            console.log(`   ✓ PaddleSpeech WAV 生成成功: ${wavPath}`);

            // 如果输出路径是 MP3，则转换格式
            if (outputPath.endsWith('.mp3')) {
                const ffmpegPath = getFFmpegPath();
                const cmd = `"${ffmpegPath}" -i "${wavPath}" -codec:a libmp3lame -qscale:a 2 -y "${outputPath}"`;

                await execPromise(cmd);

                // 清理临时 WAV 文件
                try { fs.unlinkSync(wavPath); } catch (e) {}

                console.log(`   ✓ 转换为 MP3 成功: ${outputPath}`);
            } else {
                // 如果输出路径是 WAV，直接复制
                fs.copyFileSync(wavPath, outputPath);
                try { fs.unlinkSync(wavPath); } catch (e) {}
            }

            return;
        } catch (error) {
            throw new Error(`PaddleSpeech 失败: ${error.message}`);
        }
    }

    throw new Error(`不支持的 TTS 服务: ${service}`);
}

// 辅助函数：添加配音到视频
// 🔧 完全复刻混剪真人视频的逻辑：处理视频和音频长度不匹配
async function addVoiceoverToVideo(videoPath, audioPath, outputPath) {
    const ffmpegPath = getFFmpegPath();

    // 获取视频和音频的时长
    const videoDuration = await getVideoDuration(videoPath);
    const audioDuration = await getAudioDuration(audioPath);

    console.log(`   📹 视频时长: ${videoDuration.toFixed(2)}s`);
    console.log(`   🎤 音频时长: ${audioDuration.toFixed(2)}s`);

    // 🔧 关键逻辑：根据长度差异采取不同策略
    if (Math.abs(videoDuration - audioDuration) < 0.5) {
        // 长度基本一致（差异小于0.5秒），直接合并
        console.log(`   ✓ 长度匹配，直接合并`);
        const cmd = `"${ffmpegPath}" -i "${videoPath}" -i "${audioPath}" -c:v copy -c:a aac -map 0:v:0 -map 1:a:0 -shortest -y "${outputPath}"`;
        return execPromise(cmd);
    } else if (audioDuration < videoDuration) {
        // 音频短于视频：循环音频直到匹配视频长度
        console.log(`   ⚠ 音频较短，循环音频以匹配视频长度`);
        const cmd = `"${ffmpegPath}" -i "${videoPath}" -stream_loop -1 -i "${audioPath}" -c:v copy -c:a aac -map 0:v:0 -map 1:a:0 -shortest -y "${outputPath}"`;
        return execPromise(cmd);
    } else {
        // 音频长于视频：裁剪音频到视频长度
        console.log(`   ⚠ 音频较长，裁剪音频以匹配视频长度`);
        const cmd = `"${ffmpegPath}" -i "${videoPath}" -i "${audioPath}" -c:v copy -c:a aac -map 0:v:0 -map 1:a:0 -shortest -y "${outputPath}"`;
        return execPromise(cmd);
    }
}

// 辅助函数：添加 FFmpeg 字幕
async function addFFmpegSubtitlesEnhanced(videoPath, outputPath, scriptData, style) {
    const ffmpegPath = getFFmpegPath();
    const tempDir = path.dirname(outputPath);
    const srtPath = path.join(tempDir, `subtitle_${Date.now()}.srt`);

    const segments = scriptData.segments || [];
    let srtContent = '';

    if (segments.length > 0) {
        segments.forEach((seg, i) => {
            const startTime = formatSRTTime(seg.start);
            const endTime = formatSRTTime(seg.end);
            srtContent += `${i + 1}\n${startTime} --> ${endTime}\n${seg.text}\n\n`;
        });
    } else if (scriptData.full_text) {
        srtContent = `1\n00:00:00,000 --> 00:10:00,000\n${scriptData.full_text}\n\n`;
    }

    fs.writeFileSync(srtPath, srtContent, 'utf-8');

    const styles = {
        'xiaohongshu': "FontSize=12,PrimaryColour=&HFFFFFF&,OutlineColour=&HFF69B4&,BorderStyle=1,Outline=1",
        'douyin': "FontSize=12,PrimaryColour=&HFFFFFF&,OutlineColour=&H000000&,BorderStyle=1,Outline=1,Bold=1",
        'default': "FontSize=12,PrimaryColour=&HFFFFFF&,OutlineColour=&H000000&,BorderStyle=1,Outline=1"
    };

    const subtitleStyle = styles[style] || styles['default'];
    // Fix Windows path for FFmpeg - use forward slashes and escape properly
    const srtPathFixed = srtPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    const cmd = `"${ffmpegPath}" -i "${videoPath}" -vf "subtitles='${srtPathFixed}':force_style='${subtitleStyle}'" -c:a copy -y "${outputPath}"`;
    return execPromise(cmd);
}

// 辅助函数：添加 BGM
async function addBGMToVideoEnhanced(videoPath, bgmPath, outputPath, volume) {
    const ffmpegPath = getFFmpegPath();
    const cmd = `"${ffmpegPath}" -i "${videoPath}" -stream_loop -1 -i "${bgmPath}" -filter_complex "[1:a]volume=${volume}[bgm];[0:a][bgm]amix=inputs=2:duration=first" -c:v copy -y "${outputPath}"`;
    return execPromise(cmd);
}

// 辅助函数：获取视频信息
async function getVideoInfoEnhanced(videoPath) {
    const ffprobePath = path.join(__dirname, 'asr', 'ffprobe.exe');
    const { stdout } = await execPromise(`"${ffprobePath}" -v quiet -print_format json -show_format -show_streams "${videoPath}"`);
    const info = JSON.parse(stdout);
    const videoStream = info.streams.find(s => s.codec_type === 'video');
    return {
        duration: parseFloat(info.format.duration) || 0,
        width: videoStream?.width || 0,
        height: videoStream?.height || 0
    };
}

// 辅助函数：格式化 SRT 时间
function formatSRTTime(seconds) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = Math.floor(seconds % 60);
    const millis = Math.floor((seconds % 1) * 1000);
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')},${millis.toString().padStart(3, '0')}`;
}

/**
 * 创建草稿 - 使用本地小红书草稿创建
 */
async function handleHotMixerCreateDraft(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const { video_path, config, cover_image } = JSON.parse(body || '{}');

            if (!video_path) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少 video_path 参数' }));
                return;
            }

            // 🔧 完全复刻混剪真人视频的实现：使用 drafts_hot 目录和 draft_ 前缀
            const draftsRoot = path.join(__dirname, 'drafts_hot');
            if (!fs.existsSync(draftsRoot)) {
                fs.mkdirSync(draftsRoot, { recursive: true });
            }

            // 🔧 使用 draft_ 前缀（完全复刻 publisher.py 第71行）
            const draftId = `draft_${Math.floor(Date.now() / 1000)}`;
            const draftDir = path.join(draftsRoot, draftId);

            // 创建草稿目录结构
            fs.mkdirSync(draftDir, { recursive: true });

            // 🔧 完全复刻 publisher.py 第78-80行：复制视频，文件名固定为 video.mp4
            const videoFileName = 'video.mp4';
            const draftVideoPath = path.join(draftDir, videoFileName);
            fs.copyFileSync(video_path, draftVideoPath);

            // 🔧 完全复刻 publisher.py 第82-91行：生成封面，文件名固定为 1.jpg
            const coverFileName = '1.jpg';
            const coverPath = path.join(draftDir, coverFileName);
            if (cover_image && fs.existsSync(cover_image)) {
                fs.copyFileSync(cover_image, coverPath);
            } else {
                // 从视频中提取第一帧作为封面
                const ffmpegPath = getFFmpegPath();
                await execPromise(`"${ffmpegPath}" -y -i "${video_path}" -vf "select='eq(n\\,0)'" -vframes 1 -q:v 2 "${coverPath}"`);
            }

            // 🔧 完全复刻 publisher.py 第94-99行：生成 text.json
            const textJson = {
                title: config?.custom_title || '精彩视频',
                desc: config?.custom_desc || '',
                type: 'video',
                post_time: '0'
            };
            const textJsonPath = path.join(draftDir, 'text.json');
            fs.writeFileSync(textJsonPath, JSON.stringify(textJson, null, 2), 'utf-8');

            // 🔧 完全复刻 publisher.py 第101-111行：生成 metadata.json
            const metadata = {
                draft_id: draftId,
                source_note_id: config?.source_note_id || '',
                source_keyword: config?.source_keyword || '',
                created_at: new Date().toISOString(),
                title: textJson.title,
                desc: textJson.desc,
                type: 'video'
            };
            const metadataPath = path.join(draftDir, 'metadata.json');
            fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8');

            // 🔧 完全复刻 publisher.py 第113-116行：保存 config.json
            const configPath = path.join(draftDir, 'config.json');
            fs.writeFileSync(configPath, JSON.stringify(config || {}, null, 2), 'utf-8');

            // 🔧 完全复刻 publisher.py 第118-126行：更新索引
            const indexPath = path.join(draftsRoot, '.index.json');
            let indexData = { drafts: [] };
            if (fs.existsSync(indexPath)) {
                try {
                    indexData = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                    if (!indexData.drafts) indexData.drafts = [];
                } catch (e) {
                    indexData = { drafts: [] };
                }
            }
            indexData.drafts.unshift({
                draft_id: draftId,
                title: textJson.title,
                created_at: metadata.created_at,
                video_path: draftVideoPath,
                source_note_id: config?.source_note_id || '',
                source_keyword: config?.source_keyword || ''
            });
            fs.writeFileSync(indexPath, JSON.stringify(indexData, null, 2), 'utf-8');

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                data: {
                    draft_id: draftId,
                    draft_dir: draftDir,
                    files: {
                        video: draftVideoPath,
                        cover: coverPath,
                        text_json: textJsonPath,
                        metadata: metadataPath,
                        config: configPath
                    }
                }
            }));
        } catch (error) {
            console.error('创建草稿失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

/**
 * 一键生成（完整流程）- 增强版
 * 集成 PyCaps、配音、转场、自动发布
 */
async function handleHotMixerGenerate(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const {
                keyword,
                min_likes = 1000,
                target_duration = 30,
                bgm_name = 'upbeat',
                bgm_volume = 0.25,
                custom_title,
                custom_tags,
                download_count = 1,
                // 🆕 增强功能参数
                use_pycaps = true,
                pycaps_style = 'xiaohongshu',
                pycaps_language = 'zh-cn',
                pycaps_ai_tagging = true,
                add_voiceover = false,
                tts_service = 'edge',
                voice_name = 'zh-CN-XiaoxiaoNeural',
                transition = 'auto',
                content_type = 'general',
                auto_publish = false  // 是否自动发布到小红书
            } = JSON.parse(body || '{}');

            if (!keyword) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少 keyword 参数' }));
                return;
            }

            console.log('');
            console.log('========================================');
            console.log('🚀 一键自动生成并发布 - 增强版');
            console.log('========================================');
            console.log(`🔑 关键词: ${keyword}`);
            console.log(`📊 最小点赞: ${min_likes}`);
            console.log(`⏱️ 目标时长: ${target_duration}秒`);
            console.log(`🎵 BGM: ${bgm_name}`);
            console.log(`📝 字幕: ${use_pycaps ? 'PyCaps动态' : 'FFmpeg静态'}`);
            console.log(`🎤 配音: ${add_voiceover ? tts_service : '无'}`);
            console.log(`🎨 转场: ${transition}`);
            console.log(`🚀 自动发布: ${auto_publish ? '是' : '否'}`);
            console.log('========================================');
            console.log('');

            // 步骤1: 搜索爆款笔记
            console.log('📝 [1/7] 搜索爆款笔记...');
            const searchResult = await searchHotNotes(keyword, min_likes);
            if (!searchResult.success || searchResult.data.notes.length === 0) {
                throw new Error('未找到爆款笔记');
            }
            console.log(`✅ 找到 ${searchResult.data.notes.length} 条爆款笔记`);

            // 选择第一个笔记
            const selectedNote = searchResult.data.notes[0];
            console.log(`✅ 已选择: ${selectedNote.title}`);

            // 步骤2: 提取文案
            console.log('');
            console.log('📝 [2/7] 提取视频文案...');
            const scriptResult = await extractScript(selectedNote.local_video_path || selectedNote.video_url);
            if (!scriptResult.success) {
                // 回退到笔记文案
                console.log('⚠️ ASR 失败，使用笔记文案');
                scriptResult.data = {
                    full_text: `${selectedNote.title}\n\n${selectedNote.desc}`,
                    segments: [],
                    keywords: [keyword]
                };
            }
            console.log(`✅ 文案提取完成: ${scriptResult.data.full_text.substring(0, 50)}...`);

            // 步骤3: 选择视频片段
            console.log('');
            console.log('📝 [3/7] 选择视频片段...');
            const clipsResult = await selectVideoClips(scriptResult.data.full_text, target_duration);
            if (!clipsResult.success || clipsResult.data.clips.length === 0) {
                throw new Error('未找到匹配的视频片段');
            }
            console.log(`✅ 已选择 ${clipsResult.data.clips.length} 个片段`);

            // 步骤4: 合成视频（增强版）- 使用混剪真人视频的实现
            console.log('');
            console.log('📝 [4/7] 合成视频（增强版）...');

            // 🔧 使用混剪真人视频的合并逻辑
            const mergeResult = await new Promise((resolve, reject) => {
                const mockReq = {
                    on: (event, handler) => {
                        if (event === 'data') {
                            handler(JSON.stringify({
                                video_clips: clipsResult.data.clips,
                                script_data: scriptResult.data,
                                bgm_name: bgm_name,
                                bgm_volume: bgm_volume,
                                transition: transition,
                                content_type: content_type,
                                add_subtitles: true,
                                subtitle_style: 'xiaohongshu',
                                use_pycaps: use_pycaps,
                                pycaps_style: pycaps_style,
                                pycaps_language: pycaps_language,
                                pycaps_ai_tagging: pycaps_ai_tagging,
                                add_voiceover: add_voiceover,
                                tts_service: tts_service,
                                voice_name: voice_name
                            }));
                        } else if (event === 'end') {
                            handler();
                        }
                    }
                };
                const mockRes = {
                    writeHead: () => {},
                    end: (data) => {
                        try {
                            resolve(JSON.parse(data));
                        } catch (e) {
                            reject(e);
                        }
                    }
                };
                handleHotMixerMerge(mockReq, mockRes);
            });

            if (!mergeResult.success) {
                throw new Error('视频合成失败: ' + mergeResult.error);
            }
            console.log(`✅ 视频合成完成: ${mergeResult.data.output_path}`);

            // 步骤5: 创建草稿
            console.log('');
            console.log('📝 [5/7] 创建草稿...');
            const draftResult = await createDraft({
                video_path: mergeResult.data.output_path,
                config: {
                    source_note_id: selectedNote.note_id,
                    source_keyword: keyword,
                    custom_title: custom_title || selectedNote.title,
                    custom_desc: scriptResult.data.full_text,
                    custom_tags: custom_tags || scriptResult.data.keywords || [keyword]
                }
            });

            if (!draftResult.success) {
                throw new Error('创建草稿失败');
            }
            console.log(`✅ 草稿创建完成: ${draftResult.data.draft_id}`);

            // 步骤6: 生成 AI 文案
            console.log('');
            console.log('📝 [6/7] 生成小红书文案...');
            let generatedContent = '';
            const apiKey = config['Gemini-API-KEY'];

            if (apiKey) {
                try {
                    generatedContent = await generateXHSContent(
                        custom_title || selectedNote.title,
                        keyword,
                        scriptResult.data.full_text
                    );
                    console.log(`✅ AI 文案生成成功`);
                } catch (error) {
                    console.log(`⚠️ AI 文案生成失败，使用默认文案`);
                    generatedContent = `${selectedNote.title}\n\n${scriptResult.data.full_text.substring(0, 150)}\n\n#${keyword} #视频分享`;
                }
            } else {
                generatedContent = `${selectedNote.title}\n\n${scriptResult.data.full_text.substring(0, 150)}\n\n#${keyword} #视频分享`;
            }

            // 步骤7: 自动发布（可选）
            let publishResult = null;
            if (auto_publish) {
                console.log('');
                console.log('📝 [7/7] 自动发布到小红书...');
                try {
                    publishResult = await publishToXHS({
                        video_path: mergeResult.data.output_path,
                        title: custom_title || selectedNote.title,
                        keyword: keyword,
                        script_text: scriptResult.data.full_text
                    });
                    console.log(`✅ 发布任务已启动`);
                } catch (error) {
                    console.log(`⚠️ 发布失败: ${error.message}`);
                }
            } else {
                console.log('');
                console.log('⏭️ [7/7] 跳过自动发布');
            }

            // 返回完整结果
            console.log('');
            console.log('========================================');
            console.log('✅ 一键生成完成！');
            console.log('========================================');
            console.log('');

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                data: {
                    // 基础信息
                    keyword: keyword,
                    selected_note: {
                        note_id: selectedNote.note_id,
                        title: selectedNote.title,
                        likes: selectedNote.liked_count
                    },
                    // 文案信息
                    script: {
                        full_text: scriptResult.data.full_text,
                        keywords: scriptResult.data.keywords
                    },
                    // 视频信息
                    video: {
                        output_path: mergeResult.data.output_path,
                        duration: mergeResult.data.duration,
                        clips_count: mergeResult.data.clips_count,
                        width: mergeResult.data.width,
                        height: mergeResult.data.height
                    },
                    // 增强功能信息
                    features: {
                        subtitles: use_pycaps ? `PyCaps动态(${pycaps_style})` : 'FFmpeg静态',
                        voiceover: add_voiceover ? `${tts_service}(${voice_name})` : '无',
                        transition: transition,
                        bgm: bgm_name,
                        transitions_used: mergeResult.data.transitions_used
                    },
                    // 草稿信息
                    draft: {
                        draft_id: draftResult.data.draft_id,
                        draft_dir: draftResult.data.draft_dir
                    },
                    // 文案信息
                    content: generatedContent,
                    // 发布信息
                    published: auto_publish,
                    publish_result: publishResult
                }
            }));

        } catch (error) {
            console.error('');
            console.error('========================================');
            console.error('❌ 一键生成失败');
            console.error('========================================');
            console.error('错误:', error.message);
            console.error('');

            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

// 辅助函数：搜索爆款笔记
async function searchHotNotes(keyword, minLikes) {
    // 调用现有的搜索函数
    return new Promise((resolve, reject) => {
        const mockReq = {
            on: (event, callback) => {
                if (event === 'data') {
                    callback(JSON.stringify({ keyword, min_likes: minLikes, limit: 20 }));
                } else if (event === 'end') {
                    callback();
                }
            }
        };
        const mockRes = {
            writeHead: () => {},
            end: (data) => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    reject(e);
                }
            }
        };
        handleHotMixerSearchHot(mockReq, mockRes);
    });
}

// 辅助函数：提取文案
async function extractScript(videoPath) {
    return new Promise((resolve, reject) => {
        const mockReq = {
            on: (event, callback) => {
                if (event === 'data') {
                    callback(JSON.stringify({ video_path: videoPath }));
                } else if (event === 'end') {
                    callback();
                }
            }
        };
        const mockRes = {
            writeHead: () => {},
            end: (data) => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    reject(e);
                }
            }
        };
        handleHotMixerExtractScript(mockReq, mockRes);
    });
}

// 辅助函数：选择视频片段
async function selectVideoClips(scriptText, targetDuration) {
    return new Promise((resolve, reject) => {
        const mockReq = {
            on: (event, callback) => {
                if (event === 'data') {
                    callback(JSON.stringify({ script_text: scriptText, target_duration: targetDuration, max_clips: 10 }));
                } else if (event === 'end') {
                    callback();
                }
            }
        };
        const mockRes = {
            writeHead: () => {},
            end: (data) => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    reject(e);
                }
            }
        };
        handleHotMixerSelectVideos(mockReq, mockRes);
    });
}

// 辅助函数：合成视频（增强版）
async function mergeVideoEnhanced(params) {
    return new Promise((resolve, reject) => {
        const mockReq = {
            on: (event, callback) => {
                if (event === 'data') {
                    callback(JSON.stringify(params));
                } else if (event === 'end') {
                    callback();
                }
            }
        };
        const mockRes = {
            writeHead: () => {},
            end: (data) => {
                try {
                    resolve(JSON.parse(data));
                } catch (e) {
                    reject(e);
                }
            }
        };
        handleHotMixerMergeEnhanced(mockReq, mockRes);
    });
}

// 辅助函数：创建草稿
async function createDraft(params) {
    return new Promise((resolve, reject) => {
        const mockReq = {
            on: (event, callback) => {
                if (event === 'data') {
                    callback(JSON.stringify({
                        video_path: params.videoPath,
                        config: {
                            title: params.title,
                            desc: params.desc
                        }
                    }));
                } else if (event === 'end') {
                    callback();
                }
            }
        };
        const mockRes = {
            writeHead: () => {},
            end: (data) => {
                try {
                    const result = JSON.parse(data);
                    if (result.success) {
                        resolve({
                            draftId: result.data.draft_id,
                            draftDir: result.data.draft_dir,
                            videoPath: result.data.video_path
                        });
                    } else {
                        reject(new Error(result.error || '创建草稿失败'));
                    }
                } catch (e) {
                    reject(e);
                }
            }
        };
        handleHotMixerCreateDraft(mockReq, mockRes);
    });
}

// 辅助函数：生成小红书文案
async function generateXHSContent(title, keyword, scriptText) {
    const apiKey = config['Gemini-API-KEY'];
    const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
    const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';

    const prompt = `你是一个专业的小红书内容创作者。请根据以下信息生成一篇吸引人的小红书文案：

标题：${title}
关键词：${keyword}
视频脚本：${scriptText || '无'}

要求：
1. 文案要有吸引力，符合小红书风格
2. 包含相关话题标签（#标签）
3. 长度控制在200字以内
4. 语气轻松活泼，适合年轻用户
5. 突出视频的亮点和价值

请直接输出文案内容，不要有其他说明。`;

    const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;

    const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'x-goog-api-key': apiKey,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.8, maxOutputTokens: 500 }
        })
    });

    if (response.ok) {
        const data = await response.json();
        if (data.candidates && data.candidates[0]?.content?.parts?.[0]?.text) {
            return data.candidates[0].content.parts[0].text.trim();
        }
    }

    throw new Error('AI 文案生成失败');
}

// 辅助函数：发布到小红书
async function publishToXHS(params) {
    // 直接调用统一的发布函数
    return await publishToXHSWithToolkit(params);
}

/**
 * 列出草稿
 */
async function handleHotMixerListDrafts(req, res) {
    try {
        const axios = require('axios');
        const response = await axios.get(`http://localhost:8766/api/hot-mixer/drafts`, { timeout: 30000 });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(response.data));
    } catch (error) {
        console.error('列出草稿失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: error.message }));
    }
}

/**
 * 获取草稿详情
 */
async function handleHotMixerGetDraft(req, res) {
    try {
        const draftId = req.url.split('/api/hot-mixer/drafts/')[1];
        if (!draftId) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: '缺少草稿ID' }));
            return;
        }
        const axios = require('axios');
        const response = await axios.get(`http://localhost:8766/api/hot-mixer/drafts/${draftId}`, { timeout: 30000 });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(response.data));
    } catch (error) {
        console.error('获取草稿详情失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: error.message }));
    }
}

/**
 * 删除草稿
 */
async function handleHotMixerDeleteDraft(req, res) {
    const draftId = req.url.split('/api/hot-mixer/drafts/')[1].replace('/delete', '');
    if (!draftId) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: '缺少草稿ID' }));
        return;
    }
    try {
        const axios = require('axios');
        const response = await axios.delete(`http://localhost:8766/api/hot-mixer/drafts/${draftId}`, { timeout: 30000 });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(response.data));
    } catch (error) {
        console.error('删除草稿失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: error.message }));
    }
}

/**
 * 获取统计信息
 */
async function handleHotMixerStatistics(req, res) {
    try {
        const axios = require('axios');
        const response = await axios.get(`http://localhost:8766/api/hot-mixer/statistics`, { timeout: 30000 });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(response.data));
    } catch (error) {
        console.error('获取统计信息失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: error.message }));
    }
}

/**
 * 列出分类和标签
 */
async function handleHotMixerCategories(req, res) {
    try {
        const axios = require('axios');
        const response = await axios.get(`http://localhost:8766/api/hot-mixer/categories`, { timeout: 30000 });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(response.data));
    } catch (error) {
        console.error('列出分类失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: error.message }));
    }
}

/**
 * 列出背景音乐
 */
async function handleHotMixerBgm(req, res) {
    try {
        const axios = require('axios');
        const response = await axios.get(`http://localhost:8766/api/hot-mixer/bgm`, { timeout: 30000 });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(response.data));
    } catch (error) {
        console.error('列出背景音乐失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: error.message }));
    }
}

/**
 * 发布到小红书（混剪真人视频模块专用）
 */
async function handleHotMixerPublishToXHS(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            // 🔑 修改：统一参数格式
            const params = JSON.parse(body || '{}');
            const video_path = params.videoPath || params.video_path;
            const title = params.title;
            const keyword = params.keywords || params.keyword || title;
            const script_text = params.content || params.script_text || '';
            const projectPath = params.projectPath;

            if (!video_path) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少视频路径' }));
                return;
            }

            console.log('');
            console.log('========================================');
            console.log('🚀 发布视频到小红书');
            console.log('========================================');
            console.log(`📹 视频路径: ${video_path}`);
            console.log(`📝 标题: ${title}`);
            console.log('');

            // 1. 使用大模型生成小红书文案
            const apiKey = config['Gemini-API-KEY'];
            const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
            const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';

            let generatedContent = '';

            if (apiKey) {
                try {
                    console.log('📝 正在生成小红书文案...');

                    const prompt = `你是一个专业的小红书内容创作者。请根据以下信息生成一篇吸引人的小红书文案：

标题：${title}
关键词：${keyword}
视频脚本：${script_text || '无'}

要求：
1. 文案要有吸引力，符合小红书风格
2. 包含相关话题标签（#标签）
3. 长度控制在200字以内
4. 语气轻松活泼，适合年轻用户
5. 突出视频的亮点和价值

请直接输出文案内容，不要有其他说明。`;

                    const endpoint = `${baseUrl}/v1beta/models/${model}:generateContent`;

                    const requestBody = {
                        contents: [{
                            parts: [{ text: prompt }]
                        }],
                        generationConfig: {
                            temperature: 0.8,
                            maxOutputTokens: 500
                        }
                    };

                    const response = await fetch(endpoint, {
                        method: 'POST',
                        headers: {
                            'x-goog-api-key': apiKey,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify(requestBody)
                    });

                    if (response.ok) {
                        const data = await response.json();
                        if (data.candidates && data.candidates[0]?.content?.parts?.[0]?.text) {
                            generatedContent = data.candidates[0].content.parts[0].text.trim();
                            console.log('✅ 文案生成成功');
                        }
                    }
                } catch (error) {
                    console.error('⚠️ 文案生成失败，使用默认文案:', error.message);
                }
            }

            // 如果没有生成文案，使用默认文案
            if (!generatedContent) {
                generatedContent = script_text || `${title}\n\n精彩内容，不容错过！\n\n#${keyword} #视频分享 #精彩内容`;
            }

            // 2. 🔑 关键修改：直接使用publishToXHSWithToolkit发布
            // 删除了创建草稿目录、复制文件等中间步骤
            console.log('📤 开始发布到小红书（使用 xhs-toolkit-main）...');

            try {
                const result = await publishToXHSWithToolkit({
                    projectPath: projectPath,
                    title: title,
                    content: generatedContent,
                    videoPath: video_path
                });

                console.log('✅ 发布成功！');
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify(result));

            } catch (publishError) {
                console.error('❌ 发布失败:', publishError);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({
                    success: false,
                    message: publishError.message || '发布失败'
                }));
            }

        } catch (error) {
            console.error('发布失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

/**
 * 搜索小红书视频素材
 */
async function handleXHSSearchVideos(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const { keyword, maxCount = 20 } = JSON.parse(body || '{}');

            if (!keyword) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少搜索关键词' }));
                return;
            }

            console.log('');
            console.log('========================================');
            console.log('🔍 搜索小红书视频素材');
            console.log('========================================');
            console.log(`🔑 关键词: ${keyword}`);
            console.log(`📊 最大数量: ${maxCount}`);
            console.log('');

            // 调用 GetCreator 爬取脚本
            const scriptPath = path.resolve(__dirname, 'GetCreator', 'RedBook', 'get_creator_id.js');

            console.log('📝 启动爬取任务...');

            const crawlProcess = spawn('node', [
                scriptPath,
                '--keyword', keyword,
                '--max-posts', maxCount.toString(),
                '--max-creators', '10'
            ], {
                cwd: path.join(__dirname, 'GetCreator', 'RedBook'),
                stdio: ['ignore', 'pipe', 'pipe']
            });

            let stdout = '';
            let stderr = '';

            crawlProcess.stdout.on('data', (data) => {
                const output = data.toString();
                stdout += output;
                console.log(`[爬取] ${output.trim()}`);
            });

            crawlProcess.stderr.on('data', (data) => {
                const output = data.toString();
                stderr += output;
                console.error(`[爬取错误] ${output.trim()}`);
            });

            crawlProcess.on('close', async (code) => {
                try {
                    if (code !== 0) {
                        throw new Error(`爬取进程退出，代码: ${code}\n${stderr}`);
                    }

                    console.log('✅ 爬取完成，正在读取结果...');

                    // 读取爬取结果
                    const resourceDir = path.resolve(__dirname, 'GetCreator', 'creator_resource', 'xhs');

                    if (!fs.existsSync(resourceDir)) {
                        throw new Error('资源目录不存在');
                    }

                    // 获取所有视频文件
                    const files = fs.readdirSync(resourceDir);
                    const videoFiles = files.filter(f => f.endsWith('.mp4'));

                    console.log(`📹 找到 ${videoFiles.length} 个视频文件`);

                    // 构建视频列表
                    const videos = videoFiles.map(filename => {
                        const filePath = path.join(resourceDir, filename);
                        const stats = fs.statSync(filePath);

                        // 从文件名提取标题（去掉序号和扩展名）
                        const title = filename.replace(/_\d+\.mp4$/, '');

                        // 查找对应的封面图
                        const coverFilename = filename.replace('.mp4', '.jpg');
                        const coverPath = path.join(resourceDir, coverFilename);
                        const hasCover = fs.existsSync(coverPath);

                        return {
                            id: filename.replace('.mp4', ''),
                            title: title,
                            filename: filename,
                            path: filePath,
                            coverPath: hasCover ? coverPath : null,
                            size: stats.size,
                            createdAt: stats.mtime.toISOString(),
                            url: `/api/get-creator-video?path=${encodeURIComponent(filePath)}`,
                            coverUrl: hasCover ? `/api/get-creator-video?path=${encodeURIComponent(coverPath)}` : null
                        };
                    });

                    // 按创建时间倒序排序
                    videos.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

                    // 限制返回数量
                    const limitedVideos = videos.slice(0, maxCount);

                    console.log(`✅ 返回 ${limitedVideos.length} 个视频`);

                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: true,
                        keyword: keyword,
                        total: limitedVideos.length,
                        videos: limitedVideos
                    }));

                } catch (error) {
                    console.error('处理爬取结果失败:', error);
                    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ success: false, error: error.message }));
                }
            });

        } catch (error) {
            console.error('搜索失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

/**
 * 加载草稿
 */
async function handleLoadDraft(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const { draftId } = JSON.parse(body || '{}');

            if (!draftId) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少 draftId 参数' }));
                return;
            }

            const fs = require('fs');
            const path = require('path');

            const draftPath = path.resolve(__dirname, 'drafts_hot', draftId);
            const metadataPath = path.join(draftPath, 'metadata.json');
            const textJsonPath = path.join(draftPath, 'text.json');

            if (!fs.existsSync(draftPath)) {
                res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '草稿不存在' }));
                return;
            }

            let metadata = {};
            let textData = {};

            if (fs.existsSync(metadataPath)) {
                metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'));
            }

            if (fs.existsSync(textJsonPath)) {
                textData = JSON.parse(fs.readFileSync(textJsonPath, 'utf-8'));
            }

            // 获取视频文件
            const videoPath = path.join(draftPath, 'video.mp4');
            const hasVideo = fs.existsSync(videoPath);
            const videoSize = hasVideo ? fs.statSync(videoPath).size : 0;

            // 获取封面图
            const coverPath = path.join(draftPath, '1.jpg');
            const hasCover = fs.existsSync(coverPath);

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                data: {
                    draft_id: draftId,
                    draft_path: draftPath,
                    metadata: metadata,
                    text_data: textData,
                    has_video: hasVideo,
                    video_size: videoSize,
                    has_cover: hasCover,
                    files: fs.existsSync(draftPath) ? fs.readdirSync(draftPath) : []
                }
            }));
        } catch (error) {
            console.error('加载草稿失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

// ==================== 小红书自动发布 API 处理函数 ====================

/**
 * 检查登录状态（使用xhs-toolkit-main）
 */
async function handleXHSToolkitCheckLogin(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const type = 'creator'; // 固定使用creator类型
            console.log(`[${type}] 开始检查登录状态...`);

            // 添加25秒超时保护
            const timeoutPromise = new Promise((_, reject) => {
                setTimeout(() => reject(new Error('检查登录状态超时(25秒)')), 25000);
            });

            const result = await Promise.race([
                xhsQRService.checkLoginStatus(type),
                timeoutPromise
            ]);

            console.log(`[${type}] 登录状态检查完成:`, result);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(result));

        } catch (error) {
            console.error('检查登录状态失败:', error);
            console.error('错误堆栈:', error.stack);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: false,
                message: error.message,
                isLoggedIn: false
            }));
        }
    });
}

/**
 * 获取登录二维码（使用xhs-qr-service.js）
 */
async function handleXHSToolkitGetQRCode(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const type = 'creator'; // 固定使用creator类型

            console.log(`[${type}] 开始获取二维码...`);

            // 添加25秒超时保护
            const timeoutPromise = new Promise((_, reject) => {
                setTimeout(() => reject(new Error('获取二维码超时(25秒)')), 25000);
            });

            const result = await Promise.race([
                xhsQRService.getQRCode(type),
                timeoutPromise
            ]);

            console.log(`[${type}] 二维码获取完成:`, result.success ? '成功' : '失败');
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(result));

        } catch (error) {
            console.error('获取二维码失败:', error);
            console.error('错误堆栈:', error.stack);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: false,
                message: error.message
            }));
        }
    });
}

/**
 * 保存小红书登录cookies（使用xhs-qr-service.js）
 */
async function handleSaveXHSCookies(req, res) {
    let body = '';
    req.on('data', chunk => { body += chunk.toString(); });
    req.on('end', async () => {
        try {
            const type = 'creator'; // 固定使用creator类型
            const { cookies, cookiesData } = JSON.parse(body);

            console.log(`[${type}] 开始保存cookies...`);

            const result = await xhsQRService.saveCookies(type, cookies, cookiesData);

            console.log(`[${type}] cookies保存完成:`, result.success ? '成功' : '失败');
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(result));

        } catch (error) {
            console.error('保存cookies失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: false,
                message: error.message
            }));
        }
    });
}

/**
 * 登录小红书（使用xhs-toolkit-main）
 */
async function handleXHSToolkitLogin(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            console.log('');
            console.log('========================================');
            console.log('🔑 启动xhs-toolkit-main登录流程');
            console.log('========================================');
            console.log('');

            const { spawn } = require('child_process');
            const path = require('path');
            const fs = require('fs');
            const toolkitPath = path.resolve(__dirname, 'xhs-toolkit-main');

            // 使用portable的Python
            const portablePython = path.resolve(__dirname, 'portable', 'python', 'python.exe');
            const pythonCmd = fs.existsSync(portablePython) ? portablePython : 'python';

            // 调用xhs-toolkit-main的登录命令
            const pythonProcess = spawn(pythonCmd, [
                '-c',
                `
import asyncio
import sys
import json
sys.path.insert(0, '${toolkitPath.replace(/\\/g, '\\\\')}')
from src.auth.smart_auth_server import mcp_smart_login

async def main():
    result = await mcp_smart_login()
    print(json.dumps(result, ensure_ascii=False))

asyncio.run(main())
`
            ], {
                cwd: toolkitPath,
                env: process.env,
                shell: true
            });

            let stdout = '';
            let stderr = '';

            pythonProcess.stdout.on('data', (data) => {
                const output = data.toString();
                stdout += output;
                console.log('[Python输出]', output);
            });

            pythonProcess.stderr.on('data', (data) => {
                const output = data.toString();
                stderr += output;
                console.error('[Python错误]', output);
            });

            pythonProcess.on('close', (code) => {
                console.log('');
                console.log('========================================');
                console.log(`Python进程退出，退出码: ${code}`);
                console.log('========================================');

                if (code === 0 && stdout) {
                    try {
                        const result = JSON.parse(stdout.trim());
                        console.log('✅ 登录流程完成:', result);

                        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                        res.end(JSON.stringify({
                            success: result.success,
                            message: result.message || '登录完成',
                            action: result.action,
                            status: result.status
                        }));
                    } catch (e) {
                        console.error('❌ 解析结果失败:', e);
                        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                        res.end(JSON.stringify({
                            success: false,
                            error: '解析登录结果失败',
                            stdout: stdout,
                            stderr: stderr
                        }));
                    }
                } else {
                    console.error('❌ 登录失败，退出码:', code);
                    console.error('stderr:', stderr);
                    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: false,
                        error: '登录失败',
                        code: code,
                        stderr: stderr
                    }));
                }
            });

        } catch (error) {
            console.error('❌ 登录异常:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: false,
                error: error.message
            }));
        }
    });
}

/**
 * 检查发布登录状态（旧版本，保留兼容性）
 */
async function handleXHSPublishLoginStatus(req, res) {
    try {
        const fs = require('fs');
        const path = require('path');
        const COOKIE_PATH = path.resolve(__dirname, 'AutoSubmit', 'cookies.json');

        let isLoggedIn = false;
        if (fs.existsSync(COOKIE_PATH)) {
            try {
                const data = JSON.parse(fs.readFileSync(COOKIE_PATH, 'utf-8'));
                isLoggedIn = data.cookies && data.cookies.length > 0;
            } catch (e) {
                // ignore
            }
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
            success: true,
            data: { isLoggedIn, hasCookieFile: fs.existsSync(COOKIE_PATH) }
        }));
    } catch (error) {
        console.error('检查登录状态失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: error.message }));
    }
}

/**
 * 登录小红书
 */
async function handleXHSPublishLogin(req, res) {
    try {
        console.log('');
        console.log('========================================');
        console.log('🔑 启动小红书登录流程');
        console.log('========================================');
        console.log('');

        const { spawn } = require('child_process');
        const path = require('path');

        const loginScript = path.resolve(__dirname, 'AutoSubmit', 'Auto_Submit.js');

        // 使用子进程调用登录脚本
        const loginProcess = spawn('node', [loginScript, 'login'], {
            stdio: ['ignore', 'pipe', 'pipe'],
            cwd: path.join(__dirname, 'AutoSubmit'),
            detached: false
        });

        let output = '';
        let errorOutput = '';

        // 实时输出日志到控制台
        loginProcess.stdout.on('data', (data) => {
            const msg = data.toString().trim();
            console.log(`[小红书登录] ${msg}`);
            output += msg;
        });

        loginProcess.stderr.on('data', (data) => {
            const msg = data.toString().trim();
            console.error(`[小红书登录] ${msg}`);
            errorOutput += msg;
        });

        loginProcess.on('close', (code) => {
            console.log('');
            console.log('========================================');
            if (code === 0) {
                console.log('✅ 登录流程完成');
            } else {
                console.log('⚠️  登录流程退出，代码:', code);
            }
            console.log('========================================');
            console.log('');
        });

        loginProcess.on('error', (err) => {
            console.error(`启动登录进程失败: ${err.message}`);
        });

        // 立即返回响应，登录在浏览器中进行
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
            success: true,
            message: '登录流程已启动，请在打开的浏览器窗口中扫码完成登录',
            note: '登录过程最多等待2分钟，完成后cookies会自动保存'
        }));

    } catch (error) {
        console.error('启动登录失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: error.message }));
    }
}

/**
 * 发布草稿
 */
async function handleXHSPublishDraft(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const { draftId } = JSON.parse(body || '{}');

            if (!draftId) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少 draftId 参数' }));
                return;
            }

            // 立即返回响应，发布进程在后台运行
            console.log('');
            console.log('========================================');
            console.log('🚀 启动小红书发布流程');
            console.log('========================================');
            console.log(`📝 草稿ID: ${draftId}`);
            console.log('');

            // 复制草稿到 AutoSubmit/drafts 目录
            const fs = require('fs');
            const path = require('path');
            const sourceDir = path.resolve(__dirname, 'drafts_hot', draftId);
            const targetDir = path.resolve(__dirname, 'AutoSubmit', 'drafts', draftId);

            // 检查源目录是否存在
            if (!fs.existsSync(sourceDir)) {
                console.error(`草稿目录不存在: ${sourceDir}`);
                res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: `草稿不存在: ${draftId}` }));
                return;
            }

            // 创建目标目录
            fs.mkdirSync(targetDir, { recursive: true });

            // 复制文件
            const files = fs.readdirSync(sourceDir);
            for (const file of files) {
                const srcPath = path.join(sourceDir, file);
                const destPath = path.join(targetDir, file);
                const stat = fs.statSync(srcPath);
                if (stat.isFile()) {
                    fs.copyFileSync(srcPath, destPath);
                    console.log(`已复制文件: ${file}`);
                }
            }
            console.log(`草稿已复制到 AutoSubmit/drafts/${draftId}`);

            // 调用发布脚本
            const publishScript = path.resolve(__dirname, 'AutoSubmit', 'Auto_Submit.js');

            // 使用子进程调用发布脚本（异步，后台运行）
            const publishProcess = spawn('node', [publishScript, 'submit', draftId], {
                stdio: ['ignore', 'pipe', 'pipe'],
                cwd: path.join(__dirname, 'AutoSubmit'),
                detached: false
            });

            // 实时输出日志到控制台
            publishProcess.stdout.on('data', (data) => {
                const msg = data.toString().trim();
                console.log(`[小红书发布] ${msg}`);
            });

            publishProcess.stderr.on('data', (data) => {
                const msg = data.toString().trim();
                console.error(`[小红书发布] ${msg}`);
            });

            publishProcess.on('close', (code) => {
                if (code === 0) {
                    console.log('');
                    console.log('========================================');
                    console.log('✅ 发布流程完成');
                    console.log('========================================');
                } else {
                    console.error('');
                    console.error('========================================');
                    console.error('❌ 发布流程异常退出');
                    console.error('========================================');
                }
            });

            publishProcess.on('error', (err) => {
                console.error(`启动发布进程失败: ${err.message}`);
            });

            // 立即返回响应
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                message: '发布任务已启动，请在服务器控制台查看详细进度',
                draftId: draftId,
                note: '如需登录，请在打开的浏览器窗口中扫码'
            }));

        } catch (error) {
            console.error('发布草稿失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

/**
 * 搜索小红书笔记（使用 Playwright 真实搜索）
 */
async function handleXHSSearchNotes(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const { keyword, limit = 20, minLikes = 1000 } = JSON.parse(body || '{}');

            if (!keyword) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, error: '缺少 keyword 参数' }));
                return;
            }

            console.log(`[XHS搜索] 开始搜索: keyword=${keyword}, limit=${limit}, minLikes=${minLikes}`);

            // 调用 xhs-crawler 搜索
            const { spawn } = require('child_process');
            const path = require('path');

            const xhsCrawlerDir = path.resolve(__dirname, 'xhs-crawler');
            const searchScript = path.join(xhsCrawlerDir, 'search-notes.js');

            // 检查搜索脚本是否存在，不存在则创建
            const fs = require('fs');
            if (!fs.existsSync(searchScript)) {
                // 创建搜索脚本
                const searchScriptContent = `
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const REDBOOK_DIR = path.join(__dirname, '..', 'GetCreator', 'RedBook');
const CONFIG = {
    COOKIE_FILE: path.join(REDBOOK_DIR, '.xhs_cookies.json'),
    HEADLESS: false
};

// 动态导入 GetCreator 模块
async function searchNotes(keyword, limit) {
    const { XHSClient } = await import(path.join(__dirname, '..', 'GetCreator', 'RedBook', 'get_creator_id.js'));

    const browser = await chromium.launch({
        headless: CONFIG.HEADLESS,
        args: ['--disable-blink-features=AutomationControlled', '--no-sandbox', '--disable-setuid-sandbox']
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
            console.log('[搜索] 加载 cookies 失败:', e.message);
        }
    }

    const page = await context.newPage();
    const client = new XHSClient(page, context);
    await client.updateCookies();

    // 搜索笔记
    const searchResult = await client.searchNotes(keyword, 1);

    if (!searchResult || !searchResult.items || searchResult.items.length === 0) {
        await browser.close();
        return { notes: [] };
    }

    const items = searchResult.items.filter(item => item.model_type !== 'rec_query' && item.model_type !== 'hot_query');
    const results = [];

    for (const item of items.slice(0, limit)) {
        const noteCard = item.note_card || {};
        const noteId = item.id || noteCard.note_id || noteCard.id;
        const userId = noteCard.user?.user_id || '';

        if (!noteId || !userId) continue;

        // 获取笔记详情
        try {
            // 🔧 修复：添加HTML fallback
            let noteDetail = null;
            try {
                noteDetail = await client.getNoteById(noteId, noteCard.user?.user_id);
            } catch (apiError) {
                console.log('   Feed API失败，尝试HTML获取 ' + noteId + '...');
                try {
                    noteDetail = await client.getNoteByIdFromHtml(noteId, 'pc_search', '', true);
                } catch (htmlError) {
                    console.log('   HTML获取也失败: ' + htmlError.message);
                }
            }

            if (noteDetail) {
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
                    note_url: noteDetail.note_url || '',
                    type: noteDetail.type || 'video',
                    video_url: noteDetail.video?.media?.stream?.h264?.[0]?.master_url || '',
                    cover_url: noteDetail.images?.info_list?.[0]?.url || noteCard.cover?.url_default || ''
                });
            }
        } catch (e) {
            console.error('获取笔记详情失败 ' + noteId + ':', e.message);
            // 搜索结果中的基础信息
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
                note_url: 'https://www.xiaohongshu.com/explore/' + noteId,
                type: noteCard.type || 'normal',
                video_url: '',
                cover_url: noteCard.cover?.url_default || ''
            });
        }
    }

    await browser.close();
    return { notes: results };
}

// 执行搜索
const keyword = process.argv[2];
const limit = parseInt(process.argv[3]) || 20;

searchNotes(keyword, limit)
    .then(result => {
        console.log(JSON.stringify(result));
    })
    .catch(error => {
        console.error(JSON.stringify({ error: error.message }));
        process.exit(1);
    });
`;
                fs.writeFileSync(searchScript, searchScriptContent, 'utf-8');
            }

            // 执行搜索脚本
            const searchProcess = spawn('node', [searchScript, keyword, limit.toString()], {
                stdio: ['ignore', 'pipe', 'pipe'],
                cwd: __dirname
            });

            let output = '';
            let errorOutput = '';

            searchProcess.stdout.on('data', (data) => {
                output += data.toString();
            });

            searchProcess.stderr.on('data', (data) => {
                errorOutput += data.toString();
            });

            searchProcess.on('close', (code) => {
                if (code !== 0) {
                    console.error(`[XHS搜索] 搜索失败: ${errorOutput}`);
                    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ success: false, error: '搜索失败' }));
                    return;
                }

                try {
                    const result = JSON.parse(output.trim());
                    if (result.error) {
                        throw new Error(result.error);
                    }

                    // 筛选高互动内容和视频笔记
                    const hotNotes = (result.notes || [])
                        .filter(note => {
                            // 必须是视频笔记（有video_url或is_video标识）
                            const isVideo = note.is_video || !!note.video_url;
                            if (!isVideo) {
                                console.log(`  ✗ 跳过非视频笔记: ${note.title || '无标题'} (类型: ${note.type || 'unknown'})`);
                                return false;
                            }

                            // 检查互动量
                            const totalEngagement = (note.liked_count || 0) + (note.collected_count || 0) + (note.comment_count || 0);
                            return totalEngagement >= minLikes;
                        });

                    console.log(`[XHS搜索] 搜索完成: 找到 ${result.notes?.length || 0} 条笔记，其中 ${hotNotes.length} 条视频爆款`);

                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: true,
                        data: {
                            keyword: keyword,
                            notes: hotNotes,
                            total_found: hotNotes.length,
                            min_likes: minLikes
                        }
                    }));
                } catch (e) {
                    console.error(`[XHS搜索] 解析结果失败: ${e.message}`);
                    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({ success: false, error: '解析结果失败: ' + e.message }));
                }
            });

        } catch (error) {
            console.error('搜索小红书笔记失败:', error);
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
    });
}

/**
 * 获取草稿列表
 */
async function handleXHSPublishListDrafts(req, res) {
    try {
        const fs = require('fs');
        const path = require('path');

        const draftsHotDir = path.resolve(__dirname, 'drafts_hot');
        const indexPath = path.join(draftsHotDir, '.index.json');

        let drafts = [];
        if (fs.existsSync(indexPath)) {
            try {
                const indexData = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
                drafts = indexData.drafts || [];
            } catch (e) {
                console.error('读取索引失败:', e);
            }
        }

        // 如果索引为空，扫描目录
        if (drafts.length === 0) {
            if (fs.existsSync(draftsHotDir)) {
                const dirs = fs.readdirSync(draftsHotDir).filter(f => {
                    const dirPath = path.join(draftsHotDir, f);
                    return fs.statSync(dirPath).isDirectory() && !f.startsWith('.');
                });

                for (const dirName of dirs) {
                    const draftPath = path.join(draftsHotDir, dirName);
                    const metadataPath = path.join(draftPath, 'metadata.json');
                    const textJsonPath = path.join(draftPath, 'text.json');

                    if (fs.existsSync(metadataPath) && fs.existsSync(textJsonPath)) {
                        try {
                            const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'));
                            const textData = JSON.parse(fs.readFileSync(textJsonPath, 'utf-8'));

                            drafts.push({
                                draft_id: dirName,
                                title: metadata.title || textData.title || '未命名',
                                created_at: metadata.created_at || metadata.draft_id,
                                has_video: fs.existsSync(path.join(draftPath, 'video.mp4')),
                                files: fs.readdirSync(draftPath)
                            });
                        } catch (e) {
                            console.error(`读取草稿 ${dirName} 失败:`, e);
                        }
                    }
                }
            }
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
            success: true,
            data: {
                drafts,
                count: drafts.length,
                drafts_dir: draftsHotDir
            }
        }));
    } catch (error) {
        console.error('获取草稿列表失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: error.message }));
    }
}

/**
 * 获取草稿详情
 */
async function handleXHSPublishGetDraft(req, res) {
    try {
        const draftId = req.url.split('/api/xhs-publish/drafts/')[1];
        if (!draftId) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: '缺少草稿ID' }));
            return;
        }

        const fs = require('fs');
        const path = require('path');

        const draftDir = path.resolve(__dirname, 'drafts_hot', draftId);

        if (!fs.existsSync(draftDir)) {
            res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ success: false, error: '草稿不存在' }));
            return;
        }

        const files = fs.readdirSync(draftDir).map(f => {
            const filePath = path.join(draftDir, f);
            const stat = fs.statSync(filePath);
            return {
                name: f,
                path: filePath,
                size: stat.size,
                is_file: stat.isFile()
            };
        });

        // 读取草稿内容
        let draftContent = null;
        const textJsonPath = path.join(draftDir, 'text.json');
        if (fs.existsSync(textJsonPath)) {
            try {
                draftContent = JSON.parse(fs.readFileSync(textJsonPath, 'utf-8'));
            } catch (e) {
                console.error('读取text.json失败:', e);
            }
        }

        // 读取元数据
        let metadata = null;
        const metadataPath = path.join(draftDir, 'metadata.json');
        if (fs.existsSync(metadataPath)) {
            try {
                metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'));
            } catch (e) {
                console.error('读取metadata.json失败:', e);
            }
        }

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({
            success: true,
            data: {
                draft_id: draftId,
                draft_dir: draftDir,
                files,
                content: draftContent,
                metadata
            }
        }));
    } catch (error) {
        console.error('获取草稿详情失败:', error);
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: error.message }));
    }
}

// ==================== 完整自动工作流 API ====================

/**
 * 完整自动化工作流：从文案生成到自动发布
 * 流程：生成文案 -> 配音 -> 匹配素材 -> 补充素材 -> 处理视频 -> 合并 -> 字幕 -> 发布
 */
async function handleAutoWorkflowFullProcess(req, res) {
    let body = '';
    req.on('data', chunk => body += chunk.toString());
    req.on('end', async () => {
        try {
            const {
                projectPath,
                productInfo,
                theme,
                targetDuration = 30,
                platform = 'xiaohongshu',
                matchThreshold = 0.5,
                autoPublish = true,
                ttsService = 'paddlespeech',
                paddleVoice = 'female',
                voiceSpeed = 1.0
            } = JSON.parse(body || '{}');

            // 设置 SSE 响应头
            res.writeHead(200, {
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache',
                'Connection': 'keep-alive'
            });

            const sendProgress = (step, message, progress) => {
                res.write(`data: ${JSON.stringify({ step, message, progress })}\n\n`);
                console.log(`   [步骤${step}] ${message} (${progress}%)`);
            };

            // 🔑 如果需要自动发布，先检查登录状态（在生成任何内容之前）
            if (autoPublish) {
                sendProgress(0, '检查小红书登录状态...', 0);
                console.log('');
                console.log('========================================');
                console.log('🔍 检查小红书登录状态...');
                console.log('========================================');

                const toolkitPath = path.resolve(__dirname, 'xhs-toolkit-main');
                const cookiesPath = path.join(toolkitPath, 'xhs_cookies.json');

                let needLogin = false;
                if (!fs.existsSync(cookiesPath)) {
                    console.log('❌ 未找到cookies文件，需要登录');
                    needLogin = true;
                } else {
                    try {
                        const cookiesData = JSON.parse(fs.readFileSync(cookiesPath, 'utf-8'));
                        const cookies = cookiesData.cookies || [];

                        // 只检查前4个基础cookies，缺少超过2个才判定为需要登录
                        const basicCookies = ['web_session', 'a1', 'gid', 'webId'];
                        const cookieNames = cookies.map(c => c.name);
                        const foundBasic = basicCookies.filter(name => cookieNames.includes(name));
                        const missingBasic = basicCookies.filter(name => !cookieNames.includes(name));

                        if (missingBasic.length > 2) {
                            console.log(`❌ 缺少重要cookies: ${missingBasic.join(', ')}`);
                            console.log('⚠️  关键cookies缺失，无法正常发布');
                            needLogin = true;
                        } else if (missingBasic.length > 0) {
                            console.log(`⚠️  缺少次要cookies: ${missingBasic.join(', ')}`);
                            console.log('✅ 登录状态基本有效，继续执行');
                        } else {
                            console.log('✅ Cookies检查通过');
                        }
                    } catch (error) {
                        console.error('❌ 读取cookies文件失败:', error.message);
                        needLogin = true;
                    }
                }

                if (needLogin) {
                    console.log('');
                    console.log('========================================');
                    console.log('🔑 需要登录小红书');
                    console.log('========================================');
                    console.log('💡 请在前端页面扫描二维码登录后重试');
                    console.log('');

                    // 返回需要登录的错误
                    res.write(`data: ${JSON.stringify({
                        success: false,
                        error: 'NEED_LOGIN'
                    })}\n\n`);
                    res.end();
                    return;
                }

                sendProgress(0, '登录状态验证通过', 5);
                console.log('');
            }

            const timestamp = Date.now();
            const tempDir = path.join(projectPath || __dirname, 'temp', `workflow_${timestamp}`);
            if (!fs.existsSync(tempDir)) {
                fs.mkdirSync(tempDir, { recursive: true });
            }

            // 步骤1: 生成文案
            sendProgress(1, '正在生成文案...', 10);

            const apiKey = config['Gemini-API-KEY'] || process.env.GEMINI_API_KEY;
            const baseUrl = config['Gemini-BASE-URL'] || 'https://generativelanguage.googleapis.com';
            const model = config['Gemini-MODEL'] || 'gemini-1.5-flash';

            if (!apiKey) {
                throw new Error('未配置 API Key');
            }

            // 调用 LLM 生成文案
            const scriptPrompt = `请为以下产品生成一个${targetDuration}秒的${platform}视频脚本：
产品信息：${productInfo}
主题：${theme}

要求：
1. 生成5-8个场景
2. 每个场景包含：场景编号、描述、配音文案、时长
3. 配音文案要简洁有力，适合短视频
4. 返回JSON格式：{ "hook": "标题", "scenes": [{ "sceneNumber": 1, "description": "场景描述", "voiceover": "配音文案", "duration": 5 }] }`;

            let script;
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 60000);

                let scriptResponse;

                // 判断是否为 GLM API
                if (baseUrl.includes('bigmodel.cn')) {
                    const endpoint = `${baseUrl}/chat/completions`;
                    scriptResponse = await fetch(endpoint, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${apiKey}`
                        },
                        body: JSON.stringify({
                            model: model,
                            messages: [{ role: 'user', content: scriptPrompt }],
                            temperature: 0.8
                        }),
                        signal: controller.signal
                    });

                    clearTimeout(timeoutId);

                    if (!scriptResponse.ok) {
                        throw new Error(`GLM API 返回错误: ${scriptResponse.status}`);
                    }

                    const scriptData = await scriptResponse.json();
                    let scriptText = scriptData.choices?.[0]?.message?.content || '';

                    // 提取 JSON
                    const jsonMatch = scriptText.match(/\{[\s\S]*\}/);
                    if (!jsonMatch) {
                        throw new Error('无法从 GLM 响应中提取脚本');
                    }

                    script = JSON.parse(jsonMatch[0]);

                } else {
                    // Gemini API
                    const geminiUrl = `${baseUrl}/v1beta/models/${model}:generateContent?key=${apiKey}`;
                    scriptResponse = await fetch(geminiUrl, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            contents: [{ parts: [{ text: scriptPrompt }] }]
                        }),
                        signal: controller.signal
                    });

                    clearTimeout(timeoutId);

                    if (!scriptResponse.ok) {
                        throw new Error(`Gemini API 返回错误: ${scriptResponse.status}`);
                    }

                    const scriptData = await scriptResponse.json();
                    let scriptText = scriptData.candidates?.[0]?.content?.parts?.[0]?.text || '';

                    // 提取 JSON
                    const jsonMatch = scriptText.match(/\{[\s\S]*\}/);
                    if (!jsonMatch) {
                        throw new Error('无法从 Gemini 响应中提取脚本');
                    }

                    script = JSON.parse(jsonMatch[0]);
                }
            } catch (error) {
                console.error('Gemini API 调用失败:', error);
                // 使用默认脚本作为回退
                sendProgress(1, 'Gemini API 失败，使用默认脚本', 15);
                script = {
                    hook: `${productInfo} - ${theme}`,
                    scenes: [
                        { sceneNumber: 1, description: '产品展示', voiceover: `介绍${productInfo}`, duration: 6 },
                        { sceneNumber: 2, description: '功能特点', voiceover: '展示核心功能', duration: 6 },
                        { sceneNumber: 3, description: '使用场景', voiceover: '实际应用演示', duration: 6 },
                        { sceneNumber: 4, description: '用户评价', voiceover: '用户好评如潮', duration: 6 },
                        { sceneNumber: 5, description: '行动号召', voiceover: '立即体验', duration: 6 }
                    ]
                };
            }
            sendProgress(1, `文案生成完成，共 ${script.scenes.length} 个场景`, 20);

            // 步骤2: 🎙️ 为每个场景生成配音（使用混剪真人视频的实现）
            sendProgress(2, '正在生成配音...', 25);
            const sceneAudios = await generateVoiceoverForScenes(
                script.scenes,
                tempDir,
                timestamp,
                { ttsService, paddleVoice, voiceSpeed }
            );

            if (sceneAudios.length === 0) {
                throw new Error('配音生成失败');
            }

            // 更新场景时长为真实配音时长
            sceneAudios.forEach(audio => {
                const scene = script.scenes.find(s => s.sceneNumber === audio.sceneNumber);
                if (scene) {
                    scene.duration = audio.duration;  // 使用真实配音时长
                }
            });

            sendProgress(2, `配音生成完成，总时长 ${sceneAudios.reduce((sum, a) => sum + a.duration, 0).toFixed(1)}秒`, 30);

            // 步骤3-4: 逐个场景匹配素材或爬取
            sendProgress(3, '开始为每个场景准备素材...', 35);

            // 获取素材库
            const materialsDir = path.join(projectPath || __dirname, 'materials');
            if (!fs.existsSync(materialsDir)) {
                fs.mkdirSync(materialsDir, { recursive: true });
            }

            // 扫描素材库（排除示例素材）
            const segments = [];
            const scanDir = (dir) => {
                const files = fs.readdirSync(dir);
                for (const file of files) {
                    const filePath = path.join(dir, file);
                    const stat = fs.statSync(filePath);
                    if (stat.isDirectory()) {
                        scanDir(filePath);
                    } else if (/\.(mp4|mov|avi)$/i.test(file) && !/sample\d+/i.test(file)) {
                        // 排除示例素材
                        segments.push({
                            path: filePath,
                            label: file.replace(/\.[^.]+$/, ''),
                            description: file
                        });
                    }
                }
            };
            scanDir(materialsDir);

            console.log(`\n📦 素材库中有 ${segments.length} 个可用素材`);

            // 🔑 核心逻辑：逐个场景处理
            const videoClips = [];
            const ffmpegPath = getFFmpegPath();

            for (let i = 0; i < script.scenes.length; i++) {
                const scene = script.scenes[i];
                const progress = 35 + Math.floor((i / script.scenes.length) * 30);

                sendProgress(3, `场景 ${i+1}/${script.scenes.length}: ${scene.voiceover.substring(0, 30)}...`, progress);
                console.log(`\n🎬 处理场景 ${scene.sceneNumber}: ${scene.voiceover}`);

                let finalVideoPath = null;

                // 步骤1: 尝试从素材库匹配
                if (segments.length > 0) {
                    try {
                        const matchResult = await matchMaterialsWithGemini([scene], segments, 'vertical');
                        if (matchResult && matchResult.matchedScenes && matchResult.matchedScenes.length > 0) {
                            const matched = matchResult.matchedScenes[0];
                            if (matched.matchScore >= matchThreshold && matched.matchedSegment?.path) {
                                finalVideoPath = matched.matchedSegment.path;
                                console.log(`   ✅ 素材库匹配成功: ${path.basename(finalVideoPath)} (匹配度: ${matched.matchScore})`);
                            }
                        }
                    } catch (error) {
                        console.log(`   ⚠️ 素材匹配失败: ${error.message}`);
                    }
                }

                // 步骤2: 如果没有匹配，爬取小红书
                if (!finalVideoPath) {
                    console.log(`   🔍 素材库无匹配，开始爬取小红书...`);
                    const keywords = extractKeywords(scene.description || scene.voiceover);
                    const searchKeywords = keywords || `视频素材 ${scene.sceneNumber}`;

                    try {
                        const searchResult = await new Promise((resolve, reject) => {
                            const mockReq = {
                                on: (event, handler) => {
                                    if (event === 'data') {
                                        handler(JSON.stringify({
                                            keyword: searchKeywords,
                                            limit: 5,
                                            downloadPath: materialsDir  // 🔑 直接下载到素材库根目录
                                        }));
                                    } else if (event === 'end') {
                                        handler();
                                    }
                                }
                            };
                            const mockRes = {
                                writeHead: () => {},
                                end: (data) => {
                                    try {
                                        resolve(JSON.parse(data));
                                    } catch (e) {
                                        reject(e);
                                    }
                                }
                            };
                            handleXHSSearchAndDownload(mockReq, mockRes);
                        });

                        if (searchResult.success && searchResult.materials && searchResult.materials.length > 0) {
                            finalVideoPath = searchResult.materials[0].path;
                            console.log(`   ✅ 小红书爬取成功: ${path.basename(finalVideoPath)}`);

                            // 🔑 将新爬取的素材添加到素材库列表，供后续场景使用
                            segments.push({
                                path: finalVideoPath,
                                label: path.basename(finalVideoPath, path.extname(finalVideoPath)),
                                description: searchResult.materials[0].title || searchKeywords
                            });
                        } else {
                            console.log(`   ❌ 小红书未找到相关视频`);
                        }
                    } catch (error) {
                        console.error(`   ❌ 爬取失败: ${error.message}`);
                    }
                }

                // 🔑 步骤2.5: 如果小红书也没有，使用素材库中的任意视频作为保底
                if (!finalVideoPath && segments.length > 0) {
                    // 随机选择一个素材库中的视频
                    const fallbackVideo = segments[Math.floor(Math.random() * segments.length)];
                    finalVideoPath = fallbackVideo.path;
                    console.log(`   🛡️ 使用保底素材: ${path.basename(finalVideoPath)}`);
                }

                // 步骤3: 裁剪/循环视频到配音时长
                if (finalVideoPath && scene.duration > 0) {
                    try {
                        // 获取视频实际时长
                        const ffprobePath = getFFprobePath();
                        const probeResult = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${finalVideoPath}"`);
                        const actualDuration = parseFloat(probeResult.stdout.trim()) || 0;

                        const trimmedFileName = `scene${scene.sceneNumber}_${Date.now()}.mp4`;
                        const trimmedVideoPath = path.join(materialsDir, trimmedFileName);

                        if (actualDuration < scene.duration) {
                            // 视频太短，循环播放
                            const loopCount = Math.ceil(scene.duration / actualDuration) + 1;
                            console.log(`   🔄 视频 ${actualDuration.toFixed(1)}秒 < 配音 ${scene.duration.toFixed(1)}秒，循环 ${loopCount} 次后裁剪`);
                            await execPromise(`"${ffmpegPath}" -stream_loop ${loopCount - 1} -i "${finalVideoPath}" -t ${scene.duration} -c:v libx264 -preset fast -crf 23 -c:a aac -y "${trimmedVideoPath}"`);
                        } else {
                            // 视频足够长，直接裁剪
                            console.log(`   ✂️ 裁剪视频到 ${scene.duration.toFixed(1)}秒`);
                            await execPromise(`"${ffmpegPath}" -i "${finalVideoPath}" -t ${scene.duration} -c:v libx264 -preset fast -crf 23 -c:a aac -y "${trimmedVideoPath}"`);
                        }

                        finalVideoPath = trimmedVideoPath;
                        console.log(`   ✅ 视频处理完成: ${path.basename(finalVideoPath)}`);
                    } catch (error) {
                        console.error(`   ⚠️ 视频处理失败: ${error.message}，使用原始视频`);
                    }
                }

                // 步骤4: 添加到视频片段列表
                if (finalVideoPath) {
                    videoClips.push({
                        path: finalVideoPath,
                        duration: scene.duration,
                        voiceover: scene.voiceover,
                        sceneNumber: scene.sceneNumber
                    });
                    console.log(`   ✅ 场景 ${scene.sceneNumber} 素材准备完成`);
                } else {
                    console.error(`   ❌ 场景 ${scene.sceneNumber} 无法获取素材`);
                }
            }

            if (videoClips.length === 0) {
                throw new Error('所有场景都无法获取素材。请检查：\n1. 网络连接是否正常\n2. 小红书登录状态\n3. 或手动添加视频到 materials 文件夹');
            }

            sendProgress(5, `素材准备完成，共 ${videoClips.length} 个视频片段`, 65);
            console.log(`\n✅ 所有场景素材准备完成，共 ${videoClips.length} 个片段`);

            // 步骤6: 合并配音文件
            sendProgress(6, '正在合并配音...', 70);
            const mergedAudioPath = path.join(tempDir, `merged_audio_${timestamp}.mp3`);
            await mergeSceneAudios(sceneAudios, mergedAudioPath);
            sendProgress(6, '配音合并完成', 72);

            // 步骤7: 合并视频片段（使用混剪真人视频的实现）
            sendProgress(7, '正在合并视频片段...', 75);
            const mergedVideoPath = path.join(tempDir, `merged_video_${timestamp}.mp4`);
            await mergeVideoClips(videoClips, mergedVideoPath, 'fade');
            sendProgress(7, '视频合并完成', 78);

            // 步骤8: 添加配音到视频 - 🔧 确保视频时长至少等于配音时长
            sendProgress(8, '正在添加配音...', 80);
            const videoWithAudioPath = path.join(tempDir, `video_with_audio_${timestamp}.mp4`);

            // 获取视频和音频的时长
            const ffprobePath = getFFprobePath();
            const videoProbe = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${mergedVideoPath}"`);
            const audioprobe = await execPromise(`"${ffprobePath}" -v quiet -show_entries format=duration -of csv=p=0 "${mergedAudioPath}"`);
            const videoDuration = parseFloat(videoProbe.stdout.trim()) || 0;
            const audioDuration = parseFloat(audioprobe.stdout.trim()) || 0;

            console.log(`   视频时长: ${videoDuration.toFixed(2)}秒, 配音时长: ${audioDuration.toFixed(2)}秒`);

            const timeDiff = audioDuration - videoDuration;

            if (timeDiff > 3) {
                // 配音比视频长超过3秒，循环播放视频
                console.log(`   ⚠️ 配音比视频长 ${timeDiff.toFixed(2)}秒，循环播放视频`);
                const loopCount = Math.ceil(audioDuration / videoDuration);
                const extendedVideoPath = path.join(tempDir, `extended_video_${timestamp}.mp4`);
                await execPromise(`"${ffmpegPath}" -stream_loop ${loopCount - 1} -i "${mergedVideoPath}" -t ${audioDuration} -c:v libx264 -preset fast -crf 23 -y "${extendedVideoPath}"`);
                await execPromise(`"${ffmpegPath}" -i "${extendedVideoPath}" -i "${mergedAudioPath}" -c:v copy -c:a aac -map 0:v:0 -map 1:a:0 -shortest -y "${videoWithAudioPath}"`);
                try { fs.unlinkSync(extendedVideoPath); } catch (e) {}
            } else if (timeDiff > 0 && timeDiff <= 3) {
                // 配音比视频长0-3秒，添加黑屏过渡
                console.log(`   ⚠️ 配音比视频长 ${timeDiff.toFixed(2)}秒，添加黑屏过渡`);
                const blackDuration = timeDiff + 0.5; // 多加0.5秒确保完整
                const extendedVideoPath = path.join(tempDir, `extended_video_${timestamp}.mp4`);
                // 获取视频分辨率
                const resProbe = await execPromise(`"${ffprobePath}" -v quiet -select_streams v:0 -show_entries stream=width,height -of csv=p=0 "${mergedVideoPath}"`);
                const [width, height] = resProbe.stdout.trim().split(',').map(v => parseInt(v) || 1080);
                // 添加黑屏并淡出
                await execPromise(`"${ffmpegPath}" -i "${mergedVideoPath}" -f lavfi -i color=c=black:s=${width}x${height}:d=${blackDuration} -filter_complex "[0:v][1:v]xfade=transition=fade:duration=1:offset=${videoDuration - 1}[outv]" -map "[outv]" -c:v libx264 -preset fast -crf 23 -y "${extendedVideoPath}"`);
                await execPromise(`"${ffmpegPath}" -i "${extendedVideoPath}" -i "${mergedAudioPath}" -c:v copy -c:a aac -map 0:v:0 -map 1:a:0 -shortest -y "${videoWithAudioPath}"`);
                try { fs.unlinkSync(extendedVideoPath); } catch (e) {}
            } else {
                // 视频时长足够，直接合并
                console.log(`   ✅ 视频时长足够，直接合并`);
                await execPromise(`"${ffmpegPath}" -i "${mergedVideoPath}" -i "${mergedAudioPath}" -c:v copy -c:a aac -map 0:v:0 -map 1:a:0 -shortest -y "${videoWithAudioPath}"`);
            }
            sendProgress(8, '配音添加完成', 82);

            // 步骤9: 添加字幕
            sendProgress(9, '正在添加字幕...', 85);
            const finalVideoPath = path.join(tempDir, `final_video_${timestamp}.mp4`);

            // 生成 SRT 字幕文件
            const srtPath = path.join(tempDir, `subtitle_${timestamp}.srt`);
            let srtContent = '';
            let currentTime = 0;
            sceneAudios.forEach((audio, index) => {
                const startTime = currentTime;
                const endTime = currentTime + audio.duration;
                srtContent += `${index + 1}\n`;
                srtContent += `${formatSRTTime(startTime)} --> ${formatSRTTime(endTime)}\n`;
                srtContent += `${audio.text}\n\n`;
                currentTime = endTime;
            });
            fs.writeFileSync(srtPath, srtContent, 'utf-8');

            // 添加字幕到视频 - 🔧 字体大小统一为 12
            const srtPathFixed = srtPath.replace(/\\/g, '/').replace(/:/g, '\\:');
            const subtitleStyle = "FontSize=12,PrimaryColour=&HFFFFFF&,OutlineColour=&HFF69B4&,BorderStyle=1,Outline=1,Shadow=1";
            await execPromise(`"${ffmpegPath}" -i "${videoWithAudioPath}" -vf "subtitles='${srtPathFixed}':force_style='${subtitleStyle}'" -c:a copy -y "${finalVideoPath}"`);
            sendProgress(9, '字幕添加完成', 88);

            // 步骤10: 创建草稿
            sendProgress(10, '创建草稿...', 90);
            const draftResult = await createDraft({
                videoPath: finalVideoPath,
                title: script.hook || '视频标题',
                desc: script.scenes.map(s => s.voiceover).join(' ').substring(0, 1000)
            });
            const draftId = draftResult.draftId;
            sendProgress(10, '草稿创建完成', 93);

            // 步骤10: 自动发布
            if (autoPublish) {
                sendProgress(10, '正在发布到小红书...', 95);
                try {
                    // 🔑 使用新的xhs_toolkit.py发布方式
                    const publishResult = await publishToXHSWithToolkit({
                        projectPath: projectPath,
                        title: script.hook || '视频标题',
                        content: script.scenes.map(s => s.voiceover).join(' ').substring(0, 1000),
                        videoPath: finalVideoPath
                    });

                    if (publishResult.success) {
                        sendProgress(10, '发布成功！', 100);
                    } else {
                        sendProgress(10, `发布失败: ${publishResult.message}`, 100);
                    }
                } catch (error) {
                    console.error('   发布失败:', error);
                    sendProgress(10, `发布失败: ${error.message}，草稿已保存`, 100);
                }
            } else {
                sendProgress(10, '草稿已创建，跳过自动发布', 100);
            }

            res.write(`data: ${JSON.stringify({
                success: true,
                videoPath: finalVideoPath,
                draftId: draftId,
                message: '工作流完成'
            })}\n\n`);
            res.end();

        } catch (error) {
            console.error('自动工作流失败:', error);
            res.write(`data: ${JSON.stringify({
                success: false,
                error: error.message
            })}\n\n`);
            res.end();
        }
    });
}

