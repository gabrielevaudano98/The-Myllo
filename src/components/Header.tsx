import React from 'react';
import { Settings } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

interface HeaderProps {
  onOpenSettings: () => void;
}

export const Header: React.FC<HeaderProps> = ({ onOpenSettings }) => {
  // Call the hook to preserve any internal behavior, but don't destructure unused values.
  useAuth();
  
  return (
    <header className="sticky-header bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl shadow-sm z-50 transition-all border-b border-slate-100 dark:border-slate-800 py-3 md:py-4">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-auto">
          {/* Logo Section - White Background & Green Text */}
          <a 
            href="#" 
            className="flex items-center gap-3.5 md:gap-5 group" 
            onClick={(e) => {
              e.preventDefault();
              window.location.reload();
            }}
          >
            <div className="w-12 h-12 md:w-16 md:h-16 bg-brand-50 rounded-2xl flex items-center justify-center shadow-sm group-hover:scale-105 active:scale-95 transition-all p-1.5 border border-brand-100">
              <img src="/assets/logo.png" alt="Millo Arti Logo" className="w-full h-full object-contain" />
            </div>
            <div className="flex flex-col justify-center">
              <span className="text-lg md:text-2xl font-black text-brand-600 tracking-tight uppercase leading-none">
                Millo Arti
              </span>
              <span className="text-[9px] md:text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-[0.25em] mt-0.5 leading-tight">
                Preventivatore
              </span>
            </div>
          </a>

          {/* Action Icons - Green Accents on Light Background */}
          <div className="flex items-center gap-2 md:gap-4">
            <button
              onClick={onOpenSettings}
              className="w-11 h-11 md:w-12 md:h-12 flex items-center justify-center rounded-2xl text-brand-600 bg-slate-50 border border-slate-200 hover:bg-white hover:shadow-md active:scale-90 transition-all"
              aria-label="Impostazioni"
            >
              <Settings size={22} className="md:size-24" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};