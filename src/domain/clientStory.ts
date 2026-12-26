// «Storia» of a customer: what already happened, from the facts recorded with quotes, sends and tasks.
// Pure: no storage, no network, no new data. What is still to do is said elsewhere in the sheet.
import type { Client, ClientNote, Quote } from '../../types';
import type { PipelineData } from './clientPipeline.ts';
import type { DeliveryRow } from './delivery.ts';
import { quoteDay } from './quoteArchive.ts';
import { quoteLabel } from './quote.ts';
import { REJECT_REASONS, romeDate } from './quoteLifecycle.ts';

export type StoryKind = 'client' | 'quote' | 'sent' | 'undelivered' | 'accepted' | 'rejected' | 'task';
export interface StoryEvent {
  id: string;
  kind: StoryKind;
  /** YYYY-MM-DD, Italian day. */
  on: string;
  text: string;
  /** The quote or the task it is about. */
  about?: string;
  quoteId?: string;
}

// Within one day, the later step comes first.
const ORDER: readonly StoryKind[] = ['task', 'accepted', 'rejected', 'undelivered', 'sent', 'quote', 'client'];

const dayOf = (at: string | null | undefined): string | null => at && !Number.isNaN(Date.parse(at)) ? romeDate(at) : null;
const createdOn = (quote: Quote): string | null => {
  const day = quoteDay(quote);
  return day ? new Date(day).toISOString().slice(0, 10) : null;
};

/** Newest first. `data` null = states unknown or hidden: only what the documents themselves say. */
export function clientStory(client: Pick<Client, 'info' | 'quotes'>, data: (PipelineData & { deliveries?: readonly DeliveryRow[] }) | null, notes: readonly ClientNote[] = []): StoryEvent[] {
  const events: StoryEvent[] = [];
  const add = (on: string | null, event: Omit<StoryEvent, 'on'>) => { if (on) events.push({ ...event, on }); };

  add(dayOf(client.info.createdAt), { id: 'client', kind: 'client', text: 'Cliente aggiunto' });
  for (const quote of client.quotes) {
    const about = quote.subject?.trim() || `Preventivo ${quoteLabel(quote)}`;
    const base = { about, quoteId: quote.id };
    add(createdOn(quote), { id: `quote:${quote.id}`, kind: 'quote', text: 'Preventivo creato', ...base });
    const record = data?.records.get(quote.id);
    if (!record || record.status === 'draft') continue;
    add(dayOf(record.lastSentAt), { id: `sent:${quote.id}`, kind: 'sent', text: (record.lastSentRevisionNo ?? 1) > 1 ? 'Preventivo inviato di nuovo' : 'Preventivo inviato', ...base });
    if (record.status === 'sent') continue;
    const accepted = record.status === 'accepted';
    const reason = REJECT_REASONS.find(item => item.id === record.rejectReason)?.label.toLocaleLowerCase('it-IT');
    add(dayOf(record.statusChangedAt), {
      id: `outcome:${quote.id}`, kind: accepted ? 'accepted' : 'rejected', ...base,
      text: `${accepted ? 'Accettato' : 'Rifiutato'}${record.statusBy === 'client' ? ' dal cliente' : ''}${!accepted && reason ? `: ${reason}` : ''}`,
    });
  }
  const own = new Map(client.quotes.map(quote => [quote.id, quote]));
  for (const row of data?.deliveries ?? []) {
    const quote = own.get(row.quote_id);
    if (!quote || (row.status !== 'bounced' && row.status !== 'failed')) continue;
    add(dayOf(row.last_event_at ?? row.created_at), { id: `email:${row.id}`, kind: 'undelivered', text: 'Email non arrivata', about: quote.subject?.trim() || `Preventivo ${quoteLabel(quote)}`, quoteId: quote.id });
  }
  for (const note of notes) {
    if (note.kind === 'task' && note.doneAt && note.text.trim()) add(dayOf(note.doneAt), { id: `task:${note.id}`, kind: 'task', text: 'Attività fatta', about: note.text.trim() });
  }
  return events.sort((a, b) => b.on.localeCompare(a.on) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.id.localeCompare(b.id));
}
