// Slot `quote-status` (docs/UI-SLOTS-004.md, #52). Presentation only: data in, callbacks out.
// Not mounted yet: P3-A mounts it in the editor header and in quote rows.
import React, { useState } from 'react';
import { Archive, ArchiveRestore, BellRing, CalendarClock, Check, ChevronDown, PencilLine, Send, X } from 'lucide-react';
import { Button, Dialog, Menu, type MenuItem } from '../../components/ui';
import { availableActions, REJECT_REASONS, statusLabel, statusTone, statusWord, type QuoteStatusView, type RejectReason, type StatusAction } from '../domain/quoteLifecycle';

export type { QuoteStatusView, RejectReason };

export interface QuoteStatusChipProps {
  /** null = server without migration 0005: renders nothing. */
  view: QuoteStatusView | null;
  size?: 'sm' | 'md';
  /** One word, for narrow rows: «Inviato» instead of «Inviato · 5 giorni fa». */
  short?: boolean;
  /** Absent = read only (list rows, reserved viewer role). */
  onMark?: (action: StatusAction, reason?: RejectReason) => void;
  /** «Segna come inviato»: the quote left the device some other way (printed, handed over). */
  onMarkSent?: () => void;
  /** «Ricordami di richiamare»: only for a sent quote. */
  onRemind?: () => void;
  onRenew?: () => void;
  onArchive?: (archived: boolean) => void;
  disabled?: boolean;
  /** For tests and visual fixtures. */
  now?: Date | number;
}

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

export const QuoteStatusChip: React.FC<QuoteStatusChipProps> = ({ view, size = 'md', short = false, onMark, onMarkSent, onRemind, onRenew, onArchive, disabled, now }) => {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState<RejectReason | null>(null);
  if (!view) return null;

  const label = short ? statusWord(view) : statusLabel(view, now);
  const archivedNote = view.archived ? <span className="font-normal text-ink-muted">· fuori lista</span> : null;
  const interactive = !!(onMark || onMarkSent || onRemind || onRenew || onArchive) && !disabled;

  if (!interactive) {
    return (
      <span className={chipClass(view, size)} data-status={view.expired ? 'expired' : view.status}>
        <span>{label}</span>{archivedNote}
      </span>
    );
  }

  const items: MenuItem[] = [];
  if (onMarkSent && (view.status === 'draft' || view.unsentChanges)) {
    items.push({ id: 'sent', label: view.status === 'draft' ? 'Segna come inviato' : 'Segna inviata la versione nuova', icon: <Send size={18} />, onSelect: onMarkSent });
  }
  for (const action of availableActions(view)) {
    if (action === 'accept' && onMark) items.push({ id: 'accept', label: 'Segna come accettato', icon: <Check size={18} />, onSelect: () => onMark('accept') });
    if (action === 'reject' && onMark) items.push({ id: 'reject', label: 'Segna come rifiutato', icon: <X size={18} />, onSelect: () => { setReason(null); setRejecting(true); } });
    // From a draft «Segna come inviato» above also keeps the version that was sent.
    if (action === 'send' && onMark && !(onMarkSent && view.status === 'draft')) items.push({ id: 'send', label: 'Riporta a «Inviato»', icon: <Send size={18} />, onSelect: () => onMark('send') });
    if (action === 'draft' && onMark) items.push({ id: 'draft', label: 'Riporta a bozza', icon: <PencilLine size={18} />, onSelect: () => onMark('draft') });
    if (action === 'reject' && view.status === 'sent' && onRemind) items.push({ id: 'remind', label: 'Ricordami di richiamare', icon: <BellRing size={18} />, onSelect: onRemind });
    if (action === 'renew' && onRenew) items.push({ id: 'renew', label: 'Rinnova validità', icon: <CalendarClock size={18} />, onSelect: onRenew });
    if (action === 'archive' && onArchive) items.push({ id: 'archive', label: 'Togli dalla lista', icon: <Archive size={18} />, onSelect: () => onArchive(true), separated: items.length > 0 });
    if (action === 'unarchive' && onArchive) items.push({ id: 'unarchive', label: 'Rimetti in lista', icon: <ArchiveRestore size={18} />, onSelect: () => onArchive(false), separated: items.length > 0 });
  }
  if (!items.length) {
    return <span className={chipClass(view, size)} data-status={view.expired ? 'expired' : view.status}><span>{label}</span>{archivedNote}</span>;
  }

  const confirmReject = () => { setRejecting(false); onMark?.('reject', reason ?? undefined); };

  return (
    <>
      <Menu
        label={`Stato del preventivo: ${label}. Cambia stato`}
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
