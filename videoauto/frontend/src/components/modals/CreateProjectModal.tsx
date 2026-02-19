import React, { useState, useRef, useEffect } from 'react';
import { X } from 'lucide-react';

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (name: string, description: string) => void;
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      // 模态框打开时自动聚焦到名称输入框
      setTimeout(() => {
        nameInputRef.current?.focus();
      }, 100);
    } else {
      // 模态框关闭时清空输入
      setName('');
      setDescription('');
    }
  }, [isOpen]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim()) {
      onSubmit(name.trim(), description.trim());
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black/20 flex items-center justify-center z-50 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-[404px] mx-4 animate-scale-in"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-4">
          <h2 className="text-lg font-semibold text-notion-text-primary">
            新建项目
          </h2>
          <button
            onClick={onClose}
            className="p-1 text-notion-text-tertiary hover:text-notion-text-secondary hover:bg-notion-hover rounded-lg transition-all duration-150"
            aria-label="关闭"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="px-5 pb-5 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="project-name"
              className="block text-xs font-medium text-notion-text-secondary"
            >
              项目名称 <span className="text-notion-text-tertiary">*</span>
            </label>
            <input
              ref={nameInputRef}
              id="project-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="输入项目名称..."
              className="w-full px-3 py-2 bg-notion-surface border border-notion-border rounded-lg text-sm text-notion-text-primary placeholder:text-notion-text-placeholder focus:outline-none focus:border-notion-text-secondary focus:ring-2 focus:ring-notion-text-secondary/10 transition-all duration-150"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="project-description"
              className="block text-xs font-medium text-notion-text-secondary"
            >
              项目描述
            </label>
            <textarea
              id="project-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="添加项目描述（可选）..."
              className="w-full px-3 py-2 bg-notion-surface border border-notion-border rounded-lg text-sm text-notion-text-primary placeholder:text-notion-text-placeholder focus:outline-none focus:border-notion-text-secondary focus:ring-2 focus:ring-notion-text-secondary/10 transition-all duration-150 resize-none"
              rows={2}
            />
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 text-sm font-medium text-notion-text-secondary hover:bg-notion-hover rounded-lg transition-all duration-150"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="px-4 py-1.5 text-sm font-medium bg-notion-text-primary text-white rounded-lg hover:bg-notion-text-secondary transition-all duration-150 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-notion-text-primary"
            >
              创建
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
