import React, { useState, useRef, useEffect } from 'react';
import { Layers, Zap } from 'lucide-react';
import type { Project } from '../../types/project';
import { CollapsibleBlock } from './CollapsibleBlock';
import { MaterialsLibrary } from '../materials/MaterialsLibrary';
import { AutoPublishBlock } from '../auto-publish/AutoPublishBlock';

interface WorkspaceProps {
  project: Project;
  onProjectUpdate: (updates: Partial<Project>) => void;
}

export const Workspace: React.FC<WorkspaceProps> = ({ project, onProjectUpdate }) => {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const descRef = useRef<HTMLParagraphElement>(null);
  const isUpdatingRef = useRef(false);

  // 只在项目切换时更新DOM内容
  useEffect(() => {
    if (isUpdatingRef.current) return;

    if (titleRef.current && titleRef.current.textContent !== project.name) {
      titleRef.current.textContent = project.name;
    }
    if (descRef.current && descRef.current.textContent !== (project.description || '')) {
      descRef.current.textContent = project.description || '';
    }
  }, [project.id, project.name, project.description]);

  const handleTitleBlur = () => {
    if (!titleRef.current) return;
    const newTitle = titleRef.current.textContent?.trim() || '';
    if (newTitle && newTitle !== project.name) {
      isUpdatingRef.current = true;
      onProjectUpdate({ name: newTitle });
      setTimeout(() => {
        isUpdatingRef.current = false;
      }, 100);
    }
  };

  const handleDescriptionBlur = () => {
    if (!descRef.current) return;
    const newDesc = descRef.current.textContent?.trim() || '';
    if (newDesc !== project.description) {
      isUpdatingRef.current = true;
      onProjectUpdate({ description: newDesc });
      setTimeout(() => {
        isUpdatingRef.current = false;
      }, 100);
    }
  };

  return (
    <main className="flex-1 overflow-y-auto scroll-smooth bg-white">
      <div className="max-w-4xl mx-auto py-20 px-12 lg:px-20">
        {/* Project Header */}
        <header className="mb-14">
          <h1
            ref={titleRef}
            className="text-[2.5rem] font-bold mb-3 outline-none notion-editable leading-tight tracking-tight text-notion-text-primary"
            contentEditable
            suppressContentEditableWarning
            onBlur={handleTitleBlur}
          >
            {project.name}
          </h1>
          <p
            ref={descRef}
            className="text-lg text-notion-text-secondary outline-none notion-editable leading-relaxed min-h-[1.75rem]"
            contentEditable
            suppressContentEditableWarning
            onBlur={handleDescriptionBlur}
            data-placeholder="添加项目描述..."
          >
            {project.description}
          </p>
        </header>

        <div className="notion-divider" />

        {/* Materials Library */}
        <CollapsibleBlock title="素材库" icon={Layers}>
          <MaterialsLibrary projectPath={project.path} />
        </CollapsibleBlock>

        {/* AI Auto Publish */}
        <CollapsibleBlock title="一键自动发布" icon={Zap}>
          <AutoPublishBlock project={project} />
        </CollapsibleBlock>

        <footer className="mt-32 pb-16 text-center">
          <div className="text-notion-text-tertiary text-sm">
            输入 <kbd className="px-1.5 py-0.5 bg-notion-surface border border-notion-border rounded text-xs font-mono">/</kbd> 唤起更多功能
          </div>
        </footer>
      </div>
    </main>
  );
};
