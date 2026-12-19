import { useState, useEffect, useMemo, useCallback } from 'react';
import { CalculatedRoom, SurfaceType, Dimensions, ExtraItem, ReferencePhoto } from '../types';
import { DEFAULT_HEIGHT, ROOM_PRESETS, PAINT_TYPES } from '../constants';

import { getRoomMeasures } from '../utils/roomMeasures';
import { roomTotals, withWorkKinds } from '../domain/quote';
import { ceilingPaintFields, initialCeilingPaint, paintLabel, parsePaintState } from '../domain/ceilingPaint';

export type CalculationMode = 'manual' | 'auto';

export const useRoomFormLogic = (
  initialData: CalculatedRoom | undefined
) => {
  const isEditing = !!initialData;
  const initialIsPreset = initialData ? ROOM_PRESETS.includes(initialData.name) : true;

  // --- State Initialization ---
  const [roomId] = useState(initialData ? initialData.id : Math.random().toString(36).substr(2, 9));
  
  const [name, setName] = useState(initialData ? (initialIsPreset ? initialData.name : 'Altro') : 'Camera da Letto');
  const [customName, setCustomName] = useState(initialData && !initialIsPreset ? initialData.name : '');

  const [calcMode, setCalcMode] = useState<CalculationMode>(
    initialData && initialData.dimensions && (initialData.dimensions as any).length > 0 ? 'auto' : 'manual'
  );

  const [dims, setDims] = useState<Dimensions>(
    initialData && initialData.dimensions
      ? (initialData.dimensions as Dimensions)
      : { length: 4, width: 4, height: DEFAULT_HEIGHT }
  );

  const [manualWalls, setManualWalls] = useState<number>(initialData ? initialData.areaWalls : 0);
  const [manualCeiling, setManualCeiling] = useState<number>(initialData ? initialData.areaCeiling : 0);

  const [surfaceType, setSurfaceType] = useState<SurfaceType>(initialData ? initialData.surfaceType : SurfaceType.ALL);
  const [priceMode, setPriceMode] = useState<'unified' | 'split'>(initialData?.priceMode || 'unified');

  // Paint State Setup
  const initialWallPaint = initialData
    ? { ...parsePaintState(initialData.paintType), price: initialData.paintCostPerSqm }
    : { type: PAINT_TYPES[0].name, price: PAINT_TYPES[0].price, customColor: '' };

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

  const [selectedExtras, setSelectedExtras] = useState<ExtraItem[]>(() => withWorkKinds(initialData?.extras ?? []));
  const [internalNotes, setInternalNotes] = useState(initialData?.internalNotes || '');
  const [clientNotes, setClientNotes] = useState(initialData?.clientNotes || '');
  // Legacy notes were never exported: they stay internal until the user confirms them.
  const legacyClientNote = Boolean(initialData && initialData.clientNotes?.trim() && initialData.clientNotesReviewed !== true);
  const [clientNotesReviewed, setClientNotesReviewed] = useState(!legacyClientNote);
  const [referencePhotos, setReferencePhotos] = useState<ReferencePhoto[]>(initialData?.referencePhotos || []);

  // --- Effects ---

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
    const finalName = name === 'Altro' ? customName || 'Stanza Generica' : name;
    
    const finalPaintType = paintLabel(paintType, customPaintColor);

    const finalDims = calcMode === 'manual'
      ? { length: 0, width: 0, height: 0 }
      : dims;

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
      clientNotesReviewed: clientNotes.trim() ? clientNotesReviewed : undefined,
      referencePhotos: referencePhotos.length > 0 ? referencePhotos : undefined,
    };
  }, [roomId, name, customName, priceMode, paintType, customPaintColor, basePrice, ceilingPaintType, ceilingCustomPaintColor, ceilingBasePrice, calcMode, dims, surfaceType, calculations, selectedExtras, internalNotes, clientNotes, clientNotesReviewed, referencePhotos]);

  return {
    state: {
      roomId, name, customName, calcMode, dims, manualWalls, manualCeiling,
      surfaceType, priceMode, paintType, basePrice, customPaintColor,
      ceilingPaintType, ceilingBasePrice, ceilingCustomPaintColor,
      selectedExtras, internalNotes, clientNotes, clientNotesReviewed, legacyClientNote, referencePhotos, isEditing
    },
    setters: {
      setName, setCustomName, setCalcMode, setDims, setManualWalls, setManualCeiling,
      setSurfaceType, setPriceMode, setPaintType, setBasePrice, setCustomPaintColor,
      setCeilingPaintType, setCeilingBasePrice, setCeilingCustomPaintColor,
      setSelectedExtras, setInternalNotes, setClientNotes, setClientNotesReviewed, setReferencePhotos
    },
    calculations,
    measureErrors: measures.errors,
    constructRoomData
  };
};