import React, { useCallback, useEffect, useState } from 'react';
import { Download, ListChecks, Plus, Upload } from 'lucide-react';
import { Button, Menu, Dialog, EmptyState, InlineStatus, Select, TextAreaField, TextField } from '../../components/ui';
import { BackLink } from '../components/BackLink';
import { CatalogImport } from '../components/CatalogImport';
import { CatalogStarter } from '../components/CatalogStarter';
import { TemplateManager } from '../components/TemplateManager';
import { useQuoteTemplates } from '../hooks/useQuoteTemplates';
import { useSession } from '../contexts/SessionContext';
import {
  buildItem, CATALOG_CATEGORIES, CATALOG_UNITS, exportCatalogCsv, findExisting, isUsed, MAX_NAME, priceLabel, searchCatalog, validateDraft,
  type CatalogDraft, type CatalogFieldErrors,
} from '../domain/catalog';
import { missingStarters } from '../domain/catalogStarter';
import { parseItalianNumber } from '../domain/csv';
import { loadCatalog, removeCatalogItem, stageCatalogItem, type Loaded } from '../services/outbox/catalogOps';
import { activeRole } from '../services/workspace';
import { logger } from '../services/logger';
import { downloadCsv } from '../utils/downloadCsv';
import type { CatalogItem, CatalogUnit } from '../../types';
import '../styles/catalog.css';

export interface CatalogViewProps {
  items: CatalogItem[];
  state: Loaded<CatalogItem>['state'] | 'loading';
  fresh: boolean;
  /** Only the Titolare deletes. */
  canDelete: boolean;
  canEdit: boolean;
  onSave: (item: CatalogItem, isNew: boolean) => Promise<void>;
  onRemove: (item: CatalogItem) => Promise<void>;
  onBack: () => void;
  backLabel?: string;
  /** Rendered after the price list: the «Modelli» section (#54). */
  footer?: React.ReactNode;
}

const euroText = (cents: number | undefined) => cents === undefined ? '' : (cents / 100).toFixed(2).replace('.', ',');

function ItemForm({ item, canDelete, onSave, onRemove, onClose }: {
  item: CatalogItem | null; canDelete: boolean; onSave: CatalogViewProps['onSave']; onRemove: CatalogViewProps['onRemove']; onClose: () => void;
}) {
  const [form, setForm] = useState({
    name: item?.name ?? '', category: item?.category ?? 'altro', unit: (item?.unit ?? 'm2') as CatalogUnit,
    price: euroText(item?.priceCents), cost: euroText(item?.costCents), notes: item?.notes ?? '',
  });
  const [errors, setErrors] = useState<CatalogFieldErrors>({});
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const set = (patch: Partial<typeof form>) => { setForm({ ...form, ...patch }); setErrors({}); };

  const run = async (action: () => Promise<void>) => {
    setFailed(false);
    try { await action(); onClose(); } catch (error) { logger.warn('CATALOG_SAVE_FAILED', { error: (error as Error)?.name }); setFailed(true); }
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const price = parseItalianNumber(form.price);
    const cost = form.cost.trim() ? parseItalianNumber(form.cost) : undefined;
    const draft: CatalogDraft = {
      name: form.name, category: form.category, unit: form.unit, notes: form.notes,
      priceCents: price === null ? -1 : Math.round(price * 100),
      ...(cost === undefined ? {} : { costCents: cost === null ? -1 : Math.round(cost * 100) }),
    };
    const found = validateDraft(draft);
    setErrors(found);
    if (!Object.keys(found).length) void run(() => onSave(buildItem(draft, { previous: item ?? undefined }), !item));
  };

  return (
    <form className="catalog__form" onSubmit={submit} noValidate>
      <TextField label="Nome della lavorazione" value={form.name} maxLength={MAX_NAME} error={errors.name} onChange={event => set({ name: event.target.value })} />
      <div className="catalog__pair">
        <TextField label="Prezzo (€)" numeric value={form.price} error={errors.price} onChange={event => set({ price: event.target.value })} />
        <Select label="Unità" value={form.unit} error={errors.unit} options={CATALOG_UNITS.map(u => ({ value: u.value, label: u.label }))}
          onChange={event => set({ unit: event.target.value as CatalogUnit })} />
      </div>
      <Select label="Categoria" value={form.category} options={CATALOG_CATEGORIES.map(c => ({ value: c.value, label: c.label }))}
        onChange={event => set({ category: event.target.value })} />
      <TextField label="Costo per te (€)" optional hint="Non compare mai nel preventivo." numeric value={form.cost} error={errors.cost} onChange={event => set({ cost: event.target.value })} />
      <TextAreaField label="Note interne" optional value={form.notes} error={errors.notes} onChange={event => set({ notes: event.target.value })} />
      {item && <p className="catalog__muted">I preventivi già fatti non cambiano.</p>}
      {failed && <InlineStatus tone="danger">Non è stato possibile salvare su questo dispositivo. Riprova.</InlineStatus>}
      <div className="catalog__actions">
        <Button type="submit">Salva</Button>
        <Button variant="outline" onClick={onClose}>Annulla</Button>
        {item && <Button variant="ghost" onClick={() => { void run(() => onSave({ ...item, active: !item.active, updatedAt: new Date().toISOString() }, false)); }}>
          {item.active ? 'Disattiva' : 'Riattiva'}
        </Button>}
        {item && canDelete && !isUsed(item) && (confirming
          ? <Button variant="danger-solid" onClick={() => { void run(() => onRemove(item)); }}>Sì, elimina</Button>
          : <Button variant="danger" onClick={() => setConfirming(true)}>Elimina</Button>)}
      </div>
    </form>
  );
}

/** The screen without data access (used by the component page of the browser tests). */
export const CatalogView: React.FC<CatalogViewProps> = ({ items, state, fresh, canDelete, canEdit, onSave, onRemove, onBack, backLabel = 'Impostazioni', footer }) => {
  const [query, setQuery] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  /** undefined: closed; null: new entry. */
  const [editing, setEditing] = useState<CatalogItem | null | undefined>(undefined);
  const [importing, setImporting] = useState(false);
  const [starting, setStarting] = useState(false);
  const usable = state === 'ready' && canEdit;
  const found = searchCatalog(items, query, { includeInactive: showInactive });
  const inactive = items.filter(item => !item.active).length;
  const starters = missingStarters(items);
  const addMany = async (drafts: CatalogDraft[]) => {
    // A retry after a partial failure skips what is already saved.
    for (const draft of drafts) if (!findExisting(items, draft.name, draft.unit)) await onSave(buildItem(draft), true);
  };
  const add = <Button variant={items.length ? 'primary' : 'outline'} iconStart={<Plus size={18} aria-hidden="true" />} onClick={() => setEditing(null)}>Aggiungi voce</Button>;
  const upload = <Button variant="outline" iconStart={<Upload size={18} aria-hidden="true" />} onClick={() => setImporting(true)}>Importa da Excel o CSV</Button>;

  return (
    <div className="catalog">
      <div><BackLink label={backLabel} onClick={onBack} /></div>
      <h1 className="catalog__title">I miei prezzi</h1>
      <p className="catalog__intro">Le ritrovi pronte in ogni preventivo. Quelli già fatti non cambiano.</p>
      {state === 'loading' && <p className="catalog__muted" role="status">Carico i tuoi prezzi…</p>}
      {state === 'unavailable' && <InlineStatus tone="info">Il listino non è ancora disponibile.</InlineStatus>}
      {state === 'unknown' && <InlineStatus tone="offline">Il listino si apre quando torni online.</InlineStatus>}
      {state === 'ready' && !fresh && <InlineStatus tone="offline">Sei senza rete: vedi la copia sul dispositivo. Le modifiche partono alla connessione.</InlineStatus>}
      {state === 'ready' && !items.length && (
        <EmptyState title="Non hai ancora prezzi salvati" description="Parti dall’elenco delle lavorazioni comuni: spunta quelle che fai e correggi i prezzi."
          action={canEdit ? <Button iconStart={<ListChecks size={18} aria-hidden="true" />} onClick={() => setStarting(true)}>Scegli le tue lavorazioni</Button> : undefined}
          secondaryAction={canEdit ? <>{add}{upload}</> : undefined} />
      )}
      {state === 'ready' && items.length > 0 && (
        <>
          <div className="catalog__bar">
            {usable && add}
            <Menu label="Altre azioni sui prezzi" items={[
              ...(usable && starters.length ? [{ id: 'starters', label: 'Aggiungi dalle comuni', icon: <ListChecks size={18} />, onSelect: () => setStarting(true) }] : []),
              ...(usable ? [{ id: 'import', label: 'Importa da Excel o CSV', icon: <Upload size={18} />, onSelect: () => setImporting(true) }] : []),
              { id: 'export', label: 'Esporta CSV', icon: <Download size={18} />, onSelect: () => downloadCsv('listino.csv', exportCatalogCsv(items)) },
            ]} />
          </div>
          <TextField label="Cerca" type="search" value={query} onChange={event => setQuery(event.target.value)} />
          {inactive > 0 && (
            <label className="catalog-check">
              <input type="checkbox" checked={showInactive} onChange={event => setShowInactive(event.target.checked)} />
              Mostra le voci disattivate ({inactive})
            </label>
          )}
          {!found.length && <p className="catalog__muted" role="status">Nessuna voce trovata.</p>}
          {CATALOG_CATEGORIES.map(category => {
            const group = found.filter(item => (CATALOG_CATEGORIES.some(c => c.value === item.category) ? item.category : 'altro') === category.value);
            if (!group.length) return null;
            return (
              <section key={category.value} className="catalog__group" aria-label={category.label}>
                <h2>{category.label}</h2>
                <ul className="catalog__list">
                  {group.map(item => (
                    <li key={item.id}>
                      <button type="button" className="catalog-row" disabled={!canEdit} onClick={() => setEditing(item)}>
                        <span className="catalog-row__text">
                          <span>{item.name}</span>
                          {!item.active && <span className="catalog-row__meta">Disattivata</span>}
                        </span>
                        <span className="catalog-row__price">{priceLabel(item.priceCents, item.unit)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      )}
      {footer}
      <Dialog open={editing !== undefined} onClose={() => setEditing(undefined)} title={editing ? 'Modifica voce' : 'Nuova voce'} variant="sheet">
        {editing !== undefined && <ItemForm key={editing?.id ?? 'new'} item={editing} canDelete={canDelete} onSave={onSave} onRemove={onRemove} onClose={() => setEditing(undefined)} />}
      </Dialog>
      <Dialog open={importing} onClose={() => setImporting(false)} title="Importa da Excel o CSV" variant="sheet" size="wide">
        {importing && <CatalogImport existing={items} onClose={() => setImporting(false)} onImport={addMany} />}
      </Dialog>
      <Dialog open={starting} onClose={() => setStarting(false)} title="Scegli le tue lavorazioni" variant="sheet" size="wide"
        description="Spunta quelle che fai e scrivi il tuo prezzo. Potrai cambiarle quando vuoi.">
        {starting && <CatalogStarter starters={starters} onClose={() => setStarting(false)} onSave={addMany} />}
      </Dialog>
    </div>
  );
};

/** «I miei prezzi» (#53): the device copy first, refreshed from the server; changes work offline. */
export const CatalogScreen: React.FC<{ onBack: () => void; backLabel?: string }> = ({ onBack, backLabel }) => {
  const { userId } = useSession();
  const [data, setData] = useState<{ items: CatalogItem[]; state: CatalogViewProps['state']; fresh: boolean }>({ items: [], state: 'loading', fresh: true });

  const reload = useCallback(async (isCurrent: () => boolean = () => true) => {
    if (!userId) return;
    try {
      const loaded = await loadCatalog(userId);
      if (isCurrent()) setData(loaded);
    } catch (error) {
      logger.warn('CATALOG_LOAD_FAILED', { error: (error as Error)?.name });
      if (isCurrent()) setData({ items: [], state: 'unknown', fresh: false });
    }
  }, [userId]);

  useEffect(() => {
    let current = true;
    const refresh = () => { void reload(() => current); };
    refresh();
    window.addEventListener('online', refresh);
    return () => { current = false; window.removeEventListener('online', refresh); };
  }, [reload]);

  // The device copy already holds the change: show it without waiting for the server.
  const apply = (change: (items: CatalogItem[]) => CatalogItem[]) => setData(previous => ({ ...previous, items: change(previous.items) }));
  const role = userId ? activeRole(userId) : 'viewer';
  const templates = useQuoteTemplates(true);

  return <CatalogView {...data} onBack={onBack} backLabel={backLabel} canEdit={role !== 'viewer'} canDelete={role === 'owner'}
    footer={<TemplateManager templates={templates.all} state={templates.state} fresh={templates.fresh} onRename={templates.rename} onRemove={templates.remove}
      onAddStarter={role !== 'viewer' ? templates.save : undefined} />}
    onSave={async (item, isNew) => {
      if (!userId) return;
      await stageCatalogItem(item, userId, { isNew });
      apply(items => [...items.filter(other => other.id !== item.id), item]);
    }}
    onRemove={async item => {
      if (!userId) return;
      await removeCatalogItem(item, userId);
      apply(items => items.filter(other => other.id !== item.id));
    }} />;
};
