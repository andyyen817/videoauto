import React, { useEffect, useRef } from 'react';
import { X, Trash2, ExternalLink } from 'lucide-react';
import type { Material } from '../../types/material';
import { materialsService } from '../../services/materialsService';

interface AssetDetailViewProps {
  asset: Material | null;
  onClose: () => void;
  onDelete: (id: string) => void;
}

export const AssetDetailView: React.FC<AssetDetailViewProps> = ({
  asset,
  onClose,
  onDelete,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    if (asset) {
      document.addEventListener('keydown', handleEscape);
      document.body.style.overflow = 'hidden';
      return () => {
        document.removeEventListener('keydown', handleEscape);
        document.body.style.overflow = 'unset';
      };
    }
  }, [asset, onClose]);

  if (!asset) return null;

  const videoUrl = materialsService.getVideoUrl(asset.path);

  const handleDelete = () => {
    if (confirm('确定要删除这个素材吗？')) {
      onDelete(asset.id);
      onClose();
    }
  };

  return (
    <div
      className="notion-backdrop"
      onClick={onClose}
    >
      <div
        className="notion-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-notion-border-light">
          <h2 className="text-lg font-semibold text-notion-text-primary tracking-tight">
            素材详情
          </h2>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-notion-hover rounded-md transition-all duration-150 text-notion-text-secondary hover:text-notion-text-primary"
            aria-label="关闭"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="p-6">
          {/* Video Player */}
          <div className="aspect-video bg-black rounded-lg overflow-hidden mb-6 shadow-notion-md">
            <video
              ref={videoRef}
              src={videoUrl}
              controls
              autoPlay
              className="w-full h-full"
            />
          </div>

          {/* Info Grid */}
          <div className="space-y-5">
            <div>
              <div className="text-[11px] font-semibold text-notion-text-tertiary uppercase tracking-wider mb-2">
                描述
              </div>
              <div className="text-notion-text-primary leading-relaxed">
                {asset.description || '无描述'}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-5">
              <div>
                <div className="text-[11px] font-semibold text-notion-text-tertiary uppercase tracking-wider mb-2">
                  类型
                </div>
                <div className="text-notion-text-primary capitalize font-medium">
                  {asset.videoType}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-notion-text-tertiary uppercase tracking-wider mb-2">
                  时长
                </div>
                <div className="text-notion-text-primary font-medium">
                  {asset.duration.toFixed(1)}s
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-notion-text-tertiary uppercase tracking-wider mb-2">
                  分辨率
                </div>
                <div className="text-notion-text-primary font-medium">
                  {asset.width} × {asset.height}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-notion-text-tertiary uppercase tracking-wider mb-2">
                  宽高比
                </div>
                <div className="text-notion-text-primary font-medium">{asset.aspectRatio}</div>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-notion-text-tertiary uppercase tracking-wider mb-2">
                  来源
                </div>
                <div className="text-notion-text-primary capitalize font-medium">
                  {asset.source === 'xiaohongshu' ? '小红书' : '上传'}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-notion-text-tertiary uppercase tracking-wider mb-2">
                  标签
                </div>
                <div className="text-notion-text-primary font-medium">{asset.label}</div>
              </div>
            </div>

            <div>
              <div className="text-[11px] font-semibold text-notion-text-tertiary uppercase tracking-wider mb-2">
                文件路径
              </div>
              <div className="text-notion-text-secondary text-sm font-mono break-all bg-notion-surface px-3 py-2 rounded-md border border-notion-border-light">
                {asset.path}
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-3 mt-6 pt-6 border-t border-notion-border-light">
            <button
              onClick={handleDelete}
              className="flex items-center gap-2 px-4 py-2.5 border border-red-200 text-red-600 rounded-lg hover:bg-red-50 transition-all duration-150 font-medium text-sm"
            >
              <Trash2 size={16} />
              删除素材
            </button>
            <button
              onClick={() => window.open(videoUrl, '_blank')}
              className="flex items-center gap-2 px-4 py-2.5 border border-notion-border rounded-lg hover:bg-notion-hover transition-all duration-150 text-notion-text-primary font-medium text-sm"
            >
              <ExternalLink size={16} />
              在新窗口打开
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
