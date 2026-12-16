import React from 'react';
import { Paintbrush, Settings } from 'lucide-react';

interface HeaderProps {
  onOpenSettings: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onOpenSettings }) => {
  return (
    <header className="safe-header bg-white/80 dark:bg-slate-900/80 backdrop-blur-lg shadow-sm dark:border-b dark:border-slate-800 sticky top-0 left-0 right-0 z-30">
      <div className="max-w-6xl mx-auto px-4 md:px-8 lg:px-12">
        <div className="flex items-center justify-between h-20">
          {/* Logo */}
          <a 
            href="#" 
            className="flex items-center gap-3 group" 
            onClick={(e) => {
              e.preventDefault();
              window.location.reload();
            }}
          >
            <div className="w-10 h-10 bg-slate-900 dark:bg-white rounded-lg flex items-center justify-center text-white dark:text-slate-900 shadow-lg group-hover:bg-brand-600 transition-colors">
              <Paintbrush size={20} />
            </div>
            <span className="text-xl font-bold text-slate-800 dark:text-white tracking-tight hidden sm:block">
              Arti Millo <span className="text-brand-500">Preventivatore</span>
            </span>
          </a>

          {/* Settings Button */}
          <div>
            <button
              onClick={onOpenSettings}
              className="w-10 h-10 flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Impostazioni"
            >
              <Settings size={22} />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};