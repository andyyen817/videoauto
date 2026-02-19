/**
 * System TTS - 使用系统内置的语音合成服务
 * 基于 say 包，支持 Windows、macOS、Linux
 * 优点：免费、无需网络、稳定可靠
 */

const say = require('say');
const fs = require('fs');
const path = require('path');

class SystemTTS {
    constructor(options = {}) {
        this.voice = options.voice || null; // null = 使用系统默认声音
        this.speed = options.speed || 1.0; // 语速 (0.1 - 10.0)
        this.timeout = options.timeout || 60000;
    }

    /**
     * 获取系统可用的声音列表
     * @returns {Array} 声音列表
     */
    getVoices() {
        try {
            const voices = say.getInstalledVoices();
            if (voices && Array.isArray(voices)) {
                return voices.map(voice => ({
                    name: voice,
                    locale: this._guessLocale(voice)
                }));
            }
            return [];
        } catch (error) {
            console.error('[SystemTTS] 获取声音列表失败:', error.message);
            return [];
        }
    }

    /**
     * 根据声音名称猜测语言
     * @private
     */
    _guessLocale(voiceName) {
        const name = voiceName.toLowerCase();
        if (name.includes('zh') || name.includes('chinese') || name.includes('huihui') || name.includes('yaoyao')) {
            return 'zh-CN';
        } else if (name.includes('en') || name.includes('english') || name.includes('david') || name.includes('zira')) {
            return 'en-US';
        } else if (name.includes('ja') || name.includes('japanese')) {
            return 'ja-JP';
        }
        return 'unknown';
    }

    /**
     * 合成语音
     * @param {string} text - 要转换的文本
     * @param {string} voice - 声音名称（可选）
     * @param {object} options - 选项
     * @returns {Promise<object>} 返回音频数据
     */
    async synthesize(text, voice = null, options = {}) {
        const speed = options.speed || this.speed;
        const selectedVoice = voice || this.voice;

        return new Promise((resolve, reject) => {
            // 创建临时文件
            const tempDir = path.join(__dirname, 'tts_output');
            if (!fs.existsSync(tempDir)) {
                fs.mkdirSync(tempDir, { recursive: true });
            }

            const timestamp = Date.now();
            const tempPath = path.join(tempDir, `system_tts_${timestamp}.wav`);

            console.log('[SystemTTS] 开始合成语音...');
            console.log(`  文本: ${text.substring(0, 50)}${text.length > 50 ? '...' : ''}`);
            console.log(`  声音: ${selectedVoice || '系统默认'}`);
            console.log(`  语速: ${speed}`);

            // 设置超时
            const timeoutId = setTimeout(() => {
                reject(new Error('语音合成超时'));
            }, this.timeout);

            // 调用 say.export 生成音频文件
            say.export(text, selectedVoice, speed, tempPath, (err) => {
                clearTimeout(timeoutId);

                if (err) {
                    console.error('[SystemTTS] 合成失败:', err.message);
                    reject(new Error(`语音合成失败: ${err.message}`));
                    return;
                }

                if (!fs.existsSync(tempPath)) {
                    reject(new Error('音频文件未生成'));
                    return;
                }

                const fileSize = fs.statSync(tempPath).size;
                if (fileSize === 0) {
                    fs.unlinkSync(tempPath);
                    reject(new Error('音频文件为空'));
                    return;
                }

                console.log(`[SystemTTS] 合成成功: ${tempPath}`);
                console.log(`  文件大小: ${(fileSize / 1024).toFixed(2)} KB`);

                // 读取音频数据
                const audioBuffer = fs.readFileSync(tempPath);

                resolve({
                    audioBuffer,
                    audioPath: tempPath,
                    format: 'wav',
                    subtitles: [], // 系统TTS不支持字幕
                    toBase64: () => audioBuffer.toString('base64'),
                    toFile: (outputPath) => {
                        fs.copyFileSync(tempPath, outputPath);
                        return outputPath;
                    },
                    getCaptionSrtString: () => '',
                    getCaptionJson: () => []
                });
            });
        });
    }

    /**
     * 直接保存到文件
     * @param {string} text - 要转换的文本
     * @param {string} outputPath - 输出文件路径
     * @param {object} options - 选项
     * @returns {Promise<string>} 返回输出文件路径
     */
    async synthesizeToFile(text, outputPath, options = {}) {
        const result = await this.synthesize(text, options.voice, options);
        result.toFile(outputPath);
        return outputPath;
    }
}

module.exports = { SystemTTS };
