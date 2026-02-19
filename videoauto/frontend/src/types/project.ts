export interface Project {
  id: string;
  name: string;
  path: string;
  description?: string;
  settings?: ProjectSettings;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSettings {
  topic?: string;
  keywords?: string;
  productInfo?: string;
  theme?: string;
  targetDuration?: number;
}
