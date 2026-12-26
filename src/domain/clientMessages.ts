// Ready texts for «Scrivi»: the messages a decorator sends most, already about the right quote. Pure.
// They are a start: the text is edited before WhatsApp or the email app opens, and nothing is sent from here.
import { formatDay, romeDate } from './quoteLifecycle.ts';
import type { ClientState } from './clientPipeline.ts';

export type MessageId = 'answer' | 'start' | 'visit' | 'arriving' | 'thanks' | 'free';
export interface ReadyMessage { id: MessageId; label: string; subject: string; text: string }

export interface MessageInput {
  /** Absent: nothing is known about the quotes, so no message mentions one. */
  state?: ClientState | null;
  quoteTitle?: string | null;
  sentAt?: string | null;
  address?: string | null;
  companyName?: string | null;
}

/** The one that fits the moment comes first; «Scrivi tu» is always the last. */
export function readyMessages({ state, quoteTitle, sentAt, address, companyName }: MessageInput, now: Date | number = Date.now()): ReadyMessage[] {
  const company = companyName?.trim();
  const sign = company ? `\n\n${company}` : '';
  const title = quoteTitle?.trim();
  const quote = title ? `il preventivo «${title}»` : 'il preventivo';
  const sent = sentAt && !Number.isNaN(Date.parse(sentAt)) ? ` che le ho inviato il ${formatDay(romeDate(sentAt), now)}` : ' che le ho inviato';
  const about = title ? `Preventivo «${title}»` : 'Preventivo';
  const all: Record<MessageId, ReadyMessage> = {
    answer: { id: 'answer', label: 'Chiedi una risposta', subject: about, text: `Buongiorno, le scrivo per ${quote}${sent}. Ha avuto modo di guardarlo? Se ha domande sono a disposizione.${sign}` },
    start: { id: 'start', label: 'Concorda l’inizio', subject: about, text: `Buongiorno, grazie per aver accettato ${quote}. Quando le andrebbe bene iniziare i lavori?${sign}` },
    visit: { id: 'visit', label: 'Fissa un sopralluogo', subject: 'Sopralluogo', text: `Buongiorno, per preparare il preventivo vorrei passare a vedere il lavoro. Quale giorno le andrebbe bene?${sign}` },
    arriving: { id: 'arriving', label: 'Sto arrivando', subject: 'Sto arrivando', text: `Buongiorno, sto arrivando${address?.trim() ? ` in ${address.trim()}` : ''}. A tra poco.${sign}` },
    thanks: { id: 'thanks', label: 'Ringrazia', subject: 'Grazie', text: `Buongiorno, grazie per averci scelto. Se il lavoro le è piaciuto, ci fa piacere se parla di noi a chi conosce.${sign}` },
    free: { id: 'free', label: 'Scrivi tu', subject: '', text: '' },
  };
  const order: MessageId[] = state === 'call' || state === 'waiting' ? ['answer', 'visit', 'arriving']
    : state === 'accepted' ? ['start', 'arriving', 'thanks']
      : state === 'none' || state === 'draft' ? ['visit', 'arriving']
        : ['visit', 'arriving', 'thanks'];
  return [...order, 'free' as const].map(id => all[id]);
}

export const mailtoMessage = (email: string, subject: string, text: string): string => {
  const query = [subject.trim() && `subject=${encodeURIComponent(subject.trim())}`, text.trim() && `body=${encodeURIComponent(text.trim())}`].filter(Boolean).join('&');
  return `mailto:${email.trim()}${query ? `?${query}` : ''}`;
};
