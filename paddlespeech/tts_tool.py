#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
PaddleSpeech TTS 语音合成工具
支持自定义文本和说话人音色
"""

from paddlespeech.cli.tts import TTSExecutor
import os
import sys

def generate_speech(text, output_file, speaker_id=0):
    """
    生成语音文件

    参数:
        text: 要合成的文本
        output_file: 输出文件路径
        speaker_id: 说话人ID (0-173)
    """
    print(f"正在生成语音...")
    print(f"  文本: {text}")
    print(f"  说话人ID: {speaker_id}")
    print(f"  输出文件: {output_file}")

    tts = TTSExecutor()

    wav_file = tts(
        text=text,
        output=output_file,
        am='fastspeech2_mix',
        voc='hifigan_csmsc',
        lang='mix',
        spk_id=speaker_id
    )

    print(f"[OK] 语音生成成功: {wav_file}")
    return wav_file


def main():
    """主函数"""

    # 默认配置
    default_text = "你好，我是人工智能语音助手。"
    default_speaker = 0
    default_output = "D:/VideoAuto/paddlespeech/output.wav"

    # 如果有命令行参数
    if len(sys.argv) > 1:
        text = sys.argv[1]
    else:
        text = default_text

    if len(sys.argv) > 2:
        speaker_id = int(sys.argv[2])
    else:
        speaker_id = default_speaker

    if len(sys.argv) > 3:
        output_file = sys.argv[3]
    else:
        output_file = default_output

    # 生成语音
    generate_speech(text, output_file, speaker_id)


if __name__ == "__main__":
    print("=" * 60)
    print("PaddleSpeech TTS 语音合成工具")
    print("=" * 60)
    print()
    print("使用方法:")
    print("  python tts_tool.py [文本] [说话人ID] [输出文件]")
    print()
    print("示例:")
    print("  python tts_tool.py \"你好世界\" 10 output.wav")
    print()
    print("说话人ID范围: 0-173 (不同的音色)")
    print("=" * 60)
    print()

    main()
