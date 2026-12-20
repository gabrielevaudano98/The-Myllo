import React, { useEffect, useId, useRef, useState } from 'react';
import { formatNumberText, resolveEdit } from '../../src/domain/numberInput';

interface NumberInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: number;
  /** Kept for compatibility: parsing is always strict now. */
  strictDecimal?: boolean;
  /** Show an error when the field is left empty. */
  required?: boolean;
  /** Value emitted when the field is emptied. If omitted, emptying keeps the last valid value. */
  emptyValue?: number;
  onChange: (value: number) => void;
}

export const NumberInput: React.FC<NumberInputProps> = ({
  value, onChange, className, strictDecimal: _strict, required, emptyValue, onBlur, ...props
}) => {
  const [text, setText] = useState(formatNumberText(value));
  const [error, setError] = useState<string | undefined>();
  const committed = useRef(value);
  const errorId = useId();

  useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      setText(formatNumberText(value));
      setError(undefined);
    }
  }, [value]);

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
    if (text.trim() === '' && emptyValue === undefined && !required) setText(formatNumberText(committed.current));
    onBlur?.(e);
  };

  const describedBy = [props['aria-describedby'], error ? errorId : undefined].filter(Boolean).join(' ') || undefined;
  const invalid = Boolean(error) || props['aria-invalid'] === true || props['aria-invalid'] === 'true';

  return (
    <>
      <input
        {...props}
        type="text"
        inputMode="decimal"
        value={text}
        onChange={handleChange}
        onBlur={handleBlur}
        className={className}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
      />
      {error && <span id={errorId} role="alert" className="block text-xs text-red-600 dark:text-red-400">{error}</span>}
    </>
  );
};
