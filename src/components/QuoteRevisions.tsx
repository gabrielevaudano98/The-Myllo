// Slot `quote-revisions` (docs/UI-SLOTS-004.md, #56). Presentation only: data in, callbacks out.
// QuoteRevisions sits in the send step, RevisionEditNotice in the editor header. A revision is born when the
// quote is sent: on screen it is a «versione inviata», with no picker of versions to work on.
import React, { useId, useState } from 'react';
import { ChevronDown, FileText } from 'lucide-react';
import { Button, InlineStatus, Skeleton } from '../../components/ui';
import { formatMoney } from '../domain/format';
import { formatDay, romeDate, type QuoteStatusView } from '../domain/quoteLifecycle';
import type { SendChannel } from '../domain/revisionSnapshot';

export type { SendChannel };

export interface QuoteRevisionItem {
  id: string;
  revisionNo: number;
  sentAt: string;
  channel: SendChannel;
  /** Identifier printed on the PDF (provisional when sent offline before the first sync). */
  printedRef: string;
  numberPending: boolean;
  netCents: number;
  grossCents: number | null;
  /** «IVA 10% inclusa», «IVA esclusa», «Senza IVA – forfettario». */
  vatLabel: string;
  hasStoredPdf: boolean;
  acceptedByClient?: boolean;
  /** Shown only when the company has at least two members. */
  sentByName?: string;
}

export interface QuoteRevisionsProps {
  revisions: QuoteRevisionItem[] | 'loading' | 'offline' | 'error' | null;
  showAuthor: boolean;
  onOpenPdf: (revisionId: string) => void;
  onRetry?: () => void;
  /**
   * Lazy loading (addition to the slot contract): known number of sent revisions while the list
   * itself is not loaded (`revisions` null). The disclosure shows «Versioni inviate (n)» and calls
   * `onOpen` the first time it is opened. Without it, null renders nothing.
   */
  count?: number;
  onOpen?: () => void;
  /** Open on first render (visual fixtures). */
  defaultOpen?: boolean;
  /** For tests and visual fixtures. */
  now?: Date | number;
}

const CHANNEL_LABEL: Record<SendChannel, string> = {
  email: 'Email', whatsapp: 'WhatsApp', link: 'Link', pdf: 'PDF', manual: 'segnata a mano',
};

function amount(item: QuoteRevisionItem) {
  const cents = item.grossCents ?? item.netCents;
  return `${formatMoney(cents / 100)} ${item.vatLabel}`.trim();
}

const RevisionRow: React.FC<{ item: QuoteRevisionItem; showAuthor: boolean; onOpenPdf: (id: string) => void; now?: Date | number }> = ({ item, showAuthor, onOpenPdf, now }) => {
  const day = formatDay(romeDate(item.sentAt), now);
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink">
          Versione {item.revisionNo}
          <span className="font-normal text-ink-muted"> · Inviata il {day} · {CHANNEL_LABEL[item.channel] ?? item.channel}</span>
        </p>
        <p className="text-sm text-ink-muted">
          <span className="tabular-nums text-ink">{amount(item)}</span>
          {item.numberPending && <> · inviata senza numero (offline), sul PDF «{item.printedRef}»</>}
          {item.acceptedByClient && <> · <span className="font-semibold text-success">Accettata dal cliente</span></>}
          {showAuthor && item.sentByName && <> · da {item.sentByName}</>}
        </p>
      </div>
      <Button variant="ghost" iconStart={<FileText size={18} aria-hidden="true" />} onClick={() => onOpenPdf(item.id)}
        aria-label={`Apri PDF della versione ${item.revisionNo}`}>
        Apri PDF
      </Button>
    </li>
  );
};

export const QuoteRevisions: React.FC<QuoteRevisionsProps> = ({ revisions, showAuthor, onOpenPdf, onRetry, count, onOpen, defaultOpen = false, now }) => {
  const [open, setOpen] = useState(defaultOpen);
  const [requested, setRequested] = useState(false);
  const panelId = useId();

  const list = Array.isArray(revisions) ? revisions : null;
  const known = list ? list.length : count ?? 0;
  // Nothing to show: never an empty title.
  if (revisions === null && !(count && count > 0)) return null;
  if (list && list.length === 0) return null;

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !requested && onOpen) { setRequested(true); onOpen(); }
  };

  return (
    <section aria-label="Versioni inviate">
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={toggle}
        className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-md px-1 text-left text-base font-semibold text-ink hover:bg-sunken focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-focus">
        <span>Versioni inviate{known > 0 ? ` (${known})` : ''}</span>
        <ChevronDown aria-hidden="true" size={20} className={`transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>
      <div id={panelId} hidden={!open} className="px-1">
        {open && (revisions === 'loading' || (revisions === null && requested)) && (
          <>
            <InlineStatus tone="info" quiet>Carico le versioni inviate…</InlineStatus>
            <Skeleton lines={2} className="mt-2" />
          </>
        )}
        {open && revisions === 'offline' && (
          <InlineStatus tone="offline" quiet>Le versioni inviate si aprono quando torni online.</InlineStatus>
        )}
        {open && revisions === 'error' && (
          <InlineStatus tone="danger" title="Non riesco a caricare le versioni inviate"
            action={onRetry ? <Button variant="outline" onClick={onRetry}>Riprova</Button> : undefined}>
            Controlla la connessione e riprova.
          </InlineStatus>
        )}
        {open && list && (
          <ul className="divide-y divide-line">
            {list.map(item => <RevisionRow key={item.id} item={item} showAuthor={showAuthor} onOpenPdf={onOpenPdf} now={now} />)}
          </ul>
        )}
      </div>
    </section>
  );
};

export interface RevisionEditNoticeProps {
  /** null or unsentChanges false → nothing. */
  view: Pick<QuoteStatusView, 'status' | 'sentAt' | 'lastSentRevisionNo' | 'unsentChanges'> | null;
  /** true when the customer accepted a revision and there are changes in progress. */
  acceptedWhileEditing?: boolean;
  /** For tests and visual fixtures. */
  now?: Date | number;
}

/** Header notice for a sent quote being edited: the customer still has the last sent revision. */
export const RevisionEditNotice: React.FC<RevisionEditNoticeProps> = ({ view, acceptedWhileEditing, now }) => {
  if (!view || !view.unsentChanges || view.status === 'draft') return null;
  const sent = view.lastSentRevisionNo ?? 1;
  if (acceptedWhileEditing || view.status === 'accepted') {
    return (
      <InlineStatus tone="warning">
        Il cliente ha accettato la versione {sent}. Le modifiche che fai adesso sono da mandargli di nuovo.
      </InlineStatus>
    );
  }
  const when = view.sentAt ? ` il ${formatDay(romeDate(view.sentAt), now)}` : '';
  return (
    <InlineStatus tone="warning">
      Già inviato{when}. Il cliente ha ancora la versione {sent}: per fargli avere le modifiche invia di nuovo.
    </InlineStatus>
  );
};

export default QuoteRevisions;
