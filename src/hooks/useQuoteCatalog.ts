// «I miei prezzi» while writing a quote (slot row-catalog, #53). Hidden on a server without 0007
// and while the price list is empty: the «Aggiungi voce» button stays as in 0.0.3. The first
// «Salva nei miei prezzi» on a row creates the list.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CatalogItem, ExtraItem, WorkItem } from '../../types';
import { loadCatalog, markCatalogItemUsed, stageCatalogItem } from '../services/outbox/catalogOps';
import { scheduleSync } from '../services/offline';
import { buildItem, draftFromRow, findExisting, searchCatalog, toExtraItem, toView, toWorkItem, unitOfBilling, type CatalogItemView } from '../domain/catalog';
import { logger } from '../services/logger';

export type SaveState = 'idle' | 'saving' | 'saved' | 'exists' | null;

/** What QuoteWorkItems needs: absent props mean «no price list». */
export interface RowCatalog {
  /** null = no picker (no price list, or empty). */
  search: (query: string) => CatalogItemView[] | null;
  pick: (view: CatalogItemView, id: string, qty?: number) => WorkItem | null;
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
    loadCatalog(userId).then(loaded => { if (active) { setState(loaded.state); setItems(loaded.items); } },
      error => logger.warn('catalog.load_failed', { error }));
    return () => { active = false; };
  }, [userId]);

  const activeItems = useMemo(() => items.filter(item => item.active !== false), [items]);
  const search = useCallback((query: string) => activeItems.length ? searchCatalog(activeItems, query, { limit: 8 }).map(toView) : null, [activeItems]);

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

  return useMemo(() => state === 'ready' ? { search, pick, pickExtra, saveState, save } : null, [state, search, pick, pickExtra, saveState, save]);
}
