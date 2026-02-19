#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
测试不同说话人音色
"""

from paddlespeech.cli.tts import TTSExecutor
import os

# 初始化TTS执行器
print("初始化 TTS 执行器...")
tts = TTSExecutor()

# 测试文本
test_text = "你好，我是人工智能语音助手。今天天气很好，适合出去散步。"

# 测试不同的说话人ID
speaker_ids = [0, 10, 50, 100, 150]

output_dir = "D:/VideoAuto/paddlespeech/test_outputs"
os.makedirs(output_dir, exist_ok=True)

print(f"\n开始生成 {len(speaker_ids)} 个不同音色的语音文件...\n")

for spk_id in speaker_ids:
    output_file = f"{output_dir}/speaker_{spk_id}.wav"
    print(f"正在生成说话人 {spk_id} 的语音...")

    wav_file = tts(
        text=test_text,
        output=output_file,
        am='fastspeech2_mix',
        voc='hifigan_csmsc',
        lang='zh',
        spk_id=spk_id
    )

    print(f"  [OK] 已生成: {wav_file}\n")

print("=" * 60)
print("所有测试完成！")
print(f"输出目录: {output_dir}")
print("=" * 60)
