import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PdfViewerModal } from '../../src/components/PdfViewerModal';
import { LanguageSelectModal } from '../../src/components/LanguageSelectModal';
import '../../src/index.css';
import '../../src/styles/workspace.css';

// All action callbacks and document data are synthetic. No network or provider
// is used by this fixture.
function Fixture() {
  const params = new URLSearchParams(location.search);
  const [dialog, setDialog] = useState('');
  const [downloaded, setDownloaded] = useState(0);
  const [sent, setSent] = useState(0);
  const [lastFilename, setLastFilename] = useState('');
  const [sending, setSending] = useState(false);
  const [email, setEmail] = useState(params.get('email') === 'missing' ? '' : 'cliente@example.com');
  const [extras, setExtras] = useState<string[]>([]);
  const [savedEmails, setSavedEmails] = useState(0);
  const [fakePdf] = useState(() => ({
    output: () => URL.createObjectURL(new Blob(['Synthetic PDF preview'], { type: 'application/pdf' })),
    save: (filename: string) => {
      if (params.get('saveError')) throw Error('Synthetic download error');
      setLastFilename(filename);
      setDownloaded(n => n + 1);
    },
  }));
  const send = async () => {
    setSending(true);
    await new Promise(resolve => setTimeout(resolve, 300));
    setSent(n => n + 1);
    setSending(false);
  };
  return <main className="studio workspace">
    <button onClick={() => setDialog('options')}>Apri opzioni PDF</button>
    <button onClick={() => setDialog('preview')}>Apri anteprima PDF</button>
    <button onClick={() => document.documentElement.classList.toggle('dark')}>Cambia tema</button>
    <output className="sr-only" data-testid="pdf-action-result">{JSON.stringify({ downloaded, sent, lastFilename, savedEmails })}</output>
    <output className="sr-only" data-testid="pdf-extras">{extras.join(' ')}</output>
    <LanguageSelectModal isOpen={dialog === 'options'} onClose={() => setDialog('')} onConfirm={() => setDialog('preview')} />
    <PdfViewerModal isOpen={dialog === 'preview'} pdfDoc={params.get('state') ? null : fakePdf} fileName="esempio.pdf"
      clientEmail={email}
      onSaveEmail={params.get('addEmail') ? async (value: string) => {
        if (params.get('addEmail') === 'fail') return false;
        setEmail(value); setSavedEmails(n => n + 1);
      } : undefined}
      onChangeOptions={params.get('extras') ? () => setExtras(list => [...list, 'options']) : undefined}
      onChangeAppearance={params.get('extras') ? () => setExtras(list => [...list, 'appearance']) : undefined}
      onSendEmail={send} isSending={sending} onClose={() => setDialog('')}
      loading={params.get('state') === 'loading'}
      generationError={params.get('state') === 'error' ? 'La traduzione non ha risposto in tempo. Il preventivo non è cambiato.' : undefined}
      onRetry={params.get('state') === 'error' ? () => setDialog('preview') : undefined} />
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
