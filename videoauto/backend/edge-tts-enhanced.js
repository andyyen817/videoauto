/**
 * Enhanced Edge TTS - 简化版本，专注于解决 403 问题
 * 去除可能导致被拒绝的复杂参数
 */

const crypto = require('crypto');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');
const https = require('https');

// 简化的常量配置
const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const CHROMIUM_FULL_VERSION = '131.0.2903.112';  // 完整版本号，避免403
const WINDOWS_FILE_TIME_EPOCH = 11644473600n;

// 生成 Sec-MS-GEC token
function generateSecMsGecToken() {
    const ticks = BigInt(Math.floor(Date.now() / 1000) + Number(WINDOWS_FILE_TIME_EPOCH)) * 10000000n;
    const roundedTicks = ticks - (ticks % 3000000000n);
    const strToHash = `${roundedTicks}${TRUSTED_CLIENT_TOKEN}`;
    const hash = crypto.createHash('sha256');
    hash.update(strToHash, 'ascii');
    return hash.digest('hex').toUpperCase();
}

// SSML 转义
function escapeSSML(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

class EnhancedEdgeTTS {
    constructor(options = {}) {
        this.voice = options.voice || 'zh-CN-YunyangNeural';
        this.lang = options.lang || 'zh-CN';
        this.outputFormat = 'audio-24khz-96kbitrate-mono-mp3';
        this.wordBoundary = true;
        this.timeout = options.timeout || 30000;
    }

    // 获取可用声音列表
    async getVoices() {
        return new Promise((resolve, reject) => {
            const url = `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=${TRUSTED_CLIENT_TOKEN}`;

            https.get(url, {
                headers: {
                    'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_FULL_VERSION} Safari/537.36 Edg/${CHROMIUM_FULL_VERSION}`,
                    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
                }
            }, (res) => {
                let data = '';
                res.on('data', chunk => { data += chunk; });
                res.on('end', () => {
                    try {
                        const voices = JSON.parse(data);
                        resolve(voices.map(voice => ({
                            Name: voice.Name,
                            ShortName: voice.ShortName,
                            FriendlyName: voice.FriendlyName,
                            Gender: voice.Gender,
                            Locale: voice.Locale,
                        })));
                    } catch (err) {
                        console.error('[EdgeTTS] 解析声音列表失败:', err.message);
                        resolve([]);
                    }
                });
            }).on('error', (err) => {
                console.error('[EdgeTTS] 获取声音列表失败:', err.message);
                resolve([]);
            });
        });
    }

    // 合成语音
    async synthesize(text, voice, options = {}) {
        voice = voice || this.voice;

        // 解析选项
        const rate = options.rate !== undefined ? `${options.rate >= 0 ? '+' : ''}${options.rate}%` : '+0%';
        const pitch = options.pitch !== undefined ? `${options.pitch >= 0 ? '+' : ''}${options.pitch}Hz` : '+0Hz';
        const volume = options.volume !== undefined ? `${options.volume >= 0 ? '+' : ''}${options.volume}%` : '+0%';

        const audioChunks = [];
        const subFile = [];

        // 生成唯一 ID
        const requestId = crypto.randomBytes(16).toString('hex');
        const connectionId = crypto.randomBytes(16).toString('hex');

        // **关键修复**：必须包含 Sec-MS-GEC 和 Sec-MS-GEC-Version 参数
        const wsUrl = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${generateSecMsGecToken()}&Sec-MS-GEC-Version=1-${CHROMIUM_FULL_VERSION}`;

        const ws = new WebSocket(wsUrl, {
            headers: {
                'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_FULL_VERSION} Safari/537.36 Edg/${CHROMIUM_FULL_VERSION}`,
                'Origin': 'https://speech.platform.bing.com',
                'Referer': 'https://speech.platform.bing.com/',
                'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
            },
            perMessageDeflate: false
        });

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                ws.close();
                reject(new Error('语音合成超时'));
            }, this.timeout);

            ws.on('open', () => {
                clearTimeout(timeout);
                console.log('[EdgeTTS] WebSocket 已连接');

                // 发送配置
                const configMessage = `X-Timestamp:${new Date().toISOString()}Z\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n${JSON.stringify({
                    context: {
                        synthesis: {
                            audio: {
                                metadataoptions: {
                                    sentenceBoundaryEnabled: false,
                                    wordBoundaryEnabled: true
                                },
                                outputFormat: 'audio-24khz-96kbitrate-mono-mp3'
                            }
                        }
                    }
                })}`;

                ws.send(configMessage);

                // 发送 SSML
                const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${this.lang}">
                    <voice name="${voice}">
                        <prosody rate="${rate}" pitch="${pitch}" volume="${volume}">
                            ${escapeSSML(text)}
                        </prosody>
                    </voice>
                </speak>`;

                const speechMessage = `X-RequestId:${requestId}\r\n` +
                    `Content-Type:application/ssml+xml\r\n` +
                    `X-Timestamp:${new Date().toISOString()}Z\r\n` +
                    `Path:ssml\r\n\r\n${ssml}`;

                ws.send(speechMessage);
                console.log('[EdgeTTS] SSML 已发送');
            });

            ws.on('message', (data, isBinary) => {
                if (isBinary) {
                    const separator = 'Path:audio\r\n';
                    const index = data.indexOf(separator);
                    if (index !== -1) {
                        const audioData = data.subarray(index + separator.length);
                        audioChunks.push(audioData);
                        console.log(`[EdgeTTS] 收到音频数据: ${audioData.length} bytes`);
                    }
                } else {
                    const message = data.toString();

                    if (message.includes('Path:audio.metadata')) {
                        console.log('[EdgeTTS] 收到元数据');
                        try {
                            const lines = message.split('\r\n');
                            const jsonLine = lines[lines.length - 1];
                            const metadata = JSON.parse(jsonLine);

                            if (metadata.Metadata) {
                                metadata.Metadata.forEach(item => {
                                    if (item.Type === 'WordBoundary' && item.Data) {
                                        subFile.push({
                                            part: item.Data.text?.Text || '',
                                            start: Math.floor(item.Data.Offset / 10000),
                                            end: Math.floor((item.Data.Offset + item.Data.Duration) / 10000)
                                        });
                                    }
                                });
                            }
                        } catch (err) {
                            // 忽略解析错误
                        }
                    }

                    if (message.includes('Path:turn.end')) {
                        console.log('[EdgeTTS] 合成完成');
                        clearTimeout(timeout);
                        ws.close();

                        const audioBuffer = Buffer.concat(audioChunks);
                        console.log(`[EdgeTTS] 总音频大小: ${audioBuffer.length} bytes`);

                        resolve({
                            audioBuffer,
                            subtitles: subFile,
                            toBase64: () => audioBuffer.toString('base64'),
                            toFile: (outputPath) => {
                                fs.writeFileSync(outputPath, audioBuffer);
                            },
                            getCaptionSrtString: () => this._generateSRT(subFile),
                            getCaptionJson: () => subFile
                        });
                    }
                }
            });

            ws.on('error', (err) => {
                clearTimeout(timeout);
                console.error('[EdgeTTS] WebSocket 错误:', err.message);
                reject(new Error(`WebSocket 错误: ${err.message}`));
            });

            ws.on('close', (code, reason) => {
                clearTimeout(timeout);
                console.log(`[EdgeTTS] WebSocket 关闭, 状态码: ${code}`);
                if (code !== 1000 && audioChunks.length === 0) {
                    reject(new Error(`连接异常关闭 (${code}): ${reason?.toString() || ''}`));
                } else if (audioChunks.length > 0) {
                    // 有数据也认为是成功
                    const audioBuffer = Buffer.concat(audioChunks);
                    resolve({
                        audioBuffer,
                        subtitles: subFile,
                        toBase64: () => audioBuffer.toString('base64'),
                        toFile: (outputPath) => {
                            fs.writeFileSync(outputPath, audioBuffer);
                        },
                        getCaptionSrtString: () => this._generateSRT(subFile),
                        getCaptionJson: () => subFile
                    });
                }
            });
        });
    }

    // 生成 SRT 字幕
    _generateSRT(subFile) {
        if (!subFile || subFile.length === 0) return '';

        // 按标点分割
        const splitSubtitles = this._splitByPunctuation(subFile);

        let srtContent = '';
        splitSubtitles.forEach((item, index) => {
            const startTime = this._formatTime(item.start);
            const endTime = this._formatTime(item.end);
            srtContent += `${index + 1}\n${startTime} --> ${endTime}\n${item.part}\n\n`;
        });

        return srtContent;
    }

    // 按标点分割字幕
    _splitByPunctuation(subFile) {
        if (!subFile || subFile.length === 0) return subFile;

        const sentenceEndPunctuation = /[。？！，、；.?!,;]/;
        const trailingPunctuation = /[。？！，、；.?!,;]+$/;
        const isPurePunctuation = /^[。？！，、；.?!,;""''：:*#%（）()\s]+$/;

        const sentences = [];
        let currentSentence = { part: '', start: 0, end: 0 };
        let hasContent = false;

        for (let i = 0; i < subFile.length; i++) {
            const word = subFile[i];
            const wordText = (word.part || '').trim();

            if (isPurePunctuation.test(wordText)) {
                if (hasContent && currentSentence.part.trim()) {
                    currentSentence.end = word.end;
                    let cleanText = currentSentence.part.trim().replace(trailingPunctuation, '');
                    if (cleanText) {
                        sentences.push({ part: cleanText, start: currentSentence.start, end: currentSentence.end });
                    }
                    currentSentence = { part: '', start: 0, end: 0 };
                    hasContent = false;
                }
                continue;
            }

            if (!hasContent) {
                currentSentence.start = word.start;
                hasContent = true;
            }

            currentSentence.part += wordText;
            currentSentence.end = word.end;

            const lastChar = wordText.slice(-1);
            if (sentenceEndPunctuation.test(lastChar)) {
                let cleanText = currentSentence.part.trim().replace(trailingPunctuation, '');
                if (cleanText) {
                    sentences.push({ part: cleanText, start: currentSentence.start, end: currentSentence.end });
                }
                currentSentence = { part: '', start: 0, end: 0 };
                hasContent = false;
            }
        }

        if (hasContent && currentSentence.part.trim()) {
            let cleanText = currentSentence.part.trim().replace(trailingPunctuation, '');
            if (cleanText) {
                sentences.push({ part: cleanText, start: currentSentence.start, end: currentSentence.end });
            }
        }

        console.log(`[EdgeTTS] 字幕分割: ${subFile.length} 个词 → ${sentences.length} 个片段`);
        return sentences;
    }

    // 格式化时间为 SRT 格式
    _formatTime(ms) {
        const hours = Math.floor(ms / 3600000).toString().padStart(2, '0');
        const minutes = Math.floor((ms % 3600000) / 60000).toString().padStart(2, '0');
        const seconds = Math.floor((ms % 60000) / 1000).toString().padStart(2, '0');
        const milliseconds = (ms % 1000).toString().padStart(3, '0');
        return `${hours}:${minutes}:${seconds},${milliseconds}`;
    }
}

module.exports = { EnhancedEdgeTTS };
