/**
 * 小红书创作者完整数据获取工具
 * 参考 MediaCrawler 的 Python 实现方式，使用 JavaScript 实现以下功能：
 * 1. 根据关键词搜索帖子
 * 2. 根据帖子获取创作者详细信息
 * 3. 获取创作者的所有帖子
 * 4. 下载帖子的图片和视频
 *
 * 使用方法：
 * node get_creator_id.js --keyword "宠物仓鼠" --max-creators 5 --max-posts 10
 *
 * @author jiaqi
 * @date 2025
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

// 🔧 必须在 import playwright 之前设置浏览器路径
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const videoAutoRoot = path.resolve(__dirname, '..', '..', '..');
const browserPath = path.join(videoAutoRoot, 'playwright-browsers');
process.env.PLAYWRIGHT_BROWSERS_PATH = browserPath;
console.log(`[get_creator_id] 设置浏览器路径: ${browserPath}`);

import { chromium } from 'playwright';

// 配置
const CONFIG = {
    // 基础配置
    HEADLESS: true,  // 🔧 改为后台运行，不显示浏览器窗口
    CDP_MODE: false,
    ENABLE_PROXY: false,
    IP_PROXY_POOL_COUNT: 0,

    // 爬取限制
    CRAWLER_MAX_NOTES_COUNT: 100,//最大贴子数
    CRAWLER_MAX_COMMENTS_COUNT_SINGLENOTES: 50,//最多评论数
    CRAWLER_MAX_SLEEP_SEC: 2,
    MAX_CONCURRENCY_NUM: 5,

    // 媒体下载
    ENABLE_GET_MEDIA: true,
    ENABLE_GET_COMMENTS: true,
    ENABLE_GET_SUB_COMMENTS: false,

    // 数据保存路径
    DATA_DIR: path.join(__dirname, '..', 'data', 'xhs'),
    CREATOR_DETAIL_DIR: path.join(__dirname, '..', 'creator_detail', 'xhs'),
    CREATOR_RESOURCE_DIR: path.join(__dirname, '..', 'creator_resource', 'xhs'),

    // Cookie 持久化
    COOKIE_FILE: path.join(__dirname, '.xhs_cookies.json'),

    // 小红书配置
    INDEX_URL: "https://www.xiaohongshu.com",
    API_HOST: "https://edith.xiaohongshu.com",
    USER_AGENT: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
};

// ==================== 工具函数 ====================

/**
 * 延迟函数
 */
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * 重试
 */
async function retry(fn, maxAttempts = 3, delayMs = 1000) {
    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await fn();
        } catch (e) {
            lastError = e;
            if (attempt < maxAttempts) {
                console.log(`[重试] 第 ${attempt} 次尝试失败: ${e.message}，${delayMs}ms 后重试...`);
                await sleep(delayMs);
            }
        }
    }
    throw lastError;
}

/**
 * 生成搜索ID (base36编码)
 */
function getSearchId() {
    // Python: time.time() 返回秒级时间戳（如 1733584000.123）
    // time.time() * 1000 = 1733584000123.123
    // int(...) 会截断为 1733584000123
    // 秒级时间戳 * 1000（整数部分）
    const now = Date.now();  // 毫秒级时间戳
    const timestampMs = now; 

    // 使用BigInt处理大数左移64位
    const e = BigInt(timestampMs) << BigInt(64);

    // 随机数
    const t = BigInt(Math.floor(Math.random() * 2147483646));

    return base36Encode(e + t);
}

/**
 * Base36 编码
 * 支持BigInt
 */
function base36Encode(number) {
    const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

    // 处理负数
    let sign = '';
    if (number < 0) {
        sign = '-';
        number = -number;
    }

    // 转换为BigInt以确保正确处理
    const num = BigInt(number);

    if (num === 0n) return '0';
    if (num < 36n) return sign + alphabet[Number(num)];

    let base36 = '';
    let n = num;
    while (n > 0n) {
        const remainder = Number(n % 36n);
        base36 = alphabet[remainder] + base36;
        n = n / 36n;
    }

    return sign + base36;
}

/**
 * 确保目录存在
 */
function ensureDir(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
}

/**
 * 紧凑JSON序列化（与 Python json.dumps(separators=(",", ":"), ensure_ascii=False) 一致）
 */
function compactJsonStringify(obj) {
    const jsonStr = JSON.stringify(obj, (key, value) => {
        // 处理 undefined 值 -> null
        if (typeof value === 'undefined') {
            return null;
        }
        return value;
    });

    // 解码所有 Unicode 转义序列（\uXXXX）以匹配 ensure_ascii=False
    // 例如："\u6d4b\u8bd5" -> "测试"
    return jsonStr.replace(/\\u([0-9a-fA-F]{4})/g, (match, hex) => {
        const codePoint = parseInt(hex, 16);
        const char = String.fromCharCode(codePoint);
        // 解码所有 Unicode 字符以匹配 ensure_ascii=False 行为
        return char;
    });
}

/**
 * 安全的文件名
 */
function safeFilename(name) {
    // 移除emoji和特殊Unicode字符
    return name
        .replace(/[<>:"/\\|?*]/g, '_')
        .replace(/[\u{1F300}-\u{1F9FF}]/gu, '') // emoji
        .replace(/[\u{2600}-\u{26FF}]/gu, '')   // 符号
        .replace(/[\u{2700}-\u{27BF}]/gu, '')   // 装饰符号
        .replace(/[\u{FE00}-\u{FE0F}]/gu, '')   // 变体选择器
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '');
}

/**
 * 从URL中提取参数
 * 与 Python crawler_util.py 中的 extract_url_params_to_dict 一致
 */
function extractUrlParams(url) {
    const params = {};
    const queryString = url.split('?')[1];
    if (queryString) {
        queryString.split('&').forEach(param => {
            const [key, value] = param.split('=');
            params[decodeURIComponent(key)] = decodeURIComponent(value || '');
        });
    }
    return params;
}

/**
 * 从创作者URL中解析信息
 * 与 Python help.py 中的 parse_creator_info_from_url() 完全一致
 * 支持以下格式:
 * 1. 完整URL: "https://www.xiaohongshu.com/user/profile/5eb8e1d400000000010075ae?xsec_token=...&xsec_source=..."
 * 2. 纯ID: "5eb8e1d400000000010075ae" (24位十六进制字符)
 */
function parseCreatorUrl(url) {
    // 如果是纯ID格式(24位十六进制字符),直接返回
    // 与 Python: if len(url) == 24 and all(c in "0123456789abcdef" for c in url)
    if (url.length === 24 && /^[0-9a-f]{24}$/.test(url)) {
        return {
            user_id: url,
            xsec_token: '',
            xsec_source: ''
        };
    }

    // 从URL中提取user_id: /user/profile/xxx
    // 与 Python: user_pattern = r'/user/profile/([^/?]+)'
    const userPattern = /\/user\/profile\/([^\/?]+)/;
    const match = url.match(userPattern);
    if (match) {
        const user_id = match[1];
        // 提取xsec_token和xsec_source参数
        const params = extractUrlParams(url);
        const xsec_token = params.xsec_token || '';
        const xsec_source = params.xsec_source || '';
        return {
            user_id,
            xsec_token,
            xsec_source
        };
    }

    throw new Error(`无法从URL中解析出创作者信息: ${url}`);
}

// ==================== 工具函数：签名生成 ====================

/**
 * 生成 trace ID
 * 与 Python help.py 中的 get_b3_trace_id() 一致
 */
function getTraceId() {
    const chars = 'abcdef0123456789';
    let traceId = '';
    for (let i = 0; i < 16; i++) {
        traceId += chars[Math.floor(Math.random() * chars.length)];
    }
    return traceId;
}

/**
 * 计算字符串的 MD5 哈希值（纯 JS 实现）
 */
function md5Hex(str) {
    function rotateLeft(val, bits) {
        return (val << bits) | (val >>> (32 - bits));
    }

    function addUnsigned(a, b) {
        return (a + b) >>> 0;
    }

    function cmn(q, a, b, x, s, t) {
        a = addUnsigned(addUnsigned(a, q), addUnsigned(x, t));
        return addUnsigned(rotateLeft(a, s), b);
    }

    function ff(a, b, c, d, x, s, t) {
        return cmn((b & c) | ((~b) & d), a, b, x, s, t);
    }

    function gg(a, b, c, d, x, s, t) {
        return cmn((b & d) | (c & (~d)), a, b, x, s, t);
    }

    function hh(a, b, c, d, x, s, t) {
        return cmn(b ^ c ^ d, a, b, x, s, t);
    }

    function ii(a, b, c, d, x, s, t) {
        return cmn(c ^ (b | (~d)), a, b, x, s, t);
    }

    function convertToWordArray(str) {
        let lWordCount;
        const lMessageLength = str.length;
        const lNumberOfWordsTemp1 = lMessageLength + 8;
        const lNumberOfWordsTemp2 = (lNumberOfWordsTemp1 - (lNumberOfWordsTemp1 % 64)) / 64;
        const lNumberOfWords = (lNumberOfWordsTemp2 + 1) * 16;
        const lWordArray = Array(lNumberOfWords - 1);
        let lBytePosition = 0;
        let lByteCount = 0;
        while (lByteCount < lMessageLength) {
            lWordCount = (lByteCount - (lByteCount % 4)) / 4;
            lBytePosition = (lByteCount % 4) * 8;
            lWordArray[lWordCount] = (lWordArray[lWordCount] | (str.charCodeAt(lByteCount) << lBytePosition));
            lByteCount++;
        }
        lWordCount = (lByteCount - (lByteCount % 4)) / 4;
        lBytePosition = (lByteCount % 4) * 8;
        lWordArray[lWordCount] = lWordArray[lWordCount] | (0x80 << lBytePosition);
        lWordArray[lNumberOfWords - 2] = lMessageLength << 3;
        lWordArray[lNumberOfWords - 1] = lMessageLength >>> 29;
        return lWordArray;
    }

    function wordToHex(lValue) {
        let wordToHexValue = '', wordToHexValueTemp = '', lByte, lCount;
        for (lCount = 0; lCount <= 3; lCount++) {
            lByte = (lValue >>> (lCount * 8)) & 255;
            wordToHexValueTemp = '0' + lByte.toString(16);
            wordToHexValue = wordToHexValue + wordToHexValueTemp.substr(wordToHexValueTemp.length - 2, 2);
        }
        return wordToHexValue;
    }

    const S11 = 7, S12 = 12, S13 = 17, S14 = 22;
    const S21 = 5, S22 = 9, S23 = 14, S24 = 20;
    const S31 = 4, S32 = 11, S33 = 16, S34 = 23;
    const S41 = 6, S42 = 10, S43 = 15, S44 = 21;

    const x = convertToWordArray(str);
    let a = 0x67452301, b = 0xEFCDAB89, c = 0x98BADCFE, d = 0x10325476;

    for (let i = 0; i < x.length; i += 16) {
        const AA = a, BB = b, CC = c, DD = d;
        a = ff(a, b, c, d, x[i + 0], S11, 0xD76AA478);
        d = ff(d, a, b, c, x[i + 1], S12, 0xE8C7B756);
        c = ff(c, d, a, b, x[i + 2], S13, 0x242070DB);
        b = ff(b, c, d, a, x[i + 3], S14, 0xC1BDCEEE);
        a = ff(a, b, c, d, x[i + 4], S11, 0xF57C0FAF);
        d = ff(d, a, b, c, x[i + 5], S12, 0x4787C62A);
        c = ff(c, d, a, b, x[i + 6], S13, 0xA8304613);
        b = ff(b, c, d, a, x[i + 7], S14, 0xFD469501);
        a = ff(a, b, c, d, x[i + 8], S11, 0x698098D8);
        d = ff(d, a, b, c, x[i + 9], S12, 0x8B44F7AF);
        c = ff(c, d, a, b, x[i + 10], S13, 0xFFFF5BB1);
        b = ff(b, c, d, a, x[i + 11], S14, 0x895CD7BE);
        a = ff(a, b, c, d, x[i + 12], S11, 0x6B901122);
        d = ff(d, a, b, c, x[i + 13], S12, 0xFD987193);
        c = ff(c, d, a, b, x[i + 14], S13, 0xA679438E);
        b = ff(b, c, d, a, x[i + 15], S14, 0x49B40821);
        a = gg(a, b, c, d, x[i + 1], S21, 0xF61E2562);
        d = gg(d, a, b, c, x[i + 6], S22, 0xC040B340);
        c = gg(c, d, a, b, x[i + 11], S23, 0x265E5A51);
        b = gg(b, c, d, a, x[i + 0], S24, 0xE9B6C7AA);
        a = gg(a, b, c, d, x[i + 5], S21, 0xD62F105D);
        d = gg(d, a, b, c, x[i + 10], S22, 0x02441453);
        c = gg(c, d, a, b, x[i + 15], S23, 0xD8A1E681);
        b = gg(b, c, d, a, x[i + 4], S24, 0xE7D3FBC8);
        a = gg(a, b, c, d, x[i + 9], S21, 0x21E1CDE6);
        d = gg(d, a, b, c, x[i + 14], S22, 0xC33707D6);
        c = gg(c, d, a, b, x[i + 3], S23, 0xF4D50D87);
        b = gg(b, c, d, a, x[i + 8], S24, 0x455A14ED);
        a = gg(a, b, c, d, x[i + 13], S21, 0xA9E3E905);
        d = gg(d, a, b, c, x[i + 2], S22, 0xFCEFA3F8);
        c = gg(c, d, a, b, x[i + 7], S23, 0x676F02D9);
        b = gg(b, c, d, a, x[i + 12], S24, 0x8D2A4C8A);
        a = hh(a, b, c, d, x[i + 5], S31, 0xFFFA3942);
        d = hh(d, a, b, c, x[i + 8], S32, 0x8771F681);
        c = hh(c, d, a, b, x[i + 11], S33, 0x6D9D6122);
        b = hh(b, c, d, a, x[i + 14], S34, 0xFDE5380C);
        a = hh(a, b, c, d, x[i + 1], S31, 0xA4BEEA44);
        d = hh(d, a, b, c, x[i + 4], S32, 0x4BDECFA9);
        c = hh(c, d, a, b, x[i + 7], S33, 0xF6BB4B60);
        b = hh(b, c, d, a, x[i + 10], S34, 0xBEBFBC70);
        a = hh(a, b, c, d, x[i + 13], S31, 0x289B7EC6);
        d = hh(d, a, b, c, x[i + 0], S32, 0xEAA127FA);
        c = hh(c, d, a, b, x[i + 3], S33, 0xD4EF3085);
        b = hh(b, c, d, a, x[i + 6], S34, 0x04881D05);
        a = hh(a, b, c, d, x[i + 9], S31, 0xD9D4D039);
        d = hh(d, a, b, c, x[i + 12], S32, 0xE6DB99E5);
        c = hh(c, d, a, b, x[i + 15], S33, 0x1FA27CF8);
        b = hh(b, c, d, a, x[i + 2], S34, 0xC4AC5665);
        a = ii(a, b, c, d, x[i + 0], S41, 0xF4292244);
        d = ii(d, a, b, c, x[i + 7], S42, 0x432AFF97);
        c = ii(c, d, a, b, x[i + 14], S43, 0xAB9423A7);
        b = ii(b, c, d, a, x[i + 5], S44, 0xFC93A039);
        a = ii(a, b, c, d, x[i + 12], S41, 0x655B59C3);
        d = ii(d, a, b, c, x[i + 3], S42, 0x8F0CCC92);
        c = ii(c, d, a, b, x[i + 10], S43, 0xFFEFF47D);
        b = ii(b, c, d, a, x[i + 1], S44, 0x85845DD1);
        a = ii(a, b, c, d, x[i + 8], S41, 0x6FA87E4F);
        d = ii(d, a, b, c, x[i + 15], S42, 0xFE2CE6E0);
        c = ii(c, d, a, b, x[i + 6], S43, 0xA3014314);
        b = ii(b, c, d, a, x[i + 13], S44, 0x4E0811A1);
        a = ii(a, b, c, d, x[i + 4], S41, 0xF7537E82);
        d = ii(d, a, b, c, x[i + 11], S42, 0xBD3AF235);
        c = ii(c, d, a, b, x[i + 2], S43, 0x2AD7D2BB);
        b = ii(b, c, d, a, x[i + 9], S44, 0xEB86D391);
        a = addUnsigned(a, AA);
        b = addUnsigned(b, BB);
        c = addUnsigned(c, CC);
        d = addUnsigned(d, DD);
    }

    return (wordToHex(a) + wordToHex(b) + wordToHex(c) + wordToHex(d)).toLowerCase();
}

/**
 * UTF-8 编码（与 Python xhs_sign.py 中的 encode_utf8 完全一致）
 * Python: quote(s, safe="~()*!.'") 然后转换为字节数组
 *
 * Python 的 quote(s, safe="~()*!.'") 行为：
 * - 保留字母数字和 -_.~（URL 标准安全字符）
 * - 额外保留 ()*!.'（safe 参数中指定的字符）
 * - 其他字符先进行 UTF-8 编码，然后转换为 %XX 格式
 *
 * 返回字节数组 (Uint8Array)
 */
function encodeUtf8(s) {
    // 模拟 Python 的 quote(s, safe="~()*!.'")
    let encoded = '';
    for (let i = 0; i < s.length; i++) {
        const char = s[i];
        const code = s.charCodeAt(i);

        // 安全字符：字母数字、-_.~ 以及 ()*!.'（与 Python 的 safe="~()*!.'" 一致）
        if (/[a-zA-Z0-9\-_.~()*!.']/.test(char)) {
            encoded += char;
        } else {
            // 其他字符：先 UTF-8 编码，然后每个字节转换为 %XX
            // 使用 TextEncoder 获取 UTF-8 字节
            const utf8Bytes = new TextEncoder().encode(char);
            for (let j = 0; j < utf8Bytes.length; j++) {
                encoded += '%' + utf8Bytes[j].toString(16).toUpperCase().padStart(2, '0');
            }
        }
    }

    // 然后将编码后的字符串转换为字节数组（与 Python 版本完全一致）
    const result = [];
    let i = 0;
    while (i < encoded.length) {
        if (encoded[i] === '%') {
            // 将 %XX 转换为字节值
            result.push(parseInt(encoded.substring(i + 1, i + 3), 16));
            i += 3;
        } else {
            // 其他字符转换为 ASCII 码
            result.push(encoded.charCodeAt(i));
            i += 1;
        }
    }
    return new Uint8Array(result);
}

/**
 * Base64 编码（自定义映射表，与 Python 实现一致）
 * 与 Python help.py 中的 b64Encode 一致
 */
const BASE64_LOOKUP = [
    "Z", "m", "s", "e", "r", "b", "B", "o", "H", "Q", "t", "N", "P", "+", "w", "O",
    "c", "z", "a", "/", "L", "p", "n", "g", "G", "8", "y", "J", "q", "4", "2", "K",
    "W", "Y", "j", "0", "D", "S", "f", "d", "i", "k", "x", "3", "V", "T", "1", "6",
    "I", "l", "U", "A", "F", "M", "9", "7", "h", "E", "C", "v", "u", "R", "X", "5"
];

function b64Encode(bytes) {
    const lookup = BASE64_LOOKUP;
    const P = bytes.length;
    const W = P % 3;
    const U = [];
    const z = 16383;
    let H = 0;
    const Z = P - W;

    while (H < Z) {
        const end = H + z > Z ? Z : H + z;
        for (let b = H; b < end; b += 3) {
            const n = ((bytes[b] << 16) & 16711680) +
                      ((bytes[b + 1] << 8) & 65280) +
                      (bytes[b + 2] & 255);
            U.push(lookup[63 & (n >> 18)] +
                   lookup[63 & (n >> 12)] +
                   lookup[(n >> 6) & 63] +
                   lookup[n & 63]);
        }
        H = end;
    }

    if (W === 1) {
        const F = bytes[P - 1];
        U.push(lookup[F >> 2] + lookup[(F << 4) & 63] + "==");
    } else if (W === 2) {
        const F = (bytes[P - 2] << 8) + bytes[P - 1];
        U.push(lookup[F >> 10] + lookup[63 & (F >> 4)] + lookup[(F << 2) & 63] + "=");
    }

    return U.join('');
}

/**
 * MRC 哈希函数（与 Python 实现一致）
 * 与 Python help.py 中的 mrc 一致
 */
function mrc(str) {
    const ie = [
        0, 1996959894, 3993919788, 2567524794, 124634137, 1886057615, 3915621685,
        2657392035, 249268274, 2044508324, 3772115230, 2547177864, 162941995,
        2125561021, 3887607047, 2428444049, 498536548, 1789927666, 4089016648,
        2227061214, 450548861, 1843258603, 4107580753, 2211677639, 325883990,
        1684777152, 4251122042, 2321926636, 335633487, 1661365465, 4195302755,
        2366115317, 997073096, 1281953886, 3579855332, 2724688242, 1006888145,
        1258607687, 3524101629, 2768942443, 901097722, 1119000684, 3686517206,
        2898065728, 853044451, 1172266101, 3705015759, 2882616665, 651767980,
        1373503546, 3369554304, 3218104598, 565507253, 1454621731, 3485111705,
        3099436303, 671266974, 1594198024, 3322730930, 2970347812, 795835527,
        1483230225, 3244367275, 3060149565, 1994146192, 31158534, 2563907772,
        4023717930, 1907459465, 112637215, 2680153253, 3904427059, 2013776290,
        251722036, 2517215374, 3775830040, 2137656763, 141376813, 2439277719,
        3865271297, 1802195444, 476864866, 2238001368, 4066508878, 1812370925,
        453092731, 2181625025, 4111451223, 1706088902, 314042704, 2344532202,
        4240017532, 1658658271, 366619977, 2362670323, 4224994405, 1303535960,
        984961486, 2747007092, 3569037538, 1256170817, 1037604311, 2765210733,
        3554079995, 1131014506, 879679996, 2909243462, 3663771856, 1141124467,
        855842277, 2852801631, 3708648649, 1342533948, 654459306, 3188396048,
        3373015174, 1466479909, 544179635, 3110523913, 3462522015, 1591671054,
        702138776, 2966460450, 3352799412, 1504918807, 783551873, 3082640443,
        3233442989, 3988292384, 2596254646, 62317068, 1957810842, 3939845945,
        2647816111, 81470997, 1943803523, 3814918930, 2489596804, 225274430,
        2053790376, 3826175755, 2466906013, 167816743, 2097651377, 4027552580,
        2265490386, 503444072, 1762050814, 4150417245, 2154129355, 426522225,
        1852507879, 4275313526, 2312317920, 282753626, 1742555852, 4189708143,
        2394877945, 397917763, 1622183637, 3604390888, 2714886558, 953729732,
        1340076626, 3518719985, 2797360999, 1068828381, 1219638859, 3624741850,
        2936675148, 906185462, 1090812512, 3747672003, 2825379669, 829329135,
        1181335161, 3412177804, 3160834842, 628085408, 1382605366, 3423369109,
        3138078467, 570562233, 1426400815, 3317316542, 2998733608, 733239954,
        1555261956, 3268935591, 3050360625, 752459403, 1541320221, 2607071920,
        3965973030, 1969922972, 40735498, 2617837225, 3943577151, 1913087877,
        83908371, 2512341634, 3803740692, 2075208622, 213261112, 2463272603,
        3855990285, 2094854071, 198958881, 2262029012, 4057260610, 1759359992,
        534414190, 2176718541, 4139329115, 1873836001, 414664567, 2282248934,
        4279200368, 1711684554, 285281116, 2405801727, 4167216745, 1634467795,
        376229701, 2685067896, 3608007406, 1308918612, 956543938, 2808555105,
        3495958263, 1231636301, 1047427035, 2932959818, 3654703836, 1088359270,
        936918000, 2847714899, 3736837829, 1202900863, 817233897, 3183342108,
        3401237130, 1404277552, 615818150, 3134207493, 3453421203, 1423857449,
        601450431, 3009837614, 3294710456, 1567103746, 711928724, 3020668471,
        3272380065, 1510334235, 755167117
    ];

    const rightWithoutSign = (num, bit = 0) => {
        const val = (num >>> bit) | 0;
        return val;
    };

    let o = -1;
    const maxLen = Math.min(str.length, 57);
    for (let n = 0; n < maxLen; n++) {
        const charCode = str.charCodeAt(n);
        o = ie[(o & 255) ^ charCode] ^ rightWithoutSign(o, 8);
    }
    return (o ^ -1 ^ 3988292384) >>> 0;
}

/**
 * 构建 x-s-payload（用于 x-s 签名）
 * 与 Python 实现一致
 */
function buildXsPayload(x3Value, dataType = 'object') {
    const payload = {
        x0: '4.2.1',
        x1: 'xhs-pc-web',
        x2: 'Mac OS',
        x3: x3Value,
        x4: dataType
    };
    // 使用紧凑的 JSON 序列化（与 Python json.dumps(separators=(",", ":")) 一致）
    const payloadStr = compactJsonStringify(payload);
    // encodeUtf8 现在直接返回 Uint8Array，所以需要转换
    const bytes = encodeUtf8(payloadStr);
    return 'XYS_' + b64Encode(Array.from(bytes));
}

/**
 * 构建 x-s-common 请求头
 * 与 Python help.py 中的 sign() 函数一致
 */
function buildXsCommon(a1, b1, xS, xT) {
    const payload = {
        s0: 3,
        s1: '',
        x0: '1',
        x1: '4.2.2',
        x2: 'Mac OS',
        x3: 'xhs-pc-web',
        x4: '4.74.0',
        x5: a1,
        x6: xT,
        x7: xS,
        x8: b1,
        x9: mrc(xT + xS + b1),
        x10: 154,
        x11: 'normal'
    };
    // 使用紧凑的 JSON 序列化（与 Python json.dumps(separators=(",", ":")) 一致）
    const payloadStr = compactJsonStringify(payload);
    // encodeUtf8 现在直接返回 Uint8Array，所以需要转换
    const bytes = encodeUtf8(payloadStr);
    const result = b64Encode(Array.from(bytes));

    // 调试日志
    console.log(`[x-S-Common] a1长度=${a1?.length || 0}, b1长度=${b1?.length || 0}, b1="${b1 || ''}"`);
    console.log(`[x-S-Common] payload=`, payloadStr.substring(0, 200));

    return result;
}

// ==================== XHS API 客户端 ====================

class XHSClient {
    constructor(page, context) {
        this.page = page;
        this.context = context;
        this.cookies = '';
        this.cookieDict = {};
    }

    /**
     * 更新cookies（从 context 获取，和 Python 一致）
     */
    async updateCookies() {
        const cookies = await this.context.cookies();
        this.cookieDict = {};
        cookies.forEach(cookie => {
            this.cookieDict[cookie.name] = cookie.value;
        });
        this.cookies = cookies.map(c => `${c.name}=${c.value}`).join('; ');
    }

    /**
     * 从 localStorage 获取 b1 值
     * 与Python get_b1_from_localstorage() 一致
     */
    async getB1FromLocalStorage() {
        try {
            // 确保在正确的页面上下文中（小红书页面）
            const url = this.page.url();
            if (!url.includes('xiaohongshu.com')) {
                // 如果不在小红书页面，先导航过去
                try {
                    await this.page.goto('https://www.xiaohongshu.com', { waitUntil: 'domcontentloaded', timeout: 10000 });
                    await sleep(1000);
                } catch (e) {
                    // 忽略导航错误
                }
            }

            const b1 = await this.page.evaluate(() => {
                try {
                    return localStorage.getItem('b1') || '';
                } catch (e) {
                    return '';
                }
            });

            if (b1) {
                console.log('[b1] 成功获取 b1 值');
            } else {
                console.log('[b1] b1 值为空（这在登录前是正常的）');
            }

            return b1 || '';
        } catch (e) {
            console.warn('[b1] 获取 b1 失败:', e.message);
            return '';
        }
    }

    /**
     * 构建签名字符串（与 Python _build_sign_string 完全一致）
     * Python: json.dumps(data, separators=(",", ":"), ensure_ascii=False) for POST
     */
    buildSignString(uri, data = null, method = 'POST') {
        if (method.toUpperCase() === 'POST') {
            let result = uri;
            if (data !== null) {
                if (typeof data === 'object') {
                    // 使用紧凑序列化 + ensure_ascii=False
                    result += compactJsonStringify(data);
                } else if (typeof data === 'string') {
                    result += data;
                }
            }
            return result;
        } else {
            // GET 请求
            if (!data || Object.keys(data).length === 0) {
                return uri;
            }

            const params = [];
            for (const key of Object.keys(data)) {
                let value = data[key];
                if (Array.isArray(value)) {
                    value = value.join(',');
                } else if (value !== null) {
                    value = String(value);
                } else {
                    value = '';
                }
                // Python 使用 quote(value_str, safe='')
                value = encodeURIComponent(value);
                params.push(`${key}=${value}`);
            }
            return `${uri}?${params.join('&')}`;
        }
    }

    /**
     * 调用 window.mnsv2 函数生成签名（与 Python 实现一致）
     */
    async callMnsv2(signStr, md5Str) {
        const signStrEscaped = signStr
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'")
            .replace(/\n/g, '\\n')
            .replace(/\r/g, '\\r');
        const md5StrEscaped = md5Str.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

        try {
            const result = await this.page.evaluate((params) => {
                const { signStr, md5Str } = params;
                if (window.mnsv2) {
                    return window.mnsv2(signStr, md5Str);
                }
                return '';
            }, { signStr: signStrEscaped, md5Str: md5StrEscaped });

            if (!result) {
                console.warn('window.mnsv2 返回空值');
            } else {
                console.log(`[签名] mnsv2 返回: ${result.substring(0, 30)}...`);
            }
            return result || '';
        } catch (e) {
            console.warn('调用 window.mnsv2 失败:', e.message);
            return '';
        }
    }

    /**
     * 使用 playwright 生成 x-s 签名
     */
    async signXsWithPlaywright(uri, data = null, method = 'POST') {
        const signStr = this.buildSignString(uri, data, method);
        const md5Str = md5Hex(signStr);

        const x3Value = await this.callMnsv2(signStr, md5Str);
        const dataType = (typeof data === 'object' && data !== null) ? 'object' : 'string';
        return buildXsPayload(x3Value, dataType);
    }

    /**
     * 生成完整的签名请求头（与 Python playwright_sign.py 一致）
     */
    async getHeaders(uri, data = null, method = 'POST') {
        const a1 = this.cookieDict.a1 || '';
        const b1 = await this.getB1FromLocalStorage();

        const xS = await this.signXsWithPlaywright(uri, data, method);
        const xT = String(Date.now());

        const xSCommon = buildXsCommon(a1, b1, xS, xT);

        // 注意：不在这里设置 Cookie，因为 page.request 会自动从浏览器上下文中获取 cookies
        // 手动设置 Cookie 可能导致重复发送 cookies
        return {
            'accept': 'application/json, text/plain, */*',
            'accept-language': 'zh-CN,zh;q=0.9',
            'cache-control': 'no-cache',
            'content-type': 'application/json;charset=UTF-8',
            'origin': 'https://www.xiaohongshu.com',
            'referer': 'https://www.xiaohongshu.com/',
            'sec-ch-ua': '"Chromium";v="136", "Google Chrome";v="136", "Not.A/Brand";v="99"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"Windows"',
            'sec-fetch-dest': 'empty',
            'sec-fetch-mode': 'cors',
            'sec-fetch-site': 'same-site',
            'user-agent': CONFIG.USER_AGENT,
            // 'Cookie': this.cookies,  // 不手动设置，让 page.request 自动处理
            'X-S': xS,
            'X-T': xT,
            'x-S-Common': xSCommon,
            'X-B3-Traceid': getTraceId()
        };
    }

    /**
     * 发送GET请求（使用页面上下文的fetch API，与POST保持一致）
     */
    async get(uri, params = {}) {
        return await retry(async () => {
            const headers = await this.getHeaders(uri, params, 'GET');

            // 构建完整URL
            const url = new URL(uri, CONFIG.API_HOST);
            Object.keys(params).forEach(key => url.searchParams.append(key, params[key]));

            console.log(`\n[API请求 GET] ${uri}`);
            console.log(`[请求头-X-S] ${headers['X-S']?.substring(0, 30)}...`);
            console.log(`[请求头-X-T] ${headers['X-T']}`);

            // 使用页面上下文的 fetch API（与POST保持一致）
            const fetchHeaders = { ...headers };
            delete fetchHeaders['origin'];  // 浏览器自动添加
            delete fetchHeaders['referer']; // 浏览器自动添加

            const result = await this.page.evaluate(async (params) => {
                const { url, headers } = params;
                try {
                    const response = await fetch(url, {
                        method: 'GET',
                        headers: headers,
                        credentials: 'include'  // 包含cookies
                    });
                    const status = response.status;
                    const data = await response.json();
                    return { success: true, status, data };
                } catch (e) {
                    return { success: false, error: e.message };
                }
            }, { url: url.toString(), headers: fetchHeaders });

            if (!result.success) {
                console.error(`[错误] Fetch失败: ${result.error}`);
                throw new Error(`Fetch失败: ${result.error}`);
            }

            const responseData = result.data;
            const status = result.status;
            const ok = status >= 200 && status < 300;

            // 与Python client.py request() 中的错误处理一致
            if (status === 471 || status === 461) {
                const errorMsg = `出现验证码，请求失败，status: ${status}`;
                console.error(`[错误] ${errorMsg}`);
                const error = new Error('验证码验证失败');
                error.code = 'CAPTCHA_ERROR';
                throw error;
            }

            if (!ok) {
                console.error(`[错误] 请求失败: ${status}`, responseData);
                throw new Error(`HTTP ${status}`);
            }

            // 与Python一致: if data["success"]: return data.get("data", data.get("success", {}))
            if (responseData.success === true) {
                const resultData = responseData.data ?? responseData.items ?? {};
                console.log(`[成功] 获取到数据`);
                return resultData;
            }

            // 与Python一致: elif data["code"] == self.IP_ERROR_CODE: raise IPBlockError
            if (responseData.code === 300012) {
                const errorMsg = responseData.msg || '网络连接异常，请检查网络设置或重启试试';
                console.error(`[错误] IP被封: ${errorMsg}`);
                const error = new Error('IP被封禁');
                error.code = 'IP_BLOCKED';
                throw error;
            }

            // 其他错误
            const errorMsg = responseData.msg || responseData.message || JSON.stringify(responseData);
            console.error(`[错误] API错误: ${errorMsg}`);
            throw new Error(errorMsg);
        }, 3, 1000);
    }

    /**
     * 发送POST请求（使用页面上下文的fetch API）
     * 这更接近真实浏览器的请求行为
     */
    async post(uri, data = {}) {
        return await retry(async () => {
            const headers = await this.getHeaders(uri, data, 'POST');
            const url = new URL(uri, CONFIG.API_HOST).toString();

            const jsonBody = compactJsonStringify(data);

            console.log(`\n[API请求 POST] ${uri}`);
            console.log(`[请求体完整] ${jsonBody}`);
            console.log(`[请求体字节] ${Buffer.from(jsonBody, 'utf8').toString('base64').substring(0, 100)}...`);
            console.log(`[请求头-X-S] ${headers['X-S']?.substring(0, 30)}...`);
            console.log(`[请求头-X-T] ${headers['X-T']}`);
            console.log(`[请求头-x-S-Common] ${headers['x-S-Common']?.substring(0, 30)}...`);

            // 使用页面上下文的 fetch API，这更接近真实浏览器行为
            // 不包含 origin 和 referer，因为这些由浏览器自动处理
            const fetchHeaders = { ...headers };
            delete fetchHeaders['origin'];  // 浏览器自动添加
            delete fetchHeaders['referer']; // 浏览器自动添加

            const result = await this.page.evaluate(async (params) => {
                const { url, headers, body } = params;
                try {
                    const response = await fetch(url, {
                        method: 'POST',
                        headers: headers,
                        body: body,
                        credentials: 'include'  // 包含cookies
                    });
                    const status = response.status;
                    const data = await response.json();
                    return { success: true, status, data };
                } catch (e) {
                    return { success: false, error: e.message };
                }
            }, { url: url, headers: fetchHeaders, body: jsonBody });

            if (!result.success) {
                console.error(`[错误] Fetch失败: ${result.error}`);
                throw new Error(`Fetch失败: ${result.error}`);
            }

            const responseData = result.data;
            const status = result.status;
            const ok = status >= 200 && status < 300;

            console.log(`[响应] status=${status}, ok=${ok}`);
            console.log(`[响应体] ${JSON.stringify(responseData).substring(0, 500)}...`);

            // 与Python client.py request() 中的错误处理一致
            if (status === 471 || status === 461) {
                const errorMsg = `出现验证码，请求失败，status: ${status}`;
                console.error(`[错误] ${errorMsg}`);
                const error = new Error('验证码验证失败');
                error.code = 'CAPTCHA_ERROR';
                throw error;
            }

            if (!ok) {
                console.error(`[错误] 请求失败: ${status}`, responseData);
                throw new Error(`HTTP ${status}`);
            }

            // 与Python一致: if data["success"]: return data.get("data", data.get("success", {}))
            if (responseData.success === true) {
                const resultData = responseData.data ?? responseData.items ?? {};
                console.log(`[成功] 获取到数据，类型: ${Array.isArray(resultData) ? 'Array[' + resultData.length + ']' : typeof resultData}`);
                return resultData;
            }

            // 输出完整的响应用于调试
            console.log('[调试] API响应完整数据:', JSON.stringify(responseData).substring(0, 1000));

            // 与Python一致: elif data["code"] == self.IP_ERROR_CODE: raise IPBlockError
            if (responseData.code === 300012) {
                const errorMsg = responseData.msg || '网络连接异常，请检查网络设置或重启试试';
                console.error(`[错误] IP被封: ${errorMsg}`);
                const error = new Error('IP被封禁');
                error.code = 'IP_BLOCKED';
                throw error;
            }

            // 检查是否是账号异常或未登录错误
            const errorCode = responseData.code;
            const errorMsg = responseData.msg || responseData.message || '';

            // 账号异常 (code: -101 或 msg包含"无登录信息")
            if (errorCode === -101 || errorMsg.includes('无登录信息')) {
                console.error(`[错误] 未登录或登录信息为空 (code: ${errorCode})`);
                const error = new Error('未登录或登录信息为空');
                error.code = 'NOT_LOGGED_IN';
                throw error;
            }

            // 账号异常 (code: 300011 或 msg包含"账号异常")
            if (errorCode === 300011 || errorMsg.includes('账号异常')) {
                console.error(`[错误] 账号异常检测 (code: ${errorCode})`);
                const error = new Error('账号异常检测');
                error.code = 'ACCOUNT_ANOMALY';
                throw error;
            }

            // 其他错误
            console.warn(`[警告] API返回success=false，响应:`, JSON.stringify(responseData).substring(0, 300));
            throw new Error(errorMsg || 'API请求失败');
        }, 3, 1000);
    }

    /**
     * 根据关键词搜索笔记
     * 与 Python client.py 中的 get_note_by_keyword 一致
     */
    async getNoteByKeyword(keyword, searchId = null, page = 1, pageSize = 20, sort = 'general') {
        const uri = '/api/sns/web/v1/search/notes';
        const data = {
            keyword: keyword,
            page: page,
            page_size: pageSize,
            search_id: searchId || getSearchId(),
            sort: sort,
            note_type: 0
        };

        // 关键：在调用API前，先访问搜索页面
        // 这可能触发小红书的某些初始化逻辑
        try {
            const searchUrl = `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(keyword)}`;
            await this.page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 10000 });
            await sleep(1000);
            console.log(`[搜索] 已访问搜索页面: ${keyword}`);
        } catch (e) {
            // 忽略访问页面失败，继续调用API
            console.log(`[搜索] 访问搜索页面失败: ${e.message}`);
        }

        return await this.post(uri, data);
    }

    /**
     * 根据笔记ID获取详情
     * 与 Python client.py 中的 get_note_by_id 一致
     */
    async getNoteById(noteId, xsecSource, xsecToken) {
        const uri = '/api/sns/web/v1/feed';
        const data = {
            source_note_id: noteId,
            image_formats: ['jpg', 'webp', 'avif'],
            extra: { need_body_topic: 1 },
            xsec_source: xsecSource || 'pc_search',
            xsec_token: xsecToken
        };
        const result = await this.post(uri, data);
        if (result && result.items && result.items.length > 0) {
            return result.items[0].note_card;
        }
        return null;
    }

    /**
     * 从HTML页面获取笔记详情
     * 与 Python client.py 中的 get_note_by_id_from_html 一致
     * Python: def get_note_by_id_from_html(self, note_id, xsec_source, xsec_token, enable_cookie=False)
     */
    async getNoteByIdFromHtml(noteId, xsecSource = 'pc_search', xsecToken = '', enableCookie = true) {
        // Python: url = "https://www.xiaohongshu.com/explore/" + note_id + f"?xsec_token={xsec_token}&xsec_source={xsec_source}"
        let url = `${CONFIG.INDEX_URL}/explore/${noteId}`;
        if (xsecToken && xsecSource) {
            url += `?xsec_token=${xsecToken}&xsec_source=${xsecSource}`;
        }

        // Python: html = await self.request(method="GET", url=url, return_response=True, headers=copy_headers)
        const response = await this.page.request.fetch(url, {
            method: 'GET',
            headers: enableCookie ? {
                'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                'accept-language': 'zh-CN,zh;q=0.9',
                'user-agent': CONFIG.USER_AGENT,
                'Cookie': this.cookies
            } : {
                'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                'accept-language': 'zh-CN,zh;q=0.9',
                'user-agent': CONFIG.USER_AGENT
            }
        });

        const html = await response.text();
        // Python: return self._extractor.extract_note_detail_from_html(note_id, html)
        return this.extractNoteDetailFromHtml(noteId, html);
    }

    /**
     * 从HTML中提取笔记详情
     * 与 Python extractor.py 中的 extract_note_detail_from_html 完全一致
     * Python:
     *   state = re.findall(r"window.__INITIAL_STATE__=({.*})</script>", html)[0].replace("undefined", '""')
     *   note_dict = humps.decamelize(json.loads(state))
     *   return note_dict["note"]["note_detail_map"][note_id]["note"]
     */
    extractNoteDetailFromHtml(noteId, html) {
        // Python: if "noteDetailMap" not in html: return None
        if (!html.includes('noteDetailMap')) {
            console.log('[extractNoteDetailFromHtml] HTML不包含noteDetailMap');
            return null;
        }

        try {
            // Python: state = re.findall(r"window.__INITIAL_STATE__=({.*})</script>", html)[0].replace("undefined", '""')
            const match = html.match(/window\.__INITIAL_STATE__\s*=\s*({.+?})<\/script>/s);
            if (!match) {
                console.log('[extractNoteDetailFromHtml] 未找到__INITIAL_STATE__');
                return null;
            }

            let state = match[1];
            // Python: .replace("undefined", '""')
            state = state.replace(/:undefined/g, ':null').replace(/undefined/g, 'null');

            // Python: note_dict = humps.decamelize(json.loads(state))
            // JavaScript不需要驼峰转换，直接解析
            const noteDict = JSON.parse(state);

            // Python: return note_dict["note"]["note_detail_map"][note_id]["note"]
            // 注意：小红书的数据结构可能有变化，尝试多种路径
            let note = noteDict?.note?.note_detail_map?.[noteId]?.note ||
                          noteDict?.note?.noteDetailMap?.[noteId]?.note ||
                          noteDict?.feed?.noteDetailMap?.[noteId]?.note ||
                          noteDict?.note?.note_detail?.[noteId];

            // 如果还没找到，尝试直接在noteDetailMap中查找
            if (!note && noteDict?.note?.noteDetailMap) {
                console.log(`[extractNoteDetailFromHtml] 尝试直接访问noteDetailMap`);
                const noteDetailMap = noteDict.note.noteDetailMap;
                console.log(`[extractNoteDetailFromHtml] noteDetailMap类型: ${typeof noteDetailMap}`);

                if (typeof noteDetailMap === 'object' && noteDetailMap !== null) {
                    const keys = Object.keys(noteDetailMap);
                    console.log(`[extractNoteDetailFromHtml] noteDetailMap键: ${keys.join(', ')}`);

                    // 过滤掉null键
                    const validKeys = keys.filter(key => key !== 'null' && key !== null);
                    if (validKeys.length > 0) {
                        // 使用第一个有效的笔记
                        const firstKey = validKeys[0];
                        note = noteDetailMap[firstKey]?.note;
                        console.log(`[extractNoteDetailFromHtml] 使用第一个有效笔记: ${firstKey}`);
                    } else if (keys.length > 0) {
                        // 如果只有null键，尝试直接使用值
                        const nullKeyValue = noteDetailMap[keys[0]];
                        if (nullKeyValue && typeof nullKeyValue === 'object') {
                            note = nullKeyValue.note || nullKeyValue;
                            console.log(`[extractNoteDetailFromHtml] 使用null键的值`);
                        }
                    }
                }
            }

            if (note) {
                console.log(`[extractNoteDetailFromHtml] 找到笔记对象`);
                console.log(`[extractNoteDetailFromHtml] 笔记键: ${Object.keys(note).join(', ')}`);
                console.log(`[extractNoteDetailFromHtml] 原始笔记类型: ${note.type}`);

                // 检查是否有明确的视频标识
                if (note.video || note.type === 'video' || note.video_info) {
                    note.type = 'video';
                    console.log(`[extractNoteDetailFromHtml] 修正笔记类型为: video`);
                } else {
                    note.type = note.type || 'normal';
                    console.log(`[extractNoteDetailFromHtml] 确认笔记类型为: ${note.type}`);
                }

                // 检查video字段
                if (note.video) {
                    console.log(`[extractNoteDetailFromHtml] 找到video字段，键: ${Object.keys(note.video).join(', ')}`);
                    if (note.video.consumer) {
                        console.log(`[extractNoteDetailFromHtml] video.consumer键: ${Object.keys(note.video.consumer).join(', ')}`);
                        console.log(`[extractNoteDetailFromHtml] origin_video_key: ${note.video.consumer.origin_video_key || 'null'}`);
                    }
                    if (note.video.media) {
                        console.log(`[extractNoteDetailFromHtml] video.media键: ${Object.keys(note.video.media).join(', ')}`);
                        if (note.video.media.stream) {
                            console.log(`[extractNoteDetailFromHtml] video.media.stream键: ${Object.keys(note.video.media.stream).join(', ')}`);
                            if (note.video.media.stream.h264) {
                                console.log(`[extractNoteDetailFromHtml] h264数组长度: ${note.video.media.stream.h264.length}`);
                            }
                        }
                    }
                } else {
                    console.log(`[extractNoteDetailFromHtml] 未找到video字段`);
                }

                // 检查是否有 image_list 或 imageList
                const imageList = note.image_list || note.imageList;
                if (!imageList) {
                    console.log(`[extractNoteDetailFromHtml] 未找到 image_list，尝试其他方法...`);
                    // 尝试从 noteCard 获取
                    const noteCard = note.note_card || note.noteCard;
                    if (noteCard && noteCard.image_list) {
                        note.image_list = noteCard.image_list;
                        console.log(`[extractNoteDetailFromHtml] 从 noteCard 找到 image_list，长度: ${noteCard.image_list.length}`);
                    }
                } else {
                    console.log(`[extractNoteDetailFromHtml] image_list长度: ${imageList.length}`);
                    console.log(`[extractNoteDetailFromHtml] 第一张图片字段: ${imageList[0] ? Object.keys(imageList[0]).join(', ') : '无'}`);
                }

                // 确保 image_list 存在
                if (!note.image_list && imageList) {
                    note.image_list = imageList;
                }

                return note;
            }

            console.log('[extractNoteDetailFromHtml] 未在预期路径找到笔记数据');
            console.log(`[extractNoteDetailFromHtml] noteDict键: ${Object.keys(noteDict).join(', ')}`);
            if (noteDict.note) {
                console.log(`[extractNoteDetailFromHtml] noteDict.note键: ${Object.keys(noteDict.note).join(', ')}`);
                if (noteDict.note.note_detail_map) {
                    const keys = Object.keys(noteDict.note.note_detail_map);
                    console.log(`[extractNoteDetailFromHtml] note_detail_map键 (${keys.length}): ${keys.slice(0, 5).join(', ')}`);
                    if (keys.length > 0) {
                        const firstKey = keys[0];
                        console.log(`[extractNoteDetailFromHtml] 第一个键=${firstKey}，数据: ${JSON.stringify(noteDict.note.note_detail_map[firstKey]).substring(0, 200)}...`);
                    }
                }
            }
            return null;
        } catch (e) {
            console.error(`[extractNoteDetailFromHtml] 解析失败: ${e.message}`);
            console.error(`[extractNoteDetailFromHtml] 错误堆栈: ${e.stack}`);
            return null;
        }
    }

    /**
     * 获取创作者信息（从HTML页面）
     * 与 Python client.py 中的 get_creator_info 一致
     */
    async getCreatorInfo(userId, xsecToken = '', xsecSource = '') {
        let url = `${CONFIG.INDEX_URL}/user/profile/${userId}`;
        if (xsecToken && xsecSource) {
            url += `?xsec_token=${xsecToken}&xsec_source=${xsecSource}`;
        }

        // 与Python一样：使用包含cookies的headers
        // Python: html_content = await self.request("GET", self._domain + uri, return_response=True, headers=self.headers)
        const response = await this.page.request.fetch(url, {
            method: 'GET',
            headers: {
                'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
                'accept-language': 'zh-CN,zh;q=0.9',
                'user-agent': CONFIG.USER_AGENT,
                'Cookie': this.cookies  // 关键：需要包含cookies
            }
        });

        const html = await response.text();
        console.log(`[getCreatorInfo] 获取到HTML长度: ${html.length}, 包含__INITIAL_STATE__: ${html.includes('__INITIAL_STATE__')}`);
        if (!html.includes('__INITIAL_STATE__')) {
            console.log(`[getCreatorInfo] HTML片段: ${html.substring(0, 500)}...`);
        }
        return this.extractCreatorInfoFromHtml(html);
    }

    /**
     * 从HTML中提取创作者信息
     * 与 Python extractor.py 中的 extract_creator_info_from_html 完全一致
     */
    extractCreatorInfoFromHtml(html) {
        // 与 Python: match = re.search(r"<script>window.__INITIAL_STATE__=(.+)<\/script>", html, re.M)
        const match = html.match(/<script>window\.__INITIAL_STATE__=(.+?)<\/script>/s);
        if (!match) {
            console.warn('未找到 window.__INITIAL_STATE__');
            return null;
        }

        try {
            // 与 Python: info = json.loads(match.group(1).replace(":undefined", ":null"), strict=False)
            const info = JSON.parse(match[1].replace(/:undefined/g, ':null'));
            // 与 Python: return info.get("user").get("userPageData")
            return info?.user?.userPageData || null;
        } catch (e) {
            console.error('解析创作者信息失败:', e.message);
            return null;
        }
    }

    /**
     * 获取创作者的笔记列表
     * 与 Python client.py 中的 get_notes_by_creator 一致
     */
    async getNotesByCreator(userId, cursor = '', pageSize = 30, xsecToken = '', xsecSource = 'pc_feed') {
        const uri = '/api/sns/web/v1/user_posted';
        const params = {
            num: pageSize,
            cursor: cursor,
            user_id: userId,
            xsec_token: xsecToken,
            xsec_source: xsecSource
        };
        return await this.get(uri, params);
    }

    /**
     * 获取创作者的所有笔记
     * 与 Python client.py 中的 get_all_notes_by_creator 一致
     */
    async getAllNotesByCreator(userId, crawlInterval = 1.0, callback = null, xsecToken = '', xsecSource = 'pc_feed') {
        const results = [];
        let hasMore = true;
        let cursor = '';
        let count = 0;
        const maxCount = CONFIG.CRAWLER_MAX_NOTES_COUNT;

        while (hasMore && count < maxCount) {
            const response = await this.getNotesByCreator(userId, cursor, 30, xsecToken, xsecSource);

            if (!response || !response.notes) {
                console.log(`获取创作者 ${userId} 的笔记失败`);
                break;
            }

            const notes = response.notes;
            hasMore = response.has_more || false;
            cursor = response.cursor || '';

            const remaining = maxCount - count;
            const notesToAdd = notes.slice(0, remaining);

            if (callback) {
                await callback(notesToAdd);
            }

            results.push(...notesToAdd);
            count += notesToAdd.length;

            console.log(`已获取 ${userId} 的 ${count} 条笔记`);

            if (hasMore && count < maxCount) {
                await sleep(crawlInterval * 1000);
            }
        }

        console.log(`完成获取创作者 ${userId} 的所有笔记，共 ${results.length} 条`);
        return results;
    }

    /**
     * 获取笔记评论
     * 与 Python client.py 中的 get_note_comments 一致
     */
    async getNoteComments(noteId, xsecToken, cursor = '') {
        const uri = '/api/sns/web/v2/comment/page';
        const params = {
            note_id: noteId,
            cursor: cursor,
            top_comment_id: '',
            image_formats: 'jpg,webp,avif',
            xsec_token: xsecToken
        };
        return await this.get(uri, params);
    }

    /**
     * 获取所有评论
     * 与 Python client.py 中的 get_note_all_comments 一致
     */
    async getAllNoteComments(noteId, xsecToken, crawlInterval = 1.0, callback = null, maxCount = 50) {
        const results = [];
        let hasMore = true;
        let cursor = '';

        while (hasMore && results.length < maxCount) {
            const response = await this.getNoteComments(noteId, xsecToken, cursor);

            if (!response || !response.comments) {
                break;
            }

            const comments = response.comments;
            hasMore = response.has_more || false;
            cursor = response.cursor || '';

            const remaining = maxCount - results.length;
            const commentsToAdd = comments.slice(0, remaining);

            if (callback) {
                await callback(noteId, commentsToAdd);
            }

            results.push(...commentsToAdd);

            if (hasMore && results.length < maxCount) {
                await sleep(crawlInterval * 1000);
            }
        }

        return results;
    }

    async pong() {
        const hasA1 = this.cookieDict.a1 && this.cookieDict.a1.length > 20;

        let hasB1 = false;
        try {
            const b1 = await this.getB1FromLocalStorage();
            hasB1 = b1 && b1.length > 100;
        } catch (e) {}

        if (hasA1) {
            console.log(`[pong] ✓ a1 cookie存在，登录成功 (b1: ${hasB1 ? '存在' : '不存在'})`);
            return true;
        } else {
            console.log('[pong] ✗ a1 cookie不存在，未登录');
            return false;
        }
    }

    /**
     * get_note_media - 下载媒体文件内容
     * 对应 Python: media_platform/xhs/client.py:188-209
     * @param {string} url - 媒体文件URL
     * @returns {Buffer|null} 媒体文件内容，失败返回null
     */
    async getNoteMedia(url) {
        // 🔧 完全复刻 downloadMedia 的实现（第1865-1924行）
        try {
            // 🔧 修复HTTP 406错误：添加正确的请求头
            // 小红书CDN需要特定的Accept头，否则会返回406错误
            const response = await this.page.request.fetch(url, {
                method: 'GET',
                headers: {
                    'Accept': '*/*',
                    'Accept-Encoding': 'identity;q=1, *;q=0',
                    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                    'Range': 'bytes=0-',
                    'Referer': 'https://www.xiaohongshu.com/',
                    'Sec-Fetch-Dest': 'video',
                    'Sec-Fetch-Mode': 'no-cors',
                    'Sec-Fetch-Site': 'cross-site',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                }
            });

            if (!response.ok()) {
                console.error(`[XHSClient.getNoteMedia] 下载失败: HTTP ${response.status()} ${response.statusText()}`);
                // 尝试备用方案
                return await this._getNoteMediaFallback(url);
            }

            // 获取响应内容为 buffer
            const buffer = await response.body();
            return buffer;
        } catch (error) {
            console.error(`[XHSClient.getNoteMedia] 下载异常: ${error.message}`);
            // 尝试备用方案
            return await this._getNoteMediaFallback(url);
        }
    }

    /**
     * getNoteMedia 的备用方案：使用 page.evaluate + fetch
     */
    async _getNoteMediaFallback(url) {
        try {
            console.log(`[XHSClient.getNoteMedia] 尝试备用下载方案...`);
            const result = await this.page.evaluate(async (url) => {
                try {
                    const response = await fetch(url, {
                        method: 'GET',
                        credentials: 'include',
                        headers: {
                            'referer': 'https://www.xiaohongshu.com/',
                            'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
                        }
                    });
                    if (!response.ok) {
                        return { error: true, status: response.status, message: response.statusText };
                    }
                    const blob = await response.blob();
                    const arrayBuffer = await blob.arrayBuffer();
                    return { error: false, data: Array.from(new Uint8Array(arrayBuffer)) };
                } catch (e) {
                    return { error: true, message: e.message };
                }
            }, url);

            if (result.error) {
                console.error(`[XHSClient.getNoteMedia] 备用方案也失败: ${result.message || result.status}`);
                return null;
            }

            console.log(`[XHSClient.getNoteMedia] 备用方案成功`);
            return Buffer.from(result.data);
        } catch (fallbackError) {
            console.error(`[XHSClient.getNoteMedia] 备用方案异常: ${fallbackError.message}`);
            return null;
        }
    }
}

// ==================== 数据存储 ====================

class DataStorage {
    constructor() {
        this.dataDir = CONFIG.DATA_DIR;
        this.creatorDetailDir = CONFIG.CREATOR_DETAIL_DIR;
        this.creatorResourceDir = CONFIG.CREATOR_RESOURCE_DIR;
        // 按照用户要求，将媒体文件保存到 Get_Creator\creator_resource\RedBook 目录
        this.imageStorePath = CONFIG.CREATOR_RESOURCE_DIR;
        this.videoStorePath = CONFIG.CREATOR_RESOURCE_DIR;

        ensureDir(this.dataDir);
        ensureDir(this.creatorDetailDir);
        ensureDir(this.creatorResourceDir);
        ensureDir(this.imageStorePath);
        ensureDir(this.videoStorePath);
    }

    /**
     * 保存创作者数据
     */
    saveCreatorData(creatorData, keyword) {
        const creatorInfo = creatorData.creator_info;
        const safeNickname = safeFilename(creatorInfo.nickname || 'unknown');
        const safeKeyword = safeFilename(keyword);
        const filename = `${safeNickname}_${safeKeyword}.json`;
        const filepath = path.join(this.creatorDetailDir, filename);

        fs.writeFileSync(filepath, JSON.stringify(creatorData, null, 2), 'utf-8');
        console.log(`数据已保存: ${filepath}`);
        return filepath;
    }

    /**
     * 从搜索结果 note card 中下载并保存媒体文件
     * 搜索结果的 note card 结构与 feed API 返回的 note_detail 结构略有不同
     * 使用 iframe 来避免影响主页面的执行上下文
     */
    async saveMediaFilesFromNoteCard(client, noteCard, userId, noteId) {
        const mediaFiles = [];
        const timestamp = Date.now();

        // noteId 现在作为参数传入，不再从 noteCard 中提取
        if (!noteId) {
            console.log(`      未找到 note_id，无法下载媒体`);
            return mediaFiles;
        }

        const noteType = noteCard.type || 'normal';
        console.log(`      笔记类型: ${noteType}`);
        console.log(`      搜索结果不包含图片 URL，尝试从笔记页面提取...`);

        // 使用 iframe 来访问笔记页面，避免影响主页面的执行上下文
        let iframePage = null;
        try {
            const noteUrl = `https://www.xiaohongshu.com/explore/${noteId}`;
            console.log(`      访问笔记页面: ${noteUrl}`);

            // 创建一个新的页面来访问笔记页面，避免影响主页面
            const context = client.page.context();
            iframePage = await context.newPage();

            await iframePage.goto(noteUrl, { waitUntil: 'networkidle', timeout: 30000 });
            await sleep(5000);

            // 滚动页面确保懒加载内容被触发
            await iframePage.evaluate(() => {
                window.scrollTo(0, 500);
            });
            await sleep(2000);
            await iframePage.evaluate(() => {
                window.scrollTo(0, 0);
            });
            await sleep(2000);

            // 从页面中提取图片和视频 URL（一次性提取，避免状态变化）
            const mediaData = await iframePage.evaluate(noteCard => {
                const result = {
                    imageUrls: [],
                    videoUrls: [],
                    debug: {
                        hasInitialState: typeof window.__INITIAL_STATE__ !== 'undefined',
                        initialStateKeys: window.__INITIAL_STATE__ ? Object.keys(window.__INITIAL_STATE__).slice(0, 10) : [],
                        noteDetailExists: false,
                        imageListExists: false,
                        imageListLength: 0,
                        imgTagsFound: 0,
                        notePaths: [],
                        videoExists: false,
                        h264Exists: false,
                        allNoteKeys: [],
                        hasNoteDetailMap: false,
                        noteDetailMapKeys: [],
                        noteDetailMapSource: null,
                        noteCardType: noteCard?.type,
                        noteCardHasVideo: !!noteCard?.video
                    }
                };

                // 首先尝试从传入的noteCard中提取视频信息
                if (noteCard && noteCard.video) {
                    result.debug.noteCardHasVideo = true;
                    result.debug.noteCardVideoKeys = Object.keys(noteCard.video);

                    // 提取视频URL
                    const video = noteCard.video;
                    const consumer = video.consumer;
                    let originVideoKey = '';

                    if (consumer) {
                        originVideoKey = consumer.origin_video_key || consumer.originVideoKey || '';
                        result.debug.consumerKeys = Object.keys(consumer);
                    }

                    if (originVideoKey) {
                        result.videoUrls.push(`http://sns-video-bd.xhscdn.com/${originVideoKey}`);
                        result.debug.videoUrlSource = 'consumer';
                    } else if (video.media && video.media.stream && video.media.stream.h264) {
                        const h264 = video.media.stream.h264;
                        if (Array.isArray(h264) && h264.length > 0) {
                            for (const stream of h264) {
                                if (stream.master_url) {
                                    result.videoUrls.push(stream.master_url);
                                }
                            }
                            result.debug.videoUrlSource = 'h264';
                        }
                    }

                    console.log(`      从noteCard提取到 ${result.videoUrls.length} 个视频URL`);
                }

                try {
                    // 从 window.__INITIAL_STATE__ 中提取
                    if (window.__INITIAL_STATE__) {
                        const state = window.__INITIAL_STATE__;
                        result.debug.initialStateKeys = Object.keys(state);

                        // 调试：检查 state.note 是否存在
                        const noteObj = state.note;
                        if (noteObj) {
                            result.debug.notePaths = Object.keys(noteObj);
                            // 调试：检查是否有 noteDetailMap
                            result.debug.hasNoteDetailMapInState = !!noteObj.noteDetailMap;
                            result.debug.hasNoteInState = !!noteObj.note;
                            result.debug.hasNoteDetailInState = !!noteObj.noteDetail;
                            result.debug.hasNoteDetailMapInNoteObj = !!noteObj.note?.noteDetailMap;

                            // 调试：尝试不同的路径
                            if (noteObj.noteDetailMap && Object.keys(noteObj.noteDetailMap).length > 0) {
                                const firstKey = Object.keys(noteObj.noteDetailMap)[0];
                                result.debug.firstDetailMapKey = firstKey;
                                const firstDetail = noteObj.noteDetailMap[firstKey];
                                result.debug.firstDetailImageListExists = !!firstDetail?.image_list;
                                result.debug.firstDetailImageListLength = firstDetail?.image_list?.length || 0;
                                console.log(`      noteDetailMap 存在，第一个键: ${firstKey}，有 ${firstDetail?.image_list?.length || 0} 张图片`);
                            }

                            // 调试：输出 note 对象的部分结构（避免循环引用）
                            try {
                                const noteObjSample = JSON.stringify(noteObj, (key, value) => {
                                    // 跳过循环引用
                                    if (key === 'noteDetailMap') return '[Circular]';
                                    if (key === 'note') return '[Circular]';
                                    return undefined;
                                });
                                result.debug.noteObjSample = noteObjSample.substring(0, 500);
                            } catch (e) {
                                result.debug.noteObjSample = `无法序列化: ${e.message}`;
                            }
                        } else {
                            result.debug.noteObjNull = true;
                        }

                        // 然后尝试提取笔记数据
                        let note = null;
                        if (noteObj.noteDetailMap && Object.keys(noteObj.noteDetailMap).length > 0) {
                            const firstKey = Object.keys(noteObj.noteDetailMap)[0];
                            const firstDetail = noteObj.noteDetailMap[firstKey];
                            result.debug.hasNoteDetailMapInMap = true;
                            result.debug.firstDetailMapKey = firstKey;
                            result.debug.firstDetailImageListExists = !!firstDetail?.image_list;
                            result.debug.firstDetailImageListLength = firstDetail?.image_list?.length || 0;
                            console.log(`      noteDetailMap 存在，第一个键: ${firstKey}，有 ${firstDetail?.image_list?.length || 0} 张图片`);
                            if (firstDetail && firstDetail.image_list && firstDetail.image_list.length > 0) {
                                note = firstDetail;
                            }
                        }

                        // 如果没有找到，尝试其他路径
                        if (!note || !note.image_list) {
                            note = noteObj.note || noteObj.noteDetail || noteObj.note;
                        }

                        if (note) {
                            result.debug.noteDetailExists = true;
                            result.debug.allNoteKeys = Object.keys(note);

                            // 提取图片
                            const imageList = note.image_list || note.imageList || note.images || note.imageModel || note.noteCard?.image_list;
                            if (imageList) {
                                result.debug.imageListExists = true;
                                result.debug.imageListLength = Array.isArray(imageList) ? imageList.length : 'not array';
                                if (Array.isArray(imageList)) {
                                    for (const img of imageList) {
                                        const url = img.url_default || img.urlDefault || img.url_pre || img.urlPre || img.url || img.infoMap?.url_default;
                                        if (url) {
                                            result.imageUrls.push(url);
                                        }
                                    }
                                }
                            }

                            // 提取视频
                            if (note.video) {
                                result.debug.videoExists = true;
                                if (note.video.media?.stream?.h264) {
                                    result.debug.h264Exists = true;
                                    const streams = note.video.media.stream.h264;
                                    if (Array.isArray(streams) && streams.length > 0) {
                                        const url = streams[0].master_url || streams[0].backup_url?.[0];
                                        if (url) {
                                            result.videoUrls.push(url);
                                        }
                                    }
                                }
                                // 尝试其他视频路径
                                if (result.videoUrls.length === 0 && note.video.consumer?.origin_video_key) {
                                    result.videoUrls.push(`http://sns-video-bd.xhscdn.com/${note.video.consumer.origin_video_key}`);
                                }
                            }
                        }
                    }

                    // 如果没有找到图片或视频，从 img 标签提取（排除头像）
                    try {
                        if (result.imageUrls.length === 0 || result.videoUrls.length === 0) {
                            const allImgs = document.querySelectorAll('img[src*="xhscdn.com"]');
                            result.debug.imgTagsFound = allImgs.length;

                            for (const img of allImgs) {
                                const src = img.src || img.getAttribute('data-src');
                                // 排除头像图片
                                if (src && !src.includes('/avatar/') && !src.includes('sns-avatar') && !src.includes('logo')) {
                                    if (!result.imageUrls.includes(src)) {
                                        result.imageUrls.push(src);
                                    }
                                }
                            }
                        }
                    } catch (e) {
                        result.debug.error = e.message;
                    }
                } catch (e) {
                    result.debug.globalError = e.message;
                    console.log(`      evaluate内部错误: ${e.message}`);
                }

                return result;
                }).catch(e => {
                    console.log(`      evaluate执行失败: ${e.message}`);
                    return null;
                });

                // 处理提取结果
                if (!mediaData) {
                    console.log(`      从笔记页面提取媒体失败: 无返回数据`);
                } else {
                    console.log(`      调试信息: ${JSON.stringify(mediaData.debug, null, 2).substring(0, 2000)}...`);
                    console.log(`      提取到 ${mediaData.imageUrls.length} 个图片 URL, ${mediaData.videoUrls.length} 个视频 URL`);
                }

                // 下载图片
                for (let i = 0; i < mediaData.imageUrls.length; i++) {
                    const url = mediaData.imageUrls[i];
                    const filename = `image_${timestamp}_${i}.jpg`;
                    const savePath = path.join(this.creatorResourceDir, userId, 'images', filename);

                    console.log(`        下载图片 ${i + 1}/${mediaData.imageUrls.length}: ${url.substring(0, 60)}...`);
                    const success = await this.downloadMedia(client, url, savePath);
                    if (success) {
                        mediaFiles.push({
                            media_type: 'image',
                            url: url,
                            local_path: savePath,
                            index: i
                        });
                        console.log(`        ✓ 图片保存成功: ${filename}`);
                    } else {
                        console.log(`        ✗ 图片下载失败`);
                    }
                    await sleep(500);
                }

                // 下载视频
                if (mediaData.videoUrls.length > 0 && mediaData.videoUrls[0]) {
                    const url = mediaData.videoUrls[0];
                    const filename = `video_${timestamp}.mp4`;
                    const savePath = path.join(this.creatorResourceDir, userId, 'videos', filename);

                    console.log(`      下载视频: ${url.substring(0, 60)}...`);
                    const success = await this.downloadMedia(client, url, savePath);
                    if (success) {
                        mediaFiles.push({
                            media_type: 'video',
                            url: url,
                            local_path: savePath
                        });
                        console.log(`      ✓ 视频保存成功: ${filename}`);
                    } else {
                        console.log(`      ✗ 视频下载失败`);
                    }
                }

                console.log(`      媒体下载完成: ${mediaFiles.length} 个文件`);
                return mediaFiles;
            } catch (e) {
                console.log(`      从笔记页面提取媒体失败: ${e.message}`);
                return mediaFiles;
            } finally {
            // 关闭临时页面，确保不影响主页面
            if (iframePage) {
                try {
                    await iframePage.close();
                    console.log(`      已关闭临时页面`);
                } catch (e) {
                    // 忽略关闭错误
                }
            }
        }

        // 如果执行到这里说明没有错误，记录成功信息
        console.log(`      媒体下载完成: ${mediaFiles.length} 个文件`);
        return mediaFiles;
    }

    /**
     * 下载并保存媒体文件（使用 feed API 返回的完整数据）
     */
    async saveMediaFiles(client, noteDetail, userId) {
        const mediaFiles = [];
        const timestamp = Date.now();

        // 检查笔记类型
        const noteType = noteDetail.type || 'normal';
        console.log(`      笔记类型: ${noteType}`);

        // 处理图片
        if (noteDetail.image_list && Array.isArray(noteDetail.image_list) && noteDetail.image_list.length > 0) {
            console.log(`      发现 ${noteDetail.image_list.length} 张图片`);
            for (let i = 0; i < noteDetail.image_list.length; i++) {
                const img = noteDetail.image_list[i];
                const url = img.url_default || img.url_pre || img.url;
                if (!url) {
                    console.log(`        图片 ${i}: URL为空，跳过`);
                    continue;
                }

                const filename = `image_${timestamp}_${i}.jpg`;
                const savePath = path.join(this.creatorResourceDir, userId, 'images', filename);

                console.log(`        下载图片 ${i + 1}/${noteDetail.image_list.length}: ${url.substring(0, 60)}...`);
                const success = await this.downloadMedia(client, url, savePath);
                if (success) {
                    mediaFiles.push({
                        media_type: 'image',
                        url: url,
                        local_path: savePath,
                        index: i
                    });
                    console.log(`        ✓ 图片保存成功: ${filename}`);
                } else {
                    console.log(`        ✗ 图片下载失败`);
                }
                await sleep(500);
            }
        } else {
            console.log(`      未找到图片列表 (image_list)`);
        }

        // 处理视频
        if (noteDetail.video && noteDetail.video.media) {
            const streams = noteDetail.video.media.stream?.h264;
            if (streams && Array.isArray(streams) && streams.length > 0) {
                console.log(`      发现视频流`);
                const url = streams[0].master_url || streams[0].backup_url?.[0];
                if (url) {
                    const filename = `video_${timestamp}.mp4`;
                    const savePath = path.join(this.creatorResourceDir, userId, 'videos', filename);

                    console.log(`        下载视频: ${url.substring(0, 60)}...`);
                    const success = await this.downloadMedia(client, url, savePath);
                    if (success) {
                        mediaFiles.push({
                            media_type: 'video',
                            url: url,
                            local_path: savePath
                        });
                        console.log(`        ✓ 视频保存成功: ${filename}`);
                    } else {
                        console.log(`        ✗ 视频下载失败`);
                    }
                } else {
                    console.log(`        视频URL为空`);
                }
            } else {
                console.log(`      未找到视频流 (video.media.stream.h264)`);
            }
        } else {
            if (noteType === 'video') {
                console.log(`      笔记类型是视频，但未找到 video.media 对象`);
            }
        }

        console.log(`      媒体下载完成: ${mediaFiles.length} 个文件`);
        return mediaFiles;
    }

    /**
     * 下载媒体文件
     * 添加必要的请求头（referer等）以通过防盗链检查
     */
    async downloadMedia(client, url, savePath) {
        try {
            // 确保目标目录存在
            ensureDir(path.dirname(savePath));

            // 🔧 修复：添加必要的请求头，小红书视频CDN需要这些headers
            const response = await client.page.request.fetch(url, {
                method: 'GET',
                headers: {
                    'Accept': '*/*',
                    'Accept-Encoding': 'identity;q=1, *;q=0',
                    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                    'Range': 'bytes=0-',
                    'Referer': 'https://www.xiaohongshu.com/',
                    'Sec-Fetch-Dest': 'video',
                    'Sec-Fetch-Mode': 'no-cors',
                    'Sec-Fetch-Site': 'cross-site',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                }
            });

            if (!response.ok()) {
                console.error(`          下载失败: HTTP ${response.status()} ${response.statusText()}`);
                return false;
            }

            // 获取响应内容为 buffer
            const buffer = await response.body();
            fs.writeFileSync(savePath, buffer);
            return true;
        } catch (error) {
            console.error(`          下载异常: ${error.message}`);
            // 如果 page.request.fetch 失败，尝试使用 evaluate + fetch 的备用方案
            try {
                console.log(`          尝试备用下载方案...`);
                const buffer = await client.page.evaluate(async (url) => {
                    try {
                        const response = await fetch(url, {
                            method: 'GET',
                            credentials: 'include',
                            headers: {
                                'Accept': '*/*',
                                'Accept-Encoding': 'identity;q=1, *;q=0',
                                'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
                                'Range': 'bytes=0-',
                                'Referer': 'https://www.xiaohongshu.com/',
                                'Sec-Fetch-Dest': 'video',
                                'Sec-Fetch-Mode': 'no-cors',
                                'Sec-Fetch-Site': 'cross-site',
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
                            }
                        });
                        if (!response.ok) {
                            return { error: true, status: response.status, message: response.statusText };
                        }
                        const blob = await response.blob();
                        const arrayBuffer = await blob.arrayBuffer();
                        return { error: false, data: Array.from(new Uint8Array(arrayBuffer)) };
                    } catch (e) {
                        return { error: true, message: e.message };
                    }
                }, url);

                if (buffer.error) {
                    console.error(`          备用方案也失败: ${buffer.message || buffer.status}`);
                    return false;
                }

                ensureDir(path.dirname(savePath));
                fs.writeFileSync(savePath, Buffer.from(buffer.data));
                console.log(`          备用方案成功`);
                return true;
            } catch (fallbackError) {
                console.error(`          备用方案异常: ${fallbackError.message}`);
                return false;
            }
        }
    }

    // ==================== 媒体保存功能（按照 Python core.py 实现） ====================

    /**
     * get_notice_media - 媒体保存入口
     * 对应 Python: core.py:459-464
     * @param {Object} noteDetail - 笔记详情
     * @param {Object} client - XHSClient 实例
     */
    async getNoticeMedia(noteDetail, client) {
        if (!CONFIG.ENABLE_GET_MEDIA) {
            console.log('[DataStorage.getNoticeMedia] ENABLE_GET_MEDIA 未启用');
            return;
        }
        // 提取标题用于文件命名
        const noteTitle = noteDetail.title || noteDetail.display_title || noteDetail.note_id || 'untitled';
        await this.getNoteImages(noteDetail, client, noteTitle);
        await this.getNoticeVideo(noteDetail, client, noteTitle);
    }

    /**
     * get_note_images - 图片保存
     * 对应 Python: core.py:466-494
     * Python:
     *   note_id = note_item.get("note_id")
     *   image_list: List[Dict] = note_item.get("image_list", [])
     * @param {Object} noteItem - 笔记数据
     * @param {Object} client - XHSClient 实例
     */
    async getNoteImages(noteItem, client, noteTitle) {
        if (!CONFIG.ENABLE_GET_MEDIA) {
            return;
        }
        // Python: note_id = note_item.get("note_id")
        const noteId = noteItem.note_id || '';
        // Python: image_list: List[Dict] = note_item.get("image_list", [])
        const imageList = noteItem.image_list || [];

        // Python: for img in image_list: if img.get("url_default") != "": img.update({"url": img.get("url_default")})
        for (const img of imageList) {
            const urlDefault = img.url_default || img.urlDefault;
            if (urlDefault && urlDefault !== '') {
                img.url = urlDefault;
            }
        }

        if (!imageList || imageList.length === 0) {
            return;
        }

        let picNum = 0;
        for (const pic of imageList) {
            const url = pic.url;
            if (!url) {
                continue;
            }
            // Python: content = await self.xhs_client.get_note_media(url)
            const content = await client.getNoteMedia(url);
            // Python: await asyncio.sleep(random.random())
            await sleep(Math.random() * 1000);
            if (content === null || content === undefined) {
                continue;
            }
            const extensionFileName = `${picNum}.jpg`;
            picNum += 1;
            // Python: await xhs_store.update_xhs_note_image(note_id, content, extension_file_name)
            await this.updateXhsNoteImage(noteId, content, extensionFileName, noteTitle);
        }
    }

    /**
     * get_notice_video - 视频保存
     * 对应 Python: core.py:496-518
     * Python:
     *   note_id = note_item.get("note_id")
     *   videos = xhs_store.get_video_url_arr(note_item)
     * @param {Object} noteItem - 笔记数据
     * @param {Object} client - XHSClient 实例
     */
    async getNoticeVideo(noteItem, client, noteTitle) {
        if (!CONFIG.ENABLE_GET_MEDIA) {
            return;
        }
        // Python: note_id = note_item.get("note_id")
        const noteId = noteItem.note_id || '';

        // Python: videos = xhs_store.get_video_url_arr(note_item)
        const videos = this.getVideoUrlArr(noteItem);

        if (!videos || videos.length === 0) {
            console.log(`[getNoticeVideo] 未找到视频URL，笔记ID: ${noteId}`);
            return;
        }

        console.log(`[getNoticeVideo] 找到 ${videos.length} 个视频URL，开始下载...`);
        let videoNum = 0;
        for (const url of videos) {
            console.log(`[getNoticeVideo] 下载视频 ${videoNum + 1}/${videos.length}: ${url.substring(0, 100)}...`);
            // Python: content = await self.xhs_client.get_note_media(url)
            const content = await client.getNoteMedia(url);
            // Python: await asyncio.sleep(random.random())
            await sleep(Math.random() * 1000);
            if (content === null || content === undefined) {
                console.log(`[getNoticeVideo] 视频下载失败，跳过`);
                continue;
            }
            console.log(`[getNoticeVideo] 视频下载成功，大小: ${content.length} 字节`);
            const extensionFileName = `${videoNum}.mp4`;
            videoNum += 1;
            // Python: await xhs_store.update_xhs_note_video(note_id, content, extension_file_name)
            await this.updateXhsNoteVideo(noteId, content, extensionFileName, noteTitle);
        }
        console.log(`[getNoticeVideo] 视频下载完成，共保存 ${videoNum} 个视频`);
    }

    /**
     * get_video_url_arr - 提取视频URL列表
     * 对应 Python: store/xhs/__init__.py:51-88
     * Python:
     *   if note_item.get('type') != 'video': return []
     *   video = note_item.get('video')
     *   if not video: return []
     * @param {Object} noteItem - 笔记数据
     * @returns {string[]} 视频URL列表
     */
    getVideoUrlArr(noteItem) {
        // Python: if note_item.get('type') != 'video': return []
        const type = noteItem.type || 'normal';
        console.log(`[getVideoUrlArr] 笔记类型: ${type}, 笔记ID: ${noteItem.note_id || noteItem.id}`);
        console.log(`[getVideoUrlArr] noteItem顶层键: ${Object.keys(noteItem).join(', ')}`);

        // 临时修改：尝试从所有笔记中提取视频信息，而不仅仅是video类型的笔记
        // 因为搜索API的类型信息可能不准确
        console.log(`[getVideoUrlArr] 尝试从所有笔记中提取视频信息`);

        // Python: video = note_item.get('video'); if not video: return []
        const video = noteItem.video;
        console.log(`[getVideoUrlArr] video字段存在: ${!!video}`);
        if (video) {
            console.log(`[getVideoUrlArr] video对象键: ${Object.keys(video).join(', ')}`);
        }
        if (!video) {
            console.log(`[getVideoUrlArr] 未找到video字段，返回空数组`);
            return [];
        }

        let videoArr = [];

        // Python: consumer = video.get('consumer')
        const consumer = video.consumer;
        let originVideoKey = '';

        // Python: if consumer: originVideoKey = consumer.get('origin_video_key')
        // Python: if originVideoKey == '': originVideoKey = consumer.get('originVideoKey')
        if (consumer) {
            originVideoKey = consumer.origin_video_key || '';
            if (originVideoKey === '') {
                originVideoKey = consumer.originVideoKey || '';
            }
        }
        // Python: else: originVideoKey = ''

        // Python: if originVideoKey == '': 降级有水印
        if (originVideoKey === '') {
            // Python: media = video.get('media')
            const media = video.media;
            if (media) {
                // Python: stream = media.get('stream')
                const stream = media.stream;
                if (stream) {
                    console.log(`[getVideoUrlArr] stream键: ${Object.keys(stream).join(', ')}`);
                    // Python: videos = stream.get('h264')
                    const videos = stream.h264;
                    console.log(`[getVideoUrlArr] h264类型: ${Array.isArray(videos) ? '数组' : typeof videos}`);
                    if (videos) {
                        console.log(`[getVideoUrlArr] h264内容: ${JSON.stringify(videos).substring(0, 200)}...`);
                    }
                    // Python: if type(videos).__name__ == 'list': videoArr = [v.get('master_url') for v in videos]
                    // 注意：小红书API返回的是驼峰命名 masterUrl，而不是下划线命名 master_url
                    if (Array.isArray(videos)) {
                        videoArr = videos.map(v => v.masterUrl || v.master_url || v.url || '').filter(Boolean);
                        console.log(`[getVideoUrlArr] 提取到${videoArr.length}个视频URL`);
                        if (videoArr.length > 0) {
                            console.log(`[getVideoUrlArr] 第一个视频URL: ${videoArr[0]}`);
                        }
                    }
                }
            }
        } else {
            // Python: videoArr = [f"http://sns-video-bd.xhscdn.com/{originVideoKey}"]
            videoArr = [`http://sns-video-bd.xhscdn.com/${originVideoKey}`];
        }

        return videoArr;
    }

    /**
     * update_xhs_note_image - 保存图片
     * 对应 Python: store/xhs/__init__.py:237-249
     * @param {string} noteId - 笔记ID
     * @param {Buffer} picContent - 图片内容
     * @param {string} extensionFileName - 文件名 (如 "0.jpg")
     * @param {string} noteTitle - 笔记标题（用于文件命名）
     */
    async updateXhsNoteImage(noteId, picContent, extensionFileName, noteTitle) {
        // Python: await XiaoHongShuImage().store_image({"notice_id": noteId, "pic_content": picContent, "extension_file_name": extensionFileName})
        await this.storeImage(noteId, picContent, extensionFileName, noteTitle);
    }

    /**
     * update_xhs_note_video - 保存视频
     * 对应 Python: store/xhs/__init__.py:252-264
     * @param {string} noteId - 笔记ID
     * @param {Buffer} videoContent - 视频内容
     * @param {string} extensionFileName - 文件名 (如 "0.mp4")
     * @param {string} noteTitle - 笔记标题（用于文件命名）
     */
    async updateXhsNoteVideo(noteId, videoContent, extensionFileName, noteTitle) {
        // Python: await XiaoHongShuVideo().store_video({"notice_id": noteId, "video_content": videoContent, "extension_file_name": extensionFileName})
        await this.storeVideo(noteId, videoContent, extensionFileName, noteTitle);
    }

    /**
     * store_image - 保存图片到本地
     * 对应 Python: store/xhs/xhs_store_media.py:61-77
     * @param {string} noticeId - 笔记ID
     * @param {Buffer} picContent - 图片内容
     * @param {string} extensionFileName - 文件名 (如 "0.jpg")
     * @param {string} noteTitle - 笔记标题（用于文件命名）
     */
    async storeImage(noticeId, picContent, extensionFileName, noteTitle) {
        // 使用 noteTitle 生成安全的文件名，格式: {noteTitle}_{序列}.jpg
        const safeTitle = safeFilename(noteTitle || noticeId);
        const ext = path.extname(extensionFileName) || '.jpg';
        const seq = path.basename(extensionFileName, ext);
        const fileName = `${safeTitle}_${seq}${ext}`;
        const saveFileName = path.join(this.imageStorePath, fileName);

        // 确保目录存在
        ensureDir(this.imageStorePath);

        // Python: async with aiofiles.open(save_file_name, 'wb') as f: await f.write(pic_content)
        fs.writeFileSync(saveFileName, picContent);
        console.log(`[DataStorage.storeImage] save image ${saveFileName} success ...`);
    }

    /**
     * store_video - 保存视频到本地
     * 对应 Python: store/xhs/xhs_store_media.py:108-124
     * @param {string} noticeId - 笔记ID
     * @param {Buffer} videoContent - 视频内容
     * @param {string} extensionFileName - 文件名 (如 "0.mp4")
     * @param {string} noteTitle - 笔记标题（用于文件命名）
     */
    async storeVideo(noticeId, videoContent, extensionFileName, noteTitle) {
        // 使用 noteTitle 生成安全的文件名，格式: {noteTitle}_{序列}.mp4
        const safeTitle = safeFilename(noteTitle || noticeId);
        const ext = path.extname(extensionFileName) || '.mp4';
        const seq = path.basename(extensionFileName, ext);
        const fileName = `${safeTitle}_${seq}${ext}`;
        const saveFileName = path.join(this.videoStorePath, fileName);

        // 确保目录存在
        ensureDir(this.videoStorePath);

        // Python: async with aiofiles.open(save_file_name, 'wb') as f: await f.write(video_content)
        fs.writeFileSync(saveFileName, videoContent);
        console.log(`[DataStorage.storeVideo] save video ${saveFileName} success ...`);

        // 🔧 修复：保存元数据文件，标记为视频类型
        this.saveVideoMetadata(fileName, noticeId, noteTitle);
    }

    /**
     * 保存视频元数据到 _metadata.json
     * @param {string} fileName - 视频文件名
     * @param {string} noticeId - 笔记ID
     * @param {string} noteTitle - 笔记标题
     */
    saveVideoMetadata(fileName, noticeId, noteTitle) {
        const metadataPath = path.join(this.videoStorePath, '_metadata.json');

        // 读取现有元数据
        let metadata = {};
        if (fs.existsSync(metadataPath)) {
            try {
                metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'));
            } catch (e) {
                console.warn(`[DataStorage.saveVideoMetadata] 读取元数据失败: ${e.message}`);
            }
        }

        // 添加或更新当前视频的元数据
        metadata[fileName] = {
            note_id: noticeId,
            note_type: 'video',  // 🔑 关键：标记为视频类型
            title: noteTitle,
            saved_at: new Date().toISOString()
        };

        // 保存元数据
        try {
            fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2), 'utf-8');
            console.log(`[DataStorage.saveVideoMetadata] 元数据已保存: ${fileName}`);
        } catch (e) {
            console.error(`[DataStorage.saveVideoMetadata] 保存元数据失败: ${e.message}`);
        }
    }
}

// ==================== 主程序 ====================

class XHSCreatorCollector {
    constructor() {
        this.browser = null;
        this.context = null;
        this.page = null;
        this.client = null;
        this.storage = new DataStorage();
    }

    /**
     * 启动浏览器
     */
    async launchBrowser() {
        console.log('启动浏览器...');

        // 🔧 修复：明确指定浏览器可执行文件路径，兼容不同版本
        // __dirname = E:\AIProject\VideoAuto\backend\GetCreator\RedBook
        // 向上3层到 VideoAuto 根目录
        const projectRoot = path.resolve(__dirname, '..', '..', '..');
        const browserPath = path.join(projectRoot, 'playwright-browsers');

        // 查找可用的 chromium 版本
        let executablePath = null;
        const possiblePaths = [
            path.join(browserPath, 'chromium-1208', 'chrome-win64', 'chrome.exe'),
            path.join(browserPath, 'chromium-1200', 'chrome-win64', 'chrome.exe'),
            path.join(browserPath, 'chromium_headless_shell-1208', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
            path.join(browserPath, 'chromium_headless_shell-1200', 'chrome-headless-shell-win64', 'chrome-headless-shell.exe')
        ];

        for (const testPath of possiblePaths) {
            if (fs.existsSync(testPath)) {
                executablePath = testPath;
                console.log(`[get_creator_id] 找到浏览器: ${executablePath}`);
                break;
            }
        }

        if (!executablePath) {
            throw new Error(`未找到可用的 Chromium 浏览器。请运行: npx playwright install chromium`);
        }

        this.browser = await chromium.launch({
            executablePath: executablePath, // 明确指定可执行文件路径
            headless: CONFIG.HEADLESS,
            args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--disable-blink-features=AutomationControlled',
                '--no-proxy-server',  // 🔧 禁用代理服务器
                '--proxy-server=direct://',  // 🔧 直连，不使用代理
                '--proxy-bypass-list=*'  // 🔧 所有地址都绕过代理
            ]
        });

        this.context = await this.browser.newContext({
            userAgent: CONFIG.USER_AGENT,
            viewport: { width: 1920, height: 1080 }
        });

        // 注入 stealth.min.js 反检测脚本
        const stealthPath = path.join(__dirname, 'stealth.min.js');
        if (fs.existsSync(stealthPath)) {
            await this.context.addInitScript({ path: stealthPath });
            console.log('已注入 stealth.min.js 反检测脚本');
        } else {
            console.warn('未找到 stealth.min.js，使用基础反检测脚本');
            await this.context.addInitScript(() => {
                Object.defineProperty(navigator, 'webdriver', {
                    get: () => undefined
                });
                window.chrome = { runtime: {} };
            });
        }

        this.page = await this.context.newPage();

        console.log('浏览器启动完成');
    }

    /**
     * 保存 cookies 到文件
     */
    async saveCookies() {
        try {
            const cookies = await this.context.cookies();
            await fs.promises.writeFile(CONFIG.COOKIE_FILE, JSON.stringify(cookies, null, 2));
            console.log('Cookie 已保存');
        } catch (e) {
            console.warn('保存 Cookie 失败:', e.message);
        }
    }

    /**
     * 从文件加载 cookies
     */
    async loadCookies() {
        try {
            if (fs.existsSync(CONFIG.COOKIE_FILE)) {
                const cookiesData = await fs.promises.readFile(CONFIG.COOKIE_FILE, 'utf-8');
                const cookies = JSON.parse(cookiesData);
                await this.context.addCookies(cookies);
                return true;
            }
            return false;
        } catch (e) {
            console.warn('加载 Cookie 失败:', e.message);
            return false;
        }
    }

    /**
     * 检查并处理登录（与Python core.py 中的登录流程完全一致）
     *
     * Python流程 (core.py):
     * 1. 创建 xhs_client (从 context 获取 cookies)
     * 2. 调用 pong() 测试登录状态
     * 3. 如果 pong() 返回 False，执行登录流程
     * 4. 登录成功后调用 update_cookies()
     */
    async checkLogin() {
        console.log('');
        console.log('='.repeat(60));
        console.log('开始登录检测流程');
        console.log('='.repeat(60));

        // 步骤1: 先尝试加载保存的 cookies
        const hasSavedCookies = await this.loadCookies();
        if (hasSavedCookies) {
            console.log('✓ 已加载保存的 Cookie');
        }

        // 步骤2: 创建客户端（与Python一致：await self.create_xhs_client()）
        // Python版本在create_xhs_client中获取cookies并创建client
        console.log('');
        console.log('[步骤1] 创建 API Client...');
        this.client = new XHSClient(this.page, this.context);
        await this.client.updateCookies();
        console.log('✓ Client 已创建，cookies 已更新');

        // 步骤3: 测试登录状态（与Python一致：if not await self.xhs_client.pong()）
        console.log('');
        console.log('[步骤2] 测试登录状态 (pong API)...');
        const isLoggedIn = await this.client.pong();

        if (isLoggedIn) {
            console.log('');
            console.log('='.repeat(60));
            console.log('✓ Cookie 有效，已登录成功！');
            console.log('='.repeat(60));
            console.log('');
            return true;
        }

        // 步骤4: Cookie无效，执行登录流程
        console.log('');
        console.log('[步骤3] Cookie 无效，开始扫码登录流程...');
        console.log('');

        // 清除无效的 cookies（与Python一致：先清除无效状态）
        await this.context.clearCookies();
        try {
            if (fs.existsSync(CONFIG.COOKIE_FILE)) {
                fs.unlinkSync(CONFIG.COOKIE_FILE);
                console.log('✓ 已清除无效的 Cookie 文件');
            }
        } catch (e) {
            // 忽略删除文件失败
        }

        // 执行登录流程
        const loginSuccess = await this.performQrCodeLogin();

        if (loginSuccess) {
            // 步骤5: 登录成功后更新 cookies（与Python一致：await self.xhs_client.update_cookies()）
            console.log('');
            console.log('[步骤4] 登录成功，更新 Client cookies...');
            await this.client.updateCookies();
            console.log('✓ Client cookies 已更新');

            // 等待更长时间确保cookies完全生效
            console.log('等待10秒确保登录状态和localStorage完全生效...');
            await sleep(10000);

            // 再次访问首页确保在正确的页面上下文
            try {
                await this.page.goto(CONFIG.INDEX_URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
                await sleep(3000);
                console.log('✓ 已刷新页面');
            } catch (e) {
                console.log('⚠ 刷新页面超时，继续执行...');
            }

            // 滚动页面触发JavaScript执行，确保b1值被设置
            try {
                await this.page.evaluate(() => {
                    window.scrollTo(0, 100);
                });
                await sleep(1000);
                await this.page.evaluate(() => {
                    window.scrollTo(0, 0);
                });
                await sleep(1000);
                console.log('✓ 已执行页面滚动');
            } catch (e) {
                // 忽略滚动错误
            }

            // 验证登录状态
            console.log('');
            console.log('[步骤5] 验证登录状态...');
            const verified = await this.client.pong();
            if (verified) {
                console.log('✓ 登录验证通过！');
                console.log('');
                console.log('='.repeat(60));
                console.log('✓ 登录流程完成，可以开始爬取数据');
                console.log('='.repeat(60));
                console.log('');
                return true;
            } else {
                throw new Error('登录验证失败：pong() 返回 false');
            }
        }

        throw new Error('登录失败');
    }

    /**
     * 执行二维码登录流程
     */
    async performQrCodeLogin() {
        // 访问小红书首页
        console.log('访问小红书首页...');
        await this.page.goto('https://www.xiaohongshu.com', {
            waitUntil: 'networkidle'
        });
        await sleep(2000);

        // 检查是否已经显示登录框/二维码
        const hasLoginDialog = await this.page.evaluate(() => {
            // 查找二维码图片
            const qrImg = document.querySelector('img.qrcode-img');
            if (qrImg) {
                const rect = qrImg.getBoundingClientRect();
                return { found: true, rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
            }
            return { found: false };
        });

        if (hasLoginDialog.found) {
            console.log('✓ 找到二维码！');
            const rect = hasLoginDialog.rect;

            // 滚动到二维码位置
            const viewportSize = this.page.viewportSize();
            if (viewportSize) {
                const scrollY = Math.max(0, rect.y + rect.height / 2 - viewportSize.height / 2);
                await this.page.evaluate((y) => {
                    window.scrollTo(0, y);
                }, scrollY);
            }

            // 添加样式使二维码更明显
            await this.page.evaluate(() => {
                const qrImg = document.querySelector('img.qrcode-img');
                if (qrImg) {
                    qrImg.style.border = '20px solid white';
                    qrImg.style.boxShadow = '0 0 60px rgba(0,0,0,0.8)';
                    qrImg.style.display = 'block';
                    qrImg.style.margin = '20px auto';

                    // 给父容器添加背景
                    let parent = qrImg.parentElement;
                    while (parent && parent.tagName !== 'BODY') {
                        parent.style.display = 'flex';
                        parent.style.justifyContent = 'center';
                        parent.style.alignItems = 'center';
                        parent.style.background = '#f5f5f5';
                        parent = parent.parentElement;
                    }
                }
            });

            console.log('✓ 二维码已居中显示');
        } else {
            console.log('⚠ 未找到二维码，尝试点击登录按钮...');
            // 尝试查找并点击登录按钮
            const loginBtnClicked = await this.page.evaluate(() => {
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

            if (loginBtnClicked) {
                console.log('✓ 已点击登录按钮，等待二维码出现...');
                await sleep(3000);

                // 再次查找二维码
                const qrImg = await this.page.$('img.qrcode-img');
                if (qrImg) {
                    await this.page.evaluate(() => {
                        const img = document.querySelector('img.qrcode-img');
                        if (img) {
                            img.style.border = '20px solid white';
                            img.style.boxShadow = '0 0 60px rgba(0,0,0,0.8)';
                        }
                    });
                    console.log('✓ 二维码已显示！');
                }
            }
        }

        console.log('');
        console.log('='.repeat(60));
        console.log('  请使用小红书APP扫描二维码登录');
        console.log('='.repeat(60));
        console.log('');

        const maxWaitSeconds = 300;

        for (let i = 0; i < maxWaitSeconds; i++) {
            await sleep(1000);

            // 检查二维码是否消失（扫码成功后会消失）
            const hasQrCode = await this.page.evaluate(() => {
                const qrImg = document.querySelector('img.qrcode-img');
                if (qrImg) {
                    const rect = qrImg.getBoundingClientRect();
                    return rect.width > 50 && rect.height > 50;
                }
                return false;
            });

            // 检查是否有 a1 cookie（登录成功的标志）
            const cookies = await this.context.cookies();
            const hasA1Cookie = cookies.some(c => c.name === 'a1' && c.value && c.value.length > 0);

            if (!hasQrCode && hasA1Cookie) {
                console.log('');
                console.log('✓ 检测到登录成功！');
                console.log('  - 二维码已消失');
                console.log('  - a1 cookie 已获取');
                console.log('');

                // 等待页面稳定
                await sleep(3000);

                // 保存 cookies 到文件
                await this.saveCookies();
                console.log('✓ Cookie 已保存到文件');

                // 访问首页确保所有必要的 cookies 都已设置
                try {
                    await this.page.goto(CONFIG.INDEX_URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
                    await sleep(2000);
                    console.log('✓ 已访问首页确保 cookies 完整');
                } catch (e) {
                    console.log('⚠ 访问首页超时，继续执行...');
                }

                // 检查 window.mnsv2 函数
                const hasMnsv2 = await this.page.evaluate(() => {
                    return typeof window.mnsv2 === 'function';
                }).catch(() => false);

                if (!hasMnsv2) {
                    console.log('⚠ 警告: window.mnsv2 函数暂未检测到');
                    console.log('  将在首次 API 调用时自动检测');
                } else {
                    console.log('✓ window.mnsv2 函数已就绪');
                }

                return true;
            }

            // 每30秒输出一次状态
            if (i % 30 === 0 && i > 0) {
                console.log(`等待扫码中... ${i}秒 (二维码:${hasQrCode ? '存在' : '已消失'}, a1:${hasA1Cookie ? '已获取' : '等待中'})`);
            }
        }

        throw new Error('登录超时：等待超过 5 分钟');
    }

    /**
     * 初始化客户端（checkLogin 中已经创建）
     */
    async initClient() {
        // checkLogin 中已经创建了 client，这里只需要更新 cookies
        if (!this.client) {
            this.client = new XHSClient(this.page, this.context);
        }
        await this.client.updateCookies();

        // 关键：访问首页以确保 localStorage 中的 b1 值被设置
        console.log('访问首页确保 b1 值被设置...');
        try {
            await this.page.goto(CONFIG.INDEX_URL, { waitUntil: 'domcontentloaded', timeout: 15000 });
            await sleep(3000);

            // 滚动页面触发 JavaScript 执行
            await this.page.evaluate(() => {
                window.scrollTo(0, 100);
            });
            await sleep(1000);
            await this.page.evaluate(() => {
                window.scrollTo(0, 0);
            });
            await sleep(1000);

            console.log('✓ 首页加载完成，b1 值应该已设置');
        } catch (e) {
            console.log('⚠ 访问首页失败:', e.message);
        }

        // 打印关键 cookie 信息用于调试
        const hasA1 = this.client.cookieDict.a1 ? '存在' : '不存在';
        const hasWebSession = this.client.cookieDict.web_session ? '存在' : '不存在';
        console.log(`客户端就绪 - 关键Cookie: a1=${hasA1}, web_session=${hasWebSession}`);
    }

    /**
     * 根据关键词收集创作者数据（与Python的search模式一致）
     * 直接处理搜索结果中的笔记，不调用get_notes_by_creator
     */
    async collectByKeyword(keyword, maxCreators = 5, maxPostsPerCreator = 10, maxCommentsPerPost = 20) {
        console.log(`\n开始收集关键词 "${keyword}" 的数据`);
        console.log(`目标: 获取 ${maxCreators} 个创作者，每人最多 ${maxPostsPerCreator} 个帖子\n`);

        try {
            // 1. 搜索笔记
            console.log('步骤 1: 搜索笔记...');
            const searchResults = await this.searchNotes(keyword, 1);
            if (!searchResults || !searchResults.items || searchResults.items.length === 0) {
                console.log('未找到搜索结果');
                return [];
            }

            console.log(`找到 ${searchResults.items.length} 条搜索结果`);

            // 2. 过滤并按创作者分组（与Python的search模式一致）
            console.log('\n步骤 2: 整理笔记数据...');
            const items = searchResults.items.filter(item =>
                item.model_type !== 'rec_query' && item.model_type !== 'hot_query'
            );

            const creatorNotesMap = new Map();
            for (const item of items) {
                const user = item.note_card?.user || {};
                const userId = user.user_id;

                if (!userId) continue;

                if (!creatorNotesMap.has(userId)) {
                    creatorNotesMap.set(userId, {
                        user_id: userId,
                        nickname: user.nickname || user.nick_name || '',
                        avatar: user.avatar || '',
                        xsec_token: user.xsec_token || '', // 保存xsec_token用于获取完整用户信息
                        notes: []
                    });
                }

                const creatorData = creatorNotesMap.get(userId);
                if (creatorData.notes.length < maxPostsPerCreator) {
                    creatorData.notes.push(item);
                }
            }

            const creatorsList = Array.from(creatorNotesMap.values()).slice(0, maxCreators);
            console.log(`发现 ${creatorsList.length} 个创作者\n`);

            // 3. 处理每个创作者的笔记（与Python的search模式一致）
            console.log('步骤 3: 收集笔记详情...\n');
            const results = [];

            for (let i = 0; i < creatorsList.length; i++) {
                const creatorData = creatorsList[i];
                console.log(`[ ${i + 1} / ${creatorsList.length} ] 处理创作者: ${creatorData.nickname} (${creatorData.user_id})`);
                console.log(`  待处理笔记数: ${creatorData.notes.length}`);

                // 获取完整的创作者信息（包括粉丝数等）
                let creatorFullInfo = null;
                let follows = 0, fans = 0, interaction = 0;
                if (creatorData.xsec_token) {
                    console.log(`  获取创作者详细信息...`);
                    creatorFullInfo = await this.client.getCreatorInfo(creatorData.user_id, creatorData.xsec_token, 'pc_search');
                    if (creatorFullInfo) {
                        // 从 interactions 数组中提取粉丝数、关注数
                        if (creatorFullInfo.interactions && Array.isArray(creatorFullInfo.interactions)) {
                            for (const item of creatorFullInfo.interactions) {
                                if (item.type === 'follows') {
                                    follows = parseInt(item.count) || 0;
                                } else if (item.type === 'fans') {
                                    fans = parseInt(item.count) || 0;
                                } else if (item.type === 'interaction') {
                                    interaction = parseInt(item.count) || 0;
                                }
                            }
                        }
                        console.log(`  ✓ 获取到完整信息: 粉丝 ${fans}, 关注 ${follows}`);
                    } else {
                        console.log(`  ⚠ 未能获取完整信息，使用基本信息`);
                    }
                }

                // 处理每个笔记（使用搜索结果中的xsec_token和xsec_source）
                const posts = [];
                for (let j = 0; j < creatorData.notes.length; j++) {
                    const noteItem = creatorData.notes[j];
                    console.log(`    处理笔记 ${j + 1}/${creatorData.notes.length}...`);

                    const postDetail = await this.collectPostDetailFromSearch(noteItem, creatorData.user_id, maxCommentsPerPost);
                    if (postDetail) {
                        posts.push(postDetail);
                    }

                    // 添加延迟
                    if (j < creatorData.notes.length - 1) {
                        await sleep(CONFIG.CRAWLER_MAX_SLEEP_SEC * 1000);
                    }
                }

                // 构建完整数据结构（使用获取到的完整信息）
                const completeData = {
                    creator_info: {
                        user_id: creatorData.user_id,
                        nickname: creatorFullInfo?.basicInfo?.nickname || creatorData.nickname,
                        avatar: creatorFullInfo?.basicInfo?.images || creatorData.avatar,
                        description: creatorFullInfo?.basicInfo?.desc || '',
                        follows: follows,
                        fans: fans,
                        interaction: interaction,
                        notes_count: posts.length,
                        tags: creatorFullInfo?.tags || [],
                        platform: 'xiaohongshu',
                        search_keyword: keyword,
                        collected_at: new Date().toISOString()
                    },
                    posts: posts,
                    summary: {
                        total_posts: posts.length,
                        total_comments: posts.reduce((sum, p) => sum + (p.comments?.length || 0), 0),
                        total_media_files: 0,
                        collected_at: new Date().toISOString()
                    }
                };

                results.push(completeData);
                this.storage.saveCreatorData(completeData, keyword);

                console.log(`  ✓ 收集完成: ${posts.length} 个帖子\n`);
            }

            console.log(`完成！共处理 ${results.length} 个创作者的数据`);
            return results;

        } catch (error) {
            console.error('收集过程出错:', error);
            throw error;
        }
    }

    /**
     * 根据创作者ID直接爬取其全部帖子
     * @param {string} creatorId - 创作者ID
     * @param {number} maxPosts - 最大帖子数 (默认10)
     * @param {number} maxComments - 每帖最大评论数 (默认20)
     * @returns {Array} 创作者数据列表
     */
    async collectByCreatorId(creatorId, maxPosts = 10, maxComments = 20) {
        console.log(`\n开始收集创作者ID ${creatorId} 的数据`);
        console.log(`目标: 获取最多 ${maxPosts} 个帖子\n`);

        try {
            // 1. 获取创作者信息
            console.log('步骤 1: 获取创作者信息...');
            const creatorInfo = await this.client.getCreatorInfo(creatorId, '', 'pc_feed');
            if (!creatorInfo) {
                console.log('无法获取创作者信息');
                return [];
            }

            console.log(`创作者昵称: ${creatorInfo.basicInfo?.nickname || '未知'}`);
            console.log(`粉丝数: ${creatorInfo.interactions?.find(i => i.type === 'fans')?.count || 0} 粉丝`);
            console.log(`关注数: ${creatorInfo.interactions?.find(i => i.type === 'follows')?.count || 0} 关注`);

            // 2. 获取该创作者的所有笔记
            console.log('\n步骤 2: 获取笔记列表...');
            const notes = await this.client.getAllNotesByCreator(
                creatorId,
                CONFIG.CRAWLER_MAX_SLEEP_SEC,
                null,
                '',
                'pc_feed'
            );

            if (!notes || notes.length === 0) {
                console.log('未获取到笔记');
                return [];
            }

            const notesToProcess = notes.slice(0, maxPosts);
            console.log(`将处理 ${notesToProcess.length} 个笔记\n`);

            // 3. 处理每个笔记
            const posts = [];
            for (let i = 0; i < notesToProcess.length; i++) {
                const noteItem = notesToProcess[i];
                console.log(`处理笔记 ${i + 1}/${notesToProcess.length}...`);

                const postDetail = await this.collectPostDetail(noteItem, creatorId, maxComments);
                if (postDetail) {
                    posts.push(postDetail);
                }

                // 添加延迟
                if (i < notesToProcess.length - 1) {
                    await sleep(CONFIG.CRAWLER_MAX_SLEEP_SEC * 1000);
                }
            }

            // 4. 构建完整数据结构
            const completeData = {
                creator_info: {
                    user_id: creatorId,
                    nickname: creatorInfo.basicInfo?.nickname || '未知',
                    avatar: creatorInfo.basicInfo?.images || creatorInfo.basicInfo?.avatar || '',
                    description: creatorInfo.basicInfo?.desc || '',
                    follows: creatorInfo.interactions?.find(i => i.type === 'follows')?.count || 0 || 0,
                    fans: creatorInfo.interactions?.find(i => i.type === 'fans')?.count || 0 || 0,
                    interaction: creatorInfo.interactions?.find(i => i.type === 'interaction')?.count || 0 || 0,
                    notes_count: posts.length,
                    tags: creatorInfo.tags || [],
                    platform: 'xiaohongshu',
                    search_keyword: '',
                    collected_at: new Date().toISOString()
                },
                posts: posts,
                summary: {
                    total_posts: posts.length,
                    total_comments: posts.reduce((sum, p) => sum + (p.comments?.length || 0), 0),
                    total_media_files: posts.reduce((sum, p) => sum + (p.media_files?.length || 0), 0),
                    collected_at: new Date().toISOString()
                }
            };

            console.log(`\n收集完成: ${posts.length} 个帖子`);
            this.storage.saveCreatorData(completeData, creatorInfo.basicInfo?.nickname || 'unknown');

            return [completeData];

        } catch (error) {
            console.error(`收集创作者数据失败: ${error.message}`);
            throw error;
        }
    }

    /**
     * 从搜索结果中收集单个帖子详情
     * 首先尝试调用 feed API 获取完整详情，如果失败则使用搜索结果中的数据
     */
    async collectPostDetailFromSearch(noteItem, userId, maxComments) {
        try {
            const noteCard = noteItem.note_card || {};
            // note_id 和 xsec_token 在 item 的顶层，不是在 note_card 里面
            const noteId = noteItem.id || noteCard.note_id || noteCard.id;
            const xsecToken = noteItem.xsec_token || noteCard.xsec_token || '';
            const xsecSource = noteItem.xsec_source || noteCard.xsec_source || 'pc_search';

            // Python: try: note_detail = await self.xhs_client.get_note_by_id(note_id, xsec_source, xsec_token)
            //         except RetryError: pass
            //         if not note_detail:
            //             note_detail = await self.xhs_client.get_note_by_id_from_html(note_id, xsec_source, xsec_token, enable_cookie=True)
            let noteDetail = null;

            try {
                noteDetail = await this.client.getNoteById(noteId, xsecSource, xsecToken);
            } catch (e) {
                console.log(`    Feed API 调用失败 (${e.message})，尝试从HTML获取...`);
            }

            if (!noteDetail) {
                console.log('    调用 getNoteByIdFromHtml 从页面获取完整笔记详情...');
                noteDetail = await this.client.getNoteByIdFromHtml(noteId, xsecSource, xsecToken, true);
            }

            if (!noteDetail) {
                console.log('    无法获取笔记详情，跳过媒体保存');
                // 即使没有笔记详情，仍然可以获取评论
                let comments = [];
                if (CONFIG.ENABLE_GET_COMMENTS) {
                    comments = await this.client.getAllNoteComments(noteId, xsecToken, CONFIG.CRAWLER_MAX_SLEEP_SEC, null, maxComments);
                }
                const detail = noteDetail || noteCard;
                return {
                    post_info: {
                        post_id: noteId,
                        title: detail.display_title || detail.title || '',
                        desc: detail.desc || '',
                        create_time: detail.interact_info?.publish_time || detail.time || noteItem.create_time,
                        user_id: userId,
                        nickname: detail.user?.nickname || noteCard.user?.nickname || noteCard.user?.nick_name || '',
                        avatar: detail.user?.avatar || noteCard.user?.avatar || '',
                        ip_location: detail.ip_location || '',
                        liked_count: detail.interact_info?.liked_count || noteCard.interact_info?.liked_count || 0,
                        collected_count: detail.interact_info?.collected_count || noteCard.interact_info?.collected_count || 0,
                        comment_count: detail.interact_info?.comment_count || noteCard.interact_info?.comment_count || 0,
                        share_count: detail.interact_info?.share_count || noteCard.interact_info?.share_count || 0,
                        note_url: `https://www.xiaohongshu.com/explore/${noteId}`,
                        tags: detail.tag_list || noteCard.tag_list || [],
                        platform: 'xiaohongshu',
                        type: detail.type || 'normal'
                    },
                    comments: comments.map(c => ({
                        comment_id: c.id,
                        content: c.content,
                        create_time: c.create_time,
                        user_id: c.user?.user_id || '',
                        nickname: c.user?.nickname || '',
                        avatar: c.user?.avatar || '',
                        ip_location: c.ip_location || '',
                        like_count: c.like_count || 0,
                        sub_comment_count: c.sub_comment_count || 0
                    })),
                    media_files: []
                };
            }

            // Python: await self.get_notice_media(note_detail)
            if (CONFIG.ENABLE_GET_MEDIA) {
                console.log('    保存媒体文件（按照 Python core.py 流程）...');
                console.log(`    笔记类型: ${noteDetail.type}, image_list长度: ${noteDetail.image_list?.length || 0}`);
                console.log(`    noteDetail.video存在: ${!!noteDetail.video}`);

                // 🔧 修复：如果noteDetail没有video字段，但noteCard有，则从noteCard复制
                if (!noteDetail.video && noteCard.video) {
                    console.log('    ⚠ noteDetail缺少video字段，从noteCard复制');
                    noteDetail.video = noteCard.video;
                }

                // 🔧 修复：如果noteDetail没有video字段，但noteItem有，则从noteItem复制
                if (!noteDetail.video && noteItem.video) {
                    console.log('    ⚠ noteDetail缺少video字段，从noteItem复制');
                    noteDetail.video = noteItem.video;
                }

                // 🔧 修复：确保note_id字段存在
                if (!noteDetail.note_id) {
                    noteDetail.note_id = noteId;
                }

                await this.storage.getNoticeMedia(noteDetail, this.client);
            }

            let comments = [];
            if (CONFIG.ENABLE_GET_COMMENTS) {
                console.log('    获取评论...');
                comments = await this.client.getAllNoteComments(
                    noteId,
                    xsecToken,
                    CONFIG.CRAWLER_MAX_SLEEP_SEC,
                    null,
                    maxComments
                );
            }

            // 构建帖子数据 - 使用 feed API 数据或搜索结果数据
            const postData = {
                post_info: {
                    post_id: noteId,
                    title: noteDetail.display_title || noteDetail.title || '',
                    desc: noteDetail.desc || '',
                    create_time: noteDetail.time || noteItem.create_time,
                    user_id: userId,
                    nickname: noteDetail.user?.nickname || noteCard.user?.nickname || noteCard.user?.nick_name || '',
                    avatar: noteDetail.user?.avatar || noteCard.user?.avatar || '',
                    ip_location: noteDetail.ip_location || '',
                    liked_count: noteDetail.interact_info?.liked_count || noteCard.interact_info?.liked_count || 0,
                    collected_count: noteDetail.interact_info?.collected_count || noteCard.interact_info?.collected_count || 0,
                    comment_count: noteDetail.interact_info?.comment_count || noteCard.interact_info?.comment_count || 0,
                    share_count: noteDetail.interact_info?.share_count || noteCard.interact_info?.share_count || 0,
                    note_url: `https://www.xiaohongshu.com/explore/${noteId}`,
                    tags: noteDetail.tag_list || noteCard.tag_list || [],
                    platform: 'xiaohongshu',
                    type: noteDetail.type || 'normal'
                },
                comments: comments.map(c => ({
                    comment_id: c.id,
                    content: c.content,
                    create_time: c.create_time,
                    user_id: c.user?.user_id || '',
                    nickname: c.user?.nickname || '',
                    avatar: c.user?.avatar || '',
                    ip_location: c.ip_location || '',
                    like_count: c.like_count || 0,
                    sub_comment_count: c.sub_comment_count || 0
                })),
                media_files: []
            };

            console.log(`    ✓ 帖子处理完成: ${comments.length} 条评论`);
            return postData;

        } catch (error) {
            console.error(`    处理帖子失败: ${error.message}`);
            return null;
        }
    }

    /**
     * 搜索笔记
     */
    async searchNotes(keyword, page = 1) {
        const searchId = getSearchId();
        const result = await this.client.getNoteByKeyword(keyword, searchId, page);
        if (!result || Object.keys(result).length === 0) {
            console.log('API 返回空结果:', JSON.stringify(result));
        } else if (result.items && result.items.length > 0) {
            console.log(`搜索成功，找到 ${result.items.length} 条结果`);
        } else {
            console.log('API 返回格式异常:', JSON.stringify(result).substring(0, 300));
        }
        return result;
    }

    /**
     * 从搜索结果中提取创作者
     * 与Python一样：直接使用搜索结果中的user信息，不需要单独调用get_creator_info
     */
    async extractCreatorsFromSearch(items, maxCreators, keyword) {
        const creators = [];
        const seenUserIds = new Set();

        for (const item of items) {
            if (creators.length >= maxCreators) break;

            if (item.model_type === 'rec_query' || item.model_type === 'hot_query') {
                continue;
            }

            const noteCard = item.note_card || {};
            const user = noteCard.user || {};

            if (!user.user_id || seenUserIds.has(user.user_id)) {
                continue;
            }

            // 与Python一样：搜索结果中的user对象已经包含所有需要的信息
            // Python在get_note_detail中会获取更多信息，但基本用户信息这里已经有了
            creators.push({
                user_id: user.user_id,
                nickname: user.nickname || user.nick_name || '',
                avatar: user.avatar || '',
                desc: user.desc || '',
                // 从interact_info中获取互动数据
                interaction: {
                    following_count: user.interaction_info?.following_count || 0,
                    follower_count: user.interaction_info?.follower_count || 0,
                    like_count: user.interaction_info?.liked_count || 0,
                    note_count: user.interaction_info?.note_count || 0
                },
                search_keyword: keyword,
                platform: 'xiaohongshu',
                // 保存xsec_token和xsec_source，用于后续获取笔记列表
                xsec_token: user.xsec_token || '',
                xsec_source: 'pc_search'
            });

            seenUserIds.add(user.user_id);
            console.log(`  - 发现创作者: ${user.nickname || user.nick_name} (${user.user_id})`);
        }

        return creators;
    }

    /**
     * 收集单个创作者的完整数据
     * 与Python一样：直接使用搜索结果中的用户信息，不需要单独获取
     */
    async collectCreatorCompleteData(creatorInfo, maxPosts, maxComments) {
        try {
            const userId = creatorInfo.user_id;

            // 与Python不同：直接使用搜索结果中的用户信息，不需要调用getCreatorInfo
            // 搜索结果的note_card.user已经包含了nickname、avatar等基本信息
            console.log(`  ✓ 使用搜索结果中的用户信息: ${creatorInfo.nickname}`);

            // 2. 获取所有笔记
            console.log(`  获取笔记列表 (最多 ${maxPosts} 个)...`);
            const notes = await this.client.getAllNotesByCreator(
                userId,
                CONFIG.CRAWLER_MAX_SLEEP_SEC,
                null,
                creatorInfo.xsec_token || '',
                creatorInfo.xsec_source || 'pc_feed'
            );

            if (!notes || notes.length === 0) {
                console.log('  未获取到笔记');
                return null;
            }

            const notesToProcess = notes.slice(0, maxPosts);
            console.log(`  将处理 ${notesToProcess.length} 个笔记`);

            // 3. 处理每个笔记
            const posts = [];
            for (let i = 0; i < notesToProcess.length; i++) {
                const noteItem = notesToProcess[i];
                console.log(`    处理笔记 ${i + 1}/${notesToProcess.length}...`);

                const postDetail = await this.collectPostDetail(noteItem, userId, maxComments);
                if (postDetail) {
                    posts.push(postDetail);
                }

                await sleep(CONFIG.CRAWLER_MAX_SLEEP_SEC * 1000);
            }

            // 4. 构建完整数据结构（直接使用creatorInfo中的信息）
            const completeData = {
                creator_info: {
                    user_id: userId,
                    nickname: creatorInfo.nickname,
                    avatar: creatorInfo.avatar,
                    description: creatorInfo.desc || '',
                    // 使用从interact_info提取的互动数据
                    follows: creatorInfo.interaction?.following_count || 0,
                    fans: creatorInfo.interaction?.follower_count || 0,
                    interaction: creatorInfo.interaction?.like_count || 0,
                    notes_count: creatorInfo.interaction?.note_count || notes.length,
                    tags: [],
                    platform: 'xiaohongshu',
                    search_keyword: creatorInfo.search_keyword,
                    collected_at: new Date().toISOString()
                },
                posts: posts,
                summary: {
                    total_posts: posts.length,
                    total_comments: posts.reduce((sum, p) => sum + (p.comments?.length || 0), 0),
                    total_media_files: posts.reduce((sum, p) => sum + (p.media_files?.length || 0), 0),
                    collected_at: new Date().toISOString()
                }
            };

            console.log(`  ✓ 收集完成: ${posts.length} 个帖子`);
            return completeData;

        } catch (error) {
            console.error(`  收集创作者数据失败: ${error.message}`);
            return null;
        }
    }

    /**
     * 收集单个帖子详情
     */
    async collectPostDetail(noteItem, userId, maxComments) {
        try {
            const noteId = noteItem.note_id || noteItem.id;
            const xsecToken = noteItem.xsec_token || '';
            const xsecSource = noteItem.xsec_source || 'pc_search';

            // 检查noteItem中是否有video信息，如果有则修正类型
            if (noteItem.video || noteItem.type === 'video' || (noteItem.note_card && noteItem.note_card.video)) {
                noteItem.type = 'video';
                console.log(`[collectPostDetail] 修正笔记类型为video: ${noteId}`);
            }

            // Python: try: note_detail = await self.xhs_client.get_note_by_id(note_id, xsec_source, xsec_token)
            //         except RetryError: pass
            //         if not note_detail:
            //             note_detail = await self.xhs_client.get_note_by_id_from_html(note_id, xsec_source, xsec_token, enable_cookie=True)
            let noteDetail = null;

            try {
                noteDetail = await this.client.getNoteById(noteId, xsecSource, xsecToken);
            } catch (e) {
                console.log(`    Feed API 调用失败 (${e.message})，尝试从HTML获取...`);
            }

            if (!noteDetail) {
                console.log('    调用 getNoteByIdFromHtml 从页面获取完整笔记详情...');
                noteDetail = await this.client.getNoteByIdFromHtml(noteId, xsecSource, xsecToken, true);
            }

            if (!noteDetail) {
                console.log('    无法获取笔记详情，尝试使用noteItem数据');
                // 🔧 修复：即使没有笔记详情，仍然可以获取评论和使用noteItem数据
                let comments = [];
                if (CONFIG.ENABLE_GET_COMMENTS) {
                    comments = await this.client.getAllNoteComments(noteId, xsecToken, CONFIG.CRAWLER_MAX_SLEEP_SEC, null, maxComments);
                }
                const noteCard = noteItem.note_card || noteItem;
                return {
                    post_info: {
                        post_id: noteId,
                        title: noteCard.display_title || noteCard.title || '',
                        desc: noteCard.desc || '',
                        create_time: noteCard.time || noteItem.create_time,
                        user_id: userId,
                        nickname: noteCard.user?.nickname || noteCard.user?.nick_name || '',
                        avatar: noteCard.user?.avatar || '',
                        ip_location: noteCard.ip_location || '',
                        liked_count: noteCard.interact_info?.liked_count || noteItem.like_count || 0,
                        collected_count: noteCard.interact_info?.collected_count || 0,
                        comment_count: noteCard.interact_info?.comment_count || 0,
                        share_count: noteCard.interact_info?.share_count || 0,
                        note_url: `https://www.xiaohongshu.com/explore/${noteId}`,
                        tags: noteCard.tag_list || [],
                        platform: 'xiaohongshu',
                        type: noteCard.type || noteItem.type || 'normal'
                    },
                    comments: comments.map(c => ({
                        comment_id: c.id,
                        content: c.content,
                        create_time: c.create_time,
                        user_id: c.user?.user_id || '',
                        nickname: c.user?.nickname || '',
                        avatar: c.user?.avatar || '',
                        ip_location: c.ip_location || '',
                        like_count: c.like_count || 0,
                        sub_comment_count: c.sub_comment_count || 0
                    })),
                    media_files: []
                };
            }

            // Python: await self.get_notice_media(note_detail)
            if (CONFIG.ENABLE_GET_MEDIA) {
                console.log('    保存媒体文件（按照 Python core.py 流程）...');
                console.log(`    笔记类型: ${noteDetail.type}, image_list长度: ${noteDetail.image_list?.length || 0}`);
                console.log(`    noteDetail.video存在: ${!!noteDetail.video}`);

                // 🔧 修复：如果noteDetail没有video字段，但noteItem有，则从noteItem复制
                const noteCard = noteItem.note_card || noteItem;
                if (!noteDetail.video && noteCard.video) {
                    console.log('    ⚠ noteDetail缺少video字段，从noteCard复制');
                    noteDetail.video = noteCard.video;
                }

                if (!noteDetail.video && noteItem.video) {
                    console.log('    ⚠ noteDetail缺少video字段，从noteItem复制');
                    noteDetail.video = noteItem.video;
                }

                // 🔧 修复：确保note_id字段存在
                if (!noteDetail.note_id) {
                    noteDetail.note_id = noteId;
                }

                await this.storage.getNoticeMedia(noteDetail, this.client);
            }

            let comments = [];
            if (CONFIG.ENABLE_GET_COMMENTS) {
                console.log('    获取评论...');
                comments = await this.client.getAllNoteComments(
                    noteId,
                    xsecToken,
                    CONFIG.CRAWLER_MAX_SLEEP_SEC,
                    null,
                    maxComments
                );
            }

            // 构建帖子数据 - 使用 feed API 数据或noteItem数据作为fallback
            const noteCard = noteItem.note_card || noteItem;
            const postData = {
                post_info: {
                    post_id: noteId,
                    title: noteDetail.display_title || noteDetail.title || noteCard.display_title || noteCard.title || '',
                    desc: noteDetail.desc || noteCard.desc || '',
                    create_time: noteDetail.time || noteItem.create_time,
                    user_id: userId,
                    nickname: noteDetail.user?.nickname || noteCard.user?.nickname || noteCard.user?.nick_name || '',
                    avatar: noteDetail.user?.avatar || noteCard.user?.avatar || '',
                    ip_location: noteDetail.ip_location || noteCard.ip_location || '',
                    liked_count: noteDetail.interact_info?.liked_count || noteDetail.liked_count || noteCard.interact_info?.liked_count || noteItem.like_count || 0,
                    collected_count: noteDetail.interact_info?.collected_count || noteDetail.collected_count || noteCard.interact_info?.collected_count || 0,
                    comment_count: noteDetail.interact_info?.comment_count || noteDetail.comment_count || noteCard.interact_info?.comment_count || 0,
                    share_count: noteDetail.interact_info?.share_count || noteDetail.share_count || noteCard.interact_info?.share_count || 0,
                    note_url: `https://www.xiaohongshu.com/explore/${noteId}`,
                    tags: noteDetail.tag_list || noteCard.tag_list || [],
                    platform: 'xiaohongshu',
                    type: noteDetail.type || noteCard.type || noteItem.type || 'normal'
                },
                comments: comments.map(c => ({
                    comment_id: c.id,
                    content: c.content,
                    create_time: c.create_time,
                    user_id: c.user?.user_id || '',
                    nickname: c.user?.nickname || '',
                    avatar: c.user?.avatar || '',
                    ip_location: c.ip_location || '',
                    like_count: c.like_count || 0,
                    sub_comment_count: c.sub_comment_count || 0
                })),
                media_files: []
            };

            console.log(`    ✓ 帖子处理完成: ${comments.length} 条评论`);
            return postData;

        } catch (error) {
            console.error(`    处理帖子失败: ${error.message}`);
            return null;
        }
    }

    /**
     * 关闭浏览器
     */
    async close() {
        if (this.browser) {
            await this.browser.close();
            console.log('浏览器已关闭');
        }
    }
}

// ==================== 命令行入口 ====================

async function main() {
    const args = process.argv.slice(2);
    const params = {
        keyword: '',
        creatorId: '',
        noteId: '',
        maxCreators: 1,
        maxPosts: 10,
        maxComments: 20
    };

    for (let i = 0; i < args.length; i++) {
        switch (args[i]) {
            case '--keyword':
            case '-k':
                params.keyword = args[++i];
                break;
            case '--creator-id':
                params.creatorId = args[++i];
                break;
            case '--note-id':
                params.noteId = args[++i];
                break;
            case '--max-creators':
            case '-c':
                params.maxCreators = parseInt(args[++i]);
                break;
            case '--max-posts':
            case '-p':
                params.maxPosts = parseInt(args[++i]);
                break;
            case '--max-comments':
            case '-m':
                params.maxComments = parseInt(args[++i]);
                break;
        }
    }

    console.log('='.repeat(60));
    console.log('小红书创作者数据收集工具');
    console.log('='.repeat(60));

    if (params.noteId) {
        console.log(`测试单个笔记ID: ${params.noteId}`);
    } else if (params.creatorId) {
        console.log(`爬取创作者ID: ${params.creatorId}`);
        console.log(`最大帖子数: ${params.maxPosts}`);
    } else {
        console.log(`关键词: ${params.keyword}`);
        console.log(`最大创作者数: ${params.maxCreators}`);
        console.log(`每创作者最大帖子数: ${params.maxPosts}`);
        console.log(`每帖最大评论数: ${params.maxComments}`);
    }
    console.log('='.repeat(60));
    console.log();

    const collector = new XHSCreatorCollector();

    try {
        await collector.launchBrowser();
        await collector.checkLogin();
        await collector.initClient();

        let results = [];

        // 如果指定了 noteId，测试单个笔记
        if (params.noteId) {
            console.log(`\n测试单个笔记: ${params.noteId}`);
            const noteItem = {
                note_id: params.noteId,
                xsec_token: '',
                xsec_source: 'pc_search'
            };
            const postDetail = await collector.collectPostDetail(noteItem, 'test_user', 1);
            results = postDetail ? [postDetail] : [];
        } else if (params.creatorId) {
            // 如果指定了 creatorId，直接爬取该创作者的全部帖子
            results = await collector.collectByCreatorId(
                params.creatorId,
                params.maxPosts,
                params.maxComments
            );
        } else {
            // 否则使用关键词搜索
            results = await collector.collectByKeyword(
                params.keyword,
                params.maxCreators,
                params.maxPosts,
                params.maxComments
            );
        }

        console.log('\n' + '='.repeat(60));
        console.log('收集完成统计:');
        console.log(`  成功收集: ${results.length} 个创作者`);
        console.log(`  数据保存位置: ${CONFIG.CREATOR_DETAIL_DIR}`);
        console.log(`  媒体保存位置: ${CONFIG.CREATOR_RESOURCE_DIR}`);
        console.log('='.repeat(60));

    } catch (error) {
        console.error('\n执行失败:', error.message);
        process.exit(1);
    } finally {
        await collector.close();
    }
}

export { XHSCreatorCollector, XHSClient, DataStorage, CONFIG, parseCreatorUrl };

const currentFilePath = fileURLToPath(import.meta.url);
if (currentFilePath === process.argv[1]) {
    main().catch(console.error);
}
