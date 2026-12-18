import React, { useState, useEffect } from 'react';

interface NumberInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: number;
  strictDecimal?: boolean;
  onChange: (value: number) => void;
}

const parseValue = (value: string, strict: boolean) => {
  const normalized = value.trim().replace(',', '.');
  if (strict && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return 0;
  const parsed = parseFloat(normalized || '0');
  return Number.isNaN(parsed) ? 0 : parsed;
};

export const NumberInput: React.FC<NumberInputProps> = ({ value, onChange, className, strictDecimal = false, ...props }) => {
  const [strVal, setStrVal] = useState(value === 0 ? '' : value.toString());

  useEffect(() => {
    const currentParsed = parseValue(strVal, strictDecimal);
    if (currentParsed !== value) {
      setStrVal(value === 0 ? '' : value.toString());
    }
  }, [value, strictDecimal]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newVal = e.target.value;
    setStrVal(newVal);
    
    onChange(parseValue(newVal, strictDecimal));
  };

  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      value={strVal}
      onChange={handleChange}
      className={className}
    />
  );
};