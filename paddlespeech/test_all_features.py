#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import requests

print("=== 测试1：中英文混合 ===")
response = requests.post(
    'http://localhost:5000/api/tts',
    json={'text': '我们要去云南team building，大家都很excited。', 'spk_id': 0, 'emotion': 'neutral'}
)
print(f"状态码: {response.status_code}")
print(f"结果: {response.json()}")

print("\n=== 测试2：情绪控制 ===")
emotions = ['neutral', 'happy', 'sad', 'angry']
for emotion in emotions:
    response = requests.post(
        'http://localhost:5000/api/tts',
        json={'text': '这是情绪测试', 'spk_id': 0, 'emotion': emotion}
    )
    result = response.json()
    print(f"{emotion}: 成功={result.get('success')}, 时长={result.get('duration')}s")

print("\n=== 测试3：语音克隆 ===")
with open('D:/VideoAuto/paddlespeech/test_output.wav', 'rb') as f:
    response = requests.post(
        'http://localhost:5000/api/clone',
        files={'audio': f},
        data={'text': '测试语音克隆功能'}
    )
    print(f"状态码: {response.status_code}")
    print(f"结果: {response.json()}")
