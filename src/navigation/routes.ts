// Hash routes for the authenticated workspace (#41). Pure: no DOM, no React.
// The URL names the resource (IDs only, never names or contact details); the
// history entry state carries the context (origin, section, scroll, focus).
// Hash URLs work unchanged on Vercel, in Capacitor and in the Vite dev server,
// without a server-side SPA fallback.

export type Section = 'home' | 'clients' | 'quotes' | 'settings';

/** One page per topic under Impostazioni (#209): slug in the address and page title. */
export const SETTINGS_PAGE_TITLES = {
  azienda: 'Dati aziendali',
  collaboratori: 'Collaboratori',
  numerazione: 'Numerazione',
  condizioni: 'IVA, validità e acconto',
  pdf: 'Condizioni e QR del PDF',
  email: 'Risposte alle email',
  richiami: 'Stati e richiami',
  note: 'Note e attività',
  notifiche: 'Notifiche',
  account: 'Account e accessi',
  app: 'Aspetto e spazio',
} as const;
export type SettingsPageId = keyof typeof SETTINGS_PAGE_TITLES;

export type Route =
  | { name: 'home' }
  | { name: 'clients' }
  | { name: 'quotes' }
  | { name: 'client-new' }
  | { name: 'client'; clientId: string }
  | { name: 'client-edit'; clientId: string }
  | { name: 'client-sites'; clientId: string }
  | { name: 'site'; clientId: string; siteId: string }
  | { name: 'quote'; quoteId: string }
  | { name: 'room'; quoteId: string; roomId: string | null }
  | { name: 'quote-photos'; quoteId: string }
  | { name: 'stats' }
  /** The tasks written in the notes of every client. */
  | { name: 'tasks' }
  /** Without `page`: the index of Impostazioni. */
  | { name: 'settings'; page?: SettingsPageId }
  | { name: 'modules' }
  | { name: 'trash' }
  | { name: 'catalog' }
  | { name: 'pdf-style' }
  | { name: 'import-export' }
  // The only route carrying a secret instead of an id: kept in the fragment, never sent to a server.
  | { name: 'invite'; token: string }
  | { name: 'not-found' };

export const HOME: Route = { name: 'home' };

const decode = (part: string) => {
  try { return decodeURIComponent(part); } catch { return null; }
};

/**
 * Parses `#/…`. Returns null for hashes that are not routes (e.g. the skip
 * link's `#workspace-main`), so callers keep the current screen.
 */
export function parseHash(hash: string): Route | null {
  if (hash === '' || hash === '#' || hash === '#/') return HOME;
  if (!hash.startsWith('#/')) return null;
  const path = hash.slice(2).split(/[?#]/)[0].replace(/\/+$/, '');
  const raw = path ? path.split('/') : [];
  const parts = raw.map(decode);
  if (parts.some(part => part === null || part === '')) return { name: 'not-found' };
  const [a, b, c, d, ...rest] = parts as string[];
  if (rest.length) return { name: 'not-found' };
  if (!a) return HOME;
  if (a === 'clienti') {
    if (!b) return { name: 'clients' };
    if (b === 'nuovo' && !c) return { name: 'client-new' };
    if (!c) return { name: 'client', clientId: b };
    if (c === 'modifica' && !d) return { name: 'client-edit', clientId: b };
    if (c === 'cantieri') return d ? { name: 'site', clientId: b, siteId: d } : { name: 'client-sites', clientId: b };
  }
  if (a === 'preventivi') {
    if (!b) return { name: 'quotes' };
    if (!c) return { name: 'quote', quoteId: b };
    if (c === 'foto' && !d) return { name: 'quote-photos', quoteId: b };
    if (c === 'stanze' && d) return { name: 'room', quoteId: b, roomId: d === 'nuova' ? null : d };
  }
  if (a === 'impostazioni') {
    if (!b) return { name: 'settings' };
    if (b === 'moduli' && !c) return { name: 'modules' };
    if (b === 'eliminati' && !c) return { name: 'trash' };
    if (b === 'catalogo' && !c) return { name: 'catalog' };
    if (b === 'aspetto-pdf' && !c) return { name: 'pdf-style' };
    if (b === 'importa-esporta' && !c) return { name: 'import-export' };
    if (Object.keys(SETTINGS_PAGE_TITLES).includes(b) && !c) return { name: 'settings', page: b as SettingsPageId };
  }
  if (a === 'attivita' && !b) return { name: 'tasks' };
  if (a === 'andamento' && !b) return { name: 'stats' };
  // An empty token is the address after the app has put the secret aside (services/inviteToken).
  if (a === 'invito' && !c) return { name: 'invite', token: b ?? '' };
  return { name: 'not-found' };
}

const enc = encodeURIComponent;

export function formatRoute(route: Route): string {
  switch (route.name) {
    case 'home': return '#/';
    case 'clients': return '#/clienti';
    case 'client-new': return '#/clienti/nuovo';
    case 'client': return `#/clienti/${enc(route.clientId)}`;
    case 'client-edit': return `#/clienti/${enc(route.clientId)}/modifica`;
    case 'client-sites': return `#/clienti/${enc(route.clientId)}/cantieri`;
    case 'site': return `#/clienti/${enc(route.clientId)}/cantieri/${enc(route.siteId)}`;
    case 'quote-photos': return `#/preventivi/${enc(route.quoteId)}/foto`;
    case 'stats': return '#/andamento';
    case 'tasks': return '#/attivita';
    case 'quotes': return '#/preventivi';
    case 'quote': return `#/preventivi/${enc(route.quoteId)}`;
    case 'room': return `#/preventivi/${enc(route.quoteId)}/stanze/${route.roomId ? enc(route.roomId) : 'nuova'}`;
    case 'settings': return route.page ? `#/impostazioni/${route.page}` : '#/impostazioni';
    case 'modules': return '#/impostazioni/moduli';
    case 'trash': return '#/impostazioni/eliminati';
    case 'catalog': return '#/impostazioni/catalogo';
    case 'pdf-style': return '#/impostazioni/aspetto-pdf';
    case 'import-export': return '#/impostazioni/importa-esporta';
    case 'invite': return route.token ? `#/invito/${enc(route.token)}` : '#/invito';
    case 'not-found': return '#/non-trovata';
  }
}

export const sameRoute = (a: Route, b: Route) => formatRoute(a) === formatRoute(b);

/** Root route of each bottom-nav destination. */
export const sectionRoot: Record<Section, Route> = {
  home: HOME,
  clients: { name: 'clients' },
  quotes: { name: 'quotes' },
  settings: { name: 'settings' },
};

/** Section a route belongs to when nothing else is known (deep link, reload without state). */
export function defaultSection(route: Route): Section {
  switch (route.name) {
    case 'home': case 'invite': case 'not-found': case 'stats': case 'tasks': return 'home';
    case 'clients': case 'client-new': case 'client': case 'client-edit': case 'client-sites': case 'site': return 'clients';
    case 'quotes': case 'quote': case 'room': case 'quote-photos': return 'quotes';
    case 'settings': case 'modules': case 'trash': case 'catalog': case 'pdf-style': case 'import-export': return 'settings';
  }
}

/** True for the four top-level destinations (no back link, nav item is the way back). */
export const isSectionRoot = (route: Route) =>
  route.name === 'home' || route.name === 'clients' || route.name === 'quotes' || (route.name === 'settings' && !route.page);

/**
 * Section highlighted after navigating from `current` (in `currentSection`) to `next`.
 * Drilling down keeps the tab you are in (a client opened from Home stays under
 * Home); a section root always selects its own tab.
 */
export function nextSection(next: Route, currentSection: Section): Section {
  if (isSectionRoot(next)) return defaultSection(next);
  if (defaultSection(next) === 'settings') return 'settings';
  if (currentSection === 'settings') return defaultSection(next);
  return currentSection;
}

/** Where "back" goes when the history has no previous in-app entry (direct link, new tab). */
export function parentRoute(route: Route): Route | null {
  switch (route.name) {
    case 'client-new': return { name: 'clients' };
    case 'client': return { name: 'clients' };
    case 'client-edit': return { name: 'client', clientId: route.clientId };
    case 'client-sites': return { name: 'client', clientId: route.clientId };
    case 'site': return { name: 'client-sites', clientId: route.clientId };
    case 'quote-photos': return { name: 'quote', quoteId: route.quoteId };
    case 'stats': case 'tasks': return HOME;
    case 'quote': return { name: 'quotes' };
    case 'room': return { name: 'quote', quoteId: route.quoteId };
    case 'settings': return route.page ? { name: 'settings' } : null;
    case 'modules': return { name: 'settings' };
    case 'trash': return { name: 'settings' };
    case 'catalog': return { name: 'settings' };
    case 'pdf-style': return { name: 'settings' };
    case 'import-export': return { name: 'settings' };
    case 'invite': return HOME;
    case 'not-found': return HOME;
    default: return null;
  }
}

/**
 * A room URL that the quote cannot show (not an Interni quote, or a room id it does not
 * have) is replaced by the quote itself: never a blank screen, never a new-room form
 * opened by a stale link. Only the explicit `nuova` opens an empty room. Null: keep it.
 */
export function roomRouteFallback(route: Route, quote: { acceptsRooms: boolean; rooms: readonly { id: string }[] }): Route | null {
  if (route.name !== 'room') return null;
  const valid = quote.acceptsRooms && (route.roomId === null || quote.rooms.some(room => room.id === route.roomId));
  return valid ? null : { name: 'quote', quoteId: route.quoteId };
}

export interface LabelLookup {
  /** The archive is loaded: an unknown id is a missing resource, not one still loading. */
  ready?: boolean;
  clientName?: (clientId: string) => string | undefined;
  quoteLabel?: (quoteId: string) => string | undefined;
}

/** Short destination name used in back links: «‹ Preventivi», «‹ Maria Rossi». */
export function destinationLabel(route: Route, lookup: LabelLookup = {}): string {
  switch (route.name) {
    case 'home': return 'Home';
    case 'clients': return 'Clienti';
    case 'quotes': return 'Preventivi';
    case 'settings': return route.page ? SETTINGS_PAGE_TITLES[route.page] : 'Impostazioni';
    case 'modules': return 'Testi pronti';
    case 'trash': return 'Eliminati';
    case 'catalog': return 'I miei prezzi';
    case 'stats': return 'Andamento';
    case 'tasks': return 'Attività';
    case 'client-sites': return 'Cantieri';
    case 'site': return 'Cantiere';
    case 'quote-photos': return 'Prima e dopo';
    case 'pdf-style': return 'Aspetto del PDF';
    case 'import-export': return 'Importa, esporta e privacy';
    case 'invite': return 'Invito';
    case 'client': case 'client-edit': return lookup.clientName?.(route.clientId) || 'Cliente';
    case 'quote': case 'room': return lookup.quoteLabel?.(route.quoteId) || 'Preventivo';
    case 'client-new': return 'Nuovo cliente';
    case 'not-found': return 'Home';
  }
}

/** Screen title for document.title (the page H1 is a subset of it). */
export function screenTitle(route: Route, lookup: LabelLookup = {}): string {
  switch (route.name) {
    case 'client-new': return 'Nuovo cliente';
    case 'client-edit': return `Modifica ${lookup.clientName?.(route.clientId) || 'cliente'}`;
    case 'room': return route.roomId ? 'Modifica stanza' : 'Nuova stanza';
    case 'modules': return 'Testi pronti';
    case 'not-found': return 'Pagina non trovata';
    case 'client': if (lookup.ready && !lookup.clientName?.(route.clientId)) return 'Cliente non trovato'; break;
    case 'quote': if (lookup.ready && !lookup.quoteLabel?.(route.quoteId)) return 'Preventivo non trovato'; break;
    default: break;
  }
  return destinationLabel(route, lookup);
}

export const documentTitle = (route: Route, lookup: LabelLookup = {}) => `${screenTitle(route, lookup)} · Myllo`;

/** Context saved in each history entry by the workspace router. */
export interface EntryState {
  myllo: 1;
  /** Position in the in-app stack: 0 = first entry of this tab (no in-app back). */
  idx: number;
  section: Section;
  /** Hash of the screen this one was opened from (for the back link name and target). */
  from?: string;
  scrollY?: number;
  focus?: FocusMemo;
}

export function readEntryState(value: unknown): EntryState | null {
  if (!value || typeof value !== 'object') return null;
  const state = value as Partial<EntryState>;
  if (state.myllo !== 1 || typeof state.idx !== 'number' || !Number.isFinite(state.idx)) return null;
  const section = state.section && state.section in sectionRoot ? state.section : 'home';
  return {
    myllo: 1, idx: Math.max(0, Math.floor(state.idx)), section,
    from: typeof state.from === 'string' ? state.from : undefined,
    scrollY: typeof state.scrollY === 'number' && Number.isFinite(state.scrollY) ? Math.max(0, state.scrollY) : undefined,
    focus: state.focus && typeof state.focus === 'object' ? state.focus : undefined,
  };
}

/**
 * Back target: the screen this entry was opened from, else the parent of the
 * route (archive fallback). `viaHistory` says whether history.back() reaches it.
 */
export function backTarget(route: Route, state: EntryState | null): { route: Route; viaHistory: boolean } | null {
  const from = state?.from ? parseHash(state.from) : null;
  if (from && state && state.idx > 0 && !sameRoute(from, route)) return { route: from, viaHistory: true };
  const parent = parentRoute(route);
  return parent ? { route: parent, viaHistory: false } : null;
}

/** How to find again the control that had focus when the user left a list. */
export interface FocusMemo {
  id?: string;
  label?: string;
  index?: number;
}

export interface FocusCandidate { id?: string; label?: string }

/** Picks the control to refocus on return: same id, else same accessible name (nearest to the old position), else same position. */
export function findFocusIndex(memo: FocusMemo | undefined, candidates: FocusCandidate[]): number {
  if (!memo || !candidates.length) return -1;
  if (memo.id) {
    const byId = candidates.findIndex(candidate => candidate.id === memo.id);
    if (byId >= 0) return byId;
  }
  if (memo.label) {
    const matches = candidates.map((candidate, index) => candidate.label === memo.label ? index : -1).filter(index => index >= 0);
    if (matches.length) {
      const anchor = memo.index ?? 0;
      return matches.reduce((best, index) => Math.abs(index - anchor) < Math.abs(best - anchor) ? index : best, matches[0]);
    }
  }
  if (typeof memo.index === 'number' && memo.index >= 0 && memo.index < candidates.length) return memo.index;
  return -1;
}
