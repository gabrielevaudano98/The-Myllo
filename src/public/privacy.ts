// Privacy notice of the customer page (GDPR art. 13), phase 1: read-only page. It is the notice of the
// company that sends the quote; Myllo is only the software. It lists what the page really processes: no
// name typed by the customer, no answer, no record of openings. DRAFT: a lawyer must approve it before real
// customers use the page. Change the version whenever the wording changes.
import type { PublicLang } from './i18n.ts';

export const PRIVACY_VERSION = '2026-12-bozza-1';

export interface PrivacyNotice {
  title: string;
  short: string;
  open: string;
  sections: { title: string; text: string }[];
  version: string;
}

export function privacyNotice(lang: PublicLang, company: { name: string; address: string; email?: string }): PrivacyNotice {
  const { address, email } = company;
  if (lang === 'en') {
    const name = company.name || 'The company';
    const write = email ? `Write to ${email}.` : 'Contact the company.';
    return {
      title: 'Privacy',
      short: `${name} uses Myllo to show you this quote. We do not record when you open this page. To prevent abuse we keep an encrypted fingerprint of the IP address for up to 2 days.`,
      open: 'Read the full privacy notice',
      sections: [
        { title: 'Who processes your data', text: `The controller is ${[name, address, email].filter(Boolean).join(', ')}. ${write} Myllo is the software the company uses to show you the quote: it stores the data on the company’s behalf, as a processor.` },
        { title: 'Which data', text: 'Your name and the content of the quote, provided by the company. An encrypted fingerprint of the IP address and the number of requests: the plain address is not saved in the database. The provider hosting the page may keep technical request data, including the IP address, for a short time.' },
        { title: 'Why', text: 'To show you the quote you asked for: steps prior to a contract (art. 6(1)(b) GDPR). To prevent abuse and protect the page: legitimate interest (art. 6(1)(f)).' },
        { title: 'If you do not provide data', text: 'The page asks you for no data. You can also ask the company for the quote as a PDF.' },
        { title: 'Who receives it', text: 'The company and its staff. Myllo and its technical providers: Neon for the database, in Frankfurt; Vercel for the page; Resend, if you received the quote by email. If you write on WhatsApp, call or send an email, the rules of those services apply. The data is not sold or used for advertising.' },
        { title: 'Outside the European Union', text: 'Resend processes data in the United States. Vercel runs the page functions in Frankfurt but is a US company. Transfers rely on standard contractual clauses or on the EU-US adequacy decision, depending on the provider. You can ask the company for a copy.' },
        { title: 'For how long', text: 'The link expires after 90 days at most. The abuse counters, with the IP fingerprint, are deleted after about 2 days. The quote stays until the company deletes it. Backup copies are deleted when they expire.' },
        { title: 'Your rights', text: `You can ask for access, rectification, erasure, restriction and portability, and object to processing based on legitimate interest. ${write} You can lodge a complaint with the Italian data protection authority (Garante per la protezione dei dati personali, garanteprivacy.it).` },
        { title: 'Automated decisions and cookies', text: 'There are no automated decisions. The page uses no cookies and stores nothing on your device.' },
      ],
      version: `Version ${PRIVACY_VERSION}`,
    };
  }
  const name = company.name || 'L’impresa';
  const write = email ? `Scrivi a ${email}.` : 'Contatta l’impresa.';
  return {
    title: 'Privacy',
    short: `${name} usa Myllo per mostrarti questo preventivo. Non registriamo quando apri la pagina. Per prevenire abusi conserviamo per circa 2 giorni un’impronta cifrata dell’indirizzo IP.`,
    open: 'Leggi l’informativa completa',
    sections: [
      { title: 'Chi tratta i tuoi dati', text: `Il titolare è ${[name, address, email].filter(Boolean).join(', ')}. ${write} Myllo è il software che l’impresa usa per mostrarti il preventivo: conserva i dati per suo conto, come responsabile del trattamento.` },
      { title: 'Quali dati', text: 'Il tuo nome e il contenuto del preventivo, forniti dall’impresa. Un’impronta cifrata dell’indirizzo IP e il numero di richieste: l’indirizzo in chiaro non viene salvato nel database. Il fornitore che ospita la pagina può conservare per breve tempo dati tecnici della richiesta, compreso l’indirizzo IP.' },
      { title: 'Perché', text: 'Per mostrarti il preventivo che hai chiesto: misure precontrattuali (art. 6, par. 1, lett. b, GDPR). Per prevenire abusi e proteggere la pagina: legittimo interesse (art. 6, par. 1, lett. f).' },
      { title: 'Se non dai i dati', text: 'La pagina non ti chiede dati. Puoi anche chiedere all’impresa il preventivo in PDF.' },
      { title: 'Chi li riceve', text: 'L’impresa e i suoi collaboratori. Myllo e i suoi fornitori tecnici: Neon per il database, a Francoforte; Vercel per la pagina; Resend, se hai ricevuto il preventivo per email. Se scrivi su WhatsApp, telefoni o mandi un’email valgono le regole di quei servizi. I dati non vengono venduti né usati per pubblicità.' },
      { title: 'Fuori dall’Unione europea', text: 'Resend tratta i dati negli Stati Uniti. Vercel esegue le funzioni della pagina a Francoforte, ma è una società statunitense. I trasferimenti si basano sulle clausole contrattuali tipo o sulla decisione di adeguatezza UE-USA, secondo il fornitore. Puoi chiederne copia all’impresa.' },
      { title: 'Per quanto tempo', text: 'Il link scade al massimo dopo 90 giorni. I contatori contro gli abusi, con l’impronta dell’IP, si cancellano dopo circa 2 giorni. Il preventivo resta finché l’impresa lo elimina. Le copie di sicurezza si cancellano alla loro scadenza.' },
      { title: 'I tuoi diritti', text: `Puoi chiedere accesso, rettifica, cancellazione, limitazione e portabilità, e opporti ai trattamenti basati sul legittimo interesse. ${write} Puoi presentare reclamo al Garante per la protezione dei dati personali (garanteprivacy.it).` },
      { title: 'Decisioni automatizzate e cookie', text: 'Non ci sono decisioni automatizzate. La pagina non usa cookie e non salva nulla sul tuo dispositivo.' },
    ],
    version: `Versione ${PRIVACY_VERSION}`,
  };
}
