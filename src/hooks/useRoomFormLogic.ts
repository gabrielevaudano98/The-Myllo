import { useState, useEffect, useMemo, useCallback } from 'react';
import { CalculatedRoom, SurfaceType, Dimensions, ExtraItem, ReferencePhoto } from '../types';
import { DEFAULT_HEIGHT, ROOM_PRESETS, PAINT_TYPES } from '../constants';

import { getRoomMeasures } from '../utils/roomMeasures';
import { roomTotals } from '../domain/quote';

export type CalculationMode = 'manual' | 'auto';

// Helper to parse paint strings back to state objects
const parsePaintState = (paintNameString: string, price: number) => {
  // Check for custom color pattern: "Type Name (Color Code)"
  let type = paintNameString;
  let customColor = '';

  const colorMatch = paintNameString.match(/(.*) \((.*)\)$/);
  if (colorMatch) {
      type = colorMatch[1];
      customColor = colorMatch[2];
  }

  // Check if it's a known standard type
  const knownType = PAINT_TYPES.find((t: { name: string }) => t.name === type);
  if (knownType) {
      return { type: knownType.name, price: price, customColor: customColor };
  }

  // Legacy fallback for old "Personalizzato: Color" format
  if (paintNameString.startsWith('Personalizzato: ')) {
    return { 
      type: 'Vernice personalizzata', 
      price: price, 
      customColor: paintNameString.replace('Personalizzato: ', '') 
    };
  }

  // Fallback for custom manual input or legacy data
  return { type: type, price: price, customColor: customColor };
};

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
    ? parsePaintState(initialData.paintType, initialData.paintCostPerSqm)
    : { type: PAINT_TYPES[0].name, price: PAINT_TYPES[0].price, customColor: '' };

  const initialCeilingPaint = (initialData && initialData.ceilingPaintType && initialData.ceilingPaintCost !== undefined)
    ? parsePaintState(initialData.ceilingPaintType, initialData.ceilingPaintCost)
    : { type: PAINT_TYPES[0].name, price: PAINT_TYPES[0].price, customColor: '' };

  // Unified / Walls State
  const [paintType, setPaintType] = useState(initialWallPaint.type);
  const [basePrice, setBasePrice] = useState(initialWallPaint.price);
  const [customPaintColor, setCustomPaintColor] = useState(initialWallPaint.customColor);

  // Ceiling State
  const [ceilingPaintType, setCeilingPaintType] = useState(initialCeilingPaint.type);
  const [ceilingBasePrice, setCeilingBasePrice] = useState(initialCeilingPaint.price);
  const [ceilingCustomPaintColor, setCeilingCustomPaintColor] = useState(initialCeilingPaint.customColor);

  const [selectedExtras, setSelectedExtras] = useState<ExtraItem[]>(initialData ? initialData.extras : []);
  const [internalNotes, setInternalNotes] = useState(initialData?.internalNotes || '');
  const [clientNotes, setClientNotes] = useState(initialData?.clientNotes || ''); 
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
    
    let finalPaintType = paintType;
    if (customPaintColor.trim()) {
       if (!finalPaintType.includes(`(${customPaintColor})`)) {
          finalPaintType = `${paintType} (${customPaintColor})`;
       }
    }

    let finalCeilingPaintType = ceilingPaintType;
    if (ceilingCustomPaintColor.trim()) {
       if (!finalCeilingPaintType.includes(`(${ceilingCustomPaintColor})`)) {
          finalCeilingPaintType = `${ceilingPaintType} (${ceilingCustomPaintColor})`;
       }
    }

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
      ceilingPaintType: priceMode === 'split' ? finalCeilingPaintType : undefined,
      ceilingPaintCost: priceMode === 'split' ? ceilingBasePrice : undefined,
      areaWalls: calculations.areaWalls,
      areaCeiling: calculations.areaCeiling,
      totalArea: calculations.totalArea,
      extras: selectedExtras,
      roomTotalCost: calculations.totalCost,
      internalNotes: internalNotes.trim() || undefined,
      clientNotes: clientNotes.trim() || undefined,
      referencePhotos: referencePhotos.length > 0 ? referencePhotos : undefined,
    };
  }, [roomId, name, customName, priceMode, paintType, customPaintColor, basePrice, ceilingPaintType, ceilingCustomPaintColor, ceilingBasePrice, calcMode, dims, surfaceType, calculations, selectedExtras, internalNotes, clientNotes, referencePhotos]);

  return {
    state: {
      roomId, name, customName, calcMode, dims, manualWalls, manualCeiling,
      surfaceType, priceMode, paintType, basePrice, customPaintColor,
      ceilingPaintType, ceilingBasePrice, ceilingCustomPaintColor,
      selectedExtras, internalNotes, clientNotes, referencePhotos, isEditing
    },
    setters: {
      setName, setCustomName, setCalcMode, setDims, setManualWalls, setManualCeiling,
      setSurfaceType, setPriceMode, setPaintType, setBasePrice, setCustomPaintColor,
      setCeilingPaintType, setCeilingBasePrice, setCeilingCustomPaintColor,
      setSelectedExtras, setInternalNotes, setClientNotes, setReferencePhotos
    },
    calculations,
    measureErrors: measures.errors,
    constructRoomData
  };
};