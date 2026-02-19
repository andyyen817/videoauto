#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import requests

# 测试中英文混合TTS
print("测试中英文混合语音合成...")
url = "http://localhost:5000/api/tts"
data = {
    "text": "我们要去云南team building，大家都很excited。",
    "spk_id": 0
}

try:
    response = requests.post(url, json=data)
    print(f"状态码: {response.status_code}")

    if response.status_code == 200:
        result = response.json()
        print(f"成功! 音频URL: {result.get('url')}")
        print(f"   生成时间: {result.get('generation_time')}秒")
        print(f"   音频时长: {result.get('duration')}秒")
        print(f"   文本长度: {result.get('text_length')}字")
    else:
        print(f"错误: {response.text}")
except Exception as e:
    print(f"异常: {e}")
