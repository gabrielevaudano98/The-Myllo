import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PdfViewerModal } from '../../components/PdfViewerModal';
import { LanguageSelectModal } from '../../src/components/LanguageSelectModal';
import '../../src/index.css';
import '../../src/styles/workspace.css';
const fakePdf = { output: () => URL.createObjectURL(new Blob(['Synthetic PDF preview'], { type: 'application/pdf' })), save: () => {} };
function Fixture() {
  const [dialog, setDialog] = useState('');
  return <main className="studio workspace"><button onClick={() => setDialog('options')}>Apri opzioni PDF</button><button onClick={() => setDialog('preview')}>Apri anteprima PDF</button><button onClick={() => document.documentElement.classList.toggle('dark')}>Cambia tema</button>
    <LanguageSelectModal isOpen={dialog === 'options'} onClose={() => setDialog('')} onConfirm={() => setDialog('preview')} />
    <PdfViewerModal isOpen={dialog === 'preview'} pdfDoc={fakePdf} fileName="esempio.pdf" clientEmail="cliente@example.com" onSendEmail={() => {}} onClose={() => setDialog('')} />
  </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
