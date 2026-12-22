// Synthetic archive for #58 (performance and index tests): 1 000 customers, 10 000 quotes by
// default. Deterministic (seeded), no real person or company: names are "Cliente N", streets
// "Via Prova N", phones in the reserved 000 range. Usable for staging seeds as well:
//   node -e "import('./tests/fixtures/synthetic-archive.mjs').then(m => console.log(JSON.stringify(m.syntheticArchive({clients:10,quotes:50}))))"

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

const TYPES = ['INTERNI', 'ESTERNI', 'GENERICA'];
const ROOMS = ['Soggiorno', 'Cucina', 'Camera', 'Bagno', 'Corridoio', 'Studio'];
const WORKS = ['Tinteggiatura', 'Rasatura', 'Cartongesso', 'Facciata', 'Ringhiera', 'Pulizia'];

/** One synthetic document, a few KB like a real one (rooms with measures and extras). */
export function syntheticQuote(id, i, random = rng(i + 1)) {
  const type = TYPES[i % 3];
  const rooms = type === 'INTERNI' ? Array.from({ length: 2 + Math.floor(random() * 5) }, (_, r) => ({
    id: `${id}-r${r}`, name: ROOMS[r % ROOMS.length], length: 3 + random() * 4, width: 2 + random() * 3, height: 2.7,
    surfaceType: 'walls_ceiling', priceMode: 'per_sqm', paintCostPerSqm: 8 + Math.floor(random() * 6),
    extras: [{ id: `${id}-r${r}-e`, name: 'Stucco', price: 40, billing: 'fixed', qty: 1 }],
    internalNotes: 'Nota sintetica di prova '.repeat(3),
  })) : [];
  const workItems = type === 'INTERNI' ? undefined : Array.from({ length: 2 + Math.floor(random() * 4) }, (_, w) => ({
    id: `${id}-w${w}`, name: WORKS[w % WORKS.length], title: '', price: 100 + Math.floor(random() * 900), billing: 'fixed', qty: 1,
  }));
  const totalCost = Math.round((300 + random() * 9000) * 100) / 100;
  const day = 1 + (i % 28), month = 1 + (i % 12);
  return {
    id, type, rooms, ...(workItems ? { workItems } : {}),
    date: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/2026`,
    createdAt: new Date(Date.UTC(2026, month - 1, day, 8, i % 60)).toISOString(),
    discount: 0, totalCost, subject: `${WORKS[i % WORKS.length]} appartamento ${i}`,
    customModules: [], notes: 'Condizioni sintetiche. '.repeat(4), pdfLanguage: 'it',
    ...(i % 7 === 0 ? { schemaVersion: 2, pricing: { vat: { mode: 'rate', ratePct: 22 } } } : {}),
  };
}

/**
 * Rows as stored on the server (before the 0010 columns): `clients` and `quotes` with
 * quote_data. Owner: `user_id` (and `workspace_id` ws_<user>).
 */
export function syntheticArchive({ clients = 1000, quotes = 10000, userId = 'synthetic-owner', seed = 58 } = {}) {
  const random = rng(seed);
  const base = Date.UTC(2026, 0, 1);
  const clientRows = Array.from({ length: clients }, (_, i) => ({
    id: `sc${i}`, user_id: userId, workspace_id: `ws_${userId}`, name: `Cliente ${i}`,
    address: `Via Prova ${i}`, city: ['Torino', 'Milano', 'Bologna', 'Bari'][i % 4], zip: '10100', province: 'TO',
    tax_id: '', email: `cliente${i}@example.invalid`, phone: `000 ${String(1000000 + i)}`,
    created_at: new Date(base + i * 60_000).toISOString(), pdf_language: 'it', deleted_at: null, revision: 1,
  }));
  const quoteRows = Array.from({ length: quotes }, (_, i) => {
    const id = `sq${i}`;
    const created = new Date(base + i * 30_000).toISOString();
    return {
      id, client_id: `sc${Math.floor(random() * clients)}`, user_id: userId, workspace_id: `ws_${userId}`,
      quote_number: i + 1, created_at: created, updated_at: created, revision: 1, deleted_at: null,
      quote_data: syntheticQuote(id, i),
    };
  });
  // Newest first, like every archive read (created_at DESC, id DESC).
  clientRows.sort((a, b) => b.created_at.localeCompare(a.created_at) || (a.id < b.id ? 1 : -1));
  quoteRows.sort((a, b) => b.created_at.localeCompare(a.created_at) || (a.id < b.id ? 1 : -1));
  return { clients: clientRows, quotes: quoteRows };
}
