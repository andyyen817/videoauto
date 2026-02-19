import React from 'react';
import { FileText, Plus, Search, Settings2 } from 'lucide-react';
import type { Project } from '../../types/project';

interface SidebarProps {
  projects: Project[];
  activeProjectId: string | null;
  onProjectSelect: (projectId: string) => void;
  onNewProject: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  projects,
  activeProjectId,
  onProjectSelect,
  onNewProject,
}) => {
  const handleNewProjectClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    console.log('新建项目按钮被点击');
    onNewProject();
  };

  return (
    <aside className="w-[330px] bg-notion-surface flex flex-col h-screen relative">
      {/* 渐变边框 - 纯黑色，中间保持20px的10px宽度 */}
      <div className="absolute right-[-5px] top-[50px] bottom-[50px] pointer-events-none overflow-visible z-0">
        <svg
          className="w-[10px] h-full"
          preserveAspectRatio="none"
          viewBox="0 0 10 100"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="borderGradient" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="rgba(0, 0, 0, 0)" />
              <stop offset="15%" stopColor="rgba(0, 0, 0, 0.4)" />
              <stop offset="30%" stopColor="rgba(0, 0, 0, 0.7)" />
              <stop offset="40%" stopColor="rgba(0, 0, 0, 1)" />
              <stop offset="60%" stopColor="rgba(0, 0, 0, 1)" />
              <stop offset="70%" stopColor="rgba(0, 0, 0, 0.7)" />
              <stop offset="85%" stopColor="rgba(0, 0, 0, 0.4)" />
              <stop offset="100%" stopColor="rgba(0, 0, 0, 0)" />
            </linearGradient>
          </defs>
          {/* 从2px渐变到10px，保持20%的10px，再渐变回2px */}
          <path
            d="M 0 0 L 2 0 L 5 40 L 5 60 L 2 100 L 0 100 Z"
            fill="url(#borderGradient)"
          />
        </svg>
      </div>

      {/* Header */}
      <div className="p-4 flex items-center justify-between group border-b border-notion-border-light relative z-10">
        <div className="flex items-center gap-2.5 font-semibold text-notion-text-primary">
          <div className="w-7 h-7 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-md flex items-center justify-center text-white text-[11px] font-bold shadow-sm">
            NF
          </div>
          <span className="text-[15px]">Nexus Flow</span>
        </div>
        <button
          className="p-1.5 text-notion-text-tertiary hover:text-notion-text-secondary hover:bg-notion-hover rounded-md transition-all duration-150"
          aria-label="搜索"
        >
          <Search size={16} />
        </button>
      </div>

      {/* Project List - 隐藏滚动条 */}
      <nav className="flex-1 overflow-y-auto px-2 py-4 scrollbar-hide relative z-10">
        <div className="text-[11px] font-semibold text-notion-text-tertiary px-2.5 mb-2 uppercase tracking-wider">
          项目列表
        </div>
        <div className="space-y-0.5">
          {projects.map((project) => (
            <button
              key={project.id}
              onClick={() => onProjectSelect(project.id)}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md cursor-pointer transition-all duration-150 text-left ${
                activeProjectId === project.id
                  ? 'bg-notion-hover text-notion-text-primary shadow-sm'
                  : 'text-notion-text-secondary hover:bg-notion-surface-hover hover:text-notion-text-primary'
              }`}
            >
              <FileText size={16} className="flex-shrink-0" />
              <span className="truncate text-sm font-medium">{project.name}</span>
            </button>
          ))}
        </div>

        <button
          onClick={handleNewProjectClick}
          type="button"
          className="w-full mt-3 px-2.5 py-2 flex items-center gap-2.5 text-notion-text-secondary hover:text-notion-text-primary hover:bg-notion-surface-hover rounded-md cursor-pointer transition-all duration-150 text-sm text-left relative z-20"
        >
          <Plus size={16} className="flex-shrink-0" />
          <span className="font-medium">新建项目</span>
        </button>
      </nav>

      {/* Settings */}
      <div className="p-3 border-t border-notion-border-light relative z-10">
        <button
          type="button"
          className="w-full flex items-center gap-2.5 text-sm text-notion-text-secondary hover:bg-notion-hover hover:text-notion-text-primary px-2.5 py-2 rounded-md cursor-pointer transition-all duration-150 text-left"
        >
          <Settings2 size={16} className="flex-shrink-0" />
          <span className="font-medium">设置</span>
        </button>
      </div>
    </aside>
  );
};
