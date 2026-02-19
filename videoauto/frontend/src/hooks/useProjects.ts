import { useState, useEffect, useCallback } from 'react';
import type { Project } from '../types/project';
import { projectsService } from '../services/projectsService';

export function useProjects() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 加载项目列表
  const loadProjects = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const projectsList = await projectsService.getProjects();
      setProjects(projectsList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects');
      console.error('Error loading projects:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // 创建新项目
  const createProject = useCallback(
    async (name: string, description?: string) => {
      try {
        const newProject = await projectsService.createProject(name, description);
        if (newProject) {
          setProjects((prev) => [newProject, ...prev]);
          return newProject;
        }
        return null;
      } catch (err) {
        console.error('Error creating project:', err);
        return null;
      }
    },
    []
  );

  // 更新项目
  const updateProject = useCallback(
    async (projectId: string, updates: Partial<Project>) => {
      const project = projects.find((p) => p.id === projectId);
      if (!project) return false;

      try {
        const success = await projectsService.updateProject(project.path, updates);
        if (success) {
          setProjects((prev) =>
            prev.map((p) =>
              p.id === projectId
                ? {
                    ...p,
                    name: updates.name !== undefined ? updates.name : p.name,
                    description: updates.description !== undefined ? updates.description : p.description,
                    settings: updates.settings !== undefined ? updates.settings : p.settings,
                    updatedAt: new Date().toISOString()
                  }
                : p
            )
          );
          return true;
        }
        return false;
      } catch (err) {
        console.error('Error updating project:', err);
        return false;
      }
    },
    [projects]
  );

  // 删除项目
  const deleteProject = useCallback(
    async (projectId: string) => {
      const project = projects.find((p) => p.id === projectId);
      if (!project) return false;

      try {
        const success = await projectsService.deleteProject(project.path);
        if (success) {
          setProjects((prev) => prev.filter((p) => p.id !== projectId));
          return true;
        }
        return false;
      } catch (err) {
        console.error('Error deleting project:', err);
        return false;
      }
    },
    [projects]
  );

  // 初始加载
  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  return {
    projects,
    loading,
    error,
    createProject,
    updateProject,
    deleteProject,
    refreshProjects: loadProjects,
  };
}
