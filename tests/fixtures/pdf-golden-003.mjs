// #59: synthetic 0.0.3 documents (no `pricing`, no optional rows, no new units). Their PDF must stay
// byte-identical (apart from the creation date and file id) after the pricing model lands.
// Fingerprints live in pdf-golden-003.json, captured with the 0.0.3 renderer
// (node --experimental-transform-types tests/helpers/capturePdfGolden.mjs).
const room = (id, extras, patch = {}) => ({
  id, name: `Ambiente ${id}`, surfaceType: 'TUTTO', priceMode: 'split', paintType: 'Idropittura', ceilingPaintType: 'Traspirante',
  paintCostPerSqm: 8.4, ceilingPaintCost: 6.15, dimensions: { length: 4, width: 3, height: 2.7 },
  areaWalls: 31.37, areaCeiling: 12.6, totalArea: 43.97, extras, roomTotalCost: 0, ...patch,
});
const items = count => Array.from({ length: count }, (_, i) => ({
  id: `w${i}`, name: `Voce ${i + 1}`, title: i % 2 ? 'Dettaglio della voce' : '', price: 10 + (i % 7), qty: i % 4 ? 1 : 1.25, billing: i % 3 ? 'fixed' : 'per_hour',
}));
const client = { name: 'Cliente Sintetico', address: 'Via di Prova 1', zip: '00100', city: 'Roma', taxId: 'IT00000000000' };
const settings = {
  name: 'Bottega Sintetica', address: 'Via Esempio 2', city: 'Roma', vat: '00000000000', email: 'info@example.test',
  phone: '+39 000 0000000', website: 'https://example.test', disclaimer: '<p>Condizioni <strong>sintetiche</strong> di prova.</p>',
  bankInfo: 'IBAN IT00 X000 0000 0000 0000 0000 000',
};

export const GOLDEN_003 = {
  'generica-sconto': {
    quote: { id: 'g1', quoteNumber: 'G-1', date: '20/12/2026', type: 'GENERICA', pdfLanguage: 'it', discount: 7.35, totalCost: 0,
      subject: 'Rasatura e pulizia', notes: 'Nota <b>sintetica</b>\nseconda riga',
      customModules: [{ id: 'm', title: 'Modulo', content: '<ul><li>Primo punto</li><li>Secondo punto</li></ul>' }],
      workItems: [
        { id: 'a', name: 'Ore di stuccatura', title: 'Riparazione crepe', price: 32.5, qty: 1.25, billing: 'per_hour' },
        { id: 'b', name: 'Rasatura', price: 11.35, qty: 17.4, billing: 'per_sqm' },
        { id: 'c', name: 'Pulizia finale', price: 90, qty: 1, billing: 'fixed' },
      ] },
    client, settings,
  },
  'interni-split': {
    quote: { id: 'i1', quoteNumber: 'I-1', date: '20/12/2026', type: 'INTERNI', pdfLanguage: 'it', discount: 0, totalCost: 0,
      rooms: [
        room('A', [
          { id: 'p', kind: 'painting', name: 'Tinteggiatura', type: 'per_sqm', price: 8.4 },
          { id: 'h', kind: 'custom', name: 'Stuccatura', type: 'per_hour', price: 30, quantity: 1.25 },
        ], { clientNotes: 'Nota per il cliente', clientNotesReviewed: true }),
        room('B', [
          { id: 'p', kind: 'painting', name: 'Tinteggiatura', type: 'per_sqm', price: 8.4 },
          { id: 'c', kind: 'custom', name: 'Smontaggio lampadari', type: 'fixed', price: 45.5, quantity: 3 },
        ], { priceMode: 'unified' }),
      ] },
    client: { name: 'Cliente Sintetico' }, settings: { name: 'Ditta Sintetica' },
  },
  'esterni-iva-nelle-condizioni': {
    quote: { id: 'e1', quoteNumber: 'E-1', date: '20/12/2026', type: 'ESTERNI', pdfLanguage: 'it', discount: 50, totalCost: 0, externalArea: 83.7,
      workItems: [
        { id: 'f', name: 'Facciata', price: 12.35, qty: 83.7, billing: 'per_sqm' },
        { id: 'p', name: 'Ponteggio', price: 450, qty: 1, billing: 'fixed' },
      ] },
    client, settings: { ...settings, disclaimer: '<p>Prezzi IVA 10% esclusa.</p>' },
  },
  'generica-inglese-senza-footer': {
    quote: { id: 'g2', quoteNumber: 'G-2', date: '20/12/2026', type: 'GENERICA', pdfLanguage: 'en', discount: 0, totalCost: 0, workItems: items(6) },
    client, settings, options: { hideFooter: true },
  },
  'generica-lunga': {
    quote: { id: 'g3', quoteNumber: 'G-3', date: '20/12/2026', type: 'GENERICA', pdfLanguage: 'it', discount: 5, totalCost: 0,
      subject: 'Preventivo lungo', workItems: items(80) },
    client, settings,
  },
};
