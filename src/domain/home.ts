// Operational home (#42): pure selectors over the local archive. No invented facts:
// everything shown on the home is derived from the account's own data.
import type { Client, ClientInfo, Quote } from '../../types';
import { compareQuotesNewest } from './quote.ts';

export interface QuoteEntry { client: ClientInfo; quote: Quote }

/** «Buongiorno» 5–13, «Buon pomeriggio» 13–18, «Buonasera» otherwise (local time). */
export function greeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 13) return 'Buongiorno';
  if (hour >= 13 && hour < 18) return 'Buon pomeriggio';
  return 'Buonasera';
}

/** H1 of the home: greeting plus the company name from the profile, if any. */
export function homeHeadline(companyName: string | undefined, now: Date = new Date()): string {
  const name = (companyName || '').trim();
  return name ? `${greeting(now)}, ${name}` : greeting(now);
}

export function allQuotes(clients: readonly Client[]): QuoteEntry[] {
  return clients.flatMap(({ info, quotes }) => quotes.map(quote => ({ client: info, quote })));
}

/** Newest quotes first (document date, then creation instant, then id). */
export function recentQuotes(clients: readonly Client[], limit = 5): QuoteEntry[] {
  return allQuotes(clients).sort((a, b) => compareQuotesNewest(a.quote, b.quote)).slice(0, limit);
}

const clientActivity = ({ info, quotes }: Client) => Math.max(
  Date.parse(info.createdAt || '') || 0,
  ...quotes.map(quote => Date.parse(quote.createdAt || '') || 0),
);

/** Clients with the most recent activity (creation or latest quote). */
export function recentClients(clients: readonly Client[], limit = 4): Client[] {
  return [...clients].sort((a, b) => clientActivity(b) - clientActivity(a) || (a.info.id < b.info.id ? -1 : 1)).slice(0, limit);
}

/**
 * The quote to resume: the last one opened on this device for this account,
 * if it still exists, otherwise the newest one.
 */
export function pickResume(clients: readonly Client[], lastOpenedId: string | null): QuoteEntry | null {
  const entries = allQuotes(clients);
  if (!entries.length) return null;
  if (lastOpenedId) {
    const last = entries.find(entry => entry.quote.id === lastOpenedId);
    if (last) return last;
  }
  return entries.sort((a, b) => compareQuotesNewest(a.quote, b.quote))[0];
}

export type OnboardingStepId = 'profile' | 'client' | 'quote';
export interface OnboardingStep { id: OnboardingStepId; done: boolean; optional: boolean }

export function onboardingSteps(input: { profileComplete: boolean; clients: readonly Client[] }): OnboardingStep[] {
  const hasQuote = input.clients.some(client => client.quotes.length > 0);
  return [
    { id: 'profile', done: input.profileComplete, optional: true },
    { id: 'client', done: input.clients.length > 0, optional: false },
    { id: 'quote', done: hasQuote, optional: false },
  ];
}

/** The light checklist shows until every step is done or the user hides it. Never blocking. */
export const showOnboarding = (steps: readonly OnboardingStep[], dismissed: boolean) =>
  !dismissed && steps.some(step => !step.done);

// Device-local preferences, scoped by account. Only opaque IDs and flags:
// no document data is kept in localStorage.
const lastQuoteKey = (userId: string) => `myllo:last-quote:${userId}`;
const onboardingKey = (userId: string) => `myllo:onboarding-hidden:${userId}`;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const storage = (): StorageLike | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

export function readLastQuote(userId: string | null, store: StorageLike | null = storage()): string | null {
  if (!userId || !store) return null;
  try { return store.getItem(lastQuoteKey(userId)); } catch { return null; }
}
export function rememberLastQuote(userId: string | null, quoteId: string, store: StorageLike | null = storage()) {
  if (!userId || !store) return;
  try { store.setItem(lastQuoteKey(userId), quoteId); } catch { /* private mode: resume falls back to newest */ }
}
export function readOnboardingHidden(userId: string | null, store: StorageLike | null = storage()): boolean {
  if (!userId || !store) return false;
  try { return store.getItem(onboardingKey(userId)) === '1'; } catch { return false; }
}
export function persistOnboardingHidden(userId: string | null, hidden: boolean, store: StorageLike | null = storage()) {
  if (!userId || !store) return;
  try { if (hidden) store.setItem(onboardingKey(userId), '1'); else store.removeItem(onboardingKey(userId)); } catch { /* ignore */ }
}
