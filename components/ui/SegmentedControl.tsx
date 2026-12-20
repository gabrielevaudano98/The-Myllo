import React, { useId, useRef } from 'react';
import '../../src/styles/ui.css';

export interface SegmentedOption<T extends string> { value: T; label: string; icon?: React.ReactNode; disabled?: boolean }

export interface SegmentedControlProps<T extends string> {
  /** Accessible group name; shown as a visible label unless `hideLabel`. */
  label: string;
  hideLabel?: boolean;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
}

/**
 * Exclusive choice among 2–4 short options (tema, tipo cliente, unità).
 * ARIA radiogroup: one tab stop, arrows/Home/End move and select (APG radio group).
 */
export function SegmentedControl<T extends string>({ label, hideLabel, options, value, onChange, className = '' }: SegmentedControlProps<T>) {
  const labelId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options.map((option, index) => ({ option, index })).filter(entry => !entry.option.disabled);
  const move = (from: number, delta: number | 'first' | 'last') => {
    const at = enabled.findIndex(entry => entry.index === from);
    const next = delta === 'first' ? enabled[0] : delta === 'last' ? enabled[enabled.length - 1]
      : enabled[(at + delta + enabled.length) % enabled.length];
    if (!next) return;
    onChange(next.option.value);
    refs.current[next.index]?.focus();
  };
  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    const map: Record<string, number | 'first' | 'last'> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: 'first', End: 'last' };
    if (!(event.key in map)) return;
    event.preventDefault();
    move(index, map[event.key]);
  };
  const hasSelection = options.some(option => option.value === value);
  return (
    <div className={`ui-segmented-field ${className}`}>
      <span id={labelId} className={hideLabel ? 'sr-only' : 'ui-field__label'}>{label}</span>
      <div role="radiogroup" aria-labelledby={labelId} className="ui-segmented">
        {options.map((option, index) => {
          const checked = option.value === value;
          const focusable = checked || (!hasSelection && index === enabled[0]?.index);
          return (
            <button key={option.value} ref={node => { refs.current[index] = node; }} type="button" role="radio"
              aria-checked={checked} tabIndex={focusable ? 0 : -1} disabled={option.disabled}
              className="ui-segmented__option" onClick={() => onChange(option.value)} onKeyDown={event => onKeyDown(event, index)}>
              {option.icon && <span aria-hidden="true" className="contents">{option.icon}</span>}
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default SegmentedControl;
