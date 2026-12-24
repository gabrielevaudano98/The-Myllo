import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useStorageActive } from '../hooks/useStorageActive';
import { importWithRetry } from '../services/chunkRecovery';
import { RenderingPhoto } from '../../types';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { Button, buttonClass, Card, TextAreaField } from '../../components/ui';

import toast from 'react-hot-toast';
import { compressImage } from '../utils/imageCompressor';
import { checkPhotoFile, uploadSummary, type FileOutcome, type PhotoCommand } from '../domain/photoCommands';
import { logger } from '../services/logger';
import { withPhase, type PhotoPhase } from '../domain/beforeAfter';
import { PhotoPhaseToggle } from './BeforeAfterGallery';
import '../styles/attachments.css';

interface RenderingPhotosSectionProps {
  photos: RenderingPhoto[];
  /** Applies a command by id to the editor's current photos (never a stale copy). */
  onCommand: (command: PhotoCommand, removed: ReadonlySet<string>) => void;
  /** Document the photos belong to: completions that arrive after it changes are discarded. */
  documentId?: string;
}

const PhotoAttachments = React.lazy(() => importWithRetry(() => import('./PhotoAttachments'))) as unknown as typeof import('./PhotoAttachments').default;

/** With the private storage active the photos gain upload state, caption and visibility (#61). */
export const RenderingPhotosSection: React.FC<RenderingPhotosSectionProps> = props => {
  const { active, userId } = useStorageActive(props.photos.some(photo => photo.attachmentId));
  if (!active || !userId || !props.documentId) return <LocalPhotosSection {...props} />;
  return (
    <Card title="Foto e allegati" headingLevel={3} className="quote-photos" description="Facoltative: foto del cantiere o rendering">
      <Suspense fallback={<p className="quote-muted" role="status">Carico le foto…</p>}>
        <PhotoAttachments key={props.documentId} kind="rendering" captionKey="description" photos={props.photos} quoteId={props.documentId} userId={userId}
          onUpdate={apply => props.onCommand({ type: 'update', apply }, new Set())} />
      </Suspense>
    </Card>
  );
};

const LocalPhotosSection: React.FC<RenderingPhotosSectionProps> = ({ photos, onCommand, documentId }) => {
  const command = useRef(onCommand);
  command.current = onCommand;
  // Generation of the document: bumped on change and unmount, so late completions are ignored.
  const generation = useRef(0);
  const removed = useRef(new Set<string>());
  const [uploads, setUploads] = useState(0);
  useEffect(() => {
    const current = ++generation.current;
    removed.current = new Set();
    // Uploads of the previous document no longer count: their completions are discarded.
    setUploads(0);
    return () => { if (generation.current === current) generation.current++; };
  }, [documentId]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    const batch = generation.current;
    const alive = () => generation.current === batch;
    setUploads(count => count + 1);
    const loading = toast.loading(files.length === 1 ? 'Elaborazione dell’immagine…' : `Elaborazione di ${files.length} immagini…`);
    const outcomes: FileOutcome[] = [];
    try {
      for (const file of files) {
        const check = checkPhotoFile(file);
        if (check !== 'ok') { outcomes.push({ name: file.name, result: check }); continue; }
        try {
          const dataUrl = await compressImage(file, { maxWidth: 1600, targetSizeKB: 500 });
          if (!alive()) { outcomes.push({ name: file.name, result: 'discarded' }); continue; }
          // Each file is committed on its own, as a patch on the current list.
          command.current({ type: 'add', photos: [{ id: crypto.randomUUID(), dataUrl, description: '' }] }, removed.current);
          outcomes.push({ name: file.name, result: 'added' });
        } catch (err) {
          logger.error('photo.processing_failed', { error: err });
          outcomes.push({ name: file.name, result: alive() ? 'failed' : 'discarded' });
        }
      }
    } finally {
      if (alive()) setUploads(count => Math.max(0, count - 1));
    }
    const summary = uploadSummary(outcomes);
    if (!alive()) { toast.dismiss(loading); return; }
    if (summary.tone === 'success') toast.success(summary.message, { id: loading });
    else if (summary.tone === 'partial') toast(summary.message, { id: loading, icon: '⚠️', duration: 8000 });
    else toast.error(summary.message, { id: loading, duration: 8000 });
  };

  const updateDescription = (id: string, description: string) => command.current({ type: 'caption', id, description }, removed.current);

  const setPhase = (id: string, phase: PhotoPhase | null) => command.current({ type: 'update', apply: list => list.map(photo => photo.id === id ? withPhase(photo, phase) : photo) }, removed.current);

  const removePhoto = (id: string) => {
    removed.current.add(id);
    command.current({ type: 'remove', id }, removed.current);
  };

  const busy = uploads > 0;
  return (
    <Card title="Foto e allegati" headingLevel={3} className="quote-photos"
      description={photos.length ? `${photos.length} ${photos.length === 1 ? 'immagine' : 'immagini'} nel PDF` : 'Facoltative: foto del cantiere o rendering per il PDF'}>
      {photos.length > 0 && (
        <ul className="quote-photos__list">
          {photos.map((photo, index) => (
            <li key={photo.id} className="quote-photo">
              <div className="quote-photo__frame">
                <img src={photo.dataUrl} alt={photo.description || `Allegato ${index + 1}`} loading="lazy" />
              </div>
              <div className="quote-photo__body">
                <TextAreaField label={`Descrizione foto ${index + 1}`} rows={2} value={photo.description || ''}
                  placeholder="Ad esempio «Parete nord prima dei lavori»" onChange={event => updateDescription(photo.id, event.target.value)} />
                <div className="photo-phase">
                  <PhotoPhaseToggle label={`Foto ${index + 1}`} value={photo.phase} onChange={phase => setPhase(photo.id, phase)} />
                </div>
                <Button variant="ghost" className="quote-photo__remove" aria-label={`Rimuovi foto ${index + 1}`} iconStart={<Trash2 size={18} aria-hidden />}
                  onClick={() => removePhoto(photo.id)}>Rimuovi</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="quote-photos__add">
        <label className={buttonClass('outline', 'lg', false, 'quote-photos__picker')} data-busy={busy || undefined}>
          {busy ? <Loader2 size={18} aria-hidden className="ui-spinner" /> : <Camera size={18} aria-hidden />}
          <span>{busy ? 'Elaborazione…' : photos.length ? 'Aggiungi altre foto' : 'Aggiungi foto'}</span>
          <input type="file" multiple accept="image/*" className="sr-only" aria-label="Aggiungi foto o rendering" onChange={handlePhotoUpload} />
        </label>
        <p className="quote-muted">{busy ? 'Puoi aggiungerne altre nel frattempo' : 'Fino a 8 MB ciascuna'}</p>
      </div>
    </Card>
  );
};

export default RenderingPhotosSection;
