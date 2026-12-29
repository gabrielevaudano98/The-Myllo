// «Salva come modello» from a quote (#54), loaded on demand: the preview says what is copied.
import { useId, useState } from 'react';
import toast from 'react-hot-toast';
import { Button, Dialog } from '../../components/ui';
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
  const formId = useId();
  return (
    <Dialog open onClose={onClose} dismissible={!busy} variant="sheet" title="Salva come modello" description="Lo riusi per altri clienti, da «Nuovo preventivo»."
      footer={<>
        <Button variant="outline" onClick={onClose} disabled={busy}>Annulla</Button>
        <Button type="submit" form={formId} loading={busy}>Salva modello</Button>
      </>}>
      <TemplatePreview quote={quote} client={client} formId={formId} askName busy={busy} confirmLabel="Salva modello" onCancel={onClose}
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
