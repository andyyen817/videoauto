#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import requests

# 测试语音克隆API
print("测试语音克隆API...")
url = "http://localhost:5000/api/clone"

# 使用刚才生成的TTS音频作为参考音频
files = {'audio': open('D:/VideoAuto/paddlespeech/test_output.wav', 'rb')}
data = {'text': '这是语音克隆测试，使用参考音频的声音。'}

try:
    response = requests.post(url, files=files, data=data)
    print(f"状态码: {response.status_code}")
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
