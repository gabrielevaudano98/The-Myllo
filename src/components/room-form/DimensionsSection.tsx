import React, { useState } from 'react';
import { AlertTriangle, ChevronDown, Minus, Plus, Trash2 } from 'lucide-react';
import { IconButton, SegmentedControl } from '../../../components/ui';
import { NumberField } from '../../../components/ui/NumberInput';
import { Dimensions, Opening, SurfaceType } from '../../../types';
import type { CalculationMode } from '../../hooks/useRoomFormLogic';
import { openingArea, openingFieldKey, type MeasureField } from '../../utils/roomMeasures';
import { formatMeasure, OPENING_DEFAULTS, type measureBreakdown } from '../../domain/roomMeasurements';
import { addOneOpening, openingCount, removeOneOpening } from '../../domain/openingCounts';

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
  setSurfaceType: (type: SurfaceType) => void;
  breakdown: ReturnType<typeof measureBreakdown>;
  /** Errors to show now (touched fields, or all after a save attempt). */
  errors: Partial<Record<MeasureField, string>>;
  onTouch: (field: MeasureField) => void;
}

const SURFACES: { value: SurfaceType; label: string }[] = [
  { value: SurfaceType.ALL, label: 'Pareti e soffitto' },
  { value: SurfaceType.WALLS, label: 'Pareti' },
  { value: SurfaceType.CEILING, label: 'Soffitto' },
];

export const measureFieldId = (field: MeasureField) => `measure-${field.replace(/:/g, '-')}`;

const newId = () => Math.random().toString(36).slice(2, 11);

/** Labels «Porta 1», «Finestra 2»: numbered within each kind, in list order. */
const openingLabels = (openings: Opening[]) => {
  const seen: Record<string, number> = {};
  return openings.map(item => `${OPENING_DEFAULTS[item.kind].label} ${(seen[item.kind] = (seen[item.kind] ?? 0) + 1)}`);
};

export const DimensionsSection: React.FC<DimensionsSectionProps> = ({
  calcMode, setCalcMode, dims, setDims, manualWalls, setManualWalls, manualCeiling, setManualCeiling,
  surfaceType, setSurfaceType, breakdown, errors, onTouch,
}) => {
  const hasWalls = surfaceType !== SurfaceType.CEILING;
  const hasCeiling = surfaceType !== SurfaceType.WALLS;
  const openings = dims.openings ?? [];
  const labels = openingLabels(openings);
  const setOpening = (id: string, patch: Partial<Opening>) =>
    setDims({ ...dims, openings: openings.map(item => (item.id === id ? { ...item, ...patch } : item)) });
  const removeOpening = (id: string) => setDims({ ...dims, openings: openings.filter(item => item.id !== id) });
  const [detailsOpen, setDetailsOpen] = useState(false);
  // A field to fix is never hidden.
  const openingError = Object.keys(errors).some(field => field.startsWith('opening:'));

  const counter = (kind: 'door' | 'window', label: string, one: string) => {
    const count = openingCount(openings, kind);
    return (
      <div className="room-counter" role="group" aria-label={label}>
        <span className="room-counter__label" aria-hidden="true">{label}</span>
        <span className="room-counter__controls">
          <IconButton label={`Togli ${one}`} variant="outline" icon={<Minus size={18} />} disabled={!openings.some(item => item.kind === kind)}
            onClick={() => setDims({ ...dims, openings: removeOneOpening(openings, kind) })} />
          <output className="room-counter__value" aria-label={`Numero ${label.toLocaleLowerCase('it-IT')}`}>{count}</output>
          <IconButton label={`Aggiungi ${one}`} variant="outline" icon={<Plus size={18} />}
            onClick={() => setDims({ ...dims, openings: addOneOpening(openings, kind, newId()) })} />
        </span>
      </div>
    );
  };

  // «Avanti» on the phone keyboard walks the measures in order; the last one closes the keyboard.
  const order: MeasureField[] = calcMode === 'auto'
    ? (hasWalls ? ['length', 'width', 'height'] : ['length', 'width'])
    : [...(hasWalls ? ['manualWalls' as const] : []), ...(hasCeiling ? ['manualCeiling' as const] : [])];
  const keys = (field: MeasureField) => {
    const next = order[order.indexOf(field) + 1];
    return {
      enterKeyHint: next ? 'next' as const : 'done' as const,
      onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        if (next) document.getElementById(measureFieldId(next))?.focus();
        else event.currentTarget.blur();
      },
    };
  };

  const measure = (field: 'length' | 'width' | 'height', label: string, hint?: string) => (
    <NumberField id={measureFieldId(field)} {...keys(field)} label={label} unit="m" unitName="in metri" hint={hint}
      value={dims[field]} emptyValue={NaN} showZero aria-invalid={errors[field] ? true : undefined} aria-describedby={errors[field] ? `${measureFieldId(field)}-problem` : undefined} onBlur={() => onTouch(field)}
      onChange={value => setDims({ ...dims, [field]: value })} />
  );

  return (
    <section className="room-section" aria-labelledby="room-measures-title">
      <div className="room-section__head">
        <h2 id="room-measures-title" className="room-section__title">Misure</h2>
        <button type="button" className="room-link" onClick={() => setCalcMode(calcMode === 'auto' ? 'manual' : 'auto')}>
          {calcMode === 'auto' ? 'Ho già i m²' : 'Calcola dalle misure'}
        </button>
      </div>

      {calcMode === 'auto' ? (
        <div className={`room-measures ${hasWalls ? '' : 'room-measures--two'}`}>
          {measure('length', 'Lunghezza')}
          {measure('width', 'Larghezza')}
          {hasWalls && measure('height', 'Altezza')}
          {/* The three fields are narrow: what is wrong is said in one box under them, on the whole width. */}
          {order.some(field => errors[field]) && <div className="room-measures__problems" role="alert">
            <AlertTriangle size={20} aria-hidden />
            <ul>{order.filter(field => errors[field]).map(field => <li key={field} id={`${measureFieldId(field)}-problem`}>{errors[field]}</li>)}</ul>
          </div>}
        </div>
      ) : (
        <div className="room-measures room-measures--two">
          {hasWalls && <NumberField id={measureFieldId('manualWalls')} {...keys('manualWalls')} label="Superficie pareti" unit="m²" unitName="in metri quadrati"
            hint="Al netto di porte e finestre" value={manualWalls} emptyValue={NaN} showZero error={errors.manualWalls}
            onBlur={() => onTouch('manualWalls')} onChange={setManualWalls} />}
          {hasCeiling && <NumberField id={measureFieldId('manualCeiling')} {...keys('manualCeiling')} label="Superficie soffitto" unit="m²" unitName="in metri quadrati"
            value={manualCeiling} emptyValue={NaN} showZero error={errors.manualCeiling}
            onBlur={() => onTouch('manualCeiling')} onChange={setManualCeiling} />}
        </div>
      )}

      <SegmentedControl label="Che cosa si dipinge?" className="room-surfaces" options={SURFACES} value={surfaceType} onChange={setSurfaceType} />

      {calcMode === 'auto' && hasWalls && (
        <div className="room-openings" role="group" aria-labelledby="room-openings-title">
          <div>
            <h3 id="room-openings-title" className="room-subtitle" tabIndex={-1}>Porte e finestre</h3>
            <p className="room-hint">Quante ce ne sono: tolgo io la loro superficie dalle pareti.</p>
          </div>
          <div className="room-counters">
            {counter('door', 'Porte', 'porta')}
            {counter('window', 'Finestre', 'finestra')}
          </div>
          {openings.length > 0 && <>
            <button type="button" className="room-link" aria-expanded={detailsOpen || openingError} aria-controls="room-openings-sizes"
              onClick={() => setDetailsOpen(value => !value)}>
              Misure particolari <ChevronDown size={16} aria-hidden />
            </button>
            <div id="room-openings-sizes" hidden={!(detailsOpen || openingError)}>
          <ul className="room-openings__list">
            {openings.map((item, index) => {
              const label = labels[index];
              const area = openingArea(item);
              const key = (field: 'width' | 'height' | 'count') => openingFieldKey(item.id, field);
              return <li key={item.id} className="room-opening">
                <div className="room-opening__head">
                  <span className="room-opening__name">{label}</span>
                  <span className="room-opening__area">{area > 0 ? `−${formatMeasure(area, 'm²')}` : 'Da completare'}</span>
                  <IconButton label={`Rimuovi ${label.toLocaleLowerCase('it-IT')}`} icon={<Trash2 size={18} />} onClick={() => removeOpening(item.id)} />
                </div>
                <div className="room-opening__fields">
                  <NumberField id={measureFieldId(key('width'))} label={<>Larghezza <span className="sr-only">{label}</span></>} unit="m" unitName="in metri"
                    value={item.width} emptyValue={NaN} showZero error={errors[key('width')]} onBlur={() => onTouch(key('width'))}
                    onChange={width => setOpening(item.id, { width })} />
                  <NumberField id={measureFieldId(key('height'))} label={<>Altezza <span className="sr-only">{label}</span></>} unit="m" unitName="in metri"
                    value={item.height} emptyValue={NaN} showZero error={errors[key('height')]} onBlur={() => onTouch(key('height'))}
                    onChange={height => setOpening(item.id, { height })} />
                  <NumberField id={measureFieldId(key('count'))} label={<>Quante <span className="sr-only">{label}</span></>} unit="pz" unitName="pezzi"
                    value={item.count} emptyValue={NaN} showZero error={errors[key('count')]} onBlur={() => onTouch(key('count'))}
                    onChange={count => setOpening(item.id, { count })} />
                </div>
              </li>;
            })}
          </ul>
            </div>
          </>}
          {errors.openings && <p className="room-error" role="alert">{errors.openings}</p>}
        </div>
      )}

      <div className="room-calc">
        <p className="room-calc__total" role="status">
          <span>Superficie da trattare</span>
          {breakdown.complete
            ? <strong>{formatMeasure(breakdown.totalArea, 'm²')}</strong>
            : <span className="room-calc__pending">Completa le misure</span>}
        </p>
        {breakdown.lines.length > 0 && <details className="room-calc__details">
          <summary>Vedi il calcolo</summary>
          <dl className="room-calc__lines">
            {breakdown.lines.map(line => (
              <div key={line.id} className={`room-calc__line ${line.deduction ? 'is-deduction' : ''} ${line.id === 'perimeter' ? 'is-reference' : ''}`}>
                <dt>{line.label}</dt>
                <dd className="room-calc__formula">{line.formula ?? ''}</dd>
                <dd className="room-calc__value">{line.value}</dd>
              </div>
            ))}
          </dl>
        </details>}
      </div>
    </section>
  );
};
