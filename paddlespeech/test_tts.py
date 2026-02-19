#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
测试PaddleSpeech TTS语音克隆功能
"""

from paddlespeech.cli.tts import TTSExecutor

# 初始化TTS执行器
tts_executor = TTSExecutor()

# 测试基本TTS功能
print("正在生成语音...")
wav_file = tts_executor(
    text="你好，这是一段测试文本",
    output="D:/VideoAuto/paddlespeech/output.wav",
    am='fastspeech2_mix',
    voc='hifigan_csmsc',
    lang='mix',
    spk_id=0
)

print(f"语音文件已生成: {wav_file}")
