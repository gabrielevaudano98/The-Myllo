import React, { Suspense, useRef, useState } from 'react';
import { useStorageActive } from '../../hooks/useStorageActive';
import { importWithRetry } from '../../services/chunkRecovery';
import { Camera, ChevronDown, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { ReferencePhoto } from '../../../types';
import { withPhase, type PhotoPhase } from '../../domain/beforeAfter';
import { NoteField } from '../NoteField';
import { PhaseButtons, PhotoPhaseToggle, RoomBeforeAfter } from '../BeforeAfterGallery';
import { Button, IconButton } from '../../../components/ui';
import { compressImage } from '../../utils/imageCompressor';
import { logger } from '../../services/logger';

interface InternalSectionProps {
  internalNotes: string;
  internalNotesHtml?: string;
  setInternalNotes: (note: { text: string; html: string | undefined }) => void;
  clientNotes?: string;
  clientNotesHtml?: string;
  setClientNotes: (note: { text: string; html: string | undefined }) => void;
  clientNotesReviewed?: boolean;
  legacyClientNote?: boolean;
  setClientNotesReviewed?: (val: boolean) => void;
  referencePhotos: ReferencePhoto[];
  setReferencePhotos: React.Dispatch<React.SetStateAction<ReferencePhoto[]>>;
  quoteId?: string;
  /** Photos already in the stored room: the others are uploaded after «Salva stanza». */
  savedPhotoIds?: ReadonlySet<string>;
}

// The cast keeps the component generic over the photo type, which React.lazy would lose.
const PhotoAttachments = React.lazy(() => importWithRetry(() => import('../PhotoAttachments'))) as unknown as typeof import('../PhotoAttachments').default;

const MAX_FILE_SIZE = 8 * 1024 * 1024; // 8MB

/** Notes and photos of the room: optional, behind one disclosure whose summary says what is inside. */
export const InternalSection: React.FC<InternalSectionProps> = (props) => {
  const { internalNotes, internalNotesHtml, setInternalNotes, clientNotes = '', clientNotesHtml, setClientNotes, clientNotesReviewed, legacyClientNote, setClientNotesReviewed, referencePhotos, setReferencePhotos } = props;
  const filled = [clientNotes.trim() && 'nota per il cliente', internalNotes.trim() && 'nota interna'].filter(Boolean) as string[];
  const [open, setOpen] = useState(filled.length > 0 || referencePhotos.length > 0);
  // The two editors are loaded the first time the section is opened, and stay.
  const [written, setWritten] = useState(open);
  const toggle = () => { setOpen(!open); setWritten(true); };
  const fileInput = useRef<HTMLInputElement>(null);
  const picking = useRef<PhotoPhase | undefined>(undefined);
  const pick = (phase?: PhotoPhase) => { picking.current = phase; fileInput.current?.click(); };
  const storage = useStorageActive(referencePhotos.some(photo => photo.attachmentId));
  const { quoteId, savedPhotoIds } = props;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const files = Array.from(e.target.files) as File[];
    const phase = picking.current;
    const loadingToast = toast.loading('Ottimizzo le foto…');
    const newPhotos: ReferencePhoto[] = [...referencePhotos];
    let hasError = false;
    try {
      for (const file of files) {
        if (file.size > MAX_FILE_SIZE) {
          toast.error(`«${file.name}» supera 8 MB: scegli una foto più leggera`);
          hasError = true;
          continue;
        }
        const compressedDataUrl = await compressImage(file, { maxWidth: 1200, targetSizeKB: 400 });
        newPhotos.push({ id: Math.random().toString(36).slice(2, 11), dataUrl: compressedDataUrl, name: file.name, ...(phase ? { phase } : {}) });
      }
      setReferencePhotos(newPhotos);
      if (!hasError) toast.success('Foto aggiunte', { id: loadingToast });
      else toast.dismiss(loadingToast);
    } catch (err) {
      logger.error('photo.compression_failed', { error: err });
      toast.error('Non riesco a elaborare la foto. Riprova con un’altra immagine.', { id: loadingToast });
    }
    e.target.value = '';
  };

  const summary = [
    ...filled,
    referencePhotos.length === 1 ? '1 foto' : referencePhotos.length > 1 ? `${referencePhotos.length} foto` : '',
  ].filter(Boolean);

  return (
    <section className="room-section room-notes" aria-labelledby="room-notes-title">
      <h2 className="room-section__title room-disclosure-title">
        <button id="room-notes-title" type="button" className="room-disclosure" aria-expanded={open} aria-controls="room-notes-body" onClick={toggle}>
          <span className="room-disclosure__text">
            <span>Note e foto</span>
            <span className="room-disclosure__summary spaced">
              {summary.length ? summary.map(item => <span key={item}>{item}</span>) : 'Facoltative: nota per il PDF, appunti, foto'}
            </span>
          </span>
          <ChevronDown size={20} aria-hidden className="room-disclosure__chevron" />
        </button>
      </h2>
      <div id="room-notes-body" className="room-notes__body" hidden={!open}>
        {written && <NoteField id="room-client-notes" label="Nota per il cliente" hint="Il cliente la legge nel PDF, sotto questa stanza." minHeight="96px"
          text={clientNotes} html={clientNotesHtml} onChange={setClientNotes} />}
        {legacyClientNote && clientNotes.trim() && (
          <label className="room-check">
            <input type="checkbox" checked={clientNotesReviewed === true} onChange={(e) => setClientNotesReviewed?.(e.target.checked)} />
            <span>Questa nota è precedente alla distinzione e finora non è mai stata nel PDF. Ho verificato il testo: pubblicalo nel PDF. Senza conferma resta interna.</span>
          </label>
        )}
        {written && <NoteField id="room-internal-notes" label="Nota interna" hint="Un promemoria per te e la tua squadra, ad esempio «chiavi dal portiere». Il cliente non la vede mai." minHeight="96px"
          text={internalNotes} html={internalNotesHtml} onChange={setInternalNotes} />}

        <div className="room-photos" role="group" aria-labelledby="room-photos-title">
          <h3 id="room-photos-title" className="room-subtitle">Foto della stanza</h3>
          {storage.active && storage.userId && quoteId ? (open || referencePhotos.length > 0) && <Suspense fallback={<p className="room-hint" role="status">Carico le foto…</p>}>
            <p className="room-hint">Le foto partono dopo «Salva stanza». Nel PDF va solo ciò che è «Visibile al cliente».</p>
            <PhotoAttachments kind="reference" captionKey="caption" photos={referencePhotos} quoteId={quoteId} userId={storage.userId}
              saved={savedPhotoIds}
              onUpdate={setReferencePhotos} />
          </Suspense> : <>
          <p className="room-hint">Fino a 8 MB ciascuna, ottimizzate sul telefono. Con «Foto prima» e «Foto dopo» prepari il confronto.</p>
          {referencePhotos.length > 0 && (
            <ul className="room-photos__grid">
              {referencePhotos.map((photo, index) => (
                <li key={photo.id} className="room-photo">
                  <div className="room-photo__thumb">
                    <img src={photo.dataUrl} alt={photo.name || `Foto ${index + 1}`} />
                    <IconButton label={`Rimuovi foto ${index + 1}`} variant="outline" icon={<Trash2 size={18} />} className="room-photo__remove"
                      onClick={() => setReferencePhotos(referencePhotos.filter(p => p.id !== photo.id))} />
                  </div>
                  <div className="photo-phase">
                    <PhotoPhaseToggle label={`Foto ${index + 1}`} value={photo.phase}
                      onChange={phase => setReferencePhotos(list => list.map(p => p.id === photo.id ? withPhase(p, phase) : p))} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <RoomBeforeAfter photos={referencePhotos} urls={Object.fromEntries(referencePhotos.map(photo => [photo.id, photo.dataUrl]))} onAdd={pick} />
          <div className="photo-add">
            <Button variant="outline" iconStart={<Camera size={18} />} onClick={() => pick()}>Aggiungi foto</Button>
            <PhaseButtons onPick={pick} />
            <input ref={fileInput} id="photo-upload" type="file" multiple accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={handlePhotoUpload} />
          </div>
          </>}
        </div>
      </div>
    </section>
  );
};
