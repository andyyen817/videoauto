/**
 * PaddleSpeech TTS 模块
 * 使用百度PaddleSpeech进行高质量中文语音合成
 * 支持男声和女声
 */

const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

class PaddleSpeechTTS {
    constructor() {
        this.tempDir = path.join(__dirname, 'tts_output');
        if (!fs.existsSync(this.tempDir)) {
            fs.mkdirSync(this.tempDir, { recursive: true });
        }

        // 定义可用的声音配置
        this.voices = {
            'female': {
                name: 'female',
                displayName: '中文女声',
                am: 'fastspeech2_csmsc',
                voc: 'hifigan_csmsc',
                lang: 'mix',
                gender: 'female',
                description: '标准中文女声，音质清晰自然'
            },
            'male': {
                name: 'male',
                displayName: '中文男声',
                am: 'fastspeech2_male',
                voc: 'hifigan_male',
                lang: 'mix',
                gender: 'male',
                description: '标准中文男声，音质浑厚有力'
            },
            'female-aishell3': {
                name: 'female-aishell3',
                displayName: '中文女声（多说话人）',
                am: 'fastspeech2_aishell3',
                voc: 'hifigan_aishell3',
                lang: 'mix',
                gender: 'female',
                spk_id: 0,
                description: '多说话人模型，支持不同音色'
            }
        };

        // 默认声音
        this.defaultVoice = 'female';
    }

    /**
     * 合成语音
     * @param {string} text - 要合成的文本
     * @param {string} voice - 声音名称（'male', 'female', 'female-aishell3'）
     * @param {object} options - 选项 { speed: 1.0 }
     * @returns {Promise<{audioPath: string, audioBuffer: Buffer, format: string}>}
     */
    async synthesize(text, voice = null, options = {}) {
        const { speed = 1.0 } = options;
        const timestamp = Date.now();
        const outputPath = path.join(this.tempDir, `paddlespeech_${timestamp}.wav`);

        // 选择声音配置
        const voiceName = voice || this.defaultVoice;
        const voiceConfig = this.voices[voiceName] || this.voices[this.defaultVoice];

        console.log('[PaddleSpeech] 开始合成语音...');
        console.log(`  文本: ${text}`);
        console.log(`  声音: ${voiceConfig.displayName} (${voiceConfig.name})`);
        console.log(`  语速: ${speed}`);

        return new Promise((resolve, reject) => {
            // 构建命令行参数 - 直接传文本（与混剪真人视频相同）
            const args = [
                'tts',
                '--input', text,
                '--output', outputPath,
                '--am', voiceConfig.am,
                '--voc', voiceConfig.voc,
                '--lang', voiceConfig.lang
            ];

            // 如果有说话人ID，添加spk_id参数
            if (voiceConfig.spk_id !== undefined) {
                args.push('--spk_id', voiceConfig.spk_id.toString());
            }

            // 使用portable的Python环境中的paddlespeech
            const portablePython = path.resolve(__dirname, 'portable', 'python', 'python.exe');
            const portableScripts = path.resolve(__dirname, 'portable', 'python', 'Scripts');
            const paddlespeechCmd = fs.existsSync(path.join(portableScripts, 'paddlespeech.exe'))
                ? path.join(portableScripts, 'paddlespeech.exe')
                : 'paddlespeech';

            const process = spawn(paddlespeechCmd, args, {
                shell: true,
                stdio: ['ignore', 'pipe', 'pipe']
            });

            let stdout = '';
            let stderr = '';

            process.stdout.on('data', (data) => {
                stdout += data.toString();
            });

            process.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            process.on('close', (code) => {
                if (code !== 0) {
                    console.error('[PaddleSpeech] 合成失败');
                    console.error(stderr);
                    reject(new Error(`PaddleSpeech failed with code ${code}: ${stderr}`));
                    return;
                }

                // 检查文件是否生成
                if (!fs.existsSync(outputPath)) {
                    reject(new Error('PaddleSpeech output file not found'));
                    return;
                }

                const audioBuffer = fs.readFileSync(outputPath);
                const fileSize = (audioBuffer.length / 1024).toFixed(2);

                console.log(`[PaddleSpeech] 合成成功: ${outputPath}`);
                console.log(`  文件大小: ${fileSize} KB`);

                resolve({
                    audioPath: outputPath,
                    audioBuffer: audioBuffer,
                    format: 'wav',
                    voice: voiceConfig.name,
                    gender: voiceConfig.gender,
                    toFile: (targetPath) => {
                        fs.copyFileSync(outputPath, targetPath);
                    }
                });
            });

            process.on('error', (error) => {
                console.error('[PaddleSpeech] 进程错误:', error.message);
                reject(error);
            });
        });
    }

    /**
     * 获取可用的声音列表
     * @returns {Promise<Array>}
     */
    async getVoices() {
        return Object.values(this.voices).map(voice => ({
            name: voice.name,
            displayName: voice.displayName,
            language: 'zh-CN',
            gender: voice.gender,
            description: voice.description
        }));
    }

    /**
     * 获取默认声音
     * @returns {string}
     */
    getDefaultVoice() {
        return this.defaultVoice;
    }

    /**
     * 设置默认声音
     * @param {string} voiceName
     */
    setDefaultVoice(voiceName) {
        if (this.voices[voiceName]) {
            this.defaultVoice = voiceName;
        }
    }
}

module.exports = { PaddleSpeechTTS };
