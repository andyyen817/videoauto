import { apiGet, apiPost, apiDelete } from './api';
import type { Project } from '../types/project';

interface ProjectsListResponse {
  success: boolean;
  projects: Array<{
    name: string;
    path: string;
    createdAt: string;
    settings?: any;
    description?: string;
  }>;
}

interface ProjectCreateResponse {
  success: boolean;
  project: any;
}

interface ProjectUpdateResponse {
  success: boolean;
  message: string;
}

export const projectsService = {
  /**
   * 获取所有项目列表
   */
  async getProjects(): Promise<Project[]> {
    try {
      const response = await apiGet<ProjectsListResponse>('/api/projects/list');

      if (!response.success) {
        throw new Error('Failed to fetch projects');
      }

      // 转换服务器返回的项目数据为前端 Project 类型
      return response.projects.map((proj, index) => ({
        id: proj.path || `project-${index}`,
        name: proj.name,
        path: proj.path,
        description: proj.description || proj.settings?.topic || '',
        settings: proj.settings,
        createdAt: proj.createdAt,
        updatedAt: proj.createdAt, // 服务器暂时没有 updatedAt，使用 createdAt
      }));
    } catch (error) {
      console.error('Failed to load projects:', error);
      return [];
    }
  },

  /**
   * 创建新项目
   */
  async createProject(name: string, description?: string): Promise<Project | null> {
    try {
      const response = await apiPost<ProjectCreateResponse>('/api/projects/create', {
        name,
        settings: {
          topic: description || '',
        },
      });

      if (!response.success) {
        throw new Error('Failed to create project');
      }

      const proj = response.project;
      return {
        id: proj.path || `project-${Date.now()}`,
        name: proj.name,
        path: proj.path,
        description: description || '',
        settings: proj.settings,
        createdAt: proj.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    } catch (error) {
      console.error('Failed to create project:', error);
      return null;
    }
  },

  /**
   * 更新项目设置
   */
  async updateProject(projectPath: string, updates: Partial<Project>): Promise<boolean> {
    try {
      const response = await apiPost<ProjectUpdateResponse>('/api/projects/update-settings', {
        projectPath,
        name: updates.name,
        settings: {
          ...updates.settings,
          topic: updates.description,
        },
      });

      return response.success;
    } catch (error) {
      console.error('Failed to update project:', error);
      return false;
    }
  },

  /**
   * 删除项目
   */
  async deleteProject(projectPath: string): Promise<boolean> {
    try {
      await apiDelete(`/api/projects/delete?path=${encodeURIComponent(projectPath)}`);
      return true;
    } catch (error) {
      console.error('Failed to delete project:', error);
      return false;
    }
  },
};
