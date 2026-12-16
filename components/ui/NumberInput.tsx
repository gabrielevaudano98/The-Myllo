import React, { useState, useEffect } from 'react';

interface NumberInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: number;
  onChange: (value: number) => void;
}

export const NumberInput: React.FC<NumberInputProps> = ({ value, onChange, className, ...props }) => {
  const [strVal, setStrVal] = useState(value === 0 ? '' : value.toString());

  useEffect(() => {
    const currentParsed = parseFloat(strVal.replace(',', '.') || '0');
    if (currentParsed !== value) {
      setStrVal(value === 0 ? '' : value.toString());
    }
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newVal = e.target.value;
    setStrVal(newVal);
    
    const parsed = parseFloat(newVal.replace(',', '.') || '0');
    onChange(isNaN(parsed) ? 0 : parsed);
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