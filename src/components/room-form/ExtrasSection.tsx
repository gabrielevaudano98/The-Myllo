import React, { useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { COMMON_EXTRAS, PAINT_TYPES } from '../../constants/rooms';
import { normalizeText, type CatalogItemView } from '../../domain/catalog';
import { paintProducts } from '../../domain/catalogStarter';
import { Button, Dialog, IconButton, SegmentedControl, Select, TextField } from '../../../components/ui';
import { NumberField } from '../../../components/ui/NumberInput';
import { ExtraItem, SurfaceType } from '../../../types';
import { extraKind, isPaintingExtra, money, paintingIndex } from '../../domain/quote';
import { roomRows, rowsCents, type RoomRow } from '../../domain/roomLines';
import { ceilingRate } from '../../domain/ceilingPaint';
import { formatMeasure } from '../../domain/roomMeasurements';
import { UNIT_SHORT, UNIT_WORDS, type Billing } from '../../domain/workItemUnit';
import { BILLING_OPTIONS, formatQty, UnitChangeDialog } from '../QuoteWorkItems';
import { PaintPicker } from './PaintPicker';
import { SaveToCatalogButton } from '../CatalogPicker';
import type { RowCatalog } from '../../hooks/useQuoteCatalog';

type Applied = NonNullable<ExtraItem['appliedSurface']>;

interface ExtrasSectionProps {
  areaWalls: number;
  areaCeiling: number;
  selectedExtras: ExtraItem[];
  setSelectedExtras: (extras: ExtraItem[]) => void;
  surfaceType: SurfaceType;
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
  /** Row whose details are open; controlled so the form can open a row that needs fixing. */
  openId: string | null;
  setOpenId: (id: string | null) => void;
  /** «I miei prezzi» (#53): replaces the common works and paints; null or empty list keeps them. */
  catalog?: RowCatalog | null;
}

const PAINT_BILLING: { value: Billing; label: string }[] = [
  { value: 'per_sqm', label: '€/m²' },
  { value: 'fixed', label: 'A corpo' },
  { value: 'per_hour', label: 'A ore' },
];

const SURFACE_WORDS: Record<Applied, string> = { all: 'Pareti e soffitto', walls: 'Pareti', ceiling: 'Soffitto', custom: 'Superficie a mano' };

/** Unit under the name of a work to pick, in words. */
const UNIT_PHRASE: Record<Billing, string> = { per_sqm: 'Al metro quadrato', per_m: 'Al metro', per_piece: 'Cadauno', fixed: 'A corpo', per_hour: 'All’ora' };

const COMMON_PAINTS = paintProducts();

const newId = () => Math.random().toString(36).slice(2, 11);

/** One-line formula of a room row, from the same rows used for totals and PDF. */
const rowSurface = (row: RoomRow) => row.surface === 'walls' ? 'Pareti' : row.surface === 'ceiling' ? 'Soffitto' : '';
const rowFormula = (row: RoomRow) => {
  const unit = row.unit === 'mq' ? 'm²' : row.unit === 'h' ? 'h' : row.unit === 'm' ? 'm' : row.unit === 'cad' ? 'cad.' : 'pz';
  return `${formatQty(row.qty)} ${unit} × ${money(row.price)}`;
};
const rowLine = (row: RoomRow) => [rowSurface(row), rowFormula(row)].filter(Boolean).join(' ');

/** Quantity proposed when an extra changes unit; null when nothing needs confirming. */
const unitChangeQty = (extra: ExtraItem, to: Billing) => {
  const current = extra.quantity ?? 1;
  if (to === 'per_sqm') return null; // the quantity becomes the measured surface, shown in the dialog
  if (extra.type === 'per_sqm') return 1;
  return current;
};

export const ExtrasSection: React.FC<ExtrasSectionProps> = (props) => {
  const {
    areaWalls, areaCeiling, selectedExtras, setSelectedExtras, surfaceType, priceMode, setPriceMode,
    paintType, basePrice, customPaintColor, setPaintType, setBasePrice, setCustomPaintColor,
    ceilingPaintType, ceilingBasePrice, ceilingCustomPaintColor, setCeilingPaintType, setCeilingBasePrice, setCeilingCustomPaintColor,
    openId, setOpenId, catalog,
  } = props;
  const [query, setQuery] = useState('');
  const [picker, setPicker] = useState(false);
  const [pendingUnit, setPendingUnit] = useState<{ id: string; to: Billing; qty: number; locked?: string } | null>(null);
  const summaries = useRef(new Map<string, HTMLButtonElement>());
  const nameInputs = useRef(new Map<string, HTMLInputElement>());
  const focusName = useRef<string | null>(null);

  const totalArea = areaWalls + areaCeiling;
  const { rows } = roomRows({
    surfaceType, priceMode, paintCostPerSqm: basePrice, ceilingPaintCost: ceilingBasePrice,
    areaWalls, areaCeiling, totalArea, extras: selectedExtras,
  });
  const appliedCeilingRate = ceilingRate(basePrice, ceilingBasePrice);
  const paintIndex = paintingIndex(selectedExtras);

  // #79: the painting row is found by its work code; other presets by name (case-insensitive for renamed presets).
  const presetMatch = (preset: { name: string }) => {
    if (isPaintingExtra(preset)) return paintIndex >= 0 ? selectedExtras[paintIndex] : undefined;
    const name = preset.name.toLocaleLowerCase('it-IT');
    return selectedExtras.find((e, index) => index !== paintIndex && e.name.toLocaleLowerCase('it-IT') === name);
  };

  useLayoutEffect(() => {
    if (focusName.current && openId === focusName.current) {
      nameInputs.current.get(openId)?.focus();
      focusName.current = null;
    }
  }, [openId]);

  const update = (id: string, patch: Partial<ExtraItem>) =>
    setSelectedExtras(selectedExtras.map(e => (e.id === id ? { ...e, ...patch } : e)));

  const addExtra = (preset?: { name: string; defaultPrice: number; type: string }) => {
    const item: ExtraItem = preset ? {
      id: newId(), name: preset.name, kind: extraKind(preset), price: preset.defaultPrice,
      type: (preset.type as ExtraItem['type']) || 'per_sqm', appliedSurface: 'all', quantity: 1, manualArea: 0,
    } : { id: newId(), name: '', kind: 'custom', price: 0, type: 'fixed', appliedSurface: 'all', quantity: 1, manualArea: 0 };
    setSelectedExtras([...selectedExtras, item]);
    closePicker();
    if (!preset) focusName.current = item.id;
    setOpenId(item.id);
  };

  const own = catalog?.entries ?? [];
  const paints = catalog?.paints ?? COMMON_PAINTS;
  // Common paints are chosen inside Tinteggiatura («Prodotto»), not added as separate works.
  const works = own.filter(view => !PAINT_TYPES.some(paint => paint.name === view.name));
  const matches = query.trim() ? new Set(catalog?.search(query, works.length + PAINT_TYPES.length)?.map(view => view.id)) : null;
  const shownOwn = matches ? works.filter(view => matches.has(view.id)) : works;
  // With a price list only Tinteggiatura stays from the common works, until the user prices it.
  const common = COMMON_EXTRAS.filter(preset => preset.name !== 'Lavorazione' // the custom row
    && (!own.length || (isPaintingExtra(preset) && !own.some(view => isPaintingExtra(view)))));
  const presets = common.filter(preset => normalizeText(preset.name).includes(normalizeText(query)));
  const searchable = common.length + works.length > 6;
  const closePicker = () => { setPicker(false); setQuery(''); };

  const addOwn = (view: CatalogItemView) => {
    const picked = catalog?.pickExtra(view, newId());
    if (!picked) return;
    const item: ExtraItem = { ...picked, kind: extraKind({ name: picked.name }) };
    // The painting row takes its €/m² rate from the room.
    if (item.kind === 'painting' && item.type === 'per_sqm') setBasePrice(item.price);
    setSelectedExtras([...selectedExtras, item]);
    closePicker();
    setOpenId(item.id);
  };

  // The paint of the room is already in its painting row: as a work of its own it would be counted twice.
  const paintInUse = (name: string) => paintIndex >= 0 && [surfaceType !== SurfaceType.CEILING && paintType, surfaceType !== SurfaceType.WALLS && ceilingPaintType].includes(name);
  const pickerRow = (name: string, price: number, billing: Billing, onAdd: () => void, key = name) => {
    const added = presetMatch({ name }) !== undefined || paintInUse(name);
    return <li key={key}><button type="button" className="room-picker__item" disabled={added} onClick={onAdd}>
      <span className="room-picker__name">{name}</span>
      <span className="room-picker__meta">{added ? 'Già aggiunta' : UNIT_PHRASE[billing]}</span>
      {!added && <span className="room-picker__price">{price > 0 ? money(price) : 'Senza prezzo'}</span>}
      <span className="room-picker__sign" aria-hidden="true">{added ? <Check size={18} /> : <Plus size={18} />}</span>
    </button></li>;
  };

  const remove = (id: string, index: number) => {
    const next = selectedExtras.filter(e => e.id !== id);
    setSelectedExtras(next);
    if (openId === id) setOpenId(null);
    const neighbour = next[index] ?? next[index - 1];
    requestAnimationFrame(() => (neighbour ? summaries.current.get(neighbour.id) : document.getElementById('room-add-work'))?.focus());
  };

  const appliedArea = (extra: ExtraItem) => {
    const surface = extra.appliedSurface ?? 'all';
    if (surface === 'custom') return extra.manualArea ?? 0;
    return surface === 'walls' ? areaWalls : surface === 'ceiling' ? areaCeiling : totalArea;
  };

  const changeUnit = (extra: ExtraItem, to: Billing) => {
    if (to === extra.type) return;
    const qty = unitChangeQty(extra, to);
    const reset = { type: to, quantity: qty ?? extra.quantity ?? 1 };
    // Nothing priced yet, or the quantity would stay the same: apply directly.
    const painting = isPaintingExtra(extra) && extra === selectedExtras[paintIndex];
    const priced = painting && extra.type === 'per_sqm' ? basePrice > 0 : extra.price > 0;
    const sameQty = qty !== null && qty === (extra.type === 'per_sqm' ? appliedArea(extra) : extra.quantity ?? 1);
    if (!priced || sameQty) { update(extra.id, reset); return; }
    setPendingUnit({ id: extra.id, to, qty: qty ?? appliedArea(extra), locked: qty === null ? formatMeasure(appliedArea(extra), 'm²') : undefined });
  };

  // A paint written by hand can join «I miei prezzi».
  const ownPaint = { id: `paint:${paintType}`, name: paintType, billing: 'per_sqm' as const, price: basePrice };

  const pending = pendingUnit && selectedExtras.find(e => e.id === pendingUnit.id);
  const pendingPainting = pending ? pending === selectedExtras[paintIndex] : false;
  const appliedLabel = (surface: Applied) => surface === 'custom'
    ? 'Superficie a mano'
    : `${SURFACE_WORDS[surface]} (${formatMeasure(surface === 'walls' ? areaWalls : surface === 'ceiling' ? areaCeiling : totalArea, 'm²')})`;
  const surfaceOptions = (extra: ExtraItem) => (['all', 'walls', 'ceiling', 'custom'] as Applied[])
    .filter(surface => surface === 'custom' || surface === (extra.appliedSurface ?? 'all')
      || (surface === 'all' && surfaceType === SurfaceType.ALL)
      || (surface === 'walls' && surfaceType !== SurfaceType.CEILING)
      || (surface === 'ceiling' && surfaceType !== SurfaceType.WALLS))
    .map(surface => ({ value: surface, label: appliedLabel(surface) }));

  return (
    <section className="room-section" aria-labelledby="room-works-title">
      <h2 id="room-works-title" className="room-section__title">Lavorazioni</h2>

      {selectedExtras.length === 0 && <p className="room-empty">Aggiungi la tinteggiatura o un’altra lavorazione per avere il prezzo.</p>}

      {selectedExtras.length > 0 && <ul className="room-works">
        {selectedExtras.map((extra, index) => {
          const painting = index === paintIndex;
          const open = openId === extra.id;
          const extraRows = rows.filter(row => row.extraId === extra.id);
          const issue = extraRows.find(row => row.issue)?.issue;
          const amountCents = rowsCents(extraRows);
          // A per-m² row without a surface yet waits for the measures instead of showing 0 m² × price.
          const waiting = !issue && extra.type === 'per_sqm' && extraRows.every(row => !row.qty);
          const name = extra.name?.trim() || 'Nuova lavorazione';
          const unit = UNIT_SHORT[extra.type] ?? '';
          const detailsId = `room-work-${extra.id}`;
          const catalogRow = { id: extra.id, name: extra.name, billing: extra.type, price: painting && extra.type === 'per_sqm' ? basePrice : extra.price };
          return <li key={extra.id} className={`room-work ${open ? 'is-open' : ''} ${issue ? 'has-issue' : ''}`}>
            <div className="room-work__row">
              <button type="button" className="room-work__summary" aria-expanded={open} aria-controls={detailsId}
                ref={node => { if (node) summaries.current.set(extra.id, node); else summaries.current.delete(extra.id); }}
                onClick={() => setOpenId(open ? null : extra.id)}>
                <span className="room-work__text">
                  <span className="room-work__name">{name}</span>
                  {issue
                    ? <span className="room-work__meta is-error">{issue}</span>
                    : waiting
                      ? <span className="room-work__meta">{extra.appliedSurface === 'custom' ? 'Inserisci la superficie' : 'Si calcola con le misure'}</span>
                      : extraRows.map((row, rowIndex) => <span key={rowIndex} className="room-work__meta spaced">
                        {rowSurface(row) && <span>{rowSurface(row)}</span>}<span>{rowFormula(row)}</span>
                      </span>)}
                </span>
                <span className={`room-work__amount ${waiting ? 'is-waiting' : ''}`}>{issue ? 'Da completare' : waiting ? '—' : money(amountCents / 100)}</span>
                <ChevronDown size={18} aria-hidden className="room-work__chevron" />
              </button>
              <IconButton label={`Rimuovi ${name}`} icon={<Trash2 size={18} />} onClick={() => remove(extra.id, index)} />
            </div>

            {/* Paint and rate are what changes most: no need to open the row. */}
            {painting && extra.type === 'per_sqm' && <div className="room-quick" role="group" aria-label="Pittura e prezzo">
              <PaintPicker label="Pittura" value={paintType} paints={paints} onName={setPaintType}
                onPick={(product, price) => { setPaintType(product); if (Number.isFinite(price)) setBasePrice(price); }} />
              <NumberField label={priceMode === 'split' && surfaceType === SurfaceType.ALL ? 'Prezzo pareti' : 'Prezzo'} unit="€/m²" unitName="euro al metro quadrato"
                value={basePrice || 0} onChange={setBasePrice} placeholder="0,00" />
              {catalog && paintType.trim() && !paints.some(paint => paint.name === paintType) && <div className="room-quick__save">
                <SaveToCatalogButton state={catalog.saveState(ownPaint)} onSave={() => catalog.save(ownPaint)} />
              </div>}
            </div>}

            <div id={detailsId} className="room-work__details" hidden={!open} role="group" aria-label={`Dettagli ${name}`}>
              <TextField label="Descrizione" value={extra.name} placeholder="Ad esempio Raschiatura"
                ref={node => { if (node) nameInputs.current.set(extra.id, node); else nameInputs.current.delete(extra.id); }}
                onChange={event => update(extra.id, { name: event.target.value })} fieldClassName="room-wide" />
              <SegmentedControl label={painting ? 'Come addebiti la tinteggiatura' : 'Unità di addebito'} className="room-wide"
                options={painting ? PAINT_BILLING : BILLING_OPTIONS} value={extra.type} onChange={to => changeUnit(extra, to)} />

              {painting && extra.type === 'per_sqm' ? <>
                {surfaceType === SurfaceType.ALL && <SegmentedControl label="Prezzo di pareti e soffitto" className="room-wide"
                  options={[{ value: 'unified', label: 'Uguale' }, { value: 'split', label: 'Separato' }]} value={priceMode} onChange={setPriceMode} />}
                <TextField label="Colore o codice" optional value={customPaintColor} placeholder="Ad esempio NCS S 0502-Y"
                  onChange={event => setCustomPaintColor(event.target.value)} fieldClassName="room-wide" />
                {priceMode === 'split' && surfaceType === SurfaceType.ALL && <div className="room-paint room-paint--ceiling">
                  <h3 className="room-subtitle room-wide">Soffitto</h3>
                  <PaintPicker label="Pittura soffitto" value={ceilingPaintType} paints={paints} inherit={paintType ? `Come le pareti (${paintType})` : 'Come le pareti'}
                    onName={setCeilingPaintType} onPick={(name, price) => {
                      setCeilingPaintType(name);
                      if (name && Number.isFinite(price)) setCeilingBasePrice(price);
                    }} />
                  <NumberField label="Prezzo soffitto" unit="€/m²" unitName="euro al metro quadrato" aria-label="Prezzo soffitto €/m²"
                    value={ceilingBasePrice ?? 0} showZero={ceilingBasePrice !== undefined}
                    placeholder={appliedCeilingRate.source === 'inherited' ? `${String(basePrice || 0).replace('.', ',')} (pareti)` : undefined}
                    onChange={setCeilingBasePrice}
                    hint={appliedCeilingRate.source === 'inherited' ? 'Usa la tariffa delle pareti finché non ne scrivi una'
                      : appliedCeilingRate.price === 0 ? 'Impostata a zero' : 'Tariffa propria del soffitto'} />
                  <TextField label="Colore o codice soffitto" optional value={ceilingCustomPaintColor || ''} placeholder="Ad esempio Bianco standard"
                    onChange={event => setCeilingCustomPaintColor(event.target.value)} fieldClassName="room-wide" />
                  <p className="room-hint room-wide" aria-live="polite">
                    Tariffa usata: <strong className="room-strong">{money(appliedCeilingRate.price)}/m²</strong>
                    {' '}{appliedCeilingRate.source === 'inherited' ? '(dalle pareti)' : ''}
                  </p>
                  {appliedCeilingRate.source === 'explicit' && <div className="room-wide">
                    <Button variant="ghost" onClick={() => setCeilingBasePrice(undefined)}>Usa la tariffa delle pareti</Button>
                  </div>}
                </div>}
              </> : <>
                {painting && <PaintPicker label="Pittura" value={paintType} paints={paints} onName={setPaintType} onPick={setPaintType} />}
                {extra.type === 'per_sqm' && <>
                  <Select label="Si applica a" value={extra.appliedSurface ?? 'all'} options={surfaceOptions(extra)}
                    onChange={event => update(extra.id, { appliedSurface: event.target.value as Applied })} fieldClassName="room-wide" />
                  {extra.appliedSurface === 'custom' && <NumberField label="Superficie" unit="m²" unitName="in metri quadrati"
                    aria-label={`Superficie manuale per ${extra.name}`} value={extra.manualArea ?? 0} emptyValue={0}
                    onChange={manualArea => update(extra.id, { manualArea })} />}
                </>}
                {extra.type !== 'per_sqm' && <NumberField label={extra.type === 'per_hour' ? 'Ore' : painting ? 'Quantità a corpo' : 'Quantità'}
                  unit={unit} unitName={`in ${UNIT_WORDS[extra.type]}`} step={extra.type === 'per_hour' ? 0.5 : 1} stepLabel={`quantità ${name}`}
                  value={extra.quantity ?? 1} showZero emptyValue={NaN} onChange={quantity => update(extra.id, { quantity })} />}
                <NumberField label={extra.type === 'per_hour' ? 'Tariffa oraria' : extra.type === 'per_sqm' ? 'Prezzo' : painting ? 'Prezzo a corpo' : 'Prezzo unitario'}
                  unit={`€/${unit}`} unitName={`euro per ${extra.type === 'per_sqm' ? 'metro quadrato' : extra.type === 'per_hour' ? 'ora' : 'pezzo'}`}
                  value={extra.price} onChange={price => update(extra.id, { price })} placeholder="0,00" />
              </>}

              <p className="room-work__result room-wide">
                <span>Importo</span>
                <span className="room-work__formula">{issue ? '' : extraRows.map(rowLine).join(' + ')}</span>
                <strong>{issue ? 'Da completare' : money(amountCents / 100)}</strong>
              </p>
              <div className="room-work__done room-wide">
                {catalog && <SaveToCatalogButton state={catalog.saveState(catalogRow)} onSave={() => catalog.save(catalogRow)} />}
                <Button variant="outline" onClick={() => { setOpenId(null); summaries.current.get(extra.id)?.focus(); }}>Chiudi dettagli</Button>
              </div>
            </div>
          </li>;
        })}
      </ul>}

      <Button id="room-add-work" variant="outline" iconStart={<Plus size={18} />} onClick={() => setPicker(true)}>Aggiungi lavorazione</Button>

      <Dialog open={picker} onClose={closePicker} variant="sheet" title="Aggiungi lavorazione"
        description={own.length ? 'I prezzi sono i tuoi: puoi cambiarli per questa stanza.' : 'Prezzo e unità si possono cambiare.'}>
        {searchable && <TextField label="Cerca" type="search" value={query} placeholder="Ad esempio carta da parati" onChange={event => setQuery(event.target.value)} fieldClassName="room-picker__search" />}
        <button type="button" className="room-picker__custom" onClick={() => addExtra()}>
          <span className="room-picker__sign" aria-hidden="true"><Pencil size={18} /></span>
          <span className="room-picker__name">Lavorazione personalizzata</span>
          <span className="room-picker__meta">Scrivi tu descrizione e prezzo</span>
        </button>
        {(presets.length > 0 || shownOwn.length > 0) && <h3 className="room-picker__title">{own.length ? 'I tuoi prezzi' : 'Lavorazioni comuni'}</h3>}
        <ul className="room-picker">
          {presets.map(preset => pickerRow(preset.name, preset.defaultPrice, (preset.type as Billing) || 'per_sqm', () => addExtra(preset)))}
          {shownOwn.map(view => pickerRow(view.name, view.priceCents / 100, view.billing, () => addOwn(view), view.id))}
        </ul>
        {query.trim() && !shownOwn.length && !presets.length && <p className="room-hint" role="status">Nessuna lavorazione trovata: aggiungila con «Lavorazione personalizzata».</p>}
        {catalog && !own.length && <p className="room-hint">Per trovare qui i tuoi prezzi, salvali in Impostazioni, «I miei prezzi».</p>}
      </Dialog>

      {pending && pendingUnit && <UnitChangeDialog open name={pending.name?.trim() || 'Lavorazione'} from={pending.type} to={pendingUnit.to}
        qty={pendingUnit.qty} lockedQty={pendingUnit.locked}
        price={pendingPainting && pendingUnit.to === 'per_sqm' ? basePrice : pending.price}
        onCancel={() => setPendingUnit(null)}
        onConfirm={quantity => { update(pending.id, { type: pendingUnit.to, quantity }); setPendingUnit(null); }} />}
    </section>
  );
};
