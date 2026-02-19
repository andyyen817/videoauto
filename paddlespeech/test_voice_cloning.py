#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
PaddleSpeech 语音克隆测试脚本
使用 GE2E + FastSpeech2 + PWGAN 实现零样本语音克隆
"""
import os
import sys
import numpy as np
import paddle
import soundfile as sf
import yaml
from pathlib import Path
from yacs.config import CfgNode

# 设置CPU模式
paddle.set_device("cpu")

# 模型路径
MODELS_DIR = "D:/VideoAuto/paddlespeech/models"
GE2E_PARAMS = f"{MODELS_DIR}/ge2e_ckpt_0.3/step-3000000.pdparams"
AM_CONFIG = f"{MODELS_DIR}/fastspeech2_nosil_aishell3_vc1_ckpt_0.5/default.yaml"
AM_CKPT = f"{MODELS_DIR}/fastspeech2_nosil_aishell3_vc1_ckpt_0.5/snapshot_iter_96400.pdz"
AM_STAT = f"{MODELS_DIR}/fastspeech2_nosil_aishell3_vc1_ckpt_0.5/speech_stats.npy"
PHONES_DICT = f"{MODELS_DIR}/fastspeech2_nosil_aishell3_vc1_ckpt_0.5/phone_id_map.txt"
VOC_CONFIG = f"{MODELS_DIR}/pwg_aishell3_ckpt_0.5/default.yaml"
VOC_CKPT = f"{MODELS_DIR}/pwg_aishell3_ckpt_0.5/snapshot_iter_1000000.pdz"
VOC_STAT = f"{MODELS_DIR}/pwg_aishell3_ckpt_0.5/feats_stats.npy"

print("=" * 60)
print("PaddleSpeech 语音克隆测试")
print("=" * 60)

# 1. 加载GE2E说话人编码器
print("\n[1/4] 加载GE2E说话人编码器...")
from paddlespeech.vector.exps.ge2e.audio_processor import SpeakerVerificationPreprocessor
from paddlespeech.vector.models.lstm_speaker_encoder import LSTMSpeakerEncoder

p = SpeakerVerificationPreprocessor(
    sampling_rate=16000,
    audio_norm_target_dBFS=-30,
    vad_window_length=30,
    vad_moving_average_width=8,
    vad_max_silence_length=6,
    mel_window_length=25,
    mel_window_step=10,
    n_mels=40,
    partial_n_frames=160,
    min_pad_coverage=0.75,
    partial_overlap_ratio=0.5)

speaker_encoder = LSTMSpeakerEncoder(
    n_mels=40, num_layers=3, hidden_size=256, output_size=256)
speaker_encoder.set_state_dict(paddle.load(GE2E_PARAMS))
speaker_encoder.eval()
print("  GE2E 加载完成!")

# 2. 加载声学模型
print("\n[2/4] 加载FastSpeech2声学模型...")
from paddlespeech.t2s.exps.syn_utils import get_am_inference
from paddlespeech.t2s.exps.syn_utils import get_voc_inference
from paddlespeech.t2s.frontend.zh_frontend import Frontend

with open(AM_CONFIG) as f:
    am_config = CfgNode(yaml.safe_load(f))

am_inference = get_am_inference(
    am='fastspeech2_aishell3',
    am_config=am_config,
    am_ckpt=AM_CKPT,
    am_stat=AM_STAT,
    phones_dict=PHONES_DICT)
print("  FastSpeech2 加载完成!")

# 3. 加载声码器
print("\n[3/4] 加载PWGAN声码器...")
with open(VOC_CONFIG) as f:
    voc_config = CfgNode(yaml.safe_load(f))

voc_inference = get_voc_inference(
    voc='pwgan_aishell3',
    voc_config=voc_config,
    voc_ckpt=VOC_CKPT,
    voc_stat=VOC_STAT)
print("  PWGAN 加载完成!")

# 4. 加载前端
print("\n[4/4] 加载文本前端...")
frontend = Frontend(phone_vocab_path=PHONES_DICT)
print("  前端加载完成!")

print("\n" + "=" * 60)
print("所有模型加载完成! 开始语音克隆测试...")
print("=" * 60)

def clone_voice(ref_audio_path, text, output_path):
    """
    语音克隆：使用参考音频的音色生成新语音
    """
    print(f"\n  参考音频: {ref_audio_path}")
    print(f"  合成文本: {text}")

    # 提取说话人特征
    mel_sequences = p.extract_mel_partials(p.preprocess_wav(ref_audio_path))
    with paddle.no_grad():
        spk_emb = speaker_encoder.embed_utterance(
            paddle.to_tensor(mel_sequences))

    # 文本转音素
    input_ids = frontend.get_input_ids(text, merge_sentences=True)
    phone_ids = input_ids["phone_ids"][0]

    # 生成语音
    with paddle.no_grad():
        wav = voc_inference(am_inference(phone_ids, spk_emb=spk_emb))

    # 保存
    sf.write(output_path, wav.numpy(), samplerate=am_config.fs)
    print(f"  [OK] 已保存: {output_path}")
    return output_path


# 测试语音克隆
output_dir = "D:/VideoAuto/paddlespeech/clone_outputs"
os.makedirs(output_dir, exist_ok=True)

ref_audio = "D:/VideoAuto/paddlespeech/ref_audio/ref.wav"
test_text = "你好，我是通过语音克隆技术生成的声音，听起来像参考音频中的人吗？"

print("\n--- 测试1: 基本语音克隆 ---")
clone_voice(ref_audio, test_text, f"{output_dir}/clone_test1.wav")

print("\n--- 测试2: 不同文本 ---")
clone_voice(ref_audio, "今天天气真不错，适合出去散步。", f"{output_dir}/clone_test2.wav")

print("\n--- 测试3: 长文本 ---")
clone_voice(ref_audio, "人工智能技术正在改变我们的生活方式，语音合成是其中一个重要的应用领域。", f"{output_dir}/clone_test3.wav")

print("\n" + "=" * 60)
print("语音克隆测试完成!")
print(f"输出目录: {output_dir}")
print("=" * 60)
