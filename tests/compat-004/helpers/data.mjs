// Synthetic documents only.
export const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const client = (id, name = 'Cliente sintetico') => ({ id, name, address: 'Via Prova 1', city: 'Torino', zip: '10100', province: 'TO', taxId: '', email: '', phone: '', createdAt: '2026-01-01T00:00:00.000Z', pdfLanguage: 'it' });
export const quote = (id, patch = {}) => ({
  id, date: '01/12/2026', createdAt: '2026-12-01T00:00:00.000Z', type: 'INTERNI', discount: 0, totalCost: 100, customModules: [], subject: 'Sintetico',
  rooms: [{ id: `${id}-r1`, name: 'Stanza', referencePhotos: [] }], ...patch,
});
/** Fields a later build added under schemaVersion 1: an old build must write them back. */
export const EXTENSIONS = { workSite: { address: 'Corso Cantiere 7', city: 'Milano', notes: 'Citofono' }, futureExtension: { a: [1, { b: null }] } };
export const PHOTO = 'data:image/png;base64,' + Buffer.from('synthetic-photo-bytes').toString('base64');
