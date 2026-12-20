import React from 'react';
import { AlertTriangle, CheckCircle2, Info, WifiOff, XCircle, type LucideIcon } from 'lucide-react';
import '../../src/styles/ui.css';

export type StatusTone = 'info' | 'success' | 'warning' | 'danger' | 'offline';

export interface InlineStatusProps {
  tone?: StatusTone;
  title?: React.ReactNode;
  children?: React.ReactNode;
  /** A single recovery action (e.g. <Button variant="outline">Riprova</Button>). */
  action?: React.ReactNode;
  /**
   * Live region: `polite` → role=status, `assertive` → role=alert, `off` → static text.
   * Default: assertive for danger, polite otherwise. Mount the region before changing its text.
   */
  live?: 'polite' | 'assertive' | 'off';
  /** Text-only variant without surface, for save confirmations next to a button. */
  quiet?: boolean;
  className?: string;
  id?: string;
}

const icons: Record<StatusTone, LucideIcon> = {
  info: Info, success: CheckCircle2, warning: AlertTriangle, danger: XCircle, offline: WifiOff,
};

/** Persistent, in-context feedback (save result, offline, validation summary). Toasts are only for transient echoes. */
export const InlineStatus: React.FC<InlineStatusProps> = ({ tone = 'info', title, children, action, live, quiet, className = '', id }) => {
  const mode = live ?? (tone === 'danger' ? 'assertive' : 'polite');
  const role = mode === 'assertive' ? 'alert' : mode === 'polite' ? 'status' : undefined;
  const Icon = icons[tone];
  const visual = tone === 'offline' ? 'warning' : tone;
  return (
    <div id={id} role={role} className={`ui-status ui-status--${visual} ${quiet ? 'ui-status--quiet' : ''} ${className}`}>
      <Icon size={18} aria-hidden="true" />
      <div className="ui-status__body">
        {title && <strong className="ui-status__title">{title}</strong>}
        {children && <div>{children}</div>}
      </div>
      {action && <div className="ui-status__action">{action}</div>}
    </div>
  );
};

/** Loading placeholder for lists; hidden from assistive tech (announce loading via InlineStatus). */
export const Skeleton: React.FC<{ lines?: number; className?: string }> = ({ lines = 3, className = '' }) => (
  <div className={`ui-skeleton ${className}`} aria-hidden="true">
    {Array.from({ length: lines }, (_, index) => <span key={index} />)}
  </div>
);

export default InlineStatus;
