// Default templates and settings used to seed new users' company settings.
// These are then persisted per-user via the company_settings table (upsert).
import { CompanySettings, QuoteType } from '../types';

const genId = (n: number) => `tpl-${n}`;

export const DEFAULT_SAVED_MODULES = [
  {
    id: genId(1),
    title: 'Tinteggiatura Interni - Isotop Primer',
    content: `<p>Il lavoro prevede :</p>
<ul>
<li>Mascheratura pavimenti, mobilia e serramenti</li>
<li>Preparazione pareti e soffitti con asportazione vecchia pittura esfogliante e stuccature dove necessita</li>
<li>1 mano di fissativo antimacchia SIGMA RENOVA ISOTOP PRIMER</li>
<li>Tinteggiatura pareti e soffitti in due mani utilizzando tinta antimacchia SIGMA RENOVA ISOTOP</li>
</ul>`,
    appliesTo: [QuoteType.INTERNI]
  },
  {
    id: genId(2),
    title: 'Tinteggiatura Interni - Sikkens Tex Acril',
    content: `<p>Il lavoro prevede :</p>
<ul>
<li>Mascheratura pavimenti, mobilia e serramenti</li>
<li>Preparazione pareti e soffitti con asportazione vecchia pittura esfogliante e stuccature dove necessita</li>
<li>1 mano di fissativo acrilico</li>
<li>Tinteggiatura pareti e soffitti in due mani utilizzando tinta traspirante SIKKENS TEX ACRIL</li>
<li>Stencil e filettature</li>
</ul>`,
    appliesTo: [QuoteType.INTERNI]
  },
  {
    id: genId(3),
    title: "TRATTAMENTO ANTIUMIDITÀ DI RISALITA",
    content: `<p>Il lavoro prevede lo scrostamento della superficie affiorata, lavaggio della superficie con acido antisale, picchiettatura della superficie, applicazione panni di tessuto non tessuto, rasatura superficie con rasatura traspirante a base di calce.</p>`,
    appliesTo: [QuoteType.INTERNI, QuoteType.ESTERNI]
  },
  {
    id: genId(4),
    title: "TRATTAMENTO ANTIMUFFA",
    content: `<p>Il lavoro prevede l'applicazione a spruzzo con trattamento antimuffa a base di ipoclorito di sodio in soluzione acquosa con successivo risciacquo nelle pareti interessate da muffa.</p>`,
    appliesTo: [QuoteType.INTERNI, QuoteType.ESTERNI]
  },
  {
    id: genId(5),
    title: "Verniciatura Termosifoni",
    content: `<p>Il lavoro prevede la verniciatura delle superfici in due mani con smalto satinato all'acqua SIGMA TORNO SATIN (colorazione come la parete).</p>`,
    appliesTo: [QuoteType.INTERNI, QuoteType.GENERICA]
  },
  {
    id: genId(6),
    title: "Soffitto - Tinteggiatura",
    content: `<p>Per il soffitto il lavoro prevede :</p>
<ul>
<li>Mascheratura pavimenti, mobilia e serramenti</li>
<li>Asportazione vecchia pittura esfogliante e stuccature dove necessita</li>
<li>1 mano di fissativo acrilico</li>
<li>Tinteggiatura in due mani utilizzando tinta traspirante SIKKENS TEX ACRIL</li>
</ul>`,
    appliesTo: [QuoteType.INTERNI]
  },
  {
    id: genId(7),
    title: "Finitura Antiche Terre Fiorentine (Perlescente)",
    content: `<p>Per la lavorazione il lavoro prevede:</p>
<ul>
<li>Mascheratura pavimenti, mobilia e serramenti</li>
<li>Asportazione vecchia pittura esfogliante e stuccature dove necessita</li>
<li>1 mano di fissativo acrilico</li>
<li>Preparazione fondo pareti in due mani utilizzando fondo ANTICHE TERRE FIORENTINE</li>
<li>1 mano di finitura ANTICHE TERRE FIORENTINE PERLESCENTE / IRIDESCENTE / HOBLIO con riflessi PERLE DI LUCE</li>
<li>Stancil e filettature</li>
</ul>`,
    appliesTo: [QuoteType.INTERNI, QuoteType.GENERICA]
  },
  {
    id: genId(8),
    title: "Pittura a Calce Antimuffa (3 mani)",
    content: `<p>Per la lavorazione il lavoro prevede:</p>
<ul>
<li>Mascheratura pavimenti, mobilia e serramenti</li>
<li>Asportazione vecchia pittura esfogliante e stuccature dove necessita</li>
<li>1 mano di fissativo acrilico</li>
<li>Tinteggiatura pareti e soffitti in tre mani utilizzando pittura traspirante antimuffa a base di grassello di calce stagionato 24 mesi colorato con ossidi e terre naturali.</li>
<li>Stancil e filettature</li>
</ul>`,
    appliesTo: [QuoteType.INTERNI]
  }
];

export const DEFAULT_SETTINGS: CompanySettings = {
  name: "ARTI MILLO DI GIOVANNI CAMILLO",
  address: "Via Borgo Garibaldi 25",
  city: "10020 - BRUSASCO (TO)",
  vat: "10462280016",
  cf: "",
  email: "artimillo@pec.it",
  phone: "+39 333 123 4567",
  website: "https://artimillo-preventivatore.vercel.app/portfolio",
  disclaimer:
    "Validità preventivo: 30 giorni. Il presente preventivo è una stima preliminare e potrebbe subire variazioni previa verifica tecnica in loco. Lavorazioni extra non preventivate verranno conteggiate separatamente.",
  savedModules: DEFAULT_SAVED_MODULES,
  footnote:
    "I prezzi si intendono comprensivi di materiali.\nOperazione non soggetta ad IVA ai sensi art 1 commi 96/117 legge 244/2007 circolare ag. Entrate 21/12/07",
  // default PDF language (mock) — 'it' = Italiano
  pdfLanguage: 'it'
};