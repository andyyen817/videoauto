import React, { useState, useRef } from 'react';
import { Video, MoreHorizontal, Play } from 'lucide-react';
import type { Material } from '../../types/material';
import { materialsService } from '../../services/materialsService';

interface AssetCardProps {
  asset: Material;
  onDelete: (id: string) => void;
}

// 标签颜色映射 - 更柔和的 Notion 风格配色
const LABEL_COLORS: Record<string, string> = {
  '产品展示': 'bg-green-50 text-green-700 border-green-100',
  '功能演示': 'bg-blue-50 text-blue-700 border-blue-100',
  '细节特写': 'bg-purple-50 text-purple-700 border-purple-100',
  '使用场景': 'bg-orange-50 text-orange-700 border-orange-100',
  '效果对比': 'bg-pink-50 text-pink-700 border-pink-100',
  '真人出镜': 'bg-cyan-50 text-cyan-700 border-cyan-100',
  '包装展示': 'bg-amber-50 text-amber-700 border-amber-100',
  '用户体验': 'bg-slate-50 text-slate-700 border-slate-100',
  '小红书': 'bg-red-50 text-red-700 border-red-100',
};

export const AssetCard: React.FC<AssetCardProps> = ({ asset }) => {
  const [isPlaying, setIsPlaying] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const [thumbnailError, setThumbnailError] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // 确保缩略图路径正确处理
  const thumbnailUrl = asset.thumbnail && asset.thumbnail.trim() !== ''
    ? materialsService.getThumbnailUrl(asset.thumbnail)
    : null;

  const videoUrl = materialsService.getVideoUrl(asset.path);

  const labelColor = LABEL_COLORS[asset.label] || 'bg-notion-surface text-notion-text-secondary border-notion-border';

  const handleCardClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!showVideo) {
      setShowVideo(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.play();
          setIsPlaying(true);
        }
      }, 100);
    } else {
      if (videoRef.current) {
        if (isPlaying) {
          videoRef.current.pause();
          setIsPlaying(false);
        } else {
          videoRef.current.play();
          setIsPlaying(true);
        }
      }
    }
  };

  const handleVideoEnded = () => {
    setIsPlaying(false);
    // 视频结束后保持在视频状态，不回到缩略图
    // 用户可以再次点击重新播放
  };

  const handleThumbnailError = () => {
    console.error('Failed to load thumbnail:', thumbnailUrl);
    setThumbnailError(true);
  };

  return (
    <div
      className="group relative bg-white rounded-lg overflow-hidden border border-notion-border-light hover:border-indigo-200 hover:shadow-glow hover:-translate-y-1 transition-all duration-300 cursor-pointer"
      onClick={handleCardClick}
    >
      {/* Thumbnail or Video */}
      <div className="aspect-video bg-notion-surface flex items-center justify-center overflow-hidden relative">
        {showVideo ? (
          <video
            ref={videoRef}
            src={videoUrl}
            className="w-full h-full object-cover"
            onEnded={handleVideoEnded}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            loop
          />
        ) : thumbnailUrl && !thumbnailError ? (
          <img
            src={thumbnailUrl}
            alt={asset.description || '视频缩略图'}
            className="w-full h-full object-cover opacity-90 group-hover:opacity-100 group-hover:scale-105 transition-all duration-300"
            onError={handleThumbnailError}
            loading="lazy"
          />
        ) : (
          <div className="flex flex-col items-center justify-center text-notion-text-tertiary">
            <Video size={32} className="mb-2" />
            <span className="text-xs">无缩略图</span>
          </div>
        )}

        {/* Play/Pause Overlay - 只在未播放时显示 */}
        {!showVideo && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
            <div className="bg-white/90 backdrop-blur-sm p-3 rounded-full shadow-lg">
              <Play size={24} className="text-notion-text-primary" fill="currentColor" />
            </div>
          </div>
        )}

        {/* 播放中暂停时显示暂停图标 */}
        {showVideo && !isPlaying && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/20">
            <div className="bg-white/90 backdrop-blur-sm p-3 rounded-full shadow-lg">
              <Play size={24} className="text-notion-text-primary" fill="currentColor" />
            </div>
          </div>
        )}

        {/* Hover Actions */}
        <div className="absolute top-2 right-2 notion-hover-menu">
          <div className="bg-white/90 backdrop-blur-sm p-1.5 rounded-md shadow-notion border border-notion-border-light">
            <MoreHorizontal size={14} className="text-notion-text-secondary" />
          </div>
        </div>

        {/* Duration Badge */}
        <div className="absolute bottom-2 right-2 bg-black/75 text-white text-xs px-2 py-1 rounded-md font-medium backdrop-blur-sm">
          {asset.duration.toFixed(1)}s
        </div>
      </div>

      {/* Info */}
      <div className="p-3.5">
        <div className="text-sm font-medium text-notion-text-primary mb-2 truncate leading-snug">
          {asset.description || '未命名素材'}
        </div>

        <div className="flex items-center gap-2 text-xs text-notion-text-secondary mb-2.5">
          <span className="flex items-center gap-1.5 capitalize">
            <Video size={12} />
            {asset.videoType} · {asset.aspectRatio}
          </span>
        </div>

        {/* Labels */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`text-[10px] px-2 py-1 rounded-md font-medium border ${labelColor}`}>
            {asset.label}
          </span>
          {asset.source === 'xiaohongshu' && (
            <span className="text-[10px] px-2 py-1 bg-red-50 text-red-600 rounded-md font-medium border border-red-100">
              小红书
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
