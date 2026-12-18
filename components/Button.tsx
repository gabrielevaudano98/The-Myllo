import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'outline';
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children, variant = 'primary', fullWidth = false, className = '', type = 'button', ...props
}) => (
  <button type={type} className={`myllo-button myllo-button--${variant} ${fullWidth ? 'w-full' : ''} ${className}`} {...props}>
    {children}
  </button>
);
