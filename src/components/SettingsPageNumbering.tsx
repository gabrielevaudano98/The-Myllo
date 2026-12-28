import React, { useEffect, useId, useState } from 'react';
import { Button, Card, InlineStatus, SegmentedControl, Select, Skeleton, TextField } from '../../components/ui';
import {
  formatQuoteCode, italianDay, nextRestart, NUMBERING_LAYOUTS, numberingErrors, PREFIX_MAX, restartOptions, sameNumbering, withLayout,
  type NumberingRestart, type NumberingSeparator, type QuoteNumbering,
} from '../domain/quoteNumbering';
import type { QuoteNumberingState } from '../hooks/useNumbering';
import { NumberTakenError } from '../services/remote/quoteNumbering';
import { formatClock, saveStatusView } from '../services/errors';
import '../styles/numbering.css';

type Phase = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved'; at: Date } | { kind: 'failed'; message: string };
const RESTART_LABELS: Record<NumberingRestart, string> = { never: 'Mai', year: 'Ogni anno', month: 'Ogni mese' };
// Typed once outside JSX: the dev component tagger cannot parse JSX type arguments.
const RestartControl = SegmentedControl<NumberingRestart>;

const longDate = (day: string) => {
  const [year, month, date] = day.split('-').map(Number);
  const text = new Date(Date.UTC(year, month - 1, date)).toLocaleDateString('it-IT', { month: 'long', timeZone: 'UTC' });
  return `1° ${text}`;
};

/** Impostazioni › «Numerazione»: how the code of a new quote is written, with the next one always in sight. */
export function NumberingPanel({ status, value, onRetry, onSave, readOnly }: QuoteNumberingState & { readOnly: boolean }) {
  if (status === 'loading') return <Card><div role="status" aria-label="Caricamento della numerazione"><Skeleton lines={4} /></div></Card>;
  if (status === 'unavailable') return <Card><InlineStatus tone="info">La scelta della numerazione non è ancora disponibile. I preventivi continuano con 1, 2, 3.</InlineStatus></Card>;
  if (!value) return <Card><InlineStatus tone="warning" title="Non riesco a leggere la numerazione" action={<Button type="button" variant="outline" onClick={onRetry}>Riprova</Button>}>
    Controlla la connessione. I preventivi continuano con la numerazione di sempre.</InlineStatus></Card>;
  return <NumberingForm saved={value} onSave={onSave} readOnly={readOnly} />;
}

function NumberingForm({ saved, onSave, readOnly }: { saved: QuoteNumbering; onSave: QuoteNumberingState['onSave']; readOnly: boolean }) {
  const [edits, setEdits] = useState<Partial<QuoteNumbering>>({});
  const [nextText, setNextText] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [taken, setTaken] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const ids = useId();
  const day = italianDay();
  const draft: QuoteNumbering = { ...saved, ...edits, ...(nextText === null ? {} : { next: /^\d+$/.test(nextText.trim()) ? Number(nextText) : Number.NaN }) };
  const dirty = !sameNumbering(draft, saved);
  const busy = phase.kind === 'saving';
  const errors = numberingErrors(draft);
  const nextError = taken !== null ? `Il codice ${formatQuoteCode(draft, draft.next, day)} è già di un altro preventivo. Il primo numero libero è ${taken}.` : touched || nextText?.trim() ? errors.next : undefined;
  // While a field is wrong the preview keeps the last number that works.
  const shown = { ...draft, next: errors.next ? saved.next : draft.next, prefix: errors.prefix ? saved.prefix : draft.prefix };
  const code = (number: number) => formatQuoteCode(shown, number, day);
  const restart = nextRestart(shown, day);
  const restarts = restartOptions(draft.layout);

  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);

  const changed = () => { setTaken(null); setPhase({ kind: 'idle' }); };
  const edit = (patch: Partial<QuoteNumbering>) => { setEdits(previous => ({ ...previous, ...patch })); changed(); };
  const reset = () => { setEdits({}); setNextText(null); setTouched(false); setTaken(null); };

  async function save(event?: React.FormEvent) {
    event?.preventDefault();
    if (busy || !dirty) return;
    setTouched(true);
    const wrong = errors.next ? 'next' : errors.prefix ? 'prefix' : null;
    if (wrong) { document.getElementById(`numbering-${wrong}`)?.focus(); return; }
    setPhase({ kind: 'saving' });
    try {
      await onSave(draft, draft.next !== saved.next);
      reset();
      setPhase({ kind: 'saved', at: new Date() });
    } catch (error) {
      if (error instanceof NumberTakenError) {
        setTaken(error.free);
        setPhase({ kind: 'idle' });
        // After the fieldset is enabled again.
        requestAnimationFrame(() => document.getElementById('numbering-next')?.focus());
      } else {
        setPhase({ kind: 'failed', message: navigator.onLine ? 'Riprova tra poco. Le tue scelte sono ancora qui.' : 'Per cambiare la numerazione serve la connessione. Le tue scelte sono ancora qui.' });
      }
    }
  }

  // Saved on the server, not on the device: its own words.
  const view = !dirty && phase.kind === 'saved' ? { tone: 'success' as const, text: `Salvato · ${formatClock(phase.at)}` }
    : saveStatusView({ state: phase.kind === 'saving' || phase.kind === 'failed' ? phase.kind : dirty ? 'dirty' : 'idle' });

  return (
    <Card>
      <form className="settings-form" noValidate onSubmit={event => void save(event)} aria-label="Numerazione">
        <fieldset disabled={busy || readOnly} style={{ display: 'contents' }}>
          <div className="numbering-preview" aria-live="polite">
            <p className="numbering-preview__label">Il prossimo preventivo sarà</p>
            <p className="numbering-preview__code">{code(shown.next)}</p>
            <p className="numbering-preview__after">Poi {code(shown.next + 1)} e {code(shown.next + 2)}.{restart && ` Dal ${longDate(restart.date)} si riparte da ${restart.code}.`}</p>
          </div>

          <div className="numbering-layouts" role="radiogroup" aria-labelledby={`${ids}-layout`}>
            <p id={`${ids}-layout`} className="ui-field__label">Come si scrive</p>
            {NUMBERING_LAYOUTS.map(({ value, label }) => (
              <label key={value} className="numbering-layout">
                <input type="radio" name={`${ids}-layout`} value={value} checked={draft.layout === value} onChange={() => edit(withLayout(draft, value))} />
                <span className="numbering-layout__name">{label}</span>
                <span className="numbering-layout__code">{formatQuoteCode({ ...shown, layout: value }, shown.next, day)}</span>
              </label>
            ))}
          </div>

          {restarts.length > 1 && <RestartControl label="Il numero riparte da 1" value={draft.restart} onChange={value => edit({ restart: value })}
            options={restarts.map(value => ({ value, label: RESTART_LABELS[value] }))} />}

          <div className="settings-fields">
            <TextField id="numbering-next" label="Prossimo numero" inputMode="numeric" autoComplete="off" error={nextError}
              hint="Per continuare un conto già iniziato."
              value={nextText ?? String(saved.next)} onBlur={() => setTouched(true)} onChange={event => { setNextText(event.target.value); changed(); }} />
            <TextField id="numbering-prefix" label="Testo iniziale" optional autoComplete="off" spellCheck={false} placeholder="PREV-" maxLength={PREFIX_MAX} error={errors.prefix}
              hint="Resta uguale in tutti i codici."
              value={draft.prefix} onChange={event => edit({ prefix: event.target.value.trimStart() })} />
            <Select id="numbering-digits" label="Zeri davanti" value={String(draft.digits)} onChange={event => edit({ digits: Number(event.target.value) })}
              options={[1, 2, 3, 4, 5].map(digits => ({ value: String(digits), label: digits === 1 ? 'Nessuno (1)' : '1'.padStart(digits, '0') }))} />
            {draft.layout !== 'number' && <Select id="numbering-separator" label="Segno tra anno e numero" value={draft.separator}
              onChange={event => edit({ separator: event.target.value as NumberingSeparator })}
              options={[{ value: '/', label: 'Barra  /' }, { value: '-', label: 'Trattino  -' }, { value: '.', label: 'Punto  .' }]} />}
          </div>
        </fieldset>
        {!readOnly && <div className="settings-save" data-dirty={dirty || undefined}>
          <div className="settings-save__status">
            {phase.kind === 'failed'
              ? <InlineStatus tone={view.tone} title={view.text}>{phase.message}</InlineStatus>
              : <InlineStatus tone={view.tone} quiet live="polite">{view.text}</InlineStatus>}
          </div>
          <div className="settings-save__actions">
            {dirty && <Button type="button" variant="ghost" disabled={busy} onClick={() => { reset(); setPhase({ kind: 'idle' }); }}>Scarta</Button>}
            <Button type="submit" loading={busy} disabled={!dirty || busy}>Salva</Button>
          </div>
        </div>}
      </form>
    </Card>
  );
}
