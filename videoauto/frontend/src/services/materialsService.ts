import { apiGet, apiDelete } from './api';
import type { Material } from '../types/material';

const API_BASE = 'http://localhost:8200';

interface SegmentResponse {
  success: boolean;
  segments: any[];
}

export const materialsService = {
  /**
   * 获取项目的素材列表
   */
  async getSegments(projectPath: string): Promise<Material[]> {
    try {
      const response = await apiGet<SegmentResponse>(
        `/api/library/segments?projectPath=${encodeURIComponent(projectPath)}`
      );

      if (!response.success) {
        throw new Error('Failed to fetch segments');
      }

      // 转换服务器返回的 segments 数据为前端 Material 类型
      return (response.segments || []).map((segment: any) => {
        // 处理标签数据
        let label = '未分类';
        if (segment.primary_tag) {
          label = segment.primary_tag;
        } else if (segment.primaryTag) {
          label = segment.primaryTag;
        } else if (segment.tags && Array.isArray(segment.tags) && segment.tags.length > 0) {
          // 如果 tags 是对象数组，取第一个的 label
          if (typeof segment.tags[0] === 'object' && segment.tags[0].label) {
            label = segment.tags[0].label;
          } else if (typeof segment.tags[0] === 'string') {
            label = segment.tags[0];
          }
        } else if (segment.label) {
          label = segment.label;
        }

        return {
          id: String(segment.id),
          label,
          description: segment.desc || segment.description || '',
          duration: segment.duration || 0,
          path: segment.path,
          thumbnail: segment.thumbnail || '',
          width: segment.width || 1920,
          height: segment.height || 1080,
          aspectRatio: segment.aspectRatio || '16:9',
          videoType: (segment.videoType || 'horizontal') as 'horizontal' | 'vertical',
          source: (segment.source || 'upload') as 'upload' | 'xiaohongshu',
          createdAt: segment.createdAt || new Date().toISOString(),
        };
      });
    } catch (error) {
      console.error('Failed to load materials:', error);
      return [];
    }
  },

  /**
   * 删除素材
   */
  async deleteSegment(segmentId: string): Promise<boolean> {
    try {
      await apiDelete(`/api/library/segments/${segmentId}`);
      return true;
    } catch (error) {
      console.error('Failed to delete material:', error);
      return false;
    }
  },

  /**
   * 获取素材缩略图 URL
   */
  getThumbnailUrl(thumbnailPath: string): string {
    // 如果路径为空，返回空字符串
    if (!thumbnailPath || thumbnailPath.trim() === '') {
      return '';
    }

    // 如果已经是完整的URL（以 /api 或 http 开头），直接返回
    if (thumbnailPath.startsWith('/api') || thumbnailPath.startsWith('http')) {
      return thumbnailPath.startsWith('http')
        ? thumbnailPath
        : `${API_BASE}${thumbnailPath}`;
    }

    // 否则构建完整的URL
    return `${API_BASE}/api/library/thumbnail?path=${encodeURIComponent(thumbnailPath)}`;
  },

  /**
   * 获取素材视频 URL
   */
  getVideoUrl(videoPath: string): string {
    return `${API_BASE}/api/library/segment-file?path=${encodeURIComponent(videoPath)}`;
  },
};
