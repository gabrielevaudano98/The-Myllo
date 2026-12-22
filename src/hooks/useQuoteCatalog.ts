// «I miei prezzi» while writing a quote (slot row-catalog, #53). Hidden on a server without 0007
// and while the price list is empty: the «Aggiungi voce» button stays as in 0.0.3. The first
// «Salva nei miei prezzi» on a row creates the list. Rooms offer the whole list instead of the
// common works, and start from its painting price.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CatalogItem, ExtraItem, WorkItem } from '../../types';
import { loadCatalog, loadLocalCatalog, markCatalogItemUsed, stageCatalogItem } from '../services/outbox/catalogOps';
import { scheduleSync } from '../services/offline';
import { buildItem, draftFromRow, findExisting, searchCatalog, toExtraItem, toView, toWorkItem, unitOfBilling, type CatalogItemView } from '../domain/catalog';
import { paintDefault, paintProducts, type PaintProduct } from '../domain/catalogStarter';
import { logger } from '../services/logger';

export type SaveState = 'idle' | 'saving' | 'saved' | 'exists' | null;

/** What QuoteWorkItems needs: absent props mean «no price list». */
export interface RowCatalog {
  /** null = no picker (no price list, or empty). */
  search: (query: string, limit?: number) => CatalogItemView[] | null;
  pick: (view: CatalogItemView, id: string, qty?: number) => WorkItem | null;
  /** Every active entry, most used first; empty when the user has no price list yet. */
  entries: CatalogItemView[];
  /** Paints of a room and what a new room starts with. */
  paints: PaintProduct[];
  paintDefault: { type: string; price: number };
  /** Same as `pick`, for the works of a room. */
  pickExtra: (view: CatalogItemView, id: string) => ExtraItem | null;
  saveState: (row: CatalogRow) => SaveState;
  save: (row: CatalogRow) => void;
}

export type CatalogRow = Pick<WorkItem, 'id' | 'name' | 'price' | 'billing'>;

export function useQuoteCatalog(userId: string | null): RowCatalog | null {
  const [state, setState] = useState<'ready' | 'unavailable' | 'unknown'>('unknown');
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [saving, setSaving] = useState<Record<string, 'saving' | 'saved'>>({});

  useEffect(() => {
    if (!userId) return;
    let active = true;
    let settled = false;
    const show = (loaded: Awaited<ReturnType<typeof loadCatalog>>) => { if (active) { setState(loaded.state); setItems(loaded.items); } };
    // The device copy first: a room opened right away already has the user's prices.
    void loadLocalCatalog(userId).then(local => { if (!settled && local.state === 'ready') show(local); }, () => {});
    loadCatalog(userId).then(loaded => { settled = true; show(loaded); },
      error => logger.warn('catalog.load_failed', { error }));
    return () => { active = false; };
  }, [userId]);

  const activeItems = useMemo(() => items.filter(item => item.active !== false), [items]);
  const search = useCallback((query: string, limit = 8) => activeItems.length ? searchCatalog(activeItems, query, { limit }).map(toView) : null, [activeItems]);

  const entries = useMemo(() => searchCatalog(activeItems, '').map(toView), [activeItems]);
  const paints = useMemo(() => paintProducts(searchCatalog(activeItems, '')), [activeItems]);
  const startPaint = useMemo(() => paintDefault(searchCatalog(activeItems, '')), [activeItems]);

  const use = useCallback((view: CatalogItemView) => {
    const item = items.find(entry => entry.id === view.id);
    if (!item || !userId) return null;
    // Usage count only (used entries are deactivated, never deleted); the row is an independent copy.
    void markCatalogItemUsed(item, userId).then(updated => setItems(list => list.map(entry => entry.id === updated.id ? updated : entry))).catch(() => {});
    return item;
  }, [items, userId]);
  const pick = useCallback((view: CatalogItemView, id: string, qty = 1) => {
    const item = use(view);
    return item && toWorkItem(item, id, qty);
  }, [use]);
  const pickExtra = useCallback((view: CatalogItemView, id: string) => {
    const item = use(view);
    return item && toExtraItem(item, id);
  }, [use]);

  const saveState = useCallback((row: CatalogRow): SaveState => {
    // Only a named, priced row can become a price list entry.
    if (state !== 'ready' || !row.name?.trim() || !(row.price > 0)) return null;
    if (saving[row.id]) return saving[row.id];
    return findExisting(items, row.name, unitOfBilling(row.billing)) ? 'exists' : 'idle';
  }, [state, saving, items]);

  const save = useCallback((row: CatalogRow) => {
    if (!userId || state !== 'ready' || !row.name?.trim()) return;
    const item = buildItem(draftFromRow(row));
    setSaving(previous => ({ ...previous, [row.id]: 'saving' }));
    void stageCatalogItem(item, userId, { isNew: true }).then(() => {
      setItems(list => [...list, item]);
      setSaving(previous => ({ ...previous, [row.id]: 'saved' }));
      if (navigator.onLine) scheduleSync(userId);
    }, error => {
      logger.warn('catalog.save_failed', { error });
      setSaving(previous => { const rest = { ...previous }; delete rest[row.id]; return rest; });
    });
  }, [userId, state]);

  return useMemo(() => state === 'ready' ? { search, entries, paints, paintDefault: startPaint, pick, pickExtra, saveState, save } : null,
    [state, search, entries, paints, startPaint, pick, pickExtra, saveState, save]);
}
