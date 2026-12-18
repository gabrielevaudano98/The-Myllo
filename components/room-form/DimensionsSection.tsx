import React from 'react';
import { Calculator, PencilLine, MoveVertical, Box, ArrowUpFromLine, Check } from 'lucide-react';
import { Dimensions, SurfaceType } from '../../types';
import { CalculationMode } from '../../hooks/useRoomFormLogic';
import type { MeasureField } from '../../src/utils/roomMeasures';
import { NumberInput } from '../ui/NumberInput';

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
  previewArea: number;
  errors: Partial<Record<MeasureField, string>>;
}

export const DimensionsSection: React.FC<DimensionsSectionProps> = ({
  calcMode, setCalcMode, dims, setDims, manualWalls, setManualWalls, manualCeiling, setManualCeiling, surfaceType, previewArea, errors
}) => {
  
  const numberInputClasses = "w-full pl-3 pr-8 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-xl font-bold text-lg text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none transition-all shadow-sm text-center";
  const manualInputClasses = "w-full pl-10 pr-10 py-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-xl font-bold text-xl text-slate-900 dark:text-white focus:ring-2 focus:ring-brand-500 outline-none transition-all shadow-sm";

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300">2</span>
            <label className="text-sm font-bold text-slate-800 dark:text-white">
            Misure
            </label>
        </div>
        
        {/* Simplified Toggle */}
        <div className="flex bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5">
            <button
                onClick={() => setCalcMode('auto')}
                title="Auto"
                aria-label="Auto"
                className={`px-3 py-1.5 rounded-md transition-all flex items-center justify-center ${calcMode === 'auto' ? 'bg-white dark:bg-slate-600 shadow-sm text-slate-900 dark:text-white' : 'text-slate-400 hover:text-slate-600'}`}
            >
                <Calculator size={14} />
            </button>
            <button
                onClick={() => setCalcMode('manual')}
                title="Manuale"
                aria-label="Manuale"
                className={`px-3 py-1.5 rounded-md transition-all flex items-center justify-center ${calcMode === 'manual' ? 'bg-white dark:bg-slate-600 shadow-sm text-slate-900 dark:text-white' : 'text-slate-400 hover:text-slate-600'}`}
            >
                <PencilLine size={14} />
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
                            <NumberInput strictDecimal 
                                className={numberInputClasses}
                                value={dims.length}
                                aria-label="Lunghezza"
                                aria-invalid={Boolean(errors.length)}
                                aria-describedby={errors.length ? 'measure-error-length' : undefined}
                                onChange={(val) => setDims({...dims, length: val})}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-bold">mt</span>
                        </div>
                        {errors.length && <p id="measure-error-length" className="text-xs text-red-600 dark:text-red-400">{errors.length}</p>}
                    </div>
                    
                    {/* Width */}
                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase flex items-center gap-1.5">
                            <div className="w-3 h-1 bg-brand-400 rounded-full"></div> Larghezza
                        </label>
                        <div className="relative">
                            <NumberInput strictDecimal 
                                className={numberInputClasses}
                                value={dims.width}
                                aria-label="Larghezza"
                                aria-invalid={Boolean(errors.width)}
                                aria-describedby={errors.width ? 'measure-error-width' : undefined}
                                onChange={(val) => setDims({...dims, width: val})}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-bold">mt</span>
                        </div>
                        {errors.width && <p id="measure-error-width" className="text-xs text-red-600 dark:text-red-400">{errors.width}</p>}
                    </div>
                </div>

                {/* Height */}
                {surfaceType !== SurfaceType.CEILING && (
                    <div className="space-y-1.5 animate-fade-in">
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase flex items-center gap-1.5">
                            <MoveVertical size={12} className="text-brand-500"/> Altezza Soffitto
                        </label>
                        <div className="relative">
                             <NumberInput strictDecimal 
                                className={numberInputClasses}
                                value={dims.height}
                                aria-label="Altezza soffitto"
                                aria-invalid={Boolean(errors.height)}
                                aria-describedby={errors.height ? 'measure-error-height' : undefined}
                                onChange={(val) => setDims({...dims, height: val})}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs font-bold">mt</span>
                        </div>
                        {errors.height && <p id="measure-error-height" className="text-xs text-red-600 dark:text-red-400">{errors.height}</p>}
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
                            <NumberInput strictDecimal 
                                className={manualInputClasses}
                                value={manualWalls}
                                aria-label="Metri quadrati pareti"
                                aria-invalid={Boolean(errors.manualWalls)}
                                aria-describedby={errors.manualWalls ? 'measure-error-manualWalls' : undefined}
                                placeholder="0"
                                onChange={(val) => setManualWalls(val)}
                            />
                            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">mq</span>
                        </div>
                        {errors.manualWalls && <p id="measure-error-manualWalls" className="text-xs text-red-600 dark:text-red-400">{errors.manualWalls}</p>}
                    </div>
                )}

                {surfaceType !== SurfaceType.WALLS && (
                    <div className="space-y-1.5">
                         <label className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase">Mq Soffitto</label>
                         <div className="relative group">
                            <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
                                <ArrowUpFromLine size={18} />
                            </div>
                            <NumberInput strictDecimal 
                                className={manualInputClasses}
                                value={manualCeiling}
                                aria-label="Metri quadrati soffitto"
                                aria-invalid={Boolean(errors.manualCeiling)}
                                aria-describedby={errors.manualCeiling ? 'measure-error-manualCeiling' : undefined}
                                placeholder="0"
                                onChange={(val) => setManualCeiling(val)}
                            />
                            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">mq</span>
                        </div>
                        {errors.manualCeiling && <p id="measure-error-manualCeiling" className="text-xs text-red-600 dark:text-red-400">{errors.manualCeiling}</p>}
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