import React, { useState } from 'react';
import { COMMON_EXTRAS, PAINT_TYPES } from '../../constants';
import { Settings2, Plus, Check, Trash2, Tag, Ruler, PencilLine, Clock, Layers, LayoutPanelTop } from 'lucide-react';
import { Button } from '../Button';
import { NumberInput } from '../ui/NumberInput';
import { hasInvalidCustomArea } from '../../src/utils/roomMeasures';
import { ExtraItem, SurfaceType } from '../../types';
import { extraKind, isPaintingExtra, money, paintingIndex } from '../../src/domain/quote';
import { roomRows, type RoomRow } from '../../src/domain/roomLines';
import { ceilingRate } from '../../src/domain/ceilingPaint';

const billingLabel = (extra: ExtraItem) => {
  if (extra.type === 'per_sqm') return isPaintingExtra(extra) ? '€/mq' : 'Calcolo per superficie';
  if (extra.type === 'per_hour') return 'A ore';
  if (extra.type === 'fixed') return isPaintingExtra(extra) ? 'A corpo' : 'Elemento fisso';
  return 'Modalità da scegliere';
};

const formatQty = (value: number) => value.toLocaleString('it-IT', { maximumFractionDigits: 3 });

/** Applied quantity next to the price, from the same rows used for totals and PDF. */
const rowSummary = (row: RoomRow, painting: boolean) => {
  const surface = row.surface === 'walls' ? 'Pareti: ' : row.surface === 'ceiling' ? 'Soffitto: ' : '';
  const price = money(row.price);
  const amount = money(row.amountCents / 100);
  if (row.unit === 'mq') return `${surface}${formatQty(row.qty)} m² × ${price}/m² = ${amount}`;
  if (row.unit === 'h') return `${formatQty(row.qty)} h × ${price}/h = ${amount}`;
  return painting ? `A corpo: ${formatQty(row.qty)} × ${price} = ${amount}` : `${formatQty(row.qty)} × ${price} = ${amount}`;
};

interface ExtrasSectionProps {
  areaWalls: number;
  areaCeiling: number;
  selectedExtras: ExtraItem[];
  setSelectedExtras: (extras: ExtraItem[]) => void;
  surfaceType: SurfaceType;
  setSurfaceType: (t: SurfaceType) => void;
  priceMode: 'unified' | 'split';
  setPriceMode: (mode: 'unified' | 'split') => void;
  paintType: string;
  basePrice: number;
  customPaintColor: string;
  setPaintType: (t: string) => void;
  setBasePrice: (p: number) => void;
  setCustomPaintColor: (c: string) => void;
  ceilingPaintType?: string;
  ceilingBasePrice?: number;
  ceilingCustomPaintColor?: string;
  setCeilingPaintType: (t: string) => void;
  setCeilingBasePrice: (p: number | undefined) => void;
  setCeilingCustomPaintColor: (c: string) => void;
  [key: string]: any;
}

export const ExtrasSection: React.FC<ExtrasSectionProps> = (props) => {
  const { 
    areaWalls, areaCeiling, selectedExtras, setSelectedExtras,
    surfaceType, priceMode, setPriceMode,
    paintType, basePrice, customPaintColor, setPaintType, setBasePrice, setCustomPaintColor,
    ceilingPaintType, ceilingBasePrice, ceilingCustomPaintColor, setCeilingPaintType, setCeilingBasePrice, setCeilingCustomPaintColor
  } = props;

  const [newExtraName, setNewExtraName] = useState('');
  const [newExtraPrice, setNewExtraPrice] = useState<string>('');
  const [newExtraType, setNewExtraType] = useState<'per_sqm' | 'fixed' | 'per_hour'>('fixed');
  const [newExtraArea, setNewExtraArea] = useState<number | null>(null);
  const [newExtraHours, setNewExtraHours] = useState<number | null>(0.5);
  const [editingExtraId, setEditingExtraId] = useState<string | null>(null);
  // New state for quick surface selection when creating a per_sqm custom extra
  const [newExtraAppliedSurface, setNewExtraAppliedSurface] = useState<'all' | 'walls' | 'ceiling' | 'custom'>('all');
  const { rows } = roomRows({
    surfaceType, priceMode, paintCostPerSqm: basePrice, ceilingPaintCost: ceilingBasePrice,
    areaWalls, areaCeiling, totalArea: areaWalls + areaCeiling, extras: selectedExtras,
  });

  // #90: show which ceiling rate is applied and whether it is explicit or inherited from the walls.
  const appliedCeilingRate = ceilingRate(basePrice, ceilingBasePrice);

  // #79: the painting row is found by its work code, so renaming or translating it keeps it selected.
  const paintIndex = paintingIndex(selectedExtras);
  const presetMatch = (preset: { name: string }) => {
    if (isPaintingExtra(preset)) return paintIndex >= 0 ? selectedExtras[paintIndex] : undefined;
    return selectedExtras.find((e: ExtraItem, index: number) => index !== paintIndex && e.name === preset.name);
  };

  const togglePresetExtra = (extra: { name: string; defaultPrice: number; type: string }) => {
    const existing = presetMatch(extra);
    if (existing) {
      setSelectedExtras(selectedExtras.filter((e: ExtraItem) => e.id !== existing.id));
      if (editingExtraId === existing.id) setEditingExtraId(null);
    } else {
      const newItem: ExtraItem = {
        id: Math.random().toString(36).substr(2, 9),
        name: extra.name,
        kind: extraKind(extra),
        price: extra.defaultPrice,
        type: (extra.type as 'per_sqm' | 'fixed') || 'per_sqm',
        appliedSurface: 'all',
        quantity: 1,
        manualArea: 0
      };
      setSelectedExtras([...selectedExtras, newItem]);
      if (isPaintingExtra(extra)) {
        setTimeout(() => setEditingExtraId(newItem.id), 50);
      }
    }
  };

  const addCustomExtra = () => {
    if (!newExtraName || !newExtraPrice) return;
    const price = parseFloat(newExtraPrice.replace(',', '.'));
    if (isNaN(price)) return;

    const newItem: ExtraItem = {
      id: Math.random().toString(36).substr(2, 9),
      name: newExtraName,
      kind: 'custom',
      price,
      type: newExtraType,
      appliedSurface: newExtraType === 'per_sqm' ? newExtraAppliedSurface : 'all',
      quantity: newExtraType === 'per_hour' ? (newExtraHours || 0.5) : 1,
      manualArea: newExtraType === 'per_sqm' ? (newExtraAppliedSurface === 'custom' ? (newExtraArea || 0) : 0) : 0
    };
    setSelectedExtras([...selectedExtras, newItem]);
    // reset
    setNewExtraName('');
    setNewExtraPrice('');
    setNewExtraType('fixed');
    setNewExtraArea(null);
    setNewExtraHours(0.5);
    setNewExtraAppliedSurface('all');
  };

  const updateExtraQuantity = (id: string, qty: number) => {
    const updated = selectedExtras.map((e: ExtraItem) => {
      if (e.id !== id) return e;
      const val = e.type === 'per_hour' ? Math.max(0.5, Math.round(qty * 2) / 2) : Math.max(1, Math.round(qty));
      return { ...e, quantity: val };
    });
    setSelectedExtras(updated);
  };

  const updateExtraType = (id: string, type: 'per_sqm' | 'fixed' | 'per_hour') => {
    const updated = selectedExtras.map((e: ExtraItem) => e.id === id ? { ...e, type, quantity: type === 'per_hour' ? 0.5 : 1 } : e);
    setSelectedExtras(updated);
  };

  const updateExtraAppliedSurface = (id: string, applied: any) => {
    const updated = selectedExtras.map((e: ExtraItem) => e.id === id ? { ...e, appliedSurface: applied } : e);
    setSelectedExtras(updated);
  };

  const updateExtraManualArea = (id: string, val: number) => {
    const updated = selectedExtras.map((e: ExtraItem) => e.id === id ? { ...e, manualArea: val } : e);
    setSelectedExtras(updated);
  };

  const updateExtraPrice = (id: string, val: number) => {
    const updated = selectedExtras.map((e: ExtraItem) => e.id === id ? { ...e, price: val } : e);
    setSelectedExtras(updated);
  };

  const removeExtra = (id: string) => {
    setSelectedExtras(selectedExtras.filter((e: ExtraItem) => e.id !== id));
    if (editingExtraId === id) setEditingExtraId(null);
  };

  const handlePaintSelect = (name: string, price: number, isCeiling = false) => {
    if (isCeiling) {
      setCeilingPaintType(name);
      setCeilingBasePrice(price);
    } else {
      setPaintType(name);
      setBasePrice(price);
    }
  };

  const renderQuantityPrice = (extra: ExtraItem) => (extra.type === 'fixed' || extra.type === 'per_hour') && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                                <div>
                                  <label className="text-xs font-bold uppercase text-slate-500 mb-1.5 block pl-1">{extra.type === 'fixed' ? (isPaintingExtra(extra) ? 'Quantità a corpo' : 'Unità') : 'Ore'}</label>
                                  <div className="flex items-center justify-between bg-slate-100 dark:bg-slate-800 rounded-xl p-1">
                                    <button onClick={() => updateExtraQuantity(extra.id, (extra.quantity ?? 1) - (extra.type === 'per_hour' ? 0.5 : 1))} className="w-10 h-10 flex items-center justify-center font-bold text-slate-500">-</button>
                                    <div className="font-bold text-slate-900 dark:text-white">{extra.type === 'per_hour' ? (extra.quantity ?? 1).toLocaleString("it-IT", { maximumFractionDigits: 3 }) : (extra.quantity ?? 1)}</div>
                                    <button onClick={() => updateExtraQuantity(extra.id, (extra.quantity ?? 1) + (extra.type === 'per_hour' ? 0.5 : 1))} className="w-10 h-10 flex items-center justify-center font-bold text-slate-500">+</button>
                                  </div>
                                </div>
                                <div>
                                  <label className="text-xs font-bold uppercase text-slate-500 mb-1.5 block pl-1">{extra.type === 'fixed' ? (isPaintingExtra(extra) ? 'Prezzo a corpo' : 'Prezzo unitario') : 'Tariffa oraria'}</label>
                                  <div className={numberInputWrapperClasses}>
                                    <span className="mr-2 text-slate-400 font-bold">€</span>
                                    <NumberInput value={extra.price} onChange={(v) => updateExtraPrice(extra.id, v)} className="w-full text-right bg-transparent outline-none font-bold" />
                                  </div>
                                </div>
                              </div>
                            );

  const BillingButton: React.FC<{ onClick: () => void; active: boolean; icon: React.ReactNode; label: string }> = ({ onClick, active, icon, label }) => (
    <button onClick={onClick} className={`py-2 px-3 rounded-xl text-sm font-bold flex items-center gap-2 whitespace-nowrap ${active ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-slate-600'}`}>
      <span className="flex items-center">{icon}</span>
      <span>{label}</span>
    </button>
  );

  const inputClasses = "w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 text-sm font-bold outline-none";
  const numberInputWrapperClasses = "flex items-center border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-xl p-2.5 bg-slate-50 dark:bg-slate-900/50";

  return (
    <div className="space-y-5 mt-6 animate-fade-in">
      <div className="flex items-center gap-3 px-1">
        <div className="p-2 rounded-xl bg-brand-100 dark:bg-brand-500/20 text-brand-600 dark:text-brand-400 shadow-sm">
           <Settings2 size={20} />
        </div>
        <div>
          <h3 className="font-bold text-slate-800 dark:text-white text-base">Lavorazioni</h3>
          <p className="text-xs text-slate-400">Seleziona e configura le lavorazioni per questa stanza</p>
        </div>
      </div>

      <div className="bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-5 shadow-sm">
        <div>
          <p className="text-xs uppercase font-bold text-slate-600 dark:text-slate-400 mb-2 mt-1 tracking-wider pl-1">Seleziona Lavorazioni</p>
          <div className="flex overflow-x-auto pb-3 -mx-2 px-2 no-scrollbar gap-2">
            {COMMON_EXTRAS.map((extra) => {
              const isSelected = presetMatch(extra) !== undefined;
              const isPainting = isPaintingExtra(extra);
              return (
                <button key={extra.name} onClick={() => togglePresetExtra(extra)} className={`px-4 py-2.5 rounded-full text-xs font-bold transition-all flex items-center gap-2 shadow-sm flex-shrink-0 whitespace-nowrap border ${isSelected ? (isPainting ? 'bg-amber-100 border-amber-500 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' : 'bg-emerald-100 border-emerald-500 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-400') : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:border-brand-400 hover:text-brand-600 active:scale-95'}`}>
                  {isSelected ? <Check size={14} strokeWidth={3} /> : <Plus size={14} strokeWidth={3} />}
                  {isPainting ? <span className="font-extrabold">{extra.name}</span> : extra.name}
                </button>
              );
            })}
          </div>
        </div>

        {selectedExtras.length > 0 && (
          <div className="space-y-3">
            {selectedExtras.map((extra, index) => {
              const isPainting = index === paintIndex;
              const isEditing = editingExtraId === extra.id;
              const invalidArea = hasInvalidCustomArea(extra);
              const extraRows = rows.filter(row => row.extraId === extra.id);
              const issue = extraRows.find(row => row.issue)?.issue;

              return (
                <div key={extra.id} className="bg-white dark:bg-slate-800 p-4 rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm">
                  <div className="flex items-start justify-between">
                    <div role="button" onClick={() => setEditingExtraId(isEditing ? null : extra.id)} className="flex items-center gap-3 cursor-pointer flex-1 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-700 text-slate-500 flex items-center justify-center shrink-0">
                        {isPainting ? <Layers size={16} /> : (extra.type === 'per_sqm' ? <Ruler size={16}/> : extra.type === 'per_hour' ? <Clock size={16} /> : <Tag size={16}/>)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-white text-sm leading-tight truncate">{isPainting ? <span className="text-amber-700 dark:text-amber-300 font-extrabold">{extra.name}</span> : extra.name}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 uppercase font-bold tracking-wider mt-0.5">{isPainting && extra.type === 'per_sqm' ? (priceMode === 'split' ? 'Pareti + Soffitto separati' : 'Prezzo unico €/mq') : billingLabel(extra)}</div>
                        {issue ? (
                          <p role="alert" className="text-xs text-red-600 dark:text-red-400 mt-1">{issue} Importo non calcolato.</p>
                        ) : extraRows.map((row, index) => (
                          <p key={index} className="text-xs text-slate-500 dark:text-slate-400 mt-1">{rowSummary(row, isPainting)}</p>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button onClick={() => setEditingExtraId(isEditing ? null : extra.id)} className="text-slate-400 p-2"><PencilLine size={16} /></button>
                      <button onClick={() => removeExtra(extra.id)} className="text-slate-300 hover:text-red-500 p-2"><Trash2 size={18} /></button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-700 space-y-5 animate-fade-in">
                      {isPainting && (
                        <div>
                          <label className="text-xs font-bold uppercase text-slate-500 mb-2 block pl-1">Come addebiti la tinteggiatura</label>
                          <div className="flex overflow-x-auto gap-2 pb-2 no-scrollbar">
                            <BillingButton onClick={() => updateExtraType(extra.id, 'per_sqm')} active={extra.type === 'per_sqm'} icon={<Ruler size={14} />} label="€/mq" />
                            <BillingButton onClick={() => updateExtraType(extra.id, 'fixed')} active={extra.type === 'fixed'} icon={<Tag size={14} />} label="A corpo" />
                            <BillingButton onClick={() => updateExtraType(extra.id, 'per_hour')} active={extra.type === 'per_hour'} icon={<Clock size={14} />} label="€/ora" />
                          </div>
                        </div>
                      )}
                      {isPainting && extra.type !== 'per_sqm' ? (
                        <>
                          <div className="space-y-3">
                            <label className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-2"><Layers size={14} className="text-brand-500" /> Pittura</label>
                            <div className="flex overflow-x-auto gap-2 pb-2 no-scrollbar">
                              {PAINT_TYPES.map(p => (
                                <button key={p.name} onClick={() => setPaintType(p.name)} className={`px-3 py-2 rounded-lg text-[10px] font-bold border transition-all whitespace-nowrap ${paintType === p.name ? 'bg-brand-500 border-brand-500 text-white shadow-md' : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500'}`}>{p.name}</button>
                              ))}
                            </div>
                          </div>
                          {renderQuantityPrice(extra)}
                        </>
                      ) : isPainting ? (
                        <>
                          {surfaceType === SurfaceType.ALL && (
                            <div>
                              <label className="text-[10px] font-black uppercase text-slate-500 mb-3 block pl-1">Modalità Tariffaria</label>
                              <div className="flex overflow-x-auto gap-2 pb-2 no-scrollbar">
                                <button onClick={() => setPriceMode('unified')} className={`flex-1 min-w-[96px] py-2.5 rounded-lg text-xs font-bold transition-all ${priceMode === 'unified' ? 'bg-white dark:bg-slate-700 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'}`}>Unico</button>
                                <button onClick={() => setPriceMode('split')} className={`flex-1 min-w-[96px] py-2.5 rounded-lg text-xs font-bold transition-all ${priceMode === 'split' ? 'bg-white dark:bg-slate-700 shadow-sm text-slate-900 dark:text-white' : 'text-slate-500'}`}>Separati</button>
                              </div>
                            </div>
                          )}
                          <div className="space-y-6">
                            <div className="space-y-3">
                              <label className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-2"><Layers size={14} className="text-brand-500" /> {priceMode === 'split' ? 'Pittura Pareti' : 'Pittura Generale'}</label>
                              <div className="flex overflow-x-auto gap-2 pb-2 no-scrollbar">
                                {PAINT_TYPES.map(p => (
                                  <button key={p.name} onClick={() => handlePaintSelect(p.name, p.price)} className={`px-3 py-2 rounded-lg text-[10px] font-bold border transition-all whitespace-nowrap ${paintType === p.name ? 'bg-brand-500 border-brand-500 text-white shadow-md' : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500'}`}>{p.name}</button>
                                ))}
                              </div>
                              <div className="grid grid-cols-2 gap-3">
                                 <div className="space-y-1">
                                    <label className="text-[10px] text-slate-400 font-bold uppercase pl-1">Prezzo €/mq</label>
                                    <div className={numberInputWrapperClasses}>
                                       <span className="mr-2 text-slate-400 font-bold">€</span>
                                       <NumberInput value={basePrice || 0} onChange={setBasePrice} className="w-full text-right bg-transparent outline-none font-bold" />
                                    </div>
                                 </div>
                                 <div className="space-y-1">
                                    <label className="text-[10px] text-slate-400 font-bold uppercase pl-1">Codice</label>
                                    <input value={customPaintColor} onChange={(e) => setCustomPaintColor(e.target.value)} placeholder="es. NCS 0502-Y" className={inputClasses} />
                                 </div>
                              </div>
                            </div>
                            {priceMode === 'split' && surfaceType === SurfaceType.ALL && (
                              <div className="space-y-3 pt-4 border-t border-slate-100 dark:border-slate-700">
                                <label className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-2"><LayoutPanelTop size={14} className="text-amber-500" /> Pittura Soffitto</label>
                                <div className="flex overflow-x-auto gap-2 pb-2 no-scrollbar">
                                  {PAINT_TYPES.map(p => (
                                    <button key={p.name} onClick={() => handlePaintSelect(p.name, p.price, true)} className={`px-3 py-2 rounded-lg text-[10px] font-bold border transition-all whitespace-nowrap ${ceilingPaintType === p.name ? 'bg-amber-500 border-amber-500 text-white shadow-md' : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-500'}`}>{p.name}</button>
                                  ))}
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                   <div className="space-y-1">
                                      <label className="text-[10px] text-slate-400 font-bold uppercase pl-1">Prezzo €/mq</label>
                                      <div className={numberInputWrapperClasses}>
                                         <span className="mr-2 text-slate-400 font-bold">€</span>
                                         <NumberInput aria-label="Prezzo soffitto €/mq" value={ceilingBasePrice ?? 0} placeholder={appliedCeilingRate.source === 'inherited' ? `${basePrice || 0} (pareti)` : undefined} onChange={setCeilingBasePrice} className="w-full text-right bg-transparent outline-none font-bold" />
                                      </div>
                                   </div>
                                   <div className="space-y-1">
                                      <label className="text-[10px] text-slate-400 font-bold uppercase pl-1">Codice</label>
                                      <input value={ceilingCustomPaintColor || ''} onChange={(e) => setCeilingCustomPaintColor(e.target.value)} placeholder="es. Bianco standard" className={inputClasses} />
                                   </div>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1" aria-live="polite">
                                  <p>Pittura soffitto: <span className="font-bold text-slate-700 dark:text-slate-200">{ceilingPaintType || `stessa delle pareti (${paintType})`}</span></p>
                                  <p>
                                    Tariffa usata: <span className="font-bold text-slate-700 dark:text-slate-200">{money(appliedCeilingRate.price)}/m²</span>{' '}
                                    {appliedCeilingRate.source === 'inherited' ? '(ereditata dalle pareti)' : appliedCeilingRate.price === 0 ? '(impostata a zero)' : '(impostata per il soffitto)'}
                                  </p>
                                  {appliedCeilingRate.source === 'explicit' && (
                                    <button type="button" onClick={() => setCeilingBasePrice(undefined)} className="underline font-bold text-slate-600 dark:text-slate-300">Usa la tariffa delle pareti</button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="space-y-4 animate-fade-in">
                           <div>
                              <label className="text-xs font-bold uppercase text-slate-500 mb-2 block pl-1">Modalità tariffaria</label>
                              <div className="flex overflow-x-auto gap-2 pb-2 no-scrollbar">
                                <BillingButton onClick={() => updateExtraType(extra.id, 'per_sqm')} active={extra.type === 'per_sqm'} icon={<Ruler size={14} />} label="€/mq" />
                                <BillingButton onClick={() => updateExtraType(extra.id, 'fixed')} active={extra.type === 'fixed'} icon={<Tag size={14} />} label="€/unità" />
                                <BillingButton onClick={() => updateExtraType(extra.id, 'per_hour')} active={extra.type === 'per_hour'} icon={<Clock size={14} />} label="€/ora" />
                              </div>
                            </div>
                            
                            {extra.type === 'per_sqm' && (
                              <div className="space-y-3">
                                <div>
                                  <label className="text-xs font-bold uppercase text-slate-500 mb-2 block pl-1">Applicazione</label>
                                  <div className="flex overflow-x-auto gap-2 pb-2 no-scrollbar">
                                    <button onClick={() => updateExtraAppliedSurface(extra.id, 'all')} className={`py-2 rounded-xl text-xs font-bold flex-shrink-0 min-w-[84px] ${extra.appliedSurface === 'all' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-slate-600'}`}>Tutto</button>
                                    <button onClick={() => updateExtraAppliedSurface(extra.id, 'walls')} className={`py-2 rounded-xl text-xs font-bold flex-shrink-0 min-w-[84px] ${extra.appliedSurface === 'walls' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-slate-600'}`}>Pareti</button>
                                    <button onClick={() => updateExtraAppliedSurface(extra.id, 'ceiling')} className={`py-2 rounded-xl text-xs font-bold flex-shrink-0 min-w-[84px] ${extra.appliedSurface === 'ceiling' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-slate-600'}`}>Soffitto</button>
                                    <button onClick={() => updateExtraAppliedSurface(extra.id, 'custom')} className={`py-2 rounded-xl text-xs font-bold flex-shrink-0 min-w-[84px] ${extra.appliedSurface === 'custom' ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' : 'bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-slate-600'}`}>Manuale</button>
                                  </div>
                                  {extra.appliedSurface === 'custom' && (
                                    <div className="mt-3">
                                      <label className="text-xs font-bold uppercase text-slate-500 mb-1.5 block pl-1">Mq manuale</label>
                                      <NumberInput strictDecimal aria-label={`Superficie manuale per ${extra.name}`} aria-invalid={invalidArea} value={extra.manualArea ?? 0} onChange={(v) => updateExtraManualArea(extra.id, v)} className="w-full p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-sm font-bold" />
                                    </div>
                                  )}
                                </div>
                                <div>
                                  <label className="text-xs font-bold uppercase text-slate-500 mb-1.5 block pl-1">Prezzo €/mq</label>
                                  <div className={numberInputWrapperClasses}>
                                    <span className="mr-2 text-slate-400 font-bold">€</span>
                                    <NumberInput value={extra.price} onChange={(v) => updateExtraPrice(extra.id, v)} className="w-full text-right bg-transparent outline-none font-bold" />
                                  </div>
                                </div>
                              </div>
                            )}

                            {renderQuantityPrice(extra)}
                        </div>
                      )}
                      <Button variant="secondary" onClick={() => setEditingExtraId(null)} className="w-full py-2.5 text-xs font-bold uppercase">Conferma Configurazione</Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="bg-slate-100 dark:bg-slate-900/40 p-4 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 mt-2">
          <p className="text-[10px] uppercase font-black text-slate-500 dark:text-slate-400 mb-3 tracking-widest pl-1">Nuova Lavorazione</p>
          <div className="space-y-3">
            <input placeholder="Esempio: Decorativo, Raschiatura..." className="w-full h-11 px-4 rounded-xl border border-slate-200 dark:border-slate-600 border-l-4 border-l-slate-600 dark:border-l-slate-400 text-sm font-bold outline-none bg-white dark:bg-slate-800" value={newExtraName} onChange={(e) => setNewExtraName(e.target.value)} />
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="flex-1 relative">
                 <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-bold">€</span>
                 <input type="text" inputMode="decimal" placeholder="Prezzo" className="w-full h-11 pl-8 px-3 rounded-xl border border-slate-200 dark:border-slate-600 border-l-4 border-l-slate-600 dark:border-l-slate-400 text-sm font-bold outline-none bg-white dark:bg-slate-800" value={newExtraPrice} onChange={(e) => setNewExtraPrice(e.target.value)} />
              </div>
              <div className="flex bg-white dark:bg-slate-800 rounded-xl border border-slate-400 dark:border-slate-600 p-1 h-11">
                <button onClick={() => setNewExtraType('fixed')} className={`flex-1 px-3 rounded-lg text-[10px] font-black uppercase transition-all ${newExtraType === 'fixed' ? 'bg-slate-800 text-white' : 'text-slate-400'}`}>Fisso</button>
                <button onClick={() => setNewExtraType('per_sqm')} className={`flex-1 px-3 rounded-lg text-[10px] font-black uppercase transition-all ${newExtraType === 'per_sqm' ? 'bg-slate-800 text-white' : 'text-slate-400'}`}>Mq</button>
                <button onClick={() => setNewExtraType('per_hour')} className={`flex-1 px-3 rounded-lg text-[10px] font-black uppercase transition-all ${newExtraType === 'per_hour' ? 'bg-slate-800 text-white' : 'text-slate-400'}`}>Ore</button>
              </div>
            </div>

            {/* Immediato: se l'utente sceglie Mq o Ore chiedi quantità/opzioni */}
            {newExtraType === 'per_sqm' && (
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-slate-500 block pl-1">Seleziona mq</label>
                <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar">
                  <button onClick={() => setNewExtraAppliedSurface('walls')} className={`px-3 py-2 rounded-xl text-xs font-bold flex-shrink-0 ${newExtraAppliedSurface === 'walls' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-slate-600'}`}>Pareti</button>
                  <button onClick={() => setNewExtraAppliedSurface('ceiling')} className={`px-3 py-2 rounded-xl text-xs font-bold flex-shrink-0 ${newExtraAppliedSurface === 'ceiling' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-slate-600'}`}>Soffitto</button>
                  <button onClick={() => setNewExtraAppliedSurface('all')} className={`px-3 py-2 rounded-xl text-xs font-bold flex-shrink-0 ${newExtraAppliedSurface === 'all' ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-slate-600'}`}>Tutto</button>
                  <button onClick={() => setNewExtraAppliedSurface('custom')} className={`px-3 py-2 rounded-xl text-xs font-bold flex-shrink-0 ${newExtraAppliedSurface === 'custom' ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300' : 'bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-slate-600'}`}>Manuale</button>
                  <div className="flex items-center">
                    {newExtraAppliedSurface === 'custom' ? (
                      <NumberInput strictDecimal aria-label="Superficie manuale nuova lavorazione" value={newExtraArea || 0} onChange={(v) => setNewExtraArea(v)} className="w-28 text-right bg-white dark:bg-slate-800 p-2 rounded-xl border border-slate-300 dark:border-slate-700" />
                    ) : null}
                  </div>
                </div>
              </div>
            )}

            {newExtraType === 'per_hour' && (
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase text-slate-500 block pl-1">Seleziona Ore (opzioni rapide)</label>
                <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar">
                  {[0.5,1,2,4].map(h => (
                    <button key={h} onClick={() => setNewExtraHours(h)} className={`px-3 py-2 rounded-xl text-xs font-bold flex-shrink-0 ${newExtraHours === h ? 'bg-slate-900 text-white' : 'bg-white dark:bg-slate-800 border border-slate-400 dark:border-slate-700 text-slate-600'}`}>{h} h</button>
                  ))}
                  <div className="flex items-center">
                    <NumberInput value={newExtraHours || 0.5} onChange={(v) => setNewExtraHours(v)} className="w-28 text-right bg-white dark:bg-slate-800 p-2 rounded-xl border border-slate-300 dark:border-slate-700" />
                  </div>
                </div>
              </div>
            )}

            <Button onClick={addCustomExtra} variant="secondary" fullWidth className="h-11 text-xs font-black uppercase tracking-widest bg-white dark:bg-slate-800 shadow-sm" disabled={!newExtraName || !newExtraPrice}><Plus size={16} /> Aggiungi</Button>
          </div>
        </div>
      </div>
    </div>
  );
};