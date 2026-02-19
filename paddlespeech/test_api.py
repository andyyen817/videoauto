#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import requests
import json

# 测试TTS API
print("测试TTS API...")
url = "http://localhost:5000/api/tts"
data = {"text": "你好，这是语音合成测试。", "spk_id": 0}
headers = {"Content-Type": "application/json"}

try:
    response = requests.post(url, json=data, headers=headers)
    print(f"状态码: {response.status_code}")
    print(f"响应头: {response.headers}")
    print(f"响应内容: {response.text}")

    if response.status_code == 200:
        result = response.json()
        print(f"\n成功! 音频URL: {result.get('url')}")
        print(f"生成时间: {result.get('generation_time')}秒")
        print(f"音频时长: {result.get('duration')}秒")
    else:
        print(f"\n错误: {response.text}")
except Exception as e:
    print(f"异常: {e}")
