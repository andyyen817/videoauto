#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
下载PaddleSpeech语音克隆所需的模型
"""

import os
import urllib.request
import zipfile
import tarfile
from tqdm import tqdm

class DownloadProgressBar(tqdm):
    def update_to(self, b=1, bsize=1, tsize=None):
        if tsize is not None:
            self.total = tsize
        self.update(b * bsize - self.n)

def download_url(url, output_path):
    """下载文件并显示进度条"""
    print(f"正在下载: {url}")
    with DownloadProgressBar(unit='B', unit_scale=True, miniters=1, desc=output_path) as t:
        urllib.request.urlretrieve(url, filename=output_path, reporthook=t.update_to)
    print(f"下载完成: {output_path}")

def extract_zip(zip_path, extract_to):
    """解压ZIP文件"""
    print(f"正在解压: {zip_path}")
    with zipfile.ZipFile(zip_path, 'r') as zip_ref:
        zip_ref.extractall(extract_to)
    print(f"解压完成: {extract_to}")

def extract_tar(tar_path, extract_to):
    """解压TAR.GZ文件"""
    print(f"正在解压: {tar_path}")
    with tarfile.open(tar_path, 'r:gz') as tar_ref:
        tar_ref.extractall(extract_to)
    print(f"解压完成: {extract_to}")

def main():
    # 设置下载目录
    base_dir = "D:/VideoAuto/paddlespeech/models"
    os.makedirs(base_dir, exist_ok=True)

    print("=" * 60)
    print("PaddleSpeech 语音克隆模型下载工具")
    print("=" * 60)
    print()

    # 模型列表
    models = {
        "VITS AISHELL-3": {
            "url": "https://paddlespeech.cdn.bcebos.com/Parakeet/released_models/vits/vits_aishell3_ckpt_1.1.0.zip",
            "filename": "vits_aishell3_ckpt_1.1.0.zip",
            "size": "~800MB",
            "required": True
        },
        "GE2E 说话人编码器": {
            "url": "https://paddlespeech.cdn.bcebos.com/Parakeet/released_models/ge2e/ge2e_ckpt_0.3.zip",
            "filename": "ge2e_ckpt_0.3.zip",
            "size": "~80MB",
            "required": True
        },
        "MFA 对齐模型": {
            "url": "https://paddlespeech.cdn.bcebos.com/MFA/AISHELL-3/with_tone/aishell3_alignment_tone.tar.gz",
            "filename": "aishell3_alignment_tone.tar.gz",
            "size": "~150MB",
            "required": False
        }
    }

    print("将要下载以下模型：")
    print()
    for name, info in models.items():
        status = "[必需]" if info["required"] else "[可选]"
        print(f"{status} {name}")
        print(f"  大小: {info['size']}")
        print(f"  URL: {info['url']}")
        print()

    total_size = "约 1.0GB（必需） + 0.15GB（可选）"
    print(f"总计: {total_size}")
    print()

    # 询问是否继续
    response = input("是否开始下载？(y/n): ")
    if response.lower() != 'y':
        print("已取消下载")
        return

    print()
    print("=" * 60)
    print("开始下载...")
    print("=" * 60)
    print()

    # 下载模型
    for name, info in models.items():
        filepath = os.path.join(base_dir, info["filename"])

        # 检查文件是否已存在
        if os.path.exists(filepath):
            print(f"[跳过] {name} - 文件已存在")
            continue

        # 如果是可选模型，询问是否下载
        if not info["required"]:
            response = input(f"是否下载可选模型 {name}？(y/n): ")
            if response.lower() != 'y':
                print(f"[跳过] {name}")
                continue

        try:
            download_url(info["url"], filepath)

            # 解压文件
            if filepath.endswith('.zip'):
                extract_zip(filepath, base_dir)
            elif filepath.endswith('.tar.gz'):
                extract_tar(filepath, base_dir)

            print()
        except Exception as e:
            print(f"[错误] 下载 {name} 失败: {e}")
            print()

    print("=" * 60)
    print("下载完成！")
    print("=" * 60)
    print()
    print("模型保存位置:", base_dir)
    print()
    print("下一步:")
    print("1. 查看 '语音克隆解决方案.md' 了解使用方法")
    print("2. 运行测试脚本验证模型")
    print()

if __name__ == "__main__":
    main()
