import React from 'react';
import { Loader2 } from 'lucide-react';
import '../../src/styles/ui.css';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'danger-solid';
export type ButtonSize = 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual role. One `primary` per view; `danger` for destructive, `danger-solid` only in a confirm dialog. */
  variant?: ButtonVariant;
  /** `md` = 44px minimum (default), `lg` = 52px for the main action on mobile. */
  size?: ButtonSize;
  fullWidth?: boolean;
  /** Shows a spinner, sets aria-busy and blocks repeat taps; the label stays visible. */
  loading?: boolean;
  iconStart?: React.ReactNode;
  iconEnd?: React.ReactNode;
}

export const buttonClass = (variant: ButtonVariant = 'primary', size: ButtonSize = 'md', fullWidth = false, extra = '') =>
  ['myllo-button', `myllo-button--${variant}`, size === 'lg' ? 'myllo-button--lg' : '', fullWidth ? 'myllo-button--block w-full' : '', extra]
    .filter(Boolean).join(' ');

/** Canonical Myllo button (#36). `components/Button.tsx` re-exports it for older imports. */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({
  children, variant = 'primary', size = 'md', fullWidth = false, loading = false, iconStart, iconEnd,
  className = '', type = 'button', disabled, ...props
}, ref) => (
  <button ref={ref} type={type} className={buttonClass(variant, size, fullWidth, className)}
    disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
    {loading ? <Loader2 aria-hidden="true" size={18} className="ui-spinner" /> : iconStart}
    {children}
    {iconEnd}
  </button>
));
Button.displayName = 'Button';

export default Button;
