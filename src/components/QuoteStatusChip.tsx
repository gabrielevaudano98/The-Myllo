// Slot `quote-status` (docs/UI-SLOTS-004.md, #52). Presentation only: data in, callbacks out.
// Not mounted yet: P3-A mounts it in the editor header and in quote rows.
import React, { useState } from 'react';
import { ChevronDown, CircleCheck, CircleX, PencilLine, Send } from 'lucide-react';
import { Button, Dialog, Menu, type MenuItem } from '../../components/ui';
import { ACTION_TARGET, REJECT_REASONS, statusLabel, statusTone, statusWord, type QuoteStatusView, type RejectReason, type StatusAction } from '../domain/quoteLifecycle';

export type { QuoteStatusView, RejectReason };

export interface QuoteStatusChipProps {
  /** null = server without migration 0005: renders nothing. */
  view: QuoteStatusView | null;
  size?: 'sm' | 'md';
  /** One word, for narrow rows: «Inviato» instead of «Inviato · 5 giorni fa». */
  short?: boolean;
  /** Absent = read only (list rows, reserved viewer role). */
  onMark?: (action: StatusAction, reason?: RejectReason) => void;
  /** «Inviato» on a draft: asks first, and keeps the version that was sent. Absent = only the state changes. */
  onMarkSent?: () => void;
  disabled?: boolean;
  /** For tests and visual fixtures. */
  now?: Date | number;
}

const STATES: readonly { action: StatusAction; label: string; icon: typeof Send }[] = [
  { action: 'draft', label: 'Bozza', icon: PencilLine },
  { action: 'send', label: 'Inviato', icon: Send },
  { action: 'accept', label: 'Accettato', icon: CircleCheck },
  { action: 'reject', label: 'Rifiutato', icon: CircleX },
];

// Mai solo colore: il testo dice sempre lo stato. Toni dai token semantici (chiaro e scuro).
const TONES: Record<ReturnType<typeof statusTone>, string> = {
  neutral: 'bg-sunken text-ink border-line',
  primary: 'bg-selected text-primary border-primary',
  success: 'bg-success-surface text-success border-success',
  attention: 'bg-warning-surface text-ink border-warning',
};

function chipClass(view: QuoteStatusView, size: 'sm' | 'md') {
  const base = 'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-semibold tabular-nums';
  const dims = size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm';
  return `${base} ${dims} ${TONES[statusTone(view)]}`;
}

export const QuoteStatusChip: React.FC<QuoteStatusChipProps> = ({ view, size = 'md', short = false, onMark, onMarkSent, disabled, now }) => {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<RejectReason | null>(null);
  if (!view) return null;

  const label = short ? statusWord(view) : statusLabel(view, now);
  const archivedNote = view.archived ? <span className="font-normal text-ink-muted">· fuori lista</span> : null;
  const interactive = !!onMark && !disabled;

  if (!interactive) {
    return (
      <span className={chipClass(view, size)} data-status={view.expired ? 'expired' : view.status}>
        <span>{label}</span>{archivedNote}
      </span>
    );
  }

  // Only the states, always all four: everything else about the quote is in «Altre azioni».
  const choose = (action: StatusAction) => {
    if (ACTION_TARGET[action] === view.status) return;
    if (action === 'reject') { setReason(null); setRejecting(true); }
    else if (action === 'send' && view.status === 'draft' && onMarkSent) onMarkSent();
    else onMark!(action);
  };
  const items = STATES.map(({ action, label: name, icon: Icon }): MenuItem => ({
    id: action, label: name, group: 'Cambia stato', icon: <Icon size={18} />, checked: ACTION_TARGET[action] === view.status, onSelect: () => choose(action),
  }));

  const confirmReject = () => { setRejecting(false); onMark?.('reject', reason ?? undefined); };

  return (
    <>
      <Menu
        label="Stato del preventivo"
        align="start"
        items={items}
        trigger={(
          <span className={chipClass(view, size)} data-status={view.expired ? 'expired' : view.status}>
            <span>{label}</span>{archivedNote}
            <ChevronDown aria-hidden="true" size={size === 'sm' ? 14 : 16} />
          </span>
        )}
      />
      <Dialog
        open={rejecting}
        onClose={() => setRejecting(false)}
        title="Segnare come rifiutato?"
        description="Il motivo è facoltativo: con il tempo ti dice cosa fa perdere i lavori."
        variant="sheet"
        footer={(
          <>
            <Button variant="outline" onClick={() => setRejecting(false)}>Annulla</Button>
            <Button onClick={confirmReject}>Segna come rifiutato</Button>
          </>
        )}
      >
        <div role="group" aria-label="Motivo del rifiuto (facoltativo)" className="flex flex-wrap gap-2">
          {REJECT_REASONS.map(option => (
            <button
              key={option.id}
              type="button"
              aria-pressed={reason === option.id}
              onClick={() => setReason(current => current === option.id ? null : option.id)}
              className={`min-h-[44px] rounded-full border px-4 text-sm font-medium focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-focus ${
                reason === option.id ? 'border-primary bg-selected text-primary' : 'border-line bg-surface text-ink hover:bg-sunken'}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </Dialog>
    </>
  );
};

export default QuoteStatusChip;
