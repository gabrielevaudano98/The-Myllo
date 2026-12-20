import { ChevronLeft } from 'lucide-react';
import '../styles/back-link.css';

interface BackLinkProps {
  /** Where Back goes (#41): «Preventivi», «Maria Rossi», «Home». The accessible name is the label. */
  label: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
}

/** The one textual back link of the workspace: chevron + destination name, 44px target, muted ink. */
export function BackLink({ label, onClick, disabled, className = '' }: BackLinkProps) {
  return <button type="button" className={`back-link ${className}`.trim()} onClick={onClick} disabled={disabled}>
    <ChevronLeft size={20} aria-hidden="true" />
    <span className="back-link__label">{label}</span>
  </button>;
}

export default BackLink;
