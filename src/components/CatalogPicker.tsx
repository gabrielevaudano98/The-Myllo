import { useState } from 'react';
import { BookmarkCheck, BookmarkPlus, Plus } from 'lucide-react';
import { Button, Field } from '../../components/ui';
import { priceLabel, unitOfBilling, type CatalogItemView } from '../domain/catalog';
import '../styles/catalog.css';

export type { CatalogItemView };

/**
 * Slot `row-catalog` (docs/UI-SLOTS-004.md, #53): the «Aggiungi lavorazione» field with a price list
 * search (ARIA combobox). `results === null` (no price list) leaves today's free text field.
 * Picking copies the entry into the row: the caller uses toWorkItem / toExtraItem.
 */
export interface CatalogPickerProps {
  query: string;
  onQueryChange: (q: string) => void;
  results: CatalogItemView[] | 'loading' | null;
  onPick: (item: CatalogItemView) => void;
  onAddFree: (name: string) => void;
  listId: string;
  label?: string;
}

export function CatalogPicker({ query, onQueryChange, results, onPick, onAddFree, listId, label = 'Aggiungi lavorazione' }: CatalogPickerProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const items = Array.isArray(results) ? results : [];
  const free = query.trim();
  const count = items.length + (free ? 1 : 0);
  const expanded = results !== null && open && count > 0;
  const current = Math.min(active, count - 1);
  const optionId = (index: number) => `${listId}-${index}`;

  const choose = (index: number) => {
    if (index < items.length) onPick(items[index]);
    else if (free) onAddFree(free);
    setOpen(false);
    setActive(0);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (results === null || !count) return;
      event.preventDefault();
      if (!expanded) { setOpen(true); setActive(0); return; }
      setActive((current + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (expanded) choose(current);
      else if (free) onAddFree(free);
    } else if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className="catalog-picker">
      <Field label={label}>
        {control => (
          <input {...control} className="ui-input" type="text" autoComplete="off" value={query}
            placeholder={results === null ? undefined : 'Scrivi o cerca nei tuoi prezzi'}
            {...(results === null ? {} : {
              role: 'combobox' as const, 'aria-expanded': expanded, 'aria-controls': listId, 'aria-autocomplete': 'list' as const,
              'aria-activedescendant': expanded ? optionId(current) : undefined,
            })}
            onChange={event => { onQueryChange(event.target.value); setOpen(true); setActive(0); }}
            onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKeyDown} />
        )}
      </Field>
      {results !== null && (
        <ul id={listId} role="listbox" aria-label="I miei prezzi" className="catalog__list catalog-picker__list" hidden={!expanded}>
          {expanded && items.map((item, index) => (
            <li key={item.id} id={optionId(index)} role="option" aria-selected={index === current} className="catalog-row catalog-option"
              onPointerDown={event => event.preventDefault()} onClick={() => choose(index)}>
              <span className="catalog-row__text">
                <span>{item.name}</span>
                {item.category && <span className="catalog-row__meta">{item.category}</span>}
              </span>
              <span className="catalog-row__price">{priceLabel(item.priceCents, unitOfBilling(item.billing))}</span>
            </li>
          ))}
          {expanded && free && (
            <li id={optionId(items.length)} role="option" aria-selected={current === items.length} className="catalog-row catalog-option"
              onPointerDown={event => event.preventDefault()} onClick={() => choose(items.length)}>
              <span className="catalog-row__text">Aggiungi «{free}»</span>
              <Plus size={18} aria-hidden="true" />
            </li>
          )}
        </ul>
      )}
      {results === 'loading' && <p className="catalog__muted" role="status">Carico i tuoi prezzi…</p>}
      {results === null && free && <Button variant="outline" iconStart={<Plus size={18} aria-hidden="true" />} onClick={() => onAddFree(free)}>Aggiungi</Button>}
    </div>
  );
}

export interface SaveToCatalogButtonProps {
  /** null = price list not available: renders nothing. */
  state: 'idle' | 'saving' | 'saved' | 'exists' | null;
  onSave: () => void;
}

export function SaveToCatalogButton({ state, onSave }: SaveToCatalogButtonProps) {
  if (state === null) return null;
  const done = state === 'saved' || state === 'exists';
  return (
    <Button variant="ghost" loading={state === 'saving'} disabled={done} onClick={onSave}
      iconStart={done ? <BookmarkCheck size={18} aria-hidden="true" /> : <BookmarkPlus size={18} aria-hidden="true" />}>
      {state === 'saved' ? 'Salvata nei miei prezzi' : state === 'exists' ? 'Già nei miei prezzi' : 'Salva nei miei prezzi'}
    </Button>
  );
}

export default CatalogPicker;
