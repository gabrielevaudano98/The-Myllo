import { useEffect, useRef, useState } from 'react';
import type { ClientInfo, CompanySettings, Quote } from '../../types';
import { buildDocumentPreview, type DocumentPreview } from '../services/pdfPreview';
import { logger } from '../services/logger';

/** While someone writes the page follows a moment later, not at every letter. */
const PAUSE = 350;

/** The pages of the quote as it is now. The last good ones stay in sight while the next are prepared. */
export function useDocumentPreview(quote: Quote, client: ClientInfo, settings: CompanySettings) {
  const [preview, setPreview] = useState<DocumentPreview | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      first.current = false;
      buildDocumentPreview(quote, client, settings, controller.signal)
        .then(next => { if (!controller.signal.aborted) { setPreview(next); setFailed(false); } })
        .catch(error => {
          if (controller.signal.aborted) return;
          logger.warn('quote.document_preview_failed', { error: (error as Error)?.name });
          setFailed(true);
        });
    }, first.current ? 0 : PAUSE);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [quote, client, settings, attempt]);
  return { preview, failed, retry: () => setAttempt(value => value + 1) };
}
