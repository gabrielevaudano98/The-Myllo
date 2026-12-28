import React from 'react';
import '../styles/clients.css';

/** «4 stanze · 2 testi pronti» shown as facts told apart by space alone, as in the client list. */
export const SpacedText = ({ text, className = '' }: { text: string; className?: string }) => (
  <span className={`spaced ${className}`.trim()}>
    {text.split(' · ').filter(Boolean).map((part, index) => <React.Fragment key={index}>{index > 0 && ' '}<span>{part}</span></React.Fragment>)}
  </span>
);
