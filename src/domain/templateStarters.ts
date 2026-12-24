// «Modelli pronti per mestiere» (#54 C2): four starting points offered when the impresa has no
// templates yet. Tapping one saves it among «I miei modelli», where it can be renamed or deleted like
// any other. Prices are indicative and meant to be corrected; no customer data, ever.
import { QuoteType, type QuoteTemplate, type WorkItem } from '../../types.ts';

export interface TemplateStarter {
  id: 'interni' | 'facciate' | 'cartongesso' | 'decorazioni';
  name: string;
  /** One line under the name. */
  hint: string;
  quoteType: QuoteType;
  subject: string;
  works: Omit<WorkItem, 'id'>[];
}

export const TEMPLATE_STARTERS: readonly TemplateStarter[] = [
  {
    id: 'interni', name: 'Imbianchino · interni', hint: 'Protezioni, stuccatura, isolante e due mani di idropittura',
    quoteType: QuoteType.GENERICA, subject: 'Tinteggiatura interni',
    works: [
      { name: 'Protezione pavimenti e mobili', price: 120, billing: 'fixed' },
      { name: 'Stuccatura e carteggiatura', price: 3, billing: 'per_sqm' },
      { name: 'Mano di isolante', price: 2, billing: 'per_sqm' },
      { name: 'Idropittura traspirante, due mani', price: 8, billing: 'per_sqm' },
    ],
  },
  {
    id: 'facciate', name: 'Esterni e facciate', hint: 'Ponteggio, lavaggio, ripristini e pittura silossanica',
    quoteType: QuoteType.ESTERNI, subject: 'Rifacimento facciata',
    works: [
      { name: 'Ponteggio (montaggio e smontaggio)', price: 12, billing: 'per_sqm' },
      { name: 'Idrolavaggio della facciata', price: 3, billing: 'per_sqm' },
      { name: 'Ripristino intonaco ammalorato', price: 35, billing: 'per_sqm' },
      { name: 'Fissativo e pittura silossanica, due mani', price: 14, billing: 'per_sqm' },
    ],
  },
  {
    id: 'cartongesso', name: 'Cartongesso', hint: 'Pareti, controsoffitti, rasatura dei giunti',
    quoteType: QuoteType.GENERICA, subject: 'Opere in cartongesso',
    works: [
      { name: 'Parete in cartongesso con isolante', price: 45, billing: 'per_sqm' },
      { name: 'Controsoffitto in cartongesso', price: 38, billing: 'per_sqm' },
      { name: 'Stuccatura giunti e rasatura', price: 9, billing: 'per_sqm' },
      { name: 'Paraspigoli', price: 6, billing: 'per_m' },
    ],
  },
  {
    id: 'decorazioni', name: 'Decorazioni', hint: 'Stucco veneziano, effetti e velature',
    quoteType: QuoteType.GENERICA, subject: 'Finiture decorative',
    works: [
      { name: 'Preparazione del fondo', price: 5, billing: 'per_sqm' },
      { name: 'Stucco veneziano', price: 45, billing: 'per_sqm' },
      { name: 'Velatura o effetto decorativo', price: 25, billing: 'per_sqm' },
      { name: 'Cera protettiva', price: 6, billing: 'per_sqm' },
    ],
  },
];

/** A template ready to be saved. The name gets « (2)» when the impresa already uses it. */
export function templateFromStarter(starter: TemplateStarter, taken: readonly string[] = [], extra: { id?: string; now?: Date; newId?: () => string } = {}): QuoteTemplate {
  const newId = extra.newId ?? (() => crypto.randomUUID());
  const stamp = (extra.now ?? new Date()).toISOString();
  const used = new Set(taken.map(name => name.trim().toLowerCase()));
  let name = starter.name;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${starter.name} (${n})`;
  return {
    id: extra.id ?? newId(), name, quoteType: starter.quoteType,
    content: { subject: starter.subject, rooms: [], workItems: starter.works.map(work => ({ ...work, id: newId() })) },
    createdAt: stamp, updatedAt: stamp,
  };
}
