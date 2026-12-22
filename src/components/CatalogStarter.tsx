import React, { useState } from 'react';
import { Button, InlineStatus } from '../../components/ui';
import { NumberInput } from '../../components/ui/NumberInput';
import { unitLabel, type CatalogDraft } from '../domain/catalog';
import { starterDraft, type Starter } from '../domain/catalogStarter';
import { logger } from '../services/logger';
import type { CatalogUnit } from '../../types';
import '../styles/catalog.css';

const UNIT_NAMES: Record<CatalogUnit, string> = { m2: 'al metro quadrato', m: 'al metro', h: 'all’ora', pz: 'cadauno', corpo: 'a corpo' };

export interface CatalogStarterProps {
  starters: Starter[];
  /** Adds the drafts to the list; rejects when the device cannot store them. */
  onSave: (drafts: CatalogDraft[]) => Promise<void>;
  onClose: () => void;
}

/** «Scegli le tue lavorazioni»: tick what you do and correct the price, all in one place. */
export function CatalogStarter({ starters, onSave, onClose }: CatalogStarterProps) {
  // Frozen: the rows stay put while the entries are being saved.
  const [rows] = useState(starters);
  const [chosen, setChosen] = useState<Record<string, boolean>>(() => Object.fromEntries(rows.map(row => [row.name, !row.paint])));
  const [prices, setPrices] = useState<Record<string, number>>(() => Object.fromEntries(rows.map(row => [row.name, row.priceCents / 100])));
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const picked = rows.filter(row => chosen[row.name]);
  const blocked = picked.some(row => invalid[row.name]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || !picked.length || blocked) return;
    setSaving(true);
    setFailed(false);
    try {
      await onSave(picked.map(row => starterDraft(row, Math.round(prices[row.name] * 100))));
      onClose();
    } catch (error) {
      logger.warn('CATALOG_STARTER_FAILED', { error: (error as Error)?.name });
      setFailed(true);
      setSaving(false);
    }
  };

  const group = (title: string, list: Starter[]) => list.length > 0 && (
    <fieldset className="catalog-starter" disabled={saving}>
      <legend>{title}</legend>
      <ul className="catalog__list">
        {list.map(row => (
          <li key={row.name} className="catalog-starter__row" data-off={!chosen[row.name] || undefined}>
            <label className="catalog-check">
              <input type="checkbox" checked={chosen[row.name]} onChange={event => setChosen({ ...chosen, [row.name]: event.target.checked })} />
              <span>{row.name}</span>
            </label>
            <span className="catalog-starter__price">
              <NumberInput className="ui-input ui-input--numeric" aria-label={`Prezzo ${row.name}, euro ${UNIT_NAMES[row.unit]}`}
                value={prices[row.name]} required disabled={!chosen[row.name]} onFocus={event => event.currentTarget.select()}
                onChange={price => setPrices(previous => ({ ...previous, [row.name]: price }))}
                onErrorChange={error => setInvalid(previous => ({ ...previous, [row.name]: Boolean(error) }))} />
              <span className="catalog-starter__unit" aria-hidden="true">{row.unit === 'corpo' ? '€ a corpo' : `€/${unitLabel(row.unit)}`}</span>
            </span>
          </li>
        ))}
      </ul>
    </fieldset>
  );

  return (
    <form className="catalog__form" onSubmit={event => void submit(event)} noValidate>
      {group('Lavorazioni', rows.filter(row => !row.paint))}
      {group('Pitture', rows.filter(row => row.paint))}
      {failed && <InlineStatus tone="danger">Non è stato possibile salvare tutto su questo dispositivo. Riprova.</InlineStatus>}
      <div className="catalog__actions catalog-starter__bar">
        <Button type="submit" loading={saving} disabled={!picked.length || blocked}>
          {picked.length === 1 ? 'Salva 1 voce' : `Salva ${picked.length} voci`}
        </Button>
        <Button variant="outline" onClick={onClose} disabled={saving}>Annulla</Button>
      </div>
    </form>
  );
}

export default CatalogStarter;
