import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { CalculatedRoom, SurfaceType, Dimensions, ExtraItem, ReferencePhoto } from '../../types';
import { DEFAULT_HEIGHT, ROOM_PRESETS } from '../constants';

import { getRoomMeasures } from '../utils/roomMeasures';
import { PAINTING_NAME, roomTotals, withWorkKinds } from '../domain/quote';
import { paintDefault } from '../domain/catalogStarter';
import { ceilingPaintFields, initialCeilingPaint, paintLabel, parsePaintState } from '../domain/ceilingPaint';

export type CalculationMode = 'manual' | 'auto';

const withoutEmptyOpenings = ({ openings, ...rest }: Dimensions): Dimensions =>
  openings?.length ? { ...rest, openings } : rest;

const COMMON_PAINT = paintDefault();

export interface RoomCarry { height: number; paintType: string; price: number }

export const useRoomFormLogic = (
  initialData: CalculatedRoom | undefined,
  /** Paint and rate of a new room, from «I miei prezzi»; the common ones without a price list. */
  startPaint: { type: string; price: number } = COMMON_PAINT,
  /** «Salva e aggiungi un'altra»: ceiling height, paint and rate of the room just saved. */
  carry?: RoomCarry,
) => {
  const isEditing = !!initialData;
  const initialIsPreset = initialData ? ROOM_PRESETS.includes(initialData.name) : true;

  // --- State Initialization ---
  const [roomId] = useState(initialData ? initialData.id : Math.random().toString(36).substr(2, 9));
  
  // New rooms start without a name: the field suggests presets, an empty name saves as "Stanza".
  const [name, setName] = useState(initialData ? (initialIsPreset ? initialData.name : 'Altro') : 'Altro');
  const [customName, setCustomName] = useState(initialData && !initialIsPreset ? initialData.name : '');

  // #43: new rooms are measured (length × width × height); saved manual rooms reopen in manual mode.
  // A resumed draft may still miss a measure (NaN) and stays in measured mode; manual rooms store 0 × 0.
  const measured = (value: number | undefined) => value !== undefined && (value > 0 || Number.isNaN(value));
  const savedAuto = measured(initialData?.dimensions?.length) || measured(initialData?.dimensions?.width);
  const [calcMode, setCalcMode] = useState<CalculationMode>(!initialData || savedAuto ? 'auto' : 'manual');

  // Missing measures are NaN (an empty field), not 0, so "empty" and "zero" get different messages.
  // The usual ceiling height is prefilled.
  const [dims, setDims] = useState<Dimensions>(
    initialData && savedAuto
      ? (initialData.dimensions as Dimensions)
      : { length: NaN, width: NaN, height: initialData?.dimensions?.height || carry?.height || DEFAULT_HEIGHT }
  );

  const [manualWalls, setManualWalls] = useState<number>(initialData ? initialData.areaWalls : 0);
  const [manualCeiling, setManualCeiling] = useState<number>(initialData ? initialData.areaCeiling : 0);

  const [surfaceType, setSurfaceType] = useState<SurfaceType>(initialData ? initialData.surfaceType : SurfaceType.ALL);
  const [priceMode, setPriceMode] = useState<'unified' | 'split'>(initialData?.priceMode || 'unified');

  // Paint State Setup
  const initialWallPaint = initialData
    ? { ...parsePaintState(initialData.paintType), price: initialData.paintCostPerSqm }
    : { ...(carry ? { type: carry.paintType, price: carry.price } : startPaint), customColor: '' };

  // #90: keep the saved ceiling product and rate (explicit zero included). Without a saved
  // rate the ceiling inherits the wall rate; no catalogue product is applied automatically.
  const savedCeilingPaint = initialCeilingPaint(initialData);

  // Unified / Walls State
  const [paintType, setPaintType] = useState(initialWallPaint.type);
  const [basePrice, setBasePrice] = useState(initialWallPaint.price);
  const [customPaintColor, setCustomPaintColor] = useState(initialWallPaint.customColor);

  // Ceiling State
  const [ceilingPaintType, setCeilingPaintType] = useState(savedCeilingPaint.type);
  const [ceilingBasePrice, setCeilingBasePrice] = useState<number | undefined>(savedCeilingPaint.price);
  const [ceilingCustomPaintColor, setCeilingCustomPaintColor] = useState(savedCeilingPaint.customColor);

  // A new room starts with the painting row at the default paint rate: the most common work.
  const [selectedExtras, setSelectedExtras] = useState<ExtraItem[]>(() => withWorkKinds(initialData?.extras ?? [
    { id: Math.random().toString(36).slice(2, 11), name: PAINTING_NAME, kind: 'painting', price: initialWallPaint.price, type: 'per_sqm', appliedSurface: 'all', quantity: 1, manualArea: 0 },
  ]));
  const [internalNotes, setInternalNotes] = useState(initialData?.internalNotes || '');
  const [clientNotes, setClientNotes] = useState(initialData?.clientNotes || '');
  const [internalNotesHtml, setInternalNotesHtml] = useState(initialData?.internalNotesHtml);
  const [clientNotesHtml, setClientNotesHtml] = useState(initialData?.clientNotesHtml);
  // Legacy notes were never exported: they stay internal until the user confirms them.
  const legacyClientNote = Boolean(initialData && initialData.clientNotes?.trim() && initialData.clientNotesReviewed !== true);
  const [clientNotesReviewed, setClientNotesReviewed] = useState(!legacyClientNote);
  const [referencePhotos, setReferencePhotos] = useState<ReferencePhoto[]>(initialData?.referencePhotos || []);

  // --- Effects ---

  // The price list can arrive after the form opened: a new room whose paint is still the starting
  // one takes the user's own. `paintRevision` tells the form that this was not an edit.
  const [paintRevision, setPaintRevision] = useState(0);
  const started = useRef(startPaint);
  useEffect(() => {
    const from = started.current;
    // Values carried from the previous room are the user's, not a starting suggestion.
    if (initialData || carry || (from.type === startPaint.type && from.price === startPaint.price)) return;
    started.current = startPaint;
    if (paintType !== from.type || basePrice !== from.price) return;
    setPaintType(startPaint.type);
    setBasePrice(startPaint.price);
    setSelectedExtras(extras => extras.map(extra => extra.kind === 'painting' && extra.price === from.price ? { ...extra, price: startPaint.price } : extra));
    setPaintRevision(revision => revision + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startPaint]);

  // Force unified mode if not selecting ALL surfaces
  useEffect(() => {
    if (surfaceType !== SurfaceType.ALL && priceMode === 'split') {
      setPriceMode('unified');
    }
  }, [surfaceType]);

  const measures = useMemo(
    () => getRoomMeasures(calcMode, surfaceType, dims, manualWalls, manualCeiling),
    [calcMode, surfaceType, dims, manualWalls, manualCeiling],
  );

  const calculations = useMemo(() => {
    const { areaWalls, areaCeiling, totalArea } = measures;
    const { baseCents, extrasCents, totalCents } = roomTotals({
      areaWalls,
      areaCeiling,
      totalArea,
      surfaceType,
      priceMode,
      paintCostPerSqm: basePrice,
      ceilingPaintCost: ceilingBasePrice,
      extras: selectedExtras,
      roomTotalCost: initialData && !initialData.extras?.length ? initialData.roomTotalCost : undefined,
    });
    return {
      areaWalls,
      areaCeiling,
      totalArea,
      baseCost: baseCents / 100,
      extrasCost: extrasCents / 100,
      totalCost: totalCents / 100,
    };
  }, [measures, surfaceType, basePrice, ceilingBasePrice, priceMode, selectedExtras, initialData]);

  const constructRoomData = useCallback((): CalculatedRoom => {
    const finalName = name === 'Altro' ? customName.trim() || 'Stanza' : name;
    
    const finalPaintType = paintLabel(paintType, customPaintColor);

    const finalDims = calcMode === 'manual'
      ? { length: 0, width: 0, height: 0 }
      : withoutEmptyOpenings(dims);

    return {
      id: roomId,
      name: finalName,
      dimensions: finalDims,
      surfaceType,
      priceMode,
      paintType: finalPaintType,
      paintCostPerSqm: basePrice,
      ...ceilingPaintFields(priceMode, surfaceType, {
        type: ceilingPaintType, customColor: ceilingCustomPaintColor, price: ceilingBasePrice,
      }),
      areaWalls: calculations.areaWalls,
      areaCeiling: calculations.areaCeiling,
      totalArea: calculations.totalArea,
      extras: withWorkKinds(selectedExtras),
      roomTotalCost: calculations.totalCost,
      internalNotes: internalNotes.trim() || undefined,
      clientNotes: clientNotes.trim() || undefined,
      ...(internalNotes.trim() && internalNotesHtml ? { internalNotesHtml } : {}),
      ...(clientNotes.trim() && clientNotesHtml ? { clientNotesHtml } : {}),
      clientNotesReviewed: clientNotes.trim() ? clientNotesReviewed : undefined,
      referencePhotos: referencePhotos.length > 0 ? referencePhotos : undefined,
    };
  }, [roomId, name, customName, priceMode, paintType, customPaintColor, basePrice, ceilingPaintType, ceilingCustomPaintColor, ceilingBasePrice, calcMode, dims, surfaceType, calculations, selectedExtras, internalNotes, clientNotes, internalNotesHtml, clientNotesHtml, clientNotesReviewed, referencePhotos]);

  return {
    paintRevision,
    state: {
      roomId, name, customName, calcMode, dims, manualWalls, manualCeiling,
      surfaceType, priceMode, paintType, basePrice, customPaintColor,
      ceilingPaintType, ceilingBasePrice, ceilingCustomPaintColor,
      selectedExtras, internalNotes, internalNotesHtml, clientNotes, clientNotesHtml, clientNotesReviewed, legacyClientNote, referencePhotos, isEditing
    },
    setters: {
      setName, setCustomName, setCalcMode, setDims, setManualWalls, setManualCeiling,
      setSurfaceType, setPriceMode, setPaintType, setBasePrice, setCustomPaintColor,
      setCeilingPaintType, setCeilingBasePrice, setCeilingCustomPaintColor,
      setSelectedExtras, setInternalNotes, setInternalNotesHtml, setClientNotes, setClientNotesHtml, setClientNotesReviewed, setReferencePhotos
    },
    calculations,
    measureErrors: measures.errors,
    constructRoomData
  };
};