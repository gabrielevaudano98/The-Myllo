import React from 'react';
import '../../src/styles/ui.css';

export interface SwitchProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'type'> {
  /** What it does when on: read well with «attivo» after it. */
  label: string;
  checked: boolean;
  /** Saving: the choice shows already, further presses wait. */
  busy?: boolean;
  onChange: (checked: boolean) => void;
}

/** One thing on or off, applied at once (APG switch). Never inside a form with its own «Salva». */
export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(({ label, checked, busy, onChange, className = '', ...props }, ref) => (
  <button ref={ref} type="button" role="switch" aria-checked={checked} aria-label={label} aria-busy={busy || undefined}
    className={`ui-switch ${className}`} onClick={() => { if (!busy) onChange(!checked); }} {...props}>
    <span className="ui-switch__track" aria-hidden="true"><span className="ui-switch__thumb" /></span>
  </button>
));
Switch.displayName = 'Switch';

export default Switch;
