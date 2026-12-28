import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Link2, Plus, Trash2 } from 'lucide-react';
import type { WorkItem } from '../../types';
import { CatalogPicker, SaveToCatalogButton } from './CatalogPicker';
import type { RowCatalog } from '../hooks/useQuoteCatalog';
import { Button, Dialog, Field, SegmentedControl } from '../../components/ui';
import { NumberField } from '../../components/ui/NumberInput';
import { money, workLine } from '../domain/quote';
import { decideItemUpdate, isLinkedToArea, qtyError, UNIT_SHORT, UNIT_WORDS, type Billing } from '../domain/workItemUnit';
import { formatMeasure } from '../domain/roomMeasurements';
import { commonWorkRow, findByName, worksToOffer, type CommonWork } from '../domain/commonWorks';
import '../styles/measure.css';

interface QuoteWorkItemsProps {
  workItems: WorkItem[];
  showContext?: boolean;
  /** External area (m²): per-m² rows can follow it, and switching to m² proposes it. */
  area?: number;
  onAdd: () => void;
  onChange: (id: string, patch: Partial<WorkItem>) => void;
  onRemove: (id: string) => void;
  /** Slot row-catalog (#53): absent = no price list, the add button stays as in 0.0.3. */
  catalog?: RowCatalog | null;
  /** Adds a ready row (from the price list or typed as a free entry). */
  onAddRow?: (row: Omit<WorkItem, 'id'>) => void;
  /** Frequent works of this kind of job, added with one tap (needs `onAddRow`). */
  suggestions?: readonly CommonWork[];
  /** Row to show already open, e.g. the one without a price seen before sending. */
  initialOpenId?: string | null;
  /** Undo and redo, beside the title. */
  tools?: ReactNode;
}

const quantity = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 3 });
export const formatQty = (value: number | undefined) => quantity.format(Number.isFinite(value) ? (value as number) : 0);

export const BILLING_OPTIONS: { value: Billing; label: string }[] = [
  { value: 'per_sqm', label: 'm²' },
  { value: 'fixed', label: 'Pezzi' },
  { value: 'per_hour', label: 'Ore' },
];

/** `3 m² × 12,50 €` — the row formula shown next to each amount. */
/** Metres and «cadauno» show up only on rows that already use them (price list, frequent works). */
const billingOptions = (current: Billing) => current === 'per_m' || current === 'per_piece'
  ? [...BILLING_OPTIONS, { value: current, label: UNIT_SHORT[current] }] : BILLING_OPTIONS;

export const rowFormula = (qty: number | undefined, billing: Billing, price: number | undefined) =>
  `${formatQty(qty ?? 1)} ${UNIT_SHORT[billing]} × ${money(price || 0)}`;

/** DOM id of the price of a row, to lead there from the last check before sending. */
export const workPriceId = (itemId: string) => `work-price-${itemId}`;

interface PendingUnit { id: string; name: string; from: Billing; to: Billing; qty: number; price: number }

export interface UnitChangeDialogProps {
  open: boolean;
  name: string;
  from: Billing;
  to: Billing;
  /** Proposed quantity in the new unit. */
  qty: number;
  price: number;
  /** When the quantity comes from a measured surface it is shown, not typed. */
  lockedQty?: string;
  onCancel: () => void;
  onConfirm: (qty: number) => void;
}

/**
 * Confirms the quantity before a row changes unit (#43): 80 m² never silently become
 * 80 pieces or 80 hours. The new amount is shown before it is applied.
 */
export function UnitChangeDialog({ open, name, from, to, qty, price, lockedQty, onCancel, onConfirm }: UnitChangeDialogProps) {
  const [value, setValue] = useState(qty);
  useEffect(() => { if (open) setValue(qty); }, [open, qty]);
  const valid = Number.isFinite(value) && value >= 0;
  return (
    <Dialog open={open} onClose={onCancel} role="alertdialog" title={`Cambiare unità in ${UNIT_WORDS[to]}?`}
      description={`«${name}» passa da ${UNIT_WORDS[from]} a ${UNIT_WORDS[to]}. Controlla la quantità prima di applicare il prezzo.`}
      footer={<>
        <Button variant="outline" onClick={onCancel} data-autofocus>Annulla</Button>
        <Button variant="primary" disabled={!valid} onClick={() => valid && onConfirm(value)}>Cambia unità</Button>
      </>}>
      <div className="measure-ui unit-dialog">
        {lockedQty
          ? <p className="unit-dialog__locked"><span>Nuova quantità</span><strong>{lockedQty}</strong></p>
          : <NumberField label="Nuova quantità" unit={UNIT_SHORT[to]} unitName={`in ${UNIT_WORDS[to]}`} value={value} onChange={setValue}
              emptyValue={NaN} showZero error={valid ? undefined : 'Inserisci la quantità, ad esempio 1.'} />}
        <p className="unit-dialog__result">
          <span>Nuovo importo</span>
          <span className="unit-dialog__formula">{valid ? rowFormula(value, to, price) : ''}</span>
          <strong>{valid ? money((workLine({ id: 'preview', name, price, billing: to, qty: value }).amountCents) / 100) : '—'}</strong>
        </p>
      </div>
    </Dialog>
  );
}

export function QuoteWorkItems({ workItems, showContext, area, onAdd, onChange, onRemove, catalog, onAddRow, suggestions, initialOpenId, tools }: QuoteWorkItemsProps) {
  const panelId = useId();
  const [query, setQuery] = useState('');
  const results = catalog && onAddRow ? catalog.search(query) : null;
  const [expandedId, setExpandedId] = useState<string | null>(initialOpenId ?? null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [pendingUnit, setPendingUnit] = useState<PendingUnit | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const summaries = useRef(new Map<string, HTMLButtonElement>());
  const descriptions = useRef(new Map<string, HTMLInputElement>());
  const prices = useRef(new Map<string, HTMLInputElement>());
  const quantities = useRef(new Map<string, HTMLInputElement>());
  const keep = (map: typeof descriptions, id: string) => (node: HTMLInputElement | null) => { if (node) map.current.set(id, node); else map.current.delete(id); };
  const addSnapshot = useRef<Set<string> | null>(null);
  const focusNewId = useRef<string | null>(null);
  const focusAfterRemove = useRef<{ id: string; index: number } | null>(null);

  // Only an explicit Add opens/focuses a new row; a refresh must not steal focus.
  useLayoutEffect(() => {
    if (addSnapshot.current) {
      const previous = addSnapshot.current;
      const added = workItems.find(item => !previous.has(item.id));
      addSnapshot.current = null;
      if (added) {
        focusNewId.current = added.id;
        setExpandedId(added.id);
      }
    }
    const removed = focusAfterRemove.current;
    if (removed && !workItems.some(item => item.id === removed.id)) {
      focusAfterRemove.current = null;
      const next = workItems[removed.index] ?? workItems[removed.index - 1];
      if (next) summaries.current.get(next.id)?.focus();
      else addButton.current?.focus();
    }
  }, [workItems]);

  useLayoutEffect(() => {
    if (focusNewId.current && focusNewId.current === expandedId) {
      // The first thing still missing: what it is, then its price, then how much of it.
      const id = focusNewId.current;
      const item = workItems.find(entry => entry.id === id);
      const target = !item?.name?.trim() ? descriptions : !(item.price > 0) ? prices : quantities;
      target.current.get(id)?.focus();
      focusNewId.current = null;
    }
  }, [expandedId, workItems]);

  const addRow = (row: Omit<WorkItem, 'id'>) => {
    addSnapshot.current = new Set(workItems.map(item => item.id));
    onAddRow?.(row);
  };
  /** A frequent work uses the user's own entry with the same name, price and unit included. */
  const addCommon = (work: CommonWork) => {
    const own = catalog && findByName(catalog.entries, work.name);
    const picked = own && catalog.pick(own, 'new', area && own.billing === 'per_sqm' ? area : 1);
    if (!picked) { addRow(commonWorkRow(work, area)); return; }
    const { id: _id, ...rest } = picked;
    addRow(rest);
  };
  const chips = suggestions && onAddRow ? worksToOffer(suggestions, workItems) : [];

  const collapse = (id: string) => {
    // Restore focus before hiding fields, including when using the footer action.
    summaries.current.get(id)?.focus();
    setExpandedId(current => current === id ? null : current);
  };

  const change = (item: WorkItem, patch: Partial<WorkItem>) => {
    const decision = decideItemUpdate(item, patch, area);
    if (decision.action === 'confirm' && patch.billing) {
      setPendingUnit({ id: item.id, name: item.name?.trim() || 'Nuova lavorazione', from: item.billing, to: patch.billing, qty: decision.to, price: item.price || 0 });
      return;
    }
    onChange(item.id, patch.billing ? { ...patch, qty: decision.item.qty } : patch);
  };

  const confirmRemove = () => {
    const index = workItems.findIndex(item => item.id === pendingDelete);
    setPendingDelete(null);
    if (index < 0) return;
    const id = workItems[index].id;
    focusAfterRemove.current = { id, index };
    setExpandedId(current => current === id ? null : current);
    onRemove(id);
  };
  const deleting = workItems.find(item => item.id === pendingDelete);
  const hasArea = area !== undefined && area > 0;

  return (
    <section className="quote-work-panel measure-ui work-panel" aria-labelledby={`${panelId}-title`}>
      <header className="work-panel__header">
        <h2 id={`${panelId}-title`} className="work-panel__title">Lavorazioni</h2>
        {workItems.length > 0 && <p className="work-panel__meta">{workItems.length === 1 ? '1 lavorazione' : `${workItems.length} lavorazioni`}</p>}
        {tools}
      </header>
      {workItems.length === 0 && <div className="work-panel__empty">
        <p className="work-panel__empty-title">Nessuna lavorazione aggiunta.</p>
        <p className="work-panel__hint">{chips.length ? 'Toccane una frequente oppure scrivi la tua.' : 'Aggiungi la prima.'}</p>
      </div>}
      {workItems.length > 0 && <div className="quote-work-columns" aria-hidden="true">
        <span>Lavorazione</span><span>Quantità</span><span>Prezzo</span><span>Importo</span><span />
      </div>}
      <div className="quote-work-list">
        {workItems.map((item, index) => {
          const open = expandedId === item.id;
          const name = item.name?.trim() || 'Nuova lavorazione';
          const context = showContext ? item.title?.trim() : undefined;
          const rowId = `${panelId}-row-${item.id}`;
          const rowName = `lavorazione ${index + 1}`;
          const amount = money(workLine(item).amountCents / 100);
          const error = qtyError(item);
          const missingPrice = !error && !(item.price > 0) && Boolean(item.name?.trim());
          const linked = hasArea && isLinkedToArea(item, area);
          const unit = UNIT_SHORT[item.billing];
          return <div className={`quote-work-item ${open ? 'is-open' : ''}`} key={item.id}>
            <button type="button" className="quote-work-toggle" id={`${rowId}-summary`}
              aria-expanded={open} aria-controls={`${rowId}-details`}
              ref={node => { if (node) summaries.current.set(item.id, node); else summaries.current.delete(item.id); }}
              onClick={() => open ? collapse(item.id) : setExpandedId(item.id)}>
              <span className="sr-only">{open ? 'Comprimi' : 'Modifica'} {rowName}: </span>
              <span className="quote-work-name">
                <strong className={item.name?.trim() ? '' : 'is-placeholder'}>{name}</strong>
                {/* Context and formula share one line on phones: three rows stay compact (#43). */}
                <span className="quote-work-sub">
                  {context && <small>{context}</small>}
                  <span className={`quote-work-meta ${error ? 'is-error' : missingPrice ? 'is-warning' : ''}`}>
                    {error ? 'Quantità negativa' : missingPrice ? 'Prezzo da inserire' : rowFormula(item.qty, item.billing, item.price)}
                  </span>
                  {item.optional && <span className="quote-work-optional-tag">Facoltativa, fuori totale</span>}
                </span>
              </span>
              <span className="quote-work-comparison quote-work-quantity">{formatQty(item.qty ?? 1)} {unit}</span>
              <span className="quote-work-comparison quote-work-price">{money(item.price || 0)}/{unit}</span>
              <strong className="quote-work-total"><span className="sr-only">, importo </span>{amount}</strong>
              <ChevronDown size={18} className="quote-work-chevron" aria-hidden />
            </button>
            <fieldset className="quote-work-details" id={`${rowId}-details`} hidden={!open}>
              <legend className="sr-only">{rowName}: {name}</legend>
              <div className="quote-work-fields">
                <Field label={<>Descrizione <span className="sr-only">{rowName}</span></>} className="quote-work-wide">
                  <input className="ui-input" value={item.name || ''} placeholder="Ad esempio Rasatura pareti"
                    ref={keep(descriptions, item.id)} onChange={event => onChange(item.id, { name: event.target.value })} />
                </Field>
                {/* Visible label without the row number; the group keeps the full accessible name. */}
                <div className="quote-work-wide quote-work-unit">
                  <span className="ui-field__label" aria-hidden="true">Unità</span>
                  <SegmentedControl label={`Unità di addebito ${rowName}`} hideLabel
                    options={billingOptions(item.billing)} value={item.billing} onChange={billing => change(item, { billing })} />
                </div>
                <NumberField ref={keep(quantities, item.id)} label={<>Quantità <span className="sr-only">{rowName}</span></>} unit={unit} unitName={`in ${UNIT_WORDS[item.billing]}`}
                  value={item.qty ?? 1} showZero onChange={qty => onChange(item.id, { qty })} error={error} />
                <NumberField id={workPriceId(item.id)} ref={keep(prices, item.id)} label={<>Prezzo (€) <span className="sr-only">{rowName}</span></>} unit={`€/${unit}`}
                  value={item.price || 0} onChange={price => onChange(item.id, { price })} placeholder="0,00" />
                {item.billing === 'per_sqm' && hasArea && <div className="quote-work-wide quote-work-area">
                  {linked
                    ? <p className="quote-work-link"><Link2 size={16} aria-hidden /> Segue la superficie esterna: {formatMeasure(area!, 'm²')}</p>
                    : <>
                      <p className="quote-work-link is-off">Superficie esterna: {formatMeasure(area!, 'm²')}</p>
                      <Button variant="ghost" iconStart={<Link2 size={16} />} onClick={() => onChange(item.id, { qty: area })}>
                        Usa {formatMeasure(area!, 'm²')}
                      </Button>
                    </>}
                </div>}
                <details className="quote-work-wide quote-work-more">
                  <summary>Altre opzioni</summary>
                  <div className="quote-work-more__body">
                    {showContext && <Field label={<>Dove <span className="sr-only">{rowName}</span></>} optional>
                      <input className="ui-input" value={item.title || ''} placeholder="Ad esempio Soggiorno" onChange={event => onChange(item.id, { title: event.target.value })} />
                    </Field>}
                    {/* #59: offered to the customer, printed apart and left out of the total. */}
                    <label className="quote-work-optional">
                      <input type="checkbox" checked={item.optional === true}
                        onChange={event => onChange(item.id, { optional: event.target.checked || undefined })} />
                      <span>
                        <span className="quote-work-optional__label">Facoltativa <span className="sr-only">{rowName}</span></span>
                        <span className="quote-work-optional__hint">Il cliente la vede a parte, fuori dal totale.</span>
                      </span>
                    </label>
                  </div>
                </details>
              </div>
              <div className="quote-work-actions">
                {catalog && <SaveToCatalogButton state={catalog.saveState(item)} onSave={() => catalog.save(item)} />}
                <Button className="quote-work-remove" variant="ghost" iconStart={<Trash2 size={17} />} aria-label={`Elimina ${name}, ${rowName}`}
                  onClick={() => setPendingDelete(item.id)}>Elimina</Button>
                <Button variant="outline" onClick={() => collapse(item.id)}>Fine<span className="sr-only"> con {rowName}</span></Button>
              </div>
            </fieldset>
          </div>;
        })}
      </div>
      {/* SLOT-004: row-catalog — search in «I miei prezzi» when the list has entries. */}
      {results !== null && catalog && onAddRow ? <div id="quote-work-add" className="work-panel__add">
        <CatalogPicker listId={`${panelId}-catalog`} query={query} onQueryChange={setQuery} results={results}
          onPick={view => {
            const row = catalog.pick(view, 'new', area && view.billing === 'per_sqm' ? area : 1);
            if (!row) return;
            const { id: _id, ...rest } = row;
            addRow(rest);
            setQuery('');
          }}
          onAddFree={name => {
            addRow({ name, price: 0, billing: area ? 'per_sqm' : 'fixed', qty: area && area > 0 ? area : 1 });
            setQuery('');
          }} />
      </div> : <div id="quote-work-add" className="work-panel__add">
        <Button ref={addButton} variant={workItems.length || chips.length ? 'outline' : 'primary'} iconStart={<Plus size={18} />} onClick={() => {
          addSnapshot.current = new Set(workItems.map(item => item.id));
          onAdd();
        }}>Aggiungi lavorazione</Button>
      </div>}
      {chips.length > 0 && <div className="work-chips" data-row={workItems.length > 0 || undefined} role="group" aria-label="Lavorazioni frequenti">
        {chips.map(work => <button key={work.name} type="button" className="room-chip work-chip" aria-label={`Aggiungi ${work.name}`} onClick={() => addCommon(work)}>
          <Plus size={16} aria-hidden /><span>{work.name}</span>
        </button>)}
      </div>}
      <Dialog open={Boolean(deleting)} onClose={() => setPendingDelete(null)} title="Eliminare la lavorazione?"
        description={`«${deleting?.name?.trim() || 'Nuova lavorazione'}» sarà tolta dal preventivo.`}
        footer={<>
          <Button variant="outline" onClick={() => setPendingDelete(null)} data-autofocus>Annulla</Button>
          <Button variant="danger-solid" onClick={confirmRemove}>Elimina lavorazione</Button>
        </>} />
      {pendingUnit && <UnitChangeDialog open name={pendingUnit.name} from={pendingUnit.from} to={pendingUnit.to}
        qty={pendingUnit.qty} price={pendingUnit.price} onCancel={() => setPendingUnit(null)}
        onConfirm={qty => {
          const current = workItems.find(item => item.id === pendingUnit.id);
          if (current) onChange(current.id, { billing: pendingUnit.to, qty });
          setPendingUnit(null);
        }} />}
    </section>
  );
}
