import React from 'react';
import { Calculator, PencilLine, MoveVertical, Box, ArrowUpFromLine, Check } from 'lucide-react';
import { Dimensions, SurfaceType } from '../../types';
import { NumberInput } from '../ui/NumberInput';

// Definiamo il tipo localmente per risolvere l'errore di importazione
export type CalculationMode = 'auto' | 'manual';

interface DimensionsSectionProps {
  calcMode: CalculationMode;
  setCalcMode: (mode: CalculationMode) => void;
  dims: Dimensions;
  setDims: (dims: Dimensions) => void;
  manualWalls: number;
  setManualWalls: (val: number) => void;
  manualCeiling: number;
  setManualCeiling: (val: number) => void;
  surfaceType: SurfaceType;
}

export const DimensionsSection: React.FC<DimensionsSectionProps> = ({
  calcMode, setCalcMode, dims, setDims, manualWalls, setManualWalls, manualCeiling, setManualCeiling, surfaceType
}) => {
  
  const previewArea = calcMode === 'auto' 
    ? ((surfaceType !== SurfaceType.CEILING ? (dims.length + dims.width) * 2 * dims.height : 0) + (surfaceType !== SurfaceType.WALLS ? dims.length * dims.width : 0))
    : ((surfaceType !== SurfaceType.CEILING ? manualWalls : 0) + (surfaceType !== SurfaceType.WALLS ? manualCeiling : 0));

  const numberInputClasses = "w-full pl-3 pr-8 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-xl font-bold text-lg text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none transition-all shadow-sm text-center";
  const manualInputClasses = "w-full pl-10 pr-10 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-xl font-bold text-xl text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none transition-all shadow-sm";

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300">2</span>
            <label className="text-sm font-bold text-slate-800 dark:text-white">
            Misure Stanza
            </label>
        </div>
        
        {/* Simplified Toggle */}
        <div className="flex bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5">
            <button
                onClick={() => setCalcMode('auto')}
                aria-label="Calcolo Automatico"
                className={`px-3 py-1.5 rounded-md transition-all flex items-center justify-center ${calcMode === 'auto' ? 'bg-white dark:bg-slate-600 shadow-sm text-slate-900 dark:text-white' : 'text-slate-400 hover:text-slate-600'}`}
            >
                <Calculator size={14}/>
            </button>
            <button
                onClick={() => setCalcMode('manual')}
                aria-label="Calcolo Manuale"
                className={`px-3 py-1.5 rounded-md transition-all flex items-center justify-center ${calcMode === 'manual' ? 'bg-white dark:bg-slate-600 shadow-sm text-slate-900 dark:text-white' : 'text-slate-400 hover:text-slate-600'}`}
            >
                <PencilLine size={14}/>
            </button>
        </div>
      </div>

      <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
        
        {calcMode === 'auto' ? (
            <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                    {/* Length */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase flex items-center gap-1.5">
                            <div className="w-1 h-3 bg-brand-400 rounded-full"></div> Lunghezza
                        </label>
                        <div className="relative">
                            <NumberInput 
                                className={numberInputClasses}
                                value={dims.length}
                                onChange={(val) => setDims({...dims, length: val})}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-bold">mt</span>
                        </div>
                    </div>
                    
                    {/* Width */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase flex items-center gap-1.5">
                            <div className="w-3 h-1 bg-brand-400 rounded-full"></div> Larghezza
                        </label>
                        <div className="relative">
                            <NumberInput 
                                className={numberInputClasses}
                                value={dims.width}
                                onChange={(val) => setDims({...dims, width: val})}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-bold">mt</span>
                        </div>
                    </div>
                </div>

                {/* Height */}
                {surfaceType !== SurfaceType.CEILING && (
                    <div className="space-y-1.5 animate-fade-in">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase flex items-center gap-1.5">
                            <MoveVertical size={12} className="text-brand-500"/> Altezza Soffitto
                        </label>
                        <div className="relative">
                             <NumberInput 
                                className={numberInputClasses}
                                value={dims.height}
                                onChange={(val) => setDims({...dims, height: val})}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-bold">mt</span>
                        </div>
                        <p className="text-[10px] text-slate-400 text-center">Standard: 2.70 mt</p>
                    </div>
                )}
            </div>
        ) : (
            // Manual Mode
            <div className="space-y-4 animate-fade-in">
                <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-100 dark:border-amber-500/20 rounded-xl p-3 mb-2">
                    <p className="text-xs text-amber-700 dark:text-amber-400 font-medium text-center">
                        Inserisci direttamente i metri quadri totali se li conosci già.
                    </p>
                </div>
                
                {surfaceType !== SurfaceType.CEILING && (
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase">Mq Pareti</label>
                        <div className="relative group">
                            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
                                <Box size={18} />
                            </div>
                            <NumberInput 
                                className={manualInputClasses}
                                value={manualWalls}
                                placeholder="0"
                                onChange={(val) => setManualWalls(val)}
                            />
                            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">mq</span>
                        </div>
                    </div>
                )}

                {surfaceType !== SurfaceType.WALLS && (
                    <div className="space-y-1.5">
                         <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase">Mq Soffitto</label>
                         <div className="relative group">
                            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
                                <ArrowUpFromLine size={18} />
                            </div>
                            <NumberInput 
                                className={manualInputClasses}
                                value={manualCeiling}
                                placeholder="0"
                                onChange={(val) => setManualCeiling(val)}
                            />
                            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">mq</span>
                        </div>
                    </div>
                )}
            </div>
        )}

        {/* Calculated Result Badge */}
        <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-700 flex justify-between items-center">
             <div className="flex items-center gap-2">
                <div className="bg-brand-500 rounded-full p-1 text-white">
                    <Check size={12} strokeWidth={3} />
                </div>
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wide">Totale Superficie</span>
             </div>
             <div className="text-xl font-black text-brand-600 dark:text-brand-400">
               {previewArea.toFixed(1)} <span className="text-sm font-bold text-slate-400">mq</span>
             </div>
        </div>
      </div>
    </div>
  );
};