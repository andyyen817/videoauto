#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
下载NLTK所需的英文标注器
"""
import nltk

print("正在下载NLTK英文标注器...")
try:
    nltk.download('averaged_perceptron_tagger_eng')
    print("✓ 下载完成")
except Exception as e:
    print(f"✗ 下载失败: {e}")

# 同时下载其他可能需要的资源
print("\n下载其他NLTK资源...")
try:
    nltk.download('punkt')
    nltk.download('averaged_perceptron_tagger')
    print("✓ 全部下载完成")
except Exception as e:
    print(f"✗ 下载失败: {e}")
