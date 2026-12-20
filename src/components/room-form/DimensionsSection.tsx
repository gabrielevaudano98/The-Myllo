import React from 'react';
import { DoorOpen, RectangleHorizontal, Trash2 } from 'lucide-react';
import { Button, IconButton, SegmentedControl } from '../../../components/ui';
import { NumberField } from '../../../components/ui/NumberInput';
import { Dimensions, Opening, SurfaceType } from '../../../types';
import type { CalculationMode } from '../../hooks/useRoomFormLogic';
import { openingArea, openingFieldKey, type MeasureField } from '../../utils/roomMeasures';
import { formatMeasure, newOpening, OPENING_DEFAULTS, type measureBreakdown } from '../../domain/roomMeasurements';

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

const MODES: { value: CalculationMode; label: string }[] = [
  { value: 'auto', label: 'Misure stanza' },
  { value: 'manual', label: 'm² già calcolati' },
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
  const addOpening = (kind: Opening['kind']) => setDims({ ...dims, openings: [...openings, newOpening(kind, newId())] });
  const removeOpening = (id: string) => setDims({ ...dims, openings: openings.filter(item => item.id !== id) });

  const measure = (field: 'length' | 'width' | 'height', label: string, hint?: string) => (
    <NumberField id={measureFieldId(field)} label={label} unit="m" unitName="in metri" hint={hint}
      value={dims[field]} emptyValue={NaN} showZero error={errors[field]} onBlur={() => onTouch(field)}
      onChange={value => setDims({ ...dims, [field]: value })} />
  );

  return (
    <section className="room-section" aria-labelledby="room-measures-title">
      <h2 id="room-measures-title" className="room-section__title">Misure</h2>
      <SegmentedControl label="Superfici da trattare" options={SURFACES} value={surfaceType} onChange={setSurfaceType} />
      <SegmentedControl label="Come inserisci le misure" options={MODES} value={calcMode} onChange={setCalcMode} />

      {calcMode === 'auto' ? (
        <div className="room-measures">
          {measure('length', 'Lunghezza')}
          {measure('width', 'Larghezza')}
          {hasWalls && measure('height', 'Altezza')}
        </div>
      ) : (
        <div className="room-measures room-measures--manual">
          {hasWalls && <NumberField id={measureFieldId('manualWalls')} label="Superficie pareti" unit="m²" unitName="in metri quadrati"
            hint="Al netto di porte e finestre" value={manualWalls} emptyValue={NaN} showZero error={errors.manualWalls}
            onBlur={() => onTouch('manualWalls')} onChange={setManualWalls} />}
          {hasCeiling && <NumberField id={measureFieldId('manualCeiling')} label="Superficie soffitto" unit="m²" unitName="in metri quadrati"
            value={manualCeiling} emptyValue={NaN} showZero error={errors.manualCeiling}
            onBlur={() => onTouch('manualCeiling')} onChange={setManualCeiling} />}
        </div>
      )}

      {calcMode === 'auto' && hasWalls && (
        <div className="room-openings" role="group" aria-labelledby="room-openings-title">
          <div className="room-openings__head">
            <h3 id="room-openings-title" className="room-subtitle">Porte e finestre <span className="room-optional">(facoltative)</span></h3>
            <p className="room-hint">Le aperture vengono tolte dalla superficie delle pareti</p>
          </div>
          {openings.length > 0 && <ul className="room-openings__list">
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
          </ul>}
          {errors.openings && <p className="room-error" role="alert">{errors.openings}</p>}
          <div className="room-openings__add">
            <Button variant="outline" iconStart={<DoorOpen size={18} />} onClick={() => addOpening('door')}>Aggiungi porta</Button>
            <Button variant="outline" iconStart={<RectangleHorizontal size={18} />} onClick={() => addOpening('window')}>Aggiungi finestra</Button>
          </div>
        </div>
      )}

      <div className="room-calc" aria-labelledby="room-calc-title">
        <h3 id="room-calc-title" className="sr-only">Calcolo della superficie</h3>
        {breakdown.lines.length > 0 && <dl className="room-calc__lines">
          {breakdown.lines.map(line => (
            <div key={line.id} className={`room-calc__line ${line.deduction ? 'is-deduction' : ''} ${line.id === 'perimeter' ? 'is-reference' : ''}`}>
              <dt>{line.label}</dt>
              <dd className="room-calc__formula">{line.formula ?? ''}</dd>
              <dd className="room-calc__value">{line.value}</dd>
            </div>
          ))}
        </dl>}
        <p className="room-calc__total" role="status">
          <span>Superficie da trattare</span>
          {breakdown.complete
            ? <strong>{formatMeasure(breakdown.totalArea, 'm²')}</strong>
            : <span className="room-calc__pending">Completa le misure</span>}
        </p>
      </div>
    </section>
  );
};
