import React, { useLayoutEffect, useRef, useState } from 'react';
import { Select, TextField } from '../../../components/ui';
import type { PaintProduct } from '../../domain/catalogStarter';
import { money } from '../../domain/quote';

const OTHER = '__other__';

interface PaintPickerProps {
  label: string;
  value: string | undefined;
  paints: PaintProduct[];
  /** First option of a paint that can follow another one («Come le pareti»). */
  inherit?: string;
  onPick: (name: string, price: number) => void;
  /** Name of a paint that is not in the list; its price stays the one already written. */
  onName: (name: string) => void;
}

/** Paint of the list, or one written by hand. */
export const PaintPicker: React.FC<PaintPickerProps> = ({ label, value = '', paints, inherit, onPick, onName }) => {
  const [writing, setWriting] = useState(false);
  const custom = writing || (value !== '' && !paints.some(paint => paint.name === value));
  const name = useRef<HTMLInputElement>(null);
  const focus = useRef(false);
  useLayoutEffect(() => { if (custom && focus.current) { focus.current = false; name.current?.focus(); } }, [custom]);
  return <>
    <Select label={label} value={custom ? OTHER : value} onChange={event => {
      const next = event.target.value;
      if (next === OTHER) { focus.current = true; setWriting(true); onName(''); return; }
      setWriting(false);
      onPick(next, paints.find(paint => paint.name === next)?.price ?? NaN);
    }}>
      {inherit !== undefined && <option value="">{inherit}</option>}
      {paints.map(paint => <option key={paint.name} value={paint.name}>{paint.name} ({money(paint.price)}/m²)</option>)}
      <option value={OTHER}>Altra pittura, scrivi il nome</option>
    </Select>
    {custom && <TextField ref={name} label={`Nome della ${label.toLocaleLowerCase('it-IT')}`} value={value} placeholder="Marca e prodotto"
      onChange={event => { setWriting(true); onName(event.target.value); }} fieldClassName="room-wide" />}
  </>;
};
