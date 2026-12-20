import React, { useEffect, useId, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { formatNumberText, resolveEdit } from '../../src/domain/numberInput';
import { Field } from './Field';
import '../../src/styles/measure.css';

interface NumberInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: number;
  /** Kept for compatibility: parsing is always strict now. */
  strictDecimal?: boolean;
  /** Show an error when the field is left empty. */
  required?: boolean;
  /** Value emitted when the field is emptied. If omitted, emptying keeps the last valid value. */
  emptyValue?: number;
  /** Show 0 as "0" instead of an empty field (distinguishes zero from empty). */
  showZero?: boolean;
  /** Do not render the parse error under the input: the caller shows it (e.g. through Field). */
  hideError?: boolean;
  /** Called with the local parse error (or undefined) whenever it changes. */
  onErrorChange?: (error: string | undefined) => void;
  onChange: (value: number) => void;
}

export const NumberInput = React.forwardRef<HTMLInputElement, NumberInputProps>(({
  value, onChange, className, strictDecimal: _strict, required, emptyValue, showZero, hideError, onErrorChange, onBlur, ...props
}, ref) => {
  const [text, setText] = useState(formatNumberText(value, !showZero));
  const [error, setError] = useState<string | undefined>();
  const committed = useRef(value);
  const errorId = useId();
  const reportError = useRef(onErrorChange);
  reportError.current = onErrorChange;

  useEffect(() => {
    // Object.is: a missing value (NaN) equals itself, so it does not reset the text on every render.
    if (!Object.is(value, committed.current)) {
      committed.current = value;
      setText(formatNumberText(value, !showZero));
      setError(undefined);
    }
  }, [value, showZero]);

  useEffect(() => { reportError.current?.(error); }, [error]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setText(raw);
    const result = resolveEdit(raw, { required, emptyValue });
    setError(result.error);
    if (result.commit !== undefined) {
      committed.current = result.commit;
      onChange(result.commit);
    }
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    // Empty without an explicit empty value: show the kept value again unless it is required.
    if (text.trim() === '' && emptyValue === undefined && !required) setText(formatNumberText(committed.current, !showZero));
    // A valid number typed with a dot is shown the Italian way («3.5» → «3,5»), keeping the typed digits.
    else if (!error && /^\s*[+-]?\d*\.\d*\s*$/.test(text)) setText(text.trim().replace('.', ','));
    onBlur?.(e);
  };

  const describedBy = [props['aria-describedby'], error && !hideError ? errorId : undefined].filter(Boolean).join(' ') || undefined;
  const invalid = Boolean(error) || props['aria-invalid'] === true || props['aria-invalid'] === 'true';

  return (
    <>
      <input
        {...props}
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={text}
        onChange={handleChange}
        onBlur={handleBlur}
        className={className}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
      {error && !hideError && <span id={errorId} role="alert" className="ui-number__error">{error}</span>}
    </>
  );
});
NumberInput.displayName = 'NumberInput';

export interface NumberFieldProps extends Omit<NumberInputProps, 'hideError' | 'onErrorChange' | 'id'> {
  label: React.ReactNode;
  /** Unit read by screen readers after the label, e.g. "in metri" (the visible suffix is aria-hidden). */
  unitName?: string;
  /** Visible unit suffix inside the field: m, m², €, h, pz. */
  unit?: string;
  hint?: React.ReactNode;
  /** Validation message from the form (shown when there is no local parse error). */
  error?: React.ReactNode;
  optional?: boolean;
  id?: string;
  fieldClassName?: string;
  /** Adds − / + buttons that change the value by this step (never below 0). */
  step?: number;
  /** Accessible base name for the − / + buttons, e.g. "quantità voce 1". */
  stepLabel?: string;
}

/**
 * Numeric field for measures, prices and quantities (#43): visible label, unit suffix,
 * decimal keypad, Italian parsing (12,50 and 12.50), local errors that never change the
 * last valid value, the whole text selected on focus so a default is replaced by typing.
 */
export const NumberField = React.forwardRef<HTMLInputElement, NumberFieldProps>(({
  label, unitName, unit, hint, error, optional, id, fieldClassName = '', step, stepLabel, className = '', onFocus, ...input
}, ref) => {
  const [parseError, setParseError] = useState<string | undefined>();
  const shown = parseError ?? error;
  const stepBy = (delta: number) => {
    const base = Number.isFinite(input.value) ? input.value : 0;
    const next = Math.max(0, Math.round((base + delta) * 1000) / 1000);
    input.onChange(next);
  };
  return (
    <Field id={id} className={`ui-number-field ${fieldClassName}`} hint={hint} optional={optional}
      label={<>{label}{unitName && <span className="sr-only"> {unitName}</span>}</>}
      error={shown ? <span role="alert">{shown}</span> : undefined}>
      {({ required: _fieldRequired, ...control }) => (
        <div className={`ui-number ${step ? 'ui-number--stepper' : ''}`}>
          {step && <button type="button" className="ui-number__step" aria-label={`Diminuisci ${stepLabel ?? ''}`.trim()}
            onClick={() => stepBy(-step)} disabled={!(Number.isFinite(input.value) && input.value > 0)}><Minus size={18} aria-hidden /></button>}
          <div className="ui-number__box">
            <NumberInput ref={ref} {...input} {...control} hideError onErrorChange={setParseError}
              aria-invalid={control['aria-invalid'] || input['aria-invalid']}
              className={`ui-input ui-input--numeric ${unit ? 'ui-number__input--unit' : ''} ${className}`}
              onFocus={event => { event.currentTarget.select(); onFocus?.(event); }} />
            {unit && <span className="ui-number__unit" aria-hidden="true">{unit}</span>}
          </div>
          {step && <button type="button" className="ui-number__step" aria-label={`Aumenta ${stepLabel ?? ''}`.trim()}
            onClick={() => stepBy(step)}><Plus size={18} aria-hidden /></button>}
        </div>
      )}
    </Field>
  );
});
NumberField.displayName = 'NumberField';
