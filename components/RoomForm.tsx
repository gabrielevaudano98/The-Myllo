"use client";

import React, { useMemo, useRef, useState } from 'react';
import { CalculatedRoom, SurfaceType } from '../types';
import { ROOM_PRESETS } from '../constants';
import { Button } from './Button';
import { PaintRoller, X, ArrowLeft, ArrowRight } from 'lucide-react';
import { useRoomFormLogic } from '../hooks/useRoomFormLogic';
import { DimensionsSection } from './room-form/DimensionsSection';
import { PaintSection } from './room-form/PaintSection';
import { InternalSection } from './room-form/InternalSection';
import { roomPricingIssues } from '../src/domain/roomLines';
import toast from 'react-hot-toast';

interface RoomFormProps {
  initialData?: CalculatedRoom;
  onSave: (room: CalculatedRoom) => void | boolean | Promise<void | boolean>;
  onCancel: () => void;
}

export const RoomForm: React.FC<RoomFormProps> = ({ initialData, onSave, onCancel }) => {
  const {
    state,
    setters,
    calculations,
    measureErrors,
    constructRoomData
  } = useRoomFormLogic(initialData);

  const [step, setStep] = useState<number>(1);

  const [showMeasureErrors, setShowMeasureErrors] = useState(false);

  const validateMeasures = () => {
    const error = Object.values(measureErrors)[0];
    if (!error) return true;
    setShowMeasureErrors(true);
    toast.error(error);
    setStep(1);
    return false;
  };

  // Pricing problems (empty custom area, unsupported billing mode) block confirmation.
  // The form keeps every value typed so far, so the incomplete draft is never lost.
  const pricingIssue = useMemo(() => roomPricingIssues(constructRoomData())[0], [constructRoomData]);
  const validateExtras = () => {
    if (!pricingIssue) return true;
    toast.error(pricingIssue);
    setStep(2);
    return false;
  };

  const goToLavorazioni = () => {
    if (validateMeasures()) setStep(2);
  };

  const goToPreview = () => {
    if (validateMeasures() && validateExtras()) setStep(3);
  };

  const saving = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const handleSave = async () => {
    if (saving.current || !validateMeasures() || !validateExtras()) return;
    saving.current = true;
    setIsSaving(true);
    try {
      const saved = await onSave(constructRoomData());
      if (saved !== false) toast.success('Stanza salvata sul dispositivo.');
    } catch {
      toast.error('Salvataggio non riuscito. Le modifiche restano aperte. Riprova.');
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  };

  const previewAreaLabel = useMemo(() => `${calculations.totalArea.toFixed(1)} mq`, [calculations.totalArea]);

  return (
    <div className="bg-white dark:bg-slate-800 rounded-3xl shadow-2xl shadow-slate-200/50 dark:shadow-black/30 overflow-hidden animate-fade-in-up md:animate-fade-in md:border md:border-slate-100 dark:md:border-slate-700 flex flex-col h-full relative">
      <div className="bg-transparent text-slate-800 dark:text-slate-200 flex justify-between items-center sticky top-0 z-30 rounded-t-3xl pb-4">
        <div>
           <h2 className="text-base md:text-lg font-bold flex items-center gap-2">
             <span className="flex items-center gap-2 bg-white/5 rounded-md px-2 py-1">
               <PaintRoller size={18} className="text-brand-400"/>
               {state.isEditing ? 'Modifica Stanza' : 'Nuova Stanza'}
             </span>
           </h2>
        </div>
        <button
          onClick={onCancel} disabled={isSaving}
          className="bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-transparent dark:hover:bg-slate-700/20 dark:text-slate-200 p-2 rounded-full transition-colors"
          aria-label="Chiudi"
        >
           <X size={20} />
        </button>
      </div>

      <div className="p-0 md:p-4 space-y-6 flex-1 overflow-y-auto no-scrollbar pb-32 md:pb-6 relative">
        {step === 1 && (
          <>
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider pl-1 mt-2 block">Nome Stanza</label>
              <div className="flex overflow-x-auto pb-2 no-scrollbar gap-2">
                {ROOM_PRESETS.map(r => {
                  const isSelected = state.name === r;
                  return (
                    <button
                      key={r}
                      onClick={() => {
                        setters.setName(r);
                        // clear custom name when picking preset
                        setters.setCustomName('');
                      }}
                      className={
                        `px-3 py-2 rounded-lg text-xs md:text-sm font-bold transition-all border flex-shrink-0 ` +
                        (isSelected
                          ? 'bg-brand-500 border-brand-500 text-white shadow-sm shadow-brand-500/20'
                          : 'bg-slate-50 dark:bg-slate-700 border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:border-brand-300 hover:bg-slate-100 dark:hover:bg-slate-600/50'
                        )
                      }
                      aria-pressed={isSelected}
                      aria-label={`Seleziona stanza ${r}`}
                    >
                      {r}
                    </button>
                  );
                })}

                {/* Altro button */}
                <button
                  onClick={() => setters.setName('Altro')}
                  className={
                    `px-3 py-2 rounded-lg text-xs md:text-sm font-bold transition-all border flex-shrink-0 ` +
                    (state.name === 'Altro'
                      ? 'bg-brand-500 border-brand-500 text-white'
                      : 'bg-slate-50 dark:bg-slate-700 border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300'
                    )
                  }
                  aria-pressed={state.name === 'Altro'}
                >
                  Altro...
                </button>
              </div>

              {state.name === 'Altro' && (
                <input 
                  type="text" 
                  placeholder="Inserisci nome stanza..." 
                  className="w-full p-3 border border-slate-300 dark:border-slate-600 rounded-lg focus:ring-2 focus:ring-brand-500 outline-none text-slate-800 dark:text-slate-200 font-bold text-sm bg-transparent dark:bg-slate-700/50"
                  value={state.customName}
                  onChange={(e) => setters.setCustomName(e.target.value)}
                  autoFocus
                />
              )}
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-bold text-slate-800 dark:text-white">Superfici da trattare</legend>
              <div className="flex flex-wrap gap-2">
                {([
                  [SurfaceType.ALL, 'Pareti e soffitto'],
                  [SurfaceType.WALLS, 'Solo pareti'],
                  [SurfaceType.CEILING, 'Solo soffitto'],
                ] as const).map(([type, label]) => (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={state.surfaceType === type}
                    onClick={() => setters.setSurfaceType(type)}
                    className={`rounded-lg border px-3 py-2 text-sm font-bold ${state.surfaceType === type ? 'border-brand-500 bg-brand-500 text-white' : 'border-slate-300 dark:border-slate-600'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>

            <DimensionsSection
              previewArea={calculations.totalArea}
              errors={showMeasureErrors ? measureErrors : {}}
              calcMode={state.calcMode}
              setCalcMode={setters.setCalcMode}
              dims={state.dims}
              setDims={setters.setDims}
              manualWalls={state.manualWalls}
              setManualWalls={setters.setManualWalls}
              manualCeiling={state.manualCeiling}
              setManualCeiling={setters.setManualCeiling}
              surfaceType={state.surfaceType}
            />

            <div className="mt-2 flex items-center justify-between">
              <div className="text-sm text-slate-500">Superficie stimata: <span className="font-bold text-slate-800 dark:text-slate-200 ml-2">{previewAreaLabel}</span></div>
              <div className="flex gap-2">
                <Button onClick={goToLavorazioni} aria-label="Prosegui" title="Prosegui" className="px-3 py-2">
                  <ArrowRight />
                </Button>
              </div>
            </div>
          </>
        )}

        <div hidden={step !== 2}>
            <PaintSection
              surfaceType={state.surfaceType}
              setSurfaceType={setters.setSurfaceType}
              priceMode={state.priceMode}
              setPriceMode={setters.setPriceMode}
              
              paintType={state.paintType}
              setPaintType={setters.setPaintType}
              basePrice={state.basePrice}
              setBasePrice={setters.setBasePrice}
              customPaintColor={state.customPaintColor}
              setCustomPaintColor={setters.setCustomPaintColor}

              ceilingPaintType={state.ceilingPaintType}
              setCeilingPaintType={setters.setCeilingPaintType}
              ceilingBasePrice={state.ceilingBasePrice}
              setCeilingBasePrice={setters.setCeilingBasePrice}
              ceilingCustomPaintColor={state.ceilingCustomPaintColor}
              setCeilingCustomPaintColor={setters.setCeilingCustomPaintColor}

              areaWalls={calculations.areaWalls}
              areaCeiling={calculations.areaCeiling}
              selectedExtras={state.selectedExtras}
              setSelectedExtras={setters.setSelectedExtras}
            />

            <div className="mt-2 flex items-center justify-between">
              <div className="text-center">
                <div className="text-xs text-slate-500">Totale temporaneo</div>
                <div className="font-bold text-lg text-slate-800 dark:text-slate-200">{pricingIssue ? 'Da completare' : `€ ${calculations.totalCost.toFixed(2)}`}</div>
              </div>

              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setStep(1)} aria-label="Indietro">
                  <ArrowLeft />
                </Button>
                <Button onClick={goToPreview} aria-label="Avanti">
                  <ArrowRight />
                </Button>
              </div>
            </div>
        </div>

        {step === 3 && (
          <>
            <InternalSection
              internalNotes={state.internalNotes}
              setInternalNotes={setters.setInternalNotes}
              clientNotes={state.clientNotes}
              setClientNotes={setters.setClientNotes}
              clientNotesReviewed={state.clientNotesReviewed}
              legacyClientNote={state.legacyClientNote}
              setClientNotesReviewed={setters.setClientNotesReviewed}
              referencePhotos={state.referencePhotos}
              setReferencePhotos={setters.setReferencePhotos}
            />

            <div className="mt-4 bg-slate-50 dark:bg-slate-900/50 p-4 rounded-xl border border-slate-200 dark:border-slate-700">
              <div className="flex items-center justify-start">
                <div>
                  <div className="text-xs text-slate-500">Riepilogo</div>
                  <div className="font-bold text-lg text-slate-800 dark:text-slate-200">€ {calculations.totalCost.toFixed(2)}</div>
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between">
              <div className="text-sm text-slate-400">Controlla prima di salvare</div>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setStep(2)} disabled={isSaving} aria-label="Indietro">
                  <ArrowLeft />
                </Button>
                <Button onClick={handleSave} disabled={isSaving} className="px-4 py-2 font-semibold">{isSaving ? "Salvataggio…" : "Salva"}</Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};