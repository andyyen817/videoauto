/**
 * Edge TTS - 免费的微软语音合成服务
 * 基于 EasyVoice 项目的优化版本
 * 支持更好的字幕生成和流式传输
 */

const crypto = require('crypto');
const axios = require('axios');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

// ==================== DRM 模块 ====================
const CHROMIUM_FULL_VERSION = '131.0.2903.112';  // 更新到最新版本
const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const WINDOWS_FILE_TIME_EPOCH = 11644473600n;

function generateSecMsGecToken() {
    const ticks = BigInt(Math.floor(Date.now() / 1000) + Number(WINDOWS_FILE_TIME_EPOCH)) * 10000000n;
    const roundedTicks = ticks - (ticks % 3000000000n);
    const strToHash = `${roundedTicks}${TRUSTED_CLIENT_TOKEN}`;
    const hash = crypto.createHash('sha256');
    hash.update(strToHash, 'ascii');
    return hash.digest('hex').toUpperCase();
}

// ==================== 工具函数 ====================
function escapeSSML(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function ensureDirSync(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
}

// ==================== Edge TTS 主类 ====================
class EdgeTTS {
    constructor(options = {}) {
        this.voice = options.voice || 'zh-CN-YunyangNeural';  // 默认使用云扬（播音风格）
        this.lang = options.lang || 'zh-CN';
        this.outputFormat = options.outputFormat || 'audio-24khz-96kbitrate-mono-mp3';
        this.wordBoundary = options.wordBoundary !== false;
        this.sentenceBoundary = options.sentenceBoundary || false;
        this.saveSubtitles = options.saveSubtitles !== false;
        this.proxy = options.proxy || null;
        this.rate = options.rate || '+0%';
        this.pitch = options.pitch || '+0Hz';
        this.volume = options.volume || '+0%';
        this.timeout = options.timeout || 30000;
    }

    // 获取可用声音列表
    async getVoices() {
        try {
            const response = await axios.get(
                `https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/voices/list?trustedclienttoken=${TRUSTED_CLIENT_TOKEN}`,
                {
                    headers: {
                        'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_FULL_VERSION} Safari/537.36 Edg/${CHROMIUM_FULL_VERSION}`,
                        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
                    },
                    timeout: 10000
                }
            );
            return response.data.map(voice => ({
                Name: voice.Name,
                ShortName: voice.ShortName,
                FriendlyName: voice.FriendlyName,
                Gender: voice.Gender,
                Locale: voice.Locale,
            }));
        } catch (error) {
            console.error('获取声音列表失败:', error.message);
            return [];
        }
    }

    // 连接 WebSocket
    async _connectWebSocket() {
        return new Promise((resolve, reject) => {
            const wsUrl = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${generateSecMsGecToken()}&Sec-MS-GEC-Version=1-${CHROMIUM_FULL_VERSION}`;

            const wsOptions = {
                headers: {
                    'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_FULL_VERSION.split('.')[0]}.0.0.0 Safari/537.36 Edg/${CHROMIUM_FULL_VERSION.split('.')[0]}.0.0.0`,
                    'Origin': 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
                    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
                }
            };

            if (this.proxy) {
                const { HttpsProxyAgent } = require('https-proxy-agent');
                wsOptions.agent = new HttpsProxyAgent(this.proxy);
            }

            const ws = new WebSocket(wsUrl, wsOptions);

            const timeoutId = setTimeout(() => {
                ws.close();
                reject(new Error('WebSocket 连接超时'));
            }, this.timeout);

            ws.on('open', () => {
                clearTimeout(timeoutId);

                // 发送配置消息
                const configMessage = `Content-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n
                {
                    "context": {
                        "synthesis": {
                            "audio": {
                                "metadataoptions": {
                                    "sentenceBoundaryEnabled": "${this.sentenceBoundary}",
                                    "wordBoundaryEnabled": "${this.wordBoundary}"
                                },
                                "outputFormat": "${this.outputFormat}"
                            }
                        }
                    }
                }`;

                ws.send(configMessage);
                resolve(ws);
            });

            ws.on('error', (err) => {
                clearTimeout(timeoutId);
                reject(new Error(`WebSocket 错误: ${err.message}`));
            });

            ws.on('close', (code, reason) => {
                clearTimeout(timeoutId);
                if (code !== 1000) {
                    reject(new Error(`WebSocket 异常关闭 (${code}): ${reason}`));
                }
            });
        });
    }

    // 生成 UUID
    generateUUID() {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
            const r = Math.random() * 16 | 0;
            const v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    // 合成语音
    async synthesize(text, voice, options) {
        voice = voice || 'zh-CN-XiaoxiaoNeural';
        options = options || {};

        return new Promise((resolve, reject) => {
            const audioStream = [];
            const wordList = [];
            const requestId = this.generateUUID();

            // 使用正确的 WebSocket URL
            const wsUrl = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&Sec-MS-GEC=${generateSecMsGecToken()}&Sec-MS-GEC-Version=1-${CHROMIUM_FULL_VERSION}&ConnectionId=${requestId}`;

            const ws = new WebSocket(wsUrl, {
                headers: {
                    'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_FULL_VERSION} Safari/537.36 Edg/${CHROMIUM_FULL_VERSION}`,
                    'Origin': 'https://speech.platform.bing.com',
                    'Referer': 'https://speech.platform.bing.com/',
                    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
                }
            });

            const ssmlText = this.getSSML(text, voice, options);
            const self = this;

            ws.on('open', () => {
                const configMessage = self.buildTTSConfigMessage();
                ws.send(configMessage);

                const speechMessage = self.buildSpeechMessage(requestId, ssmlText);
                ws.send(speechMessage);
            });

            ws.on('message', (data) => {
                self.processCaptionData(data, wordList);
                self.processAudioData(data, audioStream, ws);
            });

            ws.on('close', () => {
                const audioBuffer = Buffer.concat(audioStream);
                resolve({
                    audioBuffer,
                    wordList,
                    toBase64: () => audioBuffer.toString('base64'),
                    toFile: (outputPath) => {
                        fs.writeFileSync(outputPath, audioBuffer);
                    },
                    getCaptionSrtString: () => self.generateSRT(wordList),
                });
            });

            ws.on('error', (error) => {
                reject(error);
            });

            // 超时处理
            setTimeout(() => {
                if (ws.readyState === WebSocket.OPEN) {
                    ws.close();
                    reject(new Error('TTS synthesis timeout'));
                }
            }, 60000);
        });
    }

    getSSML(text, voice, options) {
        const pitch = options.pitch || 0;
        const rate = options.rate || 0;
        const volume = options.volume || 0;

        return "<speak version='1.0' xml:lang='en-US'><voice name='" + voice + "'><prosody pitch='" + pitch + "Hz' rate='" + rate + "%' volume='" + volume + "%'>" + text + "</prosody></voice></speak>";
    }

    buildTTSConfigMessage() {
        const timestamp = new Date().toISOString() + 'Z';
        return 'X-Timestamp:' + timestamp + '\r\n' +
            'Content-Type:application/json; charset=utf-8\r\n' +
            'Path:speech.config\r\n\r\n' +
            JSON.stringify({
                context: {
                    synthesis: {
                        audio: {
                            metadataoptions: {
                                sentenceBoundaryEnabled: false,
                                wordBoundaryEnabled: true,
                            },
                            outputFormat: 'audio-24khz-96kbitrate-mono-mp3',
                        },
                    },
                },
            });
    }

    buildSpeechMessage(requestId, ssmlText) {
        const timestamp = new Date().toISOString() + 'Z';
        return 'X-RequestId:' + requestId + '\r\n' +
            'Content-Type:application/ssml+xml\r\n' +
            'X-Timestamp:' + timestamp + '\r\n' +
            'Path:ssml\r\n\r\n' + ssmlText;
    }

    processCaptionData(data, wordBoundaryList) {
        const needle = Buffer.from('Path:audio.metadata\r\n');
        const startIndex = data.indexOf(needle);

        if (startIndex !== -1) {
            try {
                const jsonStr = data.subarray(startIndex + needle.length).toString('utf-8');
                const parsed = JSON.parse(jsonStr);
                const metaData = parsed ? parsed.Metadata : null;

                if (metaData && metaData[0] && metaData[0].Type === 'WordBoundary') {
                    wordBoundaryList.push(metaData[0].Data);
                }
            } catch (e) {
                // 忽略解析错误
            }
        }
    }

    processAudioData(data, audioStream, ws) {
        const needle = Buffer.from('Path:audio\r\n');
        const startIndex = data.indexOf(needle);

        if (startIndex !== -1) {
            const audioData = data.subarray(startIndex + needle.length);
            if (audioData.length > 0) {
                audioStream.push(audioData);
            }
        }

        if (data.includes('Path:turn.end')) {
            ws.close();
        }
    }

    generateSRT(wordList) {
        if (!wordList || wordList.length === 0) return '';

        let srtContent = '';
        let currentSentence = [];
        let srtIndex = 1;
        const self = this;

        const pushSrtNode = () => {
            if (currentSentence.length === 0) return;

            const firstWord = currentSentence[0];
            const lastWord = currentSentence[currentSentence.length - 1];
            const startTime = self.formatSRTTime(firstWord.Offset / 10000);
            const endTime = self.formatSRTTime((lastWord.Offset + lastWord.Duration) / 10000);
            const text = currentSentence.map(w => w.text.Text).join('');

            srtContent += srtIndex + '\n' + startTime + ' --> ' + endTime + '\n' + text + '\n\n';
            srtIndex++;
        };

        wordList.forEach((word, index) => {
            const tooLong = () => currentSentence.map(w => w.text.Text).join('').length > 24;
            const voiceGap = () => {
                if (index === 0) return false;
                const prev = wordList[index - 1];
                return word.Offset - (prev.Offset + prev.Duration) > 100 * 10000;
            };

            if (index !== 0 && (tooLong() || voiceGap())) {
                pushSrtNode();
                currentSentence = [word];
                return;
            }

            currentSentence.push(word);
        });

        if (currentSentence.length) {
            pushSrtNode();
        }

        return srtContent;
    }

    formatSRTTime(ms) {
        const hours = Math.floor(ms / 3600000);
        const minutes = Math.floor((ms % 3600000) / 60000);
        const seconds = Math.floor((ms % 60000) / 1000);
        const milliseconds = Math.floor(ms % 1000);

        return String(hours).padStart(2, '0') + ':' + String(minutes).padStart(2, '0') + ':' + String(seconds).padStart(2, '0') + ',' + String(milliseconds).padStart(3, '0');
    }
}

module.exports = { EdgeTTS };
