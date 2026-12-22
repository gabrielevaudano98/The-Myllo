// Email delivery history of a quote (#60): pure view helpers for DeliveryTimeline and the Home list.
// Rows come from public.quote_deliveries (no address is stored: it is masked from the client record).

export type DeliveryState = 'sending' | 'delivered' | 'bounced' | 'failed';

export interface DeliveryRow {
  id: string;
  quote_id: string;
  status: 'accepted' | 'delivered' | 'delayed' | 'bounced' | 'complained' | 'failed';
  delivery_reason?: string | null;
  created_at: string;
  last_event_at?: string | null;
}

export interface DeliveryEvent {
  id: string;
  /** Masked address, e.g. «mario@…». */
  to: string;
  /** When the email was sent (ISO). */
  at: string;
  /** When the outcome was reported (ISO). */
  outcomeAt?: string;
  state: DeliveryState;
  reason?: string;
}

const REASONS: Record<string, string> = {
  invalid_address: 'indirizzo inesistente',
  mailbox_full: 'casella piena',
  suppressed: 'indirizzo bloccato dopo un errore precedente',
  temporary: 'problema temporaneo del destinatario',
};

const STATES: Record<DeliveryRow['status'], DeliveryState> = {
  accepted: 'sending', delayed: 'sending', delivered: 'delivered', complained: 'delivered', bounced: 'bounced', failed: 'failed',
};

export const maskEmail = (email: string): string => {
  const local = email.trim().split('@')[0];
  return local ? `${local}@…` : 'il cliente';
};

/** Newest first. */
export function toDeliveryEvents(rows: readonly DeliveryRow[], clientEmail: string): DeliveryEvent[] {
  return [...rows].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).map(row => {
    const reason = row.status === 'complained' ? 'segnalata come spam'
      : row.status === 'delayed' ? 'in ritardo'
      : REASONS[row.delivery_reason ?? ''];
    return {
      id: row.id, to: maskEmail(clientEmail), at: row.created_at, state: STATES[row.status] ?? 'sending',
      ...(row.last_event_at ? { outcomeAt: row.last_event_at } : {}),
      ...(reason ? { reason } : {}),
    };
  });
}

/** Quotes whose LAST send did not arrive: a later successful resend clears them. */
export function undeliveredQuoteIds(rows: readonly DeliveryRow[]): string[] {
  const latest = new Map<string, DeliveryRow>();
  for (const row of rows) {
    const seen = latest.get(row.quote_id);
    if (!seen || Date.parse(row.created_at) > Date.parse(seen.created_at)) latest.set(row.quote_id, row);
  }
  return [...latest.values()].filter(row => row.status === 'bounced' || row.status === 'failed').map(row => row.quote_id);
}

/** Home «Da fare»; null when there is nothing to say. */
export const undeliveredLabel = (count: number): string | null =>
  count <= 0 ? null : count === 1 ? '1 email non consegnata' : `${count} email non consegnate`;
