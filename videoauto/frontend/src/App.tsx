import { useState, useEffect } from 'react';
import { Loader2, AlertCircle } from 'lucide-react';
import { Sidebar } from './components/layout/Sidebar';
import { Workspace } from './components/layout/Workspace';
import { CreateProjectModal } from './components/modals/CreateProjectModal';
import type { Project } from './types/project';
import { useProjects } from './hooks/useProjects';

function App() {
  const {
    projects,
    loading,
    error,
    createProject,
    updateProject,
  } = useProjects();

  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  // 当项目加载完成后，自动选择第一个项目
  useEffect(() => {
    if (!loading && projects.length > 0 && !activeProjectId) {
      setActiveProjectId(projects[0].id);
    }
  }, [loading, projects, activeProjectId]);

  const activeProject = projects.find((p) => p.id === activeProjectId);

  const handleProjectUpdate = async (updates: Partial<Project>) => {
    if (!activeProjectId) return;
    await updateProject(activeProjectId, updates);
  };

  const handleNewProject = async (name: string, description: string) => {
    // 检查项目是否已存在
    const existingProject = projects.find(p => p.name === name);

    if (existingProject) {
      // 如果项目已存在，跳转到该项目
      setActiveProjectId(existingProject.id);
      setIsCreateModalOpen(false);
      return;
    }

    // 创建新项目
    const newProject = await createProject(name, description);
    if (newProject) {
      setActiveProjectId(newProject.id);
      setIsCreateModalOpen(false);
    }
  };

  return (
    <div className="flex h-screen bg-white text-notion-text-primary font-sans">
      {loading ? (
        <div className="flex items-center justify-center w-full h-full">
          <div className="flex flex-col items-center gap-4">
            <Loader2 className="animate-spin text-notion-text-tertiary" size={32} />
            <div className="text-notion-text-secondary text-sm">加载项目中...</div>
          </div>
        </div>
      ) : error ? (
        <div className="flex items-center justify-center w-full h-full p-4">
          <div className="flex items-center gap-3 text-red-600 bg-red-50 p-4 rounded-lg border border-red-100 max-w-md">
            <AlertCircle size={20} className="flex-shrink-0" />
            <div>
              <div className="font-medium mb-1">加载失败</div>
              <div className="text-sm opacity-90">{error}</div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <Sidebar
            projects={projects}
            activeProjectId={activeProjectId}
            onProjectSelect={setActiveProjectId}
            onNewProject={() => setIsCreateModalOpen(true)}
          />
          {activeProject && (
            <Workspace project={activeProject} onProjectUpdate={handleProjectUpdate} />
          )}
          <CreateProjectModal
            isOpen={isCreateModalOpen}
            onClose={() => setIsCreateModalOpen(false)}
            onSubmit={handleNewProject}
          />
        </>
      )}
    </div>
  );
}

export default App;
