import React, { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Lightbulb } from 'lucide-react';
import { Button } from '../../components/ui';
import type { FirstStep, FirstStepId } from '../domain/home';
import '../styles/home.css';

/** Says that what follows is a suggestion, not something due. */
export function TipLabel() {
  return <span className="home-tip"><Lightbulb size={16} aria-hidden="true" />Consiglio</span>;
}

const TEXT: Record<FirstStepId, { title: string; hint: string }> = {
  quote: { title: 'Crea un preventivo', hint: 'Basta il nome del cliente. Puoi anche fare una prova.' },
  work: { title: 'Aggiungi stanze e lavorazioni', hint: 'Metti le misure, Myllo calcola il totale.' },
  profile: { title: 'Metti il tuo nome sui PDF', hint: 'Nome, contatti e P.IVA compaiono in testa a ogni preventivo.' },
  send: { title: 'Manda il PDF al cliente', hint: 'Lo controlli prima di inviarlo.' },
};

export interface FirstStepsProps {
  steps: FirstStep[];
  /** Open at the start: on the very first visit there is nothing else to see. */
  open: boolean;
  /** Absent for a step that cannot start yet. */
  actions: Partial<Record<FirstStepId, () => void>>;
  onHide: () => void;
}

/** First visits (#220): a callout that opens on the steps to get to know Myllo, ticked from the account's own data. */
export const FirstSteps: React.FC<FirstStepsProps> = ({ steps, open: initial, actions, onHide }) => {
  const [open, setOpen] = useState(initial);
  const done = steps.filter(step => step.done).length;
  return <section className="ui-card home-nudge home-first" aria-labelledby="home-first-title">
    <h2 className="home-h2">
      <button type="button" className="home-first__toggle" aria-expanded={open} aria-controls="home-first-body" onClick={() => setOpen(!open)}>
        <span className="home-first__text">
          <TipLabel />{' '}
          <span id="home-first-title">Primi passi con Myllo</span>{' '}
          <span className="home-muted">{done} di {steps.length} fatti</span>
        </span>
        <ChevronDown size={22} aria-hidden="true" className="home-first__chevron" />
      </button>
    </h2>
    <div id="home-first-body" hidden={!open}>
      <ol className="home-steps">
        {steps.map((step, index) => {
          const act = step.done ? undefined : actions[step.id];
          const body = <>
            <span className="home-step__mark" data-done={step.done || undefined} aria-hidden="true">{step.done ? <Check size={18} /> : index + 1}</span>
            <span className="home-step__text">
              <span className="home-step__title">{TEXT[step.id].title}{step.done && <span className="sr-only"> (fatto)</span>}</span>
              {!step.done && <span className="home-muted">{TEXT[step.id].hint}</span>}
            </span>
          </>;
          return <li key={step.id}>{act
            ? <button type="button" className="home-step home-step--go" onClick={act}>{body}<ChevronRight size={18} aria-hidden="true" className="home-row__chevron" /></button>
            : <div className="home-step">{body}</div>}</li>;
        })}
      </ol>
      <Button variant="ghost" className="home-more" onClick={onHide}>Nascondi i primi passi</Button>
    </div>
  </section>;
};

export default FirstSteps;
