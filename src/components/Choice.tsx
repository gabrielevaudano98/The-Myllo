import { useId } from 'react';

/** Every answer in sight, one tap each: a filter of a list, in its side panel. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const id = useId();
  return <div className="clients__filter" role="group" aria-labelledby={id}>
    <span id={id} className="clients__filter-name">{label}</span>
    <div className="clients__choices">
      {options.map(option => <button key={option.value} type="button" className="filter-chip" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}</button>)}
    </div>
  </div>;
}
