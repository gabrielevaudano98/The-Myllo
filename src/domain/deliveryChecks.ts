import { QuoteType, type ClientInfo, type CompanySettings, type Quote } from '../../types.ts';
import { missingCompanyProfile } from './companyContact.ts';
import { discountError } from './quote.ts';
import { roomPricingIssues } from './roomLines.ts';

/** Where "Vai al campo" leads: the editor field that fixes the problem. */
export type DeliveryTarget = 'works' | 'discount' | 'room' | 'client-email' | 'company-profile';

export interface DeliveryIssue {
  id: string;
  /** error: blocks the PDF; warning: optional, never blocks saving or downloading. */
  severity: 'error' | 'warning';
  message: string;
  target: DeliveryTarget;
  roomId?: string;
}

export interface DeliveryChecks {
  errors: DeliveryIssue[];
  warnings: DeliveryIssue[];
  /** PDF download/preview allowed: no errors. Email address is not required. */
  canDownload: boolean;
  /** Email can be sent only with a valid recipient on top of a downloadable document. */
  canSend: boolean;
}

export const normalizeEmail = (email?: string | null) => (email ?? '').trim();
/** Pragmatic check: one @, no spaces, a dot in the domain. */
export const isValidEmail = (email?: string | null) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(normalizeEmail(email));

export interface DeliveryInput {
  quote: Quote;
  client: Pick<ClientInfo, 'email'>;
  company: Partial<CompanySettings>;
  /** Raw discount field text when it fails to parse as a number. */
  discountTextError?: string | null;
}

const hasWork = (quote: Quote) =>
  quote.type === QuoteType.INTERNI ? (quote.rooms ?? []).length > 0 : (quote.workItems ?? []).length > 0;

export function deliveryChecks({ quote, client, company, discountTextError }: DeliveryInput): DeliveryChecks {
  const errors: DeliveryIssue[] = [];
  const warnings: DeliveryIssue[] = [];

  if (!hasWork(quote)) {
    errors.push({
      id: 'empty', severity: 'error', target: 'works',
      message: quote.type === QuoteType.INTERNI ? 'Il preventivo non contiene ambienti.' : 'Il preventivo non contiene lavorazioni.',
    });
  }
  if (quote.type === QuoteType.INTERNI) {
    for (const room of quote.rooms ?? []) {
      roomPricingIssues(room).forEach((issue, index) => errors.push({
        id: `room:${room.id}:${index}`, severity: 'error', target: 'room', roomId: room.id,
        message: `${room.name ? `${room.name}: ` : ''}${issue}`,
      }));
    }
  }
  const discount = discountTextError ?? discountError(quote);
  if (discount) errors.push({ id: 'discount', severity: 'error', target: 'discount', message: discount });

  const email = normalizeEmail(client.email);
  if (!email) {
    warnings.push({ id: 'client-email', severity: 'warning', target: 'client-email',
      message: 'Il cliente non ha un’email: puoi salvare e scaricare il PDF, ma non inviarlo.' });
  } else if (!isValidEmail(email)) {
    warnings.push({ id: 'client-email', severity: 'warning', target: 'client-email',
      message: `L’indirizzo email del cliente non sembra valido (${email}): correggilo per poter inviare il PDF.` });
  }
  const profile = missingCompanyProfile({ ...company });
  if (profile.length) {
    warnings.push({ id: 'company-profile', severity: 'warning', target: 'company-profile',
      message: `Profilo aziendale incompleto (${profile.join(', ')}): il PDF avrà contatti mancanti.` });
  }

  const canDownload = errors.length === 0;
  return { errors, warnings, canDownload, canSend: canDownload && isValidEmail(email) };
}
