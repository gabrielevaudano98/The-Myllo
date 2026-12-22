// «Salva come modello» from a quote (#54), loaded on demand: the preview says what is copied.
import { useState } from 'react';
import toast from 'react-hot-toast';
import { Dialog } from '../../components/ui';
import { TemplatePreview } from './TemplatePreview';
import { buildTemplate } from '../domain/templates';
import { logger } from '../services/logger';
import type { ClientInfo, Quote, QuoteTemplate } from '../../types';

interface SaveAsTemplateProps {
  quote: Quote;
  client: ClientInfo;
  onSave: (template: QuoteTemplate) => Promise<void>;
  onClose: () => void;
}

export default function SaveAsTemplate({ quote, client, onSave, onClose }: SaveAsTemplateProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onClose={onClose} title="Salva come modello">
      <TemplatePreview quote={quote} client={client} askName busy={busy} confirmLabel="Salva modello" onCancel={onClose}
        onConfirm={({ name, options }) => {
          setBusy(true);
          void onSave(buildTemplate(quote, name, options, client)).then(() => {
            toast.success(`Modello «${name}» salvato: lo trovi in Nuovo preventivo › Da modello.`);
            onClose();
          }, error => {
            logger.error('template.save_failed', { error });
            toast.error('Non riesco a salvare il modello. Riprova.');
            setBusy(false);
          });
        }} />
    </Dialog>
  );
}
