// Acceptance wording shown to the customer (ADR 0013 §7–§8). Versioned: each acceptance stores the
// version it was given, so a later change of wording never rewrites what a customer agreed to.
// The final legal text is approved by the owner with their adviser: change the version with the text.
export const CONSENT_VERSION = 'acc-2026-12-a';

export type PublicLang = 'it' | 'en';

export const CONSENT_TEXT: Record<PublicLang, { checkbox: string; notice: string }> = {
  it: {
    checkbox: 'Ho letto il preventivo e le condizioni indicate.',
    notice: 'L’accettazione online conferma la proposta; non è una firma digitale. Restano valide le condizioni del preventivo.',
  },
  en: {
    checkbox: 'I have read the quote and the stated conditions.',
    notice: 'Accepting online confirms the proposal; it is not a digital signature. The conditions of the quote still apply.',
  },
};
