import React from 'react';
import { SurfaceType } from '../../types';
import { ExtrasSection } from './ExtrasSection';

interface Props {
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

  areaWalls: number;
  areaCeiling: number;
  selectedExtras: any[];
  setSelectedExtras: (extras: any[]) => void;
}

export const PaintSection: React.FC<Props> = ({
  surfaceType, setSurfaceType, priceMode, setPriceMode,
  paintType, basePrice, customPaintColor, setPaintType, setBasePrice, setCustomPaintColor,
  ceilingPaintType, ceilingBasePrice, ceilingCustomPaintColor, setCeilingPaintType, setCeilingBasePrice, setCeilingCustomPaintColor,
  areaWalls, areaCeiling, selectedExtras, setSelectedExtras
}) => {
  return (
    <div className="space-y-4">
      <ExtrasSection
        areaWalls={areaWalls}
        areaCeiling={areaCeiling}
        selectedExtras={selectedExtras}
        setSelectedExtras={setSelectedExtras}

        surfaceType={surfaceType}
        setSurfaceType={setSurfaceType}
        priceMode={priceMode}
        setPriceMode={setPriceMode}

        paintType={paintType}
        basePrice={basePrice}
        customPaintColor={customPaintColor}
        setPaintType={setPaintType}
        setBasePrice={setBasePrice}
        setCustomPaintColor={setCustomPaintColor}

        ceilingPaintType={ceilingPaintType}
        ceilingBasePrice={ceilingBasePrice}
        ceilingCustomPaintColor={ceilingCustomPaintColor}
        setCeilingPaintType={setCeilingPaintType}
        setCeilingBasePrice={setCeilingBasePrice}
        setCeilingCustomPaintColor={setCeilingCustomPaintColor}
      />
    </div>
  );
};