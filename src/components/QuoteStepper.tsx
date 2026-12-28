import { Check } from 'lucide-react';
import type { QuoteType } from '../../types';
import { QUOTE_STEPS, stepCopy, type QuoteStep, type StepProgress } from '../domain/quoteSteps';

interface Props {
  current: QuoteStep;
  type: QuoteType;
  progress: Record<QuoteStep, StepProgress>;
  onSelect: (step: QuoteStep) => void;
}

/**
 * Three-step path of the quote editor (#44, #134). Every step stays reachable: moving forward
 * validates the steps in between (the editor decides), moving back never blocks.
 */
export function QuoteStepper({ current, type, progress, onSelect }: Props) {
  return (
    <nav className="quote-stepper" aria-label="Fasi del preventivo">
      <ol>
        {QUOTE_STEPS.map(step => {
          const { label } = stepCopy(step, type);
          // Only what is behind is ticked: a step still ahead has not been looked at, whatever it already holds.
          const done = step < current && progress[step].done;
          const state = step === current ? 'current' : done ? 'done' : step < current ? 'visited' : 'todo';
          return (
            <li key={step} data-state={state}>
              <button type="button" aria-current={step === current ? 'step' : undefined} onClick={() => onSelect(step)}>
                <span className="quote-stepper__mark" aria-hidden="true">{done ? <Check size={13} strokeWidth={3} /> : step}</span>
                <span className="sr-only">{step} </span>
                <span className="quote-stepper__label">{label}</span>
                {done && <span className="sr-only">, completato</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export default QuoteStepper;
