
import React from 'react';
import { SurfaceType } from '../../types';
import { SURFACE_LABELS } from '../../constants';
import { Square, ArrowUpFromLine, Box } from 'lucide-react';

interface SurfaceSectionProps {
  surfaceType: SurfaceType;
  setSurfaceType: (type: SurfaceType) => void;
}

export const SurfaceSection: React.FC<SurfaceSectionProps> = ({ surfaceType, setSurfaceType }) => {
  
  const getIcon = (type: string) => {
    switch (type) {
      case SurfaceType.WALLS: return <Square size={20} />;
      case SurfaceType.CEILING: return <ArrowUpFromLine size={20} />;
      default: return <Box size={20} />;
    }
  };

  const getDescription = (type: string) => {
    switch (type) {
      case SurfaceType.ALL: return 'Stanza completa';
      case SurfaceType.WALLS: return 'Escluso soffitto';
      case SurfaceType.CEILING: return 'Solo la parte alta';
      default: return '';
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <span className="flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300">1</span>
        <label className="text-sm font-bold text-slate-800 dark:text-white">
          Cosa devi tinteggiare?
        </label>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {Object.entries(SURFACE_LABELS).map(([key, label]) => {
          const isSelected = surfaceType === key;
          return (
            <button
              key={key}
              onClick={() => setSurfaceType(key as SurfaceType)}
              className={`
                relative py-4 px-2 rounded-2xl transition-all border flex flex-col items-center justify-center gap-2 group
                ${isSelected 
                  ? 'bg-slate-900 dark:bg-white border-slate-900 dark:border-white text-white dark:text-slate-900 shadow-lg shadow-slate-200 dark:shadow-none scale-[1.02] z-10' 
                  : 'bg-white dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-700 hover:border-slate-300'
                }
              `}
            >
              <div className={`transition-transform duration-300 ${isSelected ? 'scale-110 text-brand-400 dark:text-brand-600' : 'opacity-50 group-hover:scale-110'}`}>
                {getIcon(key)}
              </div>
              <div className="text-center">
                <span className="block font-bold text-sm leading-tight">
                    {key === SurfaceType.ALL ? 'Tutto' : label.replace('Solo ', '')}
                </span>
                <span className={`text-[10px] font-medium mt-1 block ${isSelected ? 'text-slate-300 dark:text-slate-500' : 'text-slate-400'}`}>
                    {getDescription(key)}
                </span>
              </div>
              
              {isSelected && (
                <div className="absolute top-2 right-2 w-2 h-2 bg-brand-500 rounded-full animate-pulse" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
