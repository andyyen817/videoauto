export interface Material {
  id: string;
  label: string;
  description: string;
  duration: number;
  path: string;
  thumbnail: string;
  width: number;
  height: number;
  aspectRatio: string;
  videoType: 'horizontal' | 'vertical';
  source: 'upload' | 'xiaohongshu';
  createdAt: string;
}

export interface MaterialsIndex {
  version: string;
  lastUpdated: string;
  items: Material[];
}
