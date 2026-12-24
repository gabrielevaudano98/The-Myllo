// «Prima e dopo» of one quote (#61 C4, route #/preventivi/:id/foto): mark each photo, see the
// comparisons, choose whether the PDF gets the page. Changes are saved on the quote like any edit.
import { useState } from 'react';
import toast from 'react-hot-toast';
import { BackLink } from '../components/BackLink';
import { BeforeAfterGallery } from '../components/BeforeAfterGallery';
import { usePhotoUrls } from '../hooks/usePhotoUrls';
import { galleryPhotos, setPhotoPhase } from '../domain/beforeAfter';
import { quoteLabel } from '../domain/quote';
import { errorMessage } from '../services/errors';
import type { Quote } from '../../types';
import '../styles/catalog.css';
import '../styles/sites.css';

export interface QuotePhotosScreenProps {
  quote: Quote;
  clientName: string;
  backLabel: string;
  onBack: () => void;
  /** Absent: read only (role). Resolves false when the save did not happen. */
  onUpdateQuote?: (quote: Quote) => Promise<boolean>;
}

export function QuotePhotosScreen({ quote, clientName, backLabel, onBack, onUpdateQuote }: QuotePhotosScreenProps) {
  const [current, setCurrent] = useState(quote);
  const [busy, setBusy] = useState(false);
  const photos = galleryPhotos(current);
  const urls = usePhotoUrls(photos);
  const save = async (next: Quote) => {
    if (!onUpdateQuote) return;
    const previous = current;
    setCurrent(next); setBusy(true);
    try {
      if ((await onUpdateQuote(next)) === false) { setCurrent(previous); toast.error('Modifica non salvata. Riprova.'); }
    } catch (error) { setCurrent(previous); toast.error(errorMessage(error)); }
    finally { setBusy(false); }
  };
  return <div className="catalog">
    <BackLink label={backLabel} onClick={onBack} />
    <h1 className="catalog__title">Prima e dopo</h1>
    <p className="catalog__intro">{current.subject || `Preventivo ${quoteLabel(current)}`} · {clientName}</p>
    <BeforeAfterGallery photos={photos} urls={urls} busy={busy}
      onSetPhase={onUpdateQuote ? (photo, phase) => { void save(setPhotoPhase(current, photo.key, phase)); } : undefined}
      inPdf={current.beforeAfterInPdf === true}
      onInPdfChange={onUpdateQuote ? value => { void save(value ? { ...current, beforeAfterInPdf: true } : (({ beforeAfterInPdf: _drop, ...rest }) => rest)(current) as Quote); } : undefined} />
  </div>;
}

export default QuotePhotosScreen;
