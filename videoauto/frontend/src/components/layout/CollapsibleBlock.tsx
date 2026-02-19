import React, { useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight, ChevronDown } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

interface CollapsibleBlockProps {
  title: string;
  icon: LucideIcon;
  children: ReactNode;
  defaultOpen?: boolean;
}

export const CollapsibleBlock: React.FC<CollapsibleBlockProps> = ({
  title,
  icon: Icon,
  children,
  defaultOpen = true,
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className="mb-10 group">
      <button
        className="flex items-center w-full cursor-pointer py-1.5 -ml-6 px-2 rounded-md hover:bg-notion-hover transition-all duration-150 group/button"
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
      >
        <div className="w-6 flex items-center justify-center text-notion-text-tertiary transition-transform duration-200 group-hover/button:text-notion-text-secondary">
          {isOpen ? (
            <ChevronDown size={18} className="transition-transform" />
          ) : (
            <ChevronRight size={18} className="transition-transform" />
          )}
        </div>
        <div className="flex items-center gap-2.5 text-notion-text-primary font-semibold text-lg">
          <Icon size={20} className="text-notion-text-secondary transition-colors group-hover/button:text-notion-text-primary" />
          <span className="tracking-tight">{title}</span>
        </div>
      </button>

      {isOpen && (
        <div className="mt-5 pl-5 border-l-2 border-notion-border-light ml-[-1px] animate-slide-up">
          {children}
        </div>
      )}
    </div>
  );
};
