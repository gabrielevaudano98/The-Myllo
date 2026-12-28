// The `photos` slot (#61) with its data: used only when the private storage is active, loaded on demand.
import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Dialog } from '../../components/ui';
import { AttachmentUploader, type AttachmentView } from './AttachmentUploader';
import { usePhotoStates } from '../hooks/usePhotoStates';
import { preparePhotos } from '../services/attachments/migrator';
import { uploadSummary } from '../domain/photoCommands';
import { withPhase, type PhotoPhase } from '../domain/beforeAfter';
import { PhotoPhaseToggle, RoomBeforeAfter } from './BeforeAfterGallery';

export interface SlotPhoto { id: string; dataUrl: string; attachmentId?: string; visibility?: 'client' | 'internal'; phase?: PhotoPhase }

interface PhotoAttachmentsProps<T extends SlotPhoto> {
  kind: 'reference' | 'rendering';
  photos: T[];
  quoteId: string;
  userId: string;
  saved?: ReadonlySet<string>;
  captionKey: 'caption' | 'description';
  /** Applied to the current list, so a slow preparation never overwrites newer edits. */
  onUpdate: (apply: (current: T[]) => T[]) => void;
}

export default function PhotoAttachments<T extends SlotPhoto>({ kind, photos, quoteId, userId, saved, captionKey, onUpdate }: PhotoAttachmentsProps<T>) {
  const { urls, stateOf, retry } = usePhotoStates(photos, quoteId, userId, saved);
  const [open, setOpen] = useState<string | null>(null);
  const update = useRef(onUpdate);
  update.current = onUpdate;
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const items: AttachmentView[] = photos.map((photo, index) => ({
    id: photo.id,
    name: `Foto ${index + 1}`,
    thumbUrl: urls.get(photo.id),
    caption: String((photo as unknown as Record<string, unknown>)[captionKey] ?? ''),
    // Photos without the field are printed, as they always were.
    visibility: photo.visibility ?? 'client',
    ...stateOf(photo),
  }));
  const patch = (id: string, change: object) => update.current(list => list.map(photo => photo.id === id ? { ...photo, ...change } : photo));

  const add = async (files: File[], phase?: PhotoPhase) => {
    const outcomes = await preparePhotos(files, ({ dataUrl, name }) => {
      if (!alive.current) return;
      const photo = {
        id: crypto.randomUUID(), dataUrl, visibility: kind === 'reference' ? 'internal' : 'client',
        ...(kind === 'reference' ? { name } : { description: '' }), ...(phase ? { phase } : {}),
      } as unknown as T;
      update.current(list => [...list, photo]);
    });
    const summary = uploadSummary(outcomes);
    if (summary.tone === 'success') toast.success(summary.message);
    else toast.error(summary.message, { duration: 8000 });
  };

  const current = items.find(item => item.id === open);
  return (
    <>
      <AttachmentUploader kind={kind} items={items} storageAvailable
        onAdd={(files, phase) => void add(files, phase)}
        phases={kind === 'reference'}
        renderAfter={kind === 'reference' ? pick => <RoomBeforeAfter photos={photos} urls={Object.fromEntries(urls)} onAdd={pick} /> : undefined}
        onCaptionChange={(id, caption) => patch(id, { [captionKey]: caption })}
        onVisibilityChange={(id, visibility) => patch(id, { visibility })}
        onRemove={id => update.current(list => list.filter(photo => photo.id !== id))}
        onReorder={ids => update.current(list => ids.map(id => list.find(photo => photo.id === id)).filter((photo): photo is T => !!photo))}
        onRetry={retry}
        onOpen={setOpen}
        renderExtra={item => <div className="photo-phase">
          <PhotoPhaseToggle label={item.name} value={photos.find(photo => photo.id === item.id)?.phase}
            onChange={phase => update.current(list => list.map(photo => photo.id === item.id ? withPhase(photo, phase) : photo))} />
        </div>} />
      <Dialog open={!!current} onClose={() => setOpen(null)} title={current?.name ?? 'Foto'}>
        {current?.thumbUrl && <img src={current.thumbUrl} alt={current.caption || current.name} style={{ display: 'block', maxWidth: '100%', margin: '0 auto' }} />}
      </Dialog>
    </>
  );
}
