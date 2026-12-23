// Data processing agreement between the company (controller) and whoever runs Myllo (processor), GDPR
// art. 28. It refers to the EU standard clauses of decision (EU) 2021/915 and fills their annexes.
// DRAFT for internal testing: the processor's legal details are missing and a lawyer has not approved it.
// Any change of wording needs a new AGREEMENT_VERSION: every Titolare is then asked again.
import { AGREEMENT_VERSION } from '../domain/clientLinkRules.ts';

export interface AgreementSection { title: string; items: string[] }

export const AGREEMENT_CLAUSES_URL = 'https://eur-lex.europa.eu/eli/dec_impl/2021/915/oj';

export const AGREEMENT_SECTIONS: readonly AgreementSection[] = [
  { title: 'Accordo sul trattamento dei dati', items: [
    'Usando Myllo salvi dati dei tuoi clienti. Tu sei il titolare: decidi perché usarli. Chi gestisce Myllo è il responsabile: li conserva e li tratta solo per farti usare il software.',
    `Tra te e Myllo si applicano le clausole contrattuali tipo della decisione (UE) 2021/915 (${AGREEMENT_CLAUSES_URL}), con gli allegati qui sotto. In caso di contrasto con le condizioni d’uso, prevalgono le clausole.`,
    'Myllo è solo un software. Non vende i tuoi lavori, non fa da intermediario e non è parte dei contratti con i tuoi clienti. Restano a tuo carico prezzi, IVA, condizioni, informazioni ai clienti e recesso.',
  ] },
  { title: 'Opzioni scelte nelle clausole', items: [
    'Altri fornitori (clausola 7.7): autorizzazione generale, con avviso di almeno 10 giorni prima di aggiungerne o sostituirne uno.',
    'Nuove parti (clausola 5): non inclusa.',
    'Violazioni dei dati (clausola 9): Myllo ti avvisa senza ingiustificato ritardo.',
    'Fine del servizio (clausola 10): puoi esportare i dati, poi vengono cancellati.',
  ] },
  { title: 'Allegato I: parti', items: [
    'Titolare: l’impresa indicata nel profilo al momento dell’accettazione.',
    'Responsabile: chi gestisce Myllo. Dati da completare prima dell’uso con clienti reali.',
  ] },
  { title: 'Allegato II: trattamento', items: [
    'Persone interessate: clienti dell’impresa, persone che aprono il link, collaboratori dell’impresa.',
    'Dati: nome, indirizzo, contatti, codice fiscale o partita IVA, note, preventivi, foto dei lavori e indirizzo del cantiere. Per chi apre il link, un’impronta cifrata dell’indirizzo IP.',
    'Dati particolari: non richiesti. Non inserire in note e foto dati su salute, opinioni o altre categorie particolari.',
    'Operazioni: raccolta, conservazione, sincronizzazione, creazione di PDF, invio, visualizzazione, traduzione su richiesta, cancellazione.',
    'Finalità: permettere all’impresa di creare, inviare e gestire preventivi.',
    'Durata: finché l’impresa usa Myllo, più i tempi tecnici di cancellazione delle copie.',
  ] },
  { title: 'Allegato III: sicurezza', items: [
    'I dati di ogni impresa sono separati con regole di accesso nel database.',
    'I ruoli Titolare e Collaboratore hanno permessi diversi.',
    'Le connessioni usano HTTPS.',
    'Foto e file stanno in un archivio privato, accessibile solo con link temporanei.',
    'Il link del cliente è casuale, scade e si può revocare. Il database ne conserva solo l’impronta.',
    'L’indirizzo IP non viene salvato in chiaro nel database.',
    'I registri tecnici sono progettati per non contenere dati dei clienti.',
  ] },
  { title: 'Allegato IV: fornitori autorizzati', items: [
    'Neon: database, accessi e archivio file, a Francoforte.',
    'Vercel: pagina e funzioni, a Francoforte; società statunitense, clausole contrattuali tipo.',
    'Resend: email, negli Stati Uniti; clausole contrattuali tipo e Data Privacy Framework.',
    'Google: traduzione dei preventivi, solo su richiesta.',
  ] },
];

const body = () => AGREEMENT_SECTIONS.map(s => `${s.title.toUpperCase()}\n${s.items.map(i => `- ${i}`).join('\n')}`).join('\n\n');

/** SHA-256 (hex) of the wording shown, stored with the acceptance: proves which text was accepted. */
export async function agreementHash(): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${AGREEMENT_VERSION}\n${body()}`));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export interface AcceptedAgreement {
  version: string;
  acceptedAt: string;
  acceptedBy: string;
  textSha256: string;
  controller: { name: string; address: string; vat: string; email: string };
}

/** Copy to keep: only for the version whose wording this build contains. */
export function agreementCopy(accepted: AcceptedAgreement): string {
  const { controller: c } = accepted;
  const when = new Date(accepted.acceptedAt).toLocaleString('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'long', timeStyle: 'short' });
  return [
    'BOZZA PER PROVE INTERNE', '', body(), '', 'ACCETTAZIONE',
    `Impresa: ${c.name}, ${c.address}, P. IVA ${c.vat}, ${c.email}`,
    `Accettato il: ${when} (ora italiana)`,
    `Utente: ${accepted.acceptedBy}`,
    `Versione: ${accepted.version}`,
    `Impronta del testo (SHA-256): ${accepted.textSha256}`, '',
  ].join('\n');
}
