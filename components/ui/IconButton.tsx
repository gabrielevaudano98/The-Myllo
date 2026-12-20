import React from 'react';
import { buttonClass, type ButtonSize } from './Button';

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  /** Required accessible name (Italian, verb first: "Chiudi", "Elimina stanza"). */
  label: string;
  icon: React.ReactNode;
  variant?: 'ghost' | 'outline' | 'secondary' | 'primary' | 'danger';
  size?: ButtonSize;
}

/** Square 44×44 (48 with size="lg") icon-only button. The icon is decorative; `label` names it. */
export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(({
  label, icon, variant = 'ghost', size = 'md', className = '', type = 'button', ...props
}, ref) => (
  <button ref={ref} type={type} aria-label={label} className={buttonClass(variant, size, false, `myllo-button--icon ${className}`)} {...props}>
    <span aria-hidden="true" className="contents">{icon}</span>
  </button>
));
IconButton.displayName = 'IconButton';

export default IconButton;
