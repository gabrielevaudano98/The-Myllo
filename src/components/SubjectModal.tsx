import React, { useState, useEffect, useRef } from 'react';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { InlineStatus } from '../../components/ui/InlineStatus';

interface SubjectModalProps {
  isOpen: boolean;
  initial?: string;
  onCancel: () => void;
  onConfirm: (subject: string) => void;
  isBusy?: boolean;
  error?: string;
}

export const SubjectModal: React.FC<SubjectModalProps> = ({ isOpen, initial = '', onCancel, onConfirm, isBusy = false, error }) => {
  const [value, setValue] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  const maxLen = 55;

  useEffect(() => {
    if (isOpen) {
      setValue(initial || '');
      setTimeout(() => input.current?.select(), 0);
    }
  }, [isOpen, initial]);

  const handleConfirm = () => {
    const trimmed = (value || '').trim().slice(0, maxLen);
    onConfirm(trimmed);
  };

  return (
    <Dialog open={isOpen} onClose={onCancel} dismissible={!isBusy} variant="sheet" initialFocus={input}
      title="Oggetto preventivo" description="Il titolo che vedrai nell’elenco dei preventivi."
      footer={<>
        <Button variant="outline" onClick={onCancel} disabled={isBusy}>Annulla</Button>
        <Button type="submit" form="subject-form" disabled={!value.trim()} loading={isBusy}>{isBusy ? 'Creazione…' : 'Crea preventivo'}</Button>
      </>}>
      <form id="subject-form" className="ui-field" onSubmit={event => { event.preventDefault(); if (value.trim() && !isBusy) handleConfirm(); }}>
        <input
          ref={input} id="subject-input" aria-label="Oggetto preventivo" aria-describedby="subject-count" disabled={isBusy}
          type="text" maxLength={maxLen} value={value} autoComplete="off"
          onChange={(e) => setValue(e.target.value)}
          placeholder="Es. Tinteggiatura appartamento 70 m²"
          className="ui-input"
        />
        <p id="subject-count" className="ui-field__hint">{value.length}/{maxLen} caratteri</p>
      </form>
      {error && <InlineStatus tone="danger">{error}</InlineStatus>}
    </Dialog>
  );
};

export default SubjectModal;
