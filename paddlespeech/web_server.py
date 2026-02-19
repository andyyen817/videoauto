#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
PaddleSpeech TTS Web 服务
提供语音合成 + 语音克隆的Web界面和API
修复：详细日志 + 英文支持(MixFrontend) + 声音特征归一化
"""

import logging
import sys
import os
import time
import uuid
import traceback

import numpy as np
import paddle
import soundfile as sf
import yaml
from flask import Flask, render_template, request, jsonify, send_file
from werkzeug.utils import secure_filename
from yacs.config import CfgNode

# ========== 日志配置 ==========
logging.basicConfig(
    level=logging.DEBUG,
    format='[%(asctime)s] [%(levelname)s] %(message)s',
    datefmt='%H:%M:%S',
    handlers=[
        logging.StreamHandler(sys.stdout)
    ]
)
log = logging.getLogger(__name__)

log.info("=" * 60)
log.info("PaddleSpeech TTS + Voice Cloning Web Server 启动中...")
log.info("=" * 60)

# 设置CPU模式
paddle.set_device("cpu")
log.info("[设备] 使用 CPU 模式")

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 50 * 1024 * 1024  # 50 MB
app.config['UPLOAD_FOLDER'] = 'D:/VideoAuto/paddlespeech/uploads'
app.config['OUTPUT_FOLDER'] = 'D:/VideoAuto/paddlespeech/outputs'

os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)
os.makedirs(app.config['OUTPUT_FOLDER'], exist_ok=True)

# 模型路径
MODELS_DIR = "D:/VideoAuto/paddlespeech/models"
AM_DIR = f"{MODELS_DIR}/fastspeech2_nosil_aishell3_vc1_ckpt_0.5"
VOC_DIR = f"{MODELS_DIR}/pwg_aishell3_ckpt_0.5"

# ========== 初始化所有模型 ==========
log.info("正在初始化模型，共4步...")

# 1. 基础TTS
log.info("[1/4] 加载基础TTS模型 (fastspeech2_mix + hifigan_csmsc)...")
from paddlespeech.cli.tts import TTSExecutor
tts_executor = TTSExecutor()
log.info("[1/4] 基础TTS模型加载完成")

# 2. GE2E说话人编码器
log.info("[2/4] 加载GE2E说话人编码器 (ge2e_ckpt_0.3)...")
from paddlespeech.vector.exps.ge2e.audio_processor import SpeakerVerificationPreprocessor
from paddlespeech.vector.models.lstm_speaker_encoder import LSTMSpeakerEncoder

audio_processor = SpeakerVerificationPreprocessor(
    sampling_rate=16000, audio_norm_target_dBFS=-30,
    vad_window_length=30, vad_moving_average_width=8,
    vad_max_silence_length=6, mel_window_length=25,
    mel_window_step=10, n_mels=40, partial_n_frames=160,
    min_pad_coverage=0.75, partial_overlap_ratio=0.5)

speaker_encoder = LSTMSpeakerEncoder(
    n_mels=40, num_layers=3, hidden_size=256, output_size=256)
ge2e_ckpt = f"{MODELS_DIR}/ge2e_ckpt_0.3/step-3000000.pdparams"
log.info(f"[2/4] 加载GE2E权重: {ge2e_ckpt}")
speaker_encoder.set_state_dict(paddle.load(ge2e_ckpt))
speaker_encoder.eval()
log.info("[2/4] GE2E说话人编码器加载完成，输出维度: 256")

# 3. FastSpeech2声学模型
log.info(f"[3/4] 加载FastSpeech2语音克隆声学模型: {AM_DIR}")
from paddlespeech.t2s.exps.syn_utils import get_am_inference, get_voc_inference

with open(f"{AM_DIR}/default.yaml") as f:
    am_config = CfgNode(yaml.safe_load(f))
with open(f"{VOC_DIR}/default.yaml") as f:
    voc_config = CfgNode(yaml.safe_load(f))

am_inference = get_am_inference(
    am='fastspeech2_aishell3', am_config=am_config,
    am_ckpt=f"{AM_DIR}/snapshot_iter_96400.pdz",
    am_stat=f"{AM_DIR}/speech_stats.npy",
    phones_dict=f"{AM_DIR}/phone_id_map.txt")
log.info("[3/4] FastSpeech2声学模型加载完成")

# 4. PWGAN声码器
log.info(f"[4/4] 加载PWGAN声码器: {VOC_DIR}")
voc_inference = get_voc_inference(
    voc='pwgan_aishell3', voc_config=voc_config,
    voc_ckpt=f"{VOC_DIR}/snapshot_iter_1000000.pdz",
    voc_stat=f"{VOC_DIR}/feats_stats.npy")
log.info("[4/4] PWGAN声码器加载完成")

# 修复：使用MixFrontend支持中英文混合
log.info("[前端] 初始化MixFrontend（支持中英文混合）...")
try:
    from paddlespeech.t2s.frontend.mix_frontend import MixFrontend
    clone_frontend = MixFrontend(phones_dict=f"{AM_DIR}/phone_id_map.txt")
    log.info("[前端] MixFrontend初始化成功，支持中文+英文")
except ImportError as e:
    log.warning(f"[前端] MixFrontend导入失败: {e}，回退到zh_frontend")
    from paddlespeech.t2s.frontend.zh_frontend import Frontend
    clone_frontend = Frontend(phone_vocab_path=f"{AM_DIR}/phone_id_map.txt")
    log.warning("[前端] 使用zh_frontend，仅支持中文")

log.info("=" * 60)
log.info("所有模型初始化完成！")
log.info("=" * 60)


# 说话人列表
SPEAKERS = {
    0: "女声1", 10: "女声2", 20: "男声1", 50: "女声3",
    80: "男声2", 100: "女声4", 120: "男声3", 150: "女声5",
}


def validate_audio_file(file_path):
    """验证上传的音频文件，返回时长"""
    import librosa
    log.info(f"[验证] 检查音频文件: {file_path}")

    file_size = os.path.getsize(file_path)
    log.info(f"[验证] 文件大小: {file_size/1024:.1f} KB")
    if file_size > 50 * 1024 * 1024:
        raise ValueError(f'文件过大: {file_size/1024/1024:.1f}MB，限制50MB')

    try:
        wav, sr = librosa.load(file_path, sr=None)
        log.info(f"[验证] 音频加载成功，采样率: {sr}Hz，样本数: {len(wav)}")
    except Exception as e:
        raise ValueError(f'无法读取音频文件: {str(e)}')

    duration = len(wav) / sr
    log.info(f"[验证] 音频时长: {duration:.2f}秒")
    if duration < 1.6:
        raise ValueError(f'音频过短: {duration:.1f}秒，至少需要1.6秒')
    if duration > 120:
        raise ValueError(f'音频过长: {duration:.1f}秒，最多支持120秒')

    rms = np.sqrt(np.mean(wav**2))
    log.info(f"[验证] 音频RMS音量: {rms:.4f}")
    if rms < 0.001:
        raise ValueError('音频音量过低，无法提取特征')

    return duration


@app.route('/favicon.ico')
def favicon():
    return '', 204


@app.route('/')
def index():
    return render_template('index.html', speakers=SPEAKERS)


@app.route('/api/tts', methods=['POST'])
def text_to_speech():
    req_id = str(uuid.uuid4())[:8]
    log.info(f"[TTS:{req_id}] 收到TTS请求")
    try:
        data = request.json
        text = data.get('text', '')
        spk_id = int(data.get('spk_id', 0))
        emotion = data.get('emotion', 'neutral')

        log.info(f"[TTS:{req_id}] 文本长度: {len(text)}，说话人ID: {spk_id}，情绪: {emotion}")
        log.info(f"[TTS:{req_id}] 文本内容: {text[:80]}{'...' if len(text)>80 else ''}")

        if not text or len(text) > 1000:
            return jsonify({'error': '文本为空或超过1000字'}), 400

        emotion_params = {
            'happy':   {'pitch_scale': 1.2, 'energy_scale': 1.1, 'durations_scale': 0.9},
            'sad':     {'pitch_scale': 0.8, 'energy_scale': 0.9, 'durations_scale': 1.1},
            'angry':   {'pitch_scale': 1.3, 'energy_scale': 1.2, 'durations_scale': 0.85},
            'neutral': {'pitch_scale': 1.0, 'energy_scale': 1.0, 'durations_scale': 1.0},
        }
        params = emotion_params.get(emotion, emotion_params['neutral'])
        log.info(f"[TTS:{req_id}] 情绪参数: {params}")

        filename = f"{uuid.uuid4()}.wav"
        output_path = os.path.join(app.config['OUTPUT_FOLDER'], filename)

        log.info(f"[TTS:{req_id}] 使用模型: fastspeech2_mix + hifigan_csmsc，lang=mix")
        log.info(f"[TTS:{req_id}] 开始合成...")
        start_time = time.time()

        tts_executor(text=text, output=output_path, am='fastspeech2_mix',
                     voc='hifigan_csmsc', lang='mix', spk_id=spk_id, **params)

        generation_time = time.time() - start_time
        audio_data, sr = sf.read(output_path)
        duration = len(audio_data) / sr
        log.info(f"[TTS:{req_id}] 合成完成，耗时: {generation_time:.2f}s，音频时长: {duration:.2f}s，输出: {filename}")

        return jsonify({
            'success': True, 'filename': filename,
            'url': f'/api/audio/{filename}',
            'duration': round(duration, 2),
            'generation_time': round(generation_time, 2),
            'text_length': len(text),
            'emotion': emotion,
            'model': 'fastspeech2_mix + hifigan_csmsc',
            'spk_id': spk_id,
        })
    except Exception as e:
        log.error(f"[TTS:{req_id}] 错误: {e}")
        log.error(traceback.format_exc())
        return jsonify({'error': str(e)}), 500


@app.route('/api/clone', methods=['POST'])
def voice_clone():
    req_id = str(uuid.uuid4())[:8]
    log.info(f"[CLONE:{req_id}] 收到语音克隆请求")
    try:
        if 'audio' not in request.files:
            return jsonify({'error': '请上传参考音频文件'}), 400

        audio_file = request.files['audio']
        text = request.form.get('text', '')
        log.info(f"[CLONE:{req_id}] 参考音频: {audio_file.filename}，文本长度: {len(text)}")
        log.info(f"[CLONE:{req_id}] 文本内容: {text[:80]}{'...' if len(text)>80 else ''}")

        if not text or len(text) > 500:
            return jsonify({'error': '文本为空或超过500字'}), 400

        # 保存上传音频
        upload_name = f"{uuid.uuid4()}.wav"
        upload_path = os.path.join(app.config['UPLOAD_FOLDER'], upload_name)
        audio_file.save(upload_path)
        log.info(f"[CLONE:{req_id}] 参考音频已保存: {upload_path}")

        # 验证音频
        try:
            audio_duration = validate_audio_file(upload_path)
            log.info(f"[CLONE:{req_id}] 音频验证通过，时长: {audio_duration:.2f}s")
        except ValueError as e:
            os.remove(upload_path)
            log.warning(f"[CLONE:{req_id}] 音频验证失败: {e}")
            return jsonify({'error': str(e)}), 400

        start_time = time.time()

        # 步骤1: GE2E提取说话人特征
        log.info(f"[CLONE:{req_id}] 步骤1/4: GE2E提取说话人特征...")
        wav_preprocessed = audio_processor.preprocess_wav(upload_path)
        mel_sequences = audio_processor.extract_mel_partials(wav_preprocessed)
        log.info(f"[CLONE:{req_id}] Mel分段数量: {len(mel_sequences)}，形状: {mel_sequences.shape}")

        with paddle.no_grad():
            spk_emb = speaker_encoder.embed_utterance(paddle.to_tensor(mel_sequences))

        # 修复：对speaker embedding做L2归一化，确保特征有效
        spk_emb_np = spk_emb.numpy()
        norm = np.linalg.norm(spk_emb_np)
        log.info(f"[CLONE:{req_id}] 说话人embedding范数(归一化前): {norm:.4f}")
        if norm < 1e-6:
            raise ValueError("说话人特征提取失败，embedding范数接近0，请检查参考音频质量")
        spk_emb_np = spk_emb_np / norm
        spk_emb = paddle.to_tensor(spk_emb_np)
        log.info(f"[CLONE:{req_id}] 说话人embedding归一化完成，维度: {spk_emb_np.shape}")

        # 步骤2: 文本转音素（MixFrontend支持中英文）
        log.info(f"[CLONE:{req_id}] 步骤2/4: 文本转音素（MixFrontend，支持中英文）...")
        input_ids = clone_frontend.get_input_ids(text, merge_sentences=True)
        phone_ids = input_ids["phone_ids"][0]
        log.info(f"[CLONE:{req_id}] 音素序列长度: {len(phone_ids)}")

        # 步骤3: FastSpeech2生成mel谱
        log.info(f"[CLONE:{req_id}] 步骤3/4: FastSpeech2生成mel谱（含说话人特征）...")
        with paddle.no_grad():
            mel = am_inference(phone_ids, spk_emb=spk_emb)
        log.info(f"[CLONE:{req_id}] Mel谱形状: {mel.shape}")

        # 步骤4: PWGAN声码器生成波形
        log.info(f"[CLONE:{req_id}] 步骤4/4: PWGAN声码器生成音频波形...")
        with paddle.no_grad():
            wav = voc_inference(mel)

        # 保存输出
        filename = f"clone_{uuid.uuid4()}.wav"
        output_path = os.path.join(app.config['OUTPUT_FOLDER'], filename)
        sf.write(output_path, wav.numpy(), samplerate=am_config.fs)

        generation_time = time.time() - start_time
        audio_data, sr = sf.read(output_path)
        duration = len(audio_data) / sr
        log.info(f"[CLONE:{req_id}] 克隆完成！耗时: {generation_time:.2f}s，音频时长: {duration:.2f}s，输出: {filename}")

        return jsonify({
            'success': True, 'filename': filename,
            'url': f'/api/audio/{filename}',
            'duration': round(duration, 2),
            'generation_time': round(generation_time, 2),
            'text_length': len(text),
            'model': 'GE2E + FastSpeech2 + PWGAN',
            'ref_audio_duration': round(audio_duration, 2),
        })
    except ValueError as e:
        log.warning(f"[CLONE:{req_id}] 用户输入错误: {e}")
        return jsonify({'error': str(e)}), 400
    except Exception as e:
        log.error(f"[CLONE:{req_id}] 服务器错误: {e}")
        log.error(traceback.format_exc())
        return jsonify({'error': f'处理失败: {str(e)}'}), 500


@app.route('/api/audio/<filename>')
def get_audio(filename):
    try:
        filepath = os.path.join(app.config['OUTPUT_FOLDER'], secure_filename(filename))
        log.info(f"[AUDIO] 请求音频: {filename}")
        if os.path.exists(filepath):
            return send_file(filepath, mimetype='audio/wav')
        log.warning(f"[AUDIO] 文件不存在: {filepath}")
        return jsonify({'error': '文件不存在'}), 404
    except Exception as e:
        log.error(f"[AUDIO] 错误: {e}")
        return jsonify({'error': str(e)}), 500


@app.route('/api/speakers')
def get_speakers():
    return jsonify({
        'speakers': [{'id': k, 'name': v} for k, v in SPEAKERS.items()],
        'total': 174
    })


@app.route('/api/info')
def get_info():
    return jsonify({
        'tts_model': 'fastspeech2_mix + hifigan_csmsc',
        'clone_model': 'GE2E + FastSpeech2(aishell3) + PWGAN',
        'frontend': 'MixFrontend (中文+英文)',
        'max_text_length': 1000,
        'clone_max_text_length': 500,
        'sample_rate': 24000,
        'supported_speakers': 174,
        'features': ['tts', 'voice_cloning', 'mixed_language'],
    })


if __name__ == '__main__':
    log.info("=" * 60)
    log.info("服务地址: http://localhost:5000")
    log.info("=" * 60)
    app.run(host='0.0.0.0', port=5000, debug=False)

