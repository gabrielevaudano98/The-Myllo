import React, { useId } from 'react';
import { AlertCircle, ChevronDown } from 'lucide-react';
import '../../src/styles/ui.css';

export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  required?: boolean;
}

export interface FieldProps {
  label: React.ReactNode;
  /** One short sentence shown under the label, read with the control. */
  hint?: React.ReactNode;
  /** Specific, actionable message ("Inserisci un'email valida, es. nome@dominio.it"). */
  error?: React.ReactNode;
  required?: boolean;
  /** Marks the field "(facoltativo)" — prefer this over asterisks when most fields are required. */
  optional?: boolean;
  id?: string;
  className?: string;
  /** A single control element, or a render function receiving the wiring props. */
  children: React.ReactElement | ((control: FieldControlProps) => React.ReactNode);
}

/** Label + hint + error wiring for any control: ids, aria-describedby and aria-invalid. */
export const Field: React.FC<FieldProps> = ({ label, hint, error, required, optional, id, className = '', children }) => {
  const auto = useId();
  const controlId = id || `field-${auto}`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const control: FieldControlProps = {
    id: controlId,
    'aria-describedby': [hintId, errorId].filter(Boolean).join(' ') || undefined,
    'aria-invalid': error ? true : undefined,
    required: required || undefined,
  };
  const rendered = typeof children === 'function'
    ? children(control)
    : React.cloneElement(children as React.ReactElement<Record<string, unknown>>, Object.fromEntries(Object.entries({
      ...control,
      'aria-describedby': [control['aria-describedby'], (children.props as Record<string, unknown>)['aria-describedby']].filter(Boolean).join(' ') || undefined,
    }).filter(([, value]) => value !== undefined)));
  return (
    <div className={`ui-field ${className}`}>
      <label className="ui-field__label" htmlFor={controlId}>
        <span>{label}</span>
        {required && <span className="ui-field__required" aria-hidden="true">*</span>}
        {optional && <span className="ui-field__optional">(facoltativo)</span>}
      </label>
      {hint && <p id={hintId} className="ui-field__hint">{hint}</p>}
      {rendered}
      {error && <p id={errorId} className="ui-field__error"><AlertCircle aria-hidden="true" size={16} /><span>{error}</span></p>}
    </div>
  );
};

type InputOwn = Omit<FieldProps, 'children' | 'className'> & { fieldClassName?: string };

export interface TextFieldProps extends InputOwn, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'id' | 'required'> {
  /** `decimal` sets inputMode=decimal, right aligned tabular figures (use with domain/numberInput parsing). */
  numeric?: boolean;
}

/** Text input with label/hint/error. For numbers use `numeric` (never type="number"). */
export const TextField = React.forwardRef<HTMLInputElement, TextFieldProps>(({
  label, hint, error, required, optional, id, fieldClassName, numeric, className = '', ...input
}, ref) => (
  <Field label={label} hint={hint} error={error} required={required} optional={optional} id={id} className={fieldClassName}>
    {control => <input ref={ref} type="text" inputMode={numeric ? 'decimal' : undefined}
      className={`ui-input ${numeric ? 'ui-input--numeric' : ''} ${className}`} {...control} {...input} />}
  </Field>
));
TextField.displayName = 'TextField';

export interface TextAreaFieldProps extends InputOwn, Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'id' | 'required'> {}

export const TextAreaField = React.forwardRef<HTMLTextAreaElement, TextAreaFieldProps>(({
  label, hint, error, required, optional, id, fieldClassName, className = '', ...area
}, ref) => (
  <Field label={label} hint={hint} error={error} required={required} optional={optional} id={id} className={fieldClassName}>
    {control => <textarea ref={ref} className={`ui-input ${className}`} {...control} {...area} />}
  </Field>
));
TextAreaField.displayName = 'TextAreaField';

export interface SelectOption { value: string; label: string; disabled?: boolean }
export interface SelectProps extends InputOwn, Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'required'> {
  options?: SelectOption[];
}

/** Native select (best on mobile: system picker, screen readers) with Myllo styling. */
export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(({
  label, hint, error, required, optional, id, fieldClassName, options, children, className = '', ...select
}, ref) => (
  <Field label={label} hint={hint} error={error} required={required} optional={optional} id={id} className={fieldClassName}>
    {control => (
      <div className="ui-select">
        <select ref={ref} className={`ui-input ${className}`} {...control} {...select}>
          {options ? options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>) : children}
        </select>
        <ChevronDown aria-hidden="true" size={18} />
      </div>
    )}
  </Field>
));
Select.displayName = 'Select';

export default Field;
