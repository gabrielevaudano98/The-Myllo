import * as offline from '../../src/services/offline';
import { QuoteType, SurfaceType, type ClientInfo, type Quote } from '../../types';

// Synthetic IDB payload only. The Playwright suite denies all external network
// traffic, and does not invoke queue replay or authenticate a real account.
const customer: ClientInfo = {
  id: 'fixture-customer', name: 'Cliente sintetico archivio',
  address: '', city: '', zip: '', province: '', taxId: '', email: '', phone: '',
  createdAt: '2025-01-01T00:00:00.000Z',
};
const draft: Quote = {
  id: 'fixture-draft', subject: 'Bozza non sincronizzata', date: '2025-01-01',
  type: QuoteType.INTERNI, discount: 0, totalCost: 0, rooms: [{
    id: 'fixture-room', name: 'Stanza sintetica', surfaceType: SurfaceType.ALL,
    priceMode: 'unified', paintType: 'Fixture', paintCostPerSqm: 0,
    dimensions: { length: 1, width: 1, height: 1 }, areaWalls: 4, areaCeiling: 1,
    totalArea: 5, extras: [], roomTotalCost: 0,
    referencePhotos: [{ id: 'fixture-photo', name: 'fixture.png', dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=' }],
  }],
};

export const offlineRecovery = {
  offline, customer, draft,
  async seed(scope: string) {
    await offline.setUserScope(scope);
    await offline.stageClient(customer, 'createClient', scope);
    await offline.stageNewQuote(customer.id, draft, scope);
  },
  // A confirmed quote whose rendering photo can be downloaded again, plus a blob no record references.
  async seedRebuildable(scope: string) {
    await offline.setUserScope(scope);
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ioAAAAASUVORK5CYII=';
    await offline.saveQuote(customer.id, { ...draft, id: 'fixture-synced', rooms: [], renderingPhotos: [{ id: 'render-1', dataUrl: png + 'AAAA' }] } as Quote, scope);
  },
  async snapshot(scope: string) {
    const [clients, queue] = await Promise.all([
      offline.getAllClientsWithQuotes(scope), offline.peekQueue(scope),
    ]);
    return { clients, queue };
  },
};

declare global {
  interface Window { offlineRecovery: typeof offlineRecovery; }
}
window.offlineRecovery = offlineRecovery;
