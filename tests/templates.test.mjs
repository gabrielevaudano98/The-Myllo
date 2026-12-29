// Templates and duplication (#54): no customer data travels. Synthetic data only.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTemplate, clientNeedles, copyName, copyTitle, duplicateQuote, duplicateRoom, mentionsClient, quoteFromTemplate, templateFromQuote,
} from '../src/domain/templates.ts';

const client = {
  id: 'PIIclientid', name: 'Zeffira Quaglierini', address: 'Via dei Fringuelli 12', city: 'PIIcity', zip: 'PIIzip', province: 'PIIprov',
  taxId: 'QGLZFF80A41F205X', email: 'zeffira@example.invalid', phone: '+39 333 1234567', createdAt: '2001-02-03T04:05:06.000Z', pdfLanguage: 'PIIlang',
};
const room = () => ({
  id: 'PIIroomid', name: 'Soggiorno', surfaceType: 'TUTTO', priceMode: 'unified', paintType: 'Lavabile', paintCostPerSqm: 7,
  dimensions: { length: 4, width: 3, height: 3, openings: [{ id: 'PIIopening', kind: 'door', width: 1, height: 2, count: 1 }] },
  areaWalls: 40, areaCeiling: 12, totalArea: 52, roomTotalCost: 364,
  extras: [{ id: 'PIIextraid', name: 'Tinteggiatura', kind: 'painting', price: 7, type: 'per_sqm' }, { id: 'PIIextra2', name: 'Stucco', price: 20, type: 'per_hour', quantity: 2 }],
  internalNotes: 'PIIinternal', clientNotes: 'Due mani', clientNotesReviewed: true,
  referencePhotos: [{ id: 'PIIphoto', dataUrl: 'data:PIIphotodata', name: 'PIIphotoname' }],
});
/** Every field of Quote carries a marker unless it is meant to be copied. */
const quote = () => ({
  id: 'PIIquoteid', quoteNumber: 'PIInumber', date: '03/02/2001', createdAt: '2001-02-03T04:05:06.000Z', type: 'INTERNI',
  rooms: [room()], discount: 98765, totalCost: 87654, subject: 'Lavori Quaglierini',
  customModules: [{ id: 'PIImoduleid', templateId: 'tpl', title: 'Garanzia', content: '<p>Due anni</p>' },
    { id: 'm2', title: 'Accordi', content: '<p>Come detto alla sig.ra <b>Zeffira</b></p>' }],
  externalArea: 0, workItems: [], pdfLanguage: 'PIIqlang', renderingPhotos: [{ id: 'PIIrender', dataUrl: 'data:PIIrenderdata', description: 'PIIrenderdesc' }],
  showImages: true, notes: 'PIInotes',
  pricing: { vat: { mode: 'rate', ratePct: 10 }, discount: { kind: 'amount', cents: 55555 }, roundTo: 44444, validityDays: 30, payment: { depositCents: 33333, depositPct: 30, instalments: 'A metà lavori' } },
  workSite: { address: 'PIIsiteaddress', city: 'PIIsitecity', notes: 'PIIsitenotes' },
  someFutureField: 'PIIfuture',
});
const forbidden = ['PII', 'Zeffira', 'zeffira', 'Quaglierini', 'Fringuelli', '333 1234567', '3331234567', 'QGLZFF80A41F205X', '2001-02-03', '03/02/2001', '98765', '87654', '55555', '44444', '33333', 'data:'];
const assertClean = (value, extraAllowed = []) => {
  // Freshly generated ids are random hex: blank them so a marker like 87654 cannot match inside one by chance.
  const text = JSON.stringify(value).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<uuid>');
  for (const word of forbidden) if (!extraAllowed.includes(word)) assert.ok(!text.includes(word), `${word} copied: ${text.slice(Math.max(0, text.indexOf(word) - 60), text.indexOf(word) + 40)}`);
};

test('property: no Quote or Client field identifying the customer reaches a template, whatever is ticked', () => {
  const keys = ['measures', 'clientNotes', 'modules', 'subject', 'pricing'];
  for (let mask = 0; mask < 2 ** keys.length; mask++) {
    const options = Object.fromEntries(keys.map((key, i) => [key, !!(mask & (1 << i))]));
    // «notes» is free text offered with the subject: it is the only marker allowed then.
    const source = quote();
    if (options.subject) source.notes = 'Lavori in estate';
    assertClean(templateFromQuote(source, options, client).content);
    assertClean(buildTemplate(source, 'Modello', options, client, { id: 't' }).content);
    assertClean(duplicateQuote(source, { sameClient: false, sourceClient: client, options }));
  }
});

test('customer data typed into any copied text is removed', () => {
  const fields = [client.name, 'quaglierini', client.address, client.email, client.phone, client.phone.replace('+39 ', ''), client.taxId];
  for (const value of fields) {
    const source = quote();
    source.rooms[0].name = `Camera ${value}`;
    source.rooms[0].paintType = `Lavabile ${value}`;
    source.rooms[0].clientNotes = `Note ${value}`;
    source.rooms[0].extras[1].name = `Stucco ${value}`;
    source.workItems = [{ id: 'w', name: `Facciata ${value}`, title: `Da ${value}`, price: 1, billing: 'fixed' }];
    source.subject = source.notes = `Oggetto ${value}`;
    source.pricing.vat.note = source.pricing.payment.instalments = `Accordo con ${value}`;
    source.customModules = [{ id: 'm', title: 'x', content: `<p>${value}</p>` }];
    const { content, omitted } = templateFromQuote(source, { subject: true }, client);
    const text = JSON.stringify(content).toLowerCase();
    for (const needle of clientNeedles(client)) assert.ok(!text.includes(needle), `${value}: ${needle} still in ${text}`);
    assert.ok(omitted.length);
  }
  assert.ok(!mentionsClient('Via di fuga e casa', clientNeedles({ name: 'Condominio Casa Verde' })), 'common words are not identity');
});

test('a template keeps works, sizes, conditions and modules; without measures sizes are empty', () => {
  const source = quote();
  source.workItems = [{ id: 'w', name: 'Cappotto', price: 50, billing: 'per_sqm', qty: 80, optional: true }, { id: 'w2', name: 'Ponteggio', price: 500, billing: 'fixed' }];
  const full = templateFromQuote(source, {}, client).content;
  assert.equal(full.rooms[0].areaWalls, 40);
  assert.equal(full.rooms[0].roomTotalCost, 364 + 40);
  assert.equal(full.rooms[0].clientNotes, 'Due mani');
  assert.deepEqual(full.customModules.map(m => m.title), ['Garanzia']);
  assert.deepEqual(full.pricing, { vat: { mode: 'rate', ratePct: 10 }, validityDays: 30, payment: { depositPct: 30, instalments: 'A metà lavori' } });
  assert.equal(full.workItems[0].qty, 80);
  assert.equal(full.subject, undefined, 'the subject is off by default');
  const bare = templateFromQuote(source, { measures: false, modules: false, clientNotes: false, pricing: false }, client).content;
  assert.deepEqual([bare.rooms[0].totalArea, bare.rooms[0].dimensions.length, bare.workItems[0].qty, bare.customModules, bare.pricing], [0, 0, 0, undefined, undefined]);
  assert.equal(bare.rooms[0].extras[1].quantity, 2, 'hours are not a measure');
});

test('a new quote from a template: fresh ids, today, no number; the template is not touched', () => {
  const template = buildTemplate(quote(), ' Appartamento ', {}, client, { id: 't1' });
  assert.equal(template.name, 'Appartamento');
  const before = JSON.stringify(template);
  const made = quoteFromTemplate(template, { now: new Date('2026-12-22T10:00:00Z') });
  assert.equal(JSON.stringify(template), before);
  assert.equal(made.date, new Date('2026-12-22T10:00:00Z').toLocaleDateString('it-IT'));
  assert.equal(made.createdAt, '2026-12-22T10:00:00.000Z');
  assert.equal(made.quoteNumber, undefined);
  assert.notEqual(made.rooms[0].id, template.content.rooms[0].id);
  assert.notEqual(made.rooms[0].extras[0].id, template.content.rooms[0].extras[0].id);
  assert.equal(made.totalCost, 444.4, '404 € + IVA 10%');
});

test('duplicate for the same customer keeps discount, work site and internal notes, never photos or number', () => {
  const source = quote();
  const made = duplicateQuote(source, { sameClient: true, sourceClient: client }, { id: 'new' });
  assert.equal(made.id, 'new');
  assert.equal(made.subject, 'Lavori Quaglierini');
  assert.equal(made.discount, 98765);
  assert.equal(made.rooms[0].internalNotes, 'PIIinternal');
  assert.deepEqual(made.workSite, source.workSite);
  assert.deepEqual(made.pricing, source.pricing);
  assert.equal(made.quoteNumber, undefined);
  assert.equal(made.renderingPhotos, undefined);
  assert.equal(made.rooms[0].referencePhotos, undefined);
  assert.notEqual(made.createdAt, source.createdAt);
});

test('duplicate a room: new ids, a name that says it is a copy, photos stay', () => {
  const original = room();
  const copy = duplicateRoom(original, ['Soggiorno', 'Soggiorno (copia)']);
  assert.equal(copy.name, 'Soggiorno (copia 2)');
  assert.notEqual(copy.id, original.id);
  assert.notEqual(copy.extras[0].id, original.extras[0].id);
  assert.equal(copy.referencePhotos, undefined);
  assert.equal(copy.internalNotes, 'PIIinternal');
  assert.equal(original.referencePhotos.length, 1);
  assert.equal(copyName('Cucina (copia)', []), 'Cucina (copia)');
});

test('#54 rename keeps the content; names are checked like the database', async () => {
  const { renamedTemplate, templateNameError } = await import('../src/domain/templates.ts');
  const template = { id: 't', name: 'Bagno', quoteType: 'GENERICA', content: { rooms: [] }, createdAt: 'x', updatedAt: 'x' };
  const next = renamedTemplate(template, '  Bagno grande ', new Date('2026-12-24T10:00:00Z'));
  assert.equal(next.name, 'Bagno grande');
  assert.equal(next.updatedAt, '2026-12-24T10:00:00.000Z');
  assert.equal(next.content, template.content);
  assert.equal(templateNameError('  '), 'Scrivi un nome.');
  assert.match(templateNameError('x'.repeat(121)), /120/);
  assert.equal(templateNameError('cucina', [{ name: 'Cucina' }]), 'Hai già un modello con questo nome.');
  assert.equal(templateNameError('Bagno'), null);
});

test('the title of a copy for another customer never names the first one or the job address', () => {
  const rossi = { name: 'Maria Rossi', address: 'Via Po 3' };
  assert.equal(copyTitle({ subject: ' Tinteggiatura appartamento ' }, rossi), 'Tinteggiatura appartamento');
  assert.equal(copyTitle({ subject: 'Casa Rossi' }, rossi), '');
  assert.equal(copyTitle({ subject: 'Facciata Lungomare Dante', workSite: { address: 'Lungomare Dante 8', city: 'Bari' } }, rossi), '');
  assert.equal(copyTitle({}, rossi), '');
});
