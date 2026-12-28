import { useRef, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Camera, Trash2 } from 'lucide-react';
import { Button, IconButton, InlineStatus, SegmentedControl, TextField } from '../../components/ui';
import { formatBytes } from '../domain/storageUsage';
import { AttachmentThumb, type AttachmentView } from './AttachmentThumb';
import type { PhotoPhase } from '../domain/beforeAfter';
import { PhaseButtons } from './BeforeAfterGallery';
import '../styles/attachments.css';

export { AttachmentThumb, uploadStateLabel, type AttachmentThumbProps, type AttachmentView, type UploadState } from './AttachmentThumb';

/** Slot `photos` (docs/UI-SLOTS-004.md, #61). Presentation only; not mounted yet (P3-A mounts it). */
export interface AttachmentUploaderProps {
  /** New photos default to «Solo per te» (reference) or «Visibile al cliente» (rendering); the page decides. */
  kind: 'reference' | 'rendering';
  items: AttachmentView[];
  /** false = storage not active: photos stay on this device, as today. */
  storageAvailable: boolean;
  quota?: { usedBytes: number; limitBytes: number } | null;
  onAdd: (files: File[], phase?: PhotoPhase) => void;
  /** Offers «Foto prima» and «Foto dopo» beside «Aggiungi foto». */
  phases?: boolean;
  /** Between the photos and the buttons; gets the way to pick a photo of one phase. */
  renderAfter?: (pick: (phase: PhotoPhase) => void) => ReactNode;
  onCaptionChange: (id: string, caption: string) => void;
  onVisibilityChange: (id: string, visibility: 'client' | 'internal') => void;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  onOpen?: (id: string) => void;
  onReorder?: (ids: string[]) => void;
  disabled?: boolean;
  /** One more control per photo, under «chi la vede». */
  renderExtra?: (item: AttachmentView) => ReactNode;
}

/** «3 foto in caricamento», also for the existing sync indicator. Empty when nothing is pending. */
export function uploadQueueSummary(items: Pick<AttachmentView, 'state'>[]): string {
  const count = (...states: AttachmentView['state'][]) => items.filter(item => states.includes(item.state)).length;
  const sending = count('queued', 'uploading');
  const waiting = count('waiting-network');
  const failed = count('failed');
  return [
    sending ? `${sending} foto in caricamento` : '',
    waiting ? `${waiting} foto in attesa di rete` : '',
    failed ? `${failed} foto non ${failed === 1 ? 'caricata' : 'caricate'}` : '',
  ].filter(Boolean).join(' · ');
}

export function AttachmentUploader({
  kind, items, storageAvailable, quota, onAdd, onCaptionChange, onVisibilityChange, onRemove, onRetry, onOpen, onReorder, disabled, renderExtra, phases, renderAfter,
}: AttachmentUploaderProps) {
  const input = useRef<HTMLInputElement>(null);
  const picking = useRef<PhotoPhase | undefined>(undefined);
  const pick = (phase?: PhotoPhase) => { picking.current = phase; input.current?.click(); };
  const move = (index: number, delta: -1 | 1) => {
    const ids = items.map(item => item.id);
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    onReorder?.(ids);
  };
  const title = kind === 'reference' ? 'Foto del sopralluogo' : 'Immagini per il cliente';
  return (
    <section className="attachments" aria-label={title}>
      <p className="attachments__summary" role="status">{uploadQueueSummary(items)}</p>
      {!storageAvailable && items.length > 0 && (
        <InlineStatus tone="info" live="off" quiet>Le foto restano solo su questo dispositivo.</InlineStatus>
      )}
      {items.length > 0 && (
        <ul className="attachments__list">
          {items.map((item, index) => {
            const deleted = item.state === 'deleted';
            return (
              <li key={item.id} className="attachments__item">
                <AttachmentThumb item={item} onOpen={() => onOpen?.(item.id)} onRetry={disabled ? undefined : () => onRetry(item.id)} />
                {!deleted && (
                  <div className="attachments__fields">
                    <TextField label={<>Didascalia <span className="sr-only">di {item.name}</span></>} value={item.caption} maxLength={500}
                      disabled={disabled} onChange={event => onCaptionChange(item.id, event.target.value)} />
                    <SegmentedControl label={`Chi vede ${item.name}`} hideLabel value={item.visibility}
                      onChange={value => onVisibilityChange(item.id, value)}
                      options={[
                        { value: 'client', label: 'Visibile al cliente', disabled },
                        { value: 'internal', label: 'Solo per te', disabled },
                      ]} />
                    {renderExtra?.(item)}
                    <div className="attachments__actions">
                      {onReorder && <>
                        <IconButton label={`Sposta su ${item.name}`} icon={<ArrowUp size={18} />} disabled={disabled || index === 0} onClick={() => move(index, -1)} />
                        <IconButton label={`Sposta giù ${item.name}`} icon={<ArrowDown size={18} />} disabled={disabled || index === items.length - 1} onClick={() => move(index, 1)} />
                      </>}
                      <IconButton label={`Elimina la foto ${item.name}`} icon={<Trash2 size={18} />} variant="danger" disabled={disabled} onClick={() => onRemove(item.id)} />
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <input ref={input} type="file" accept="image/*" multiple hidden data-testid="attachment-input"
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length) onAdd(files, picking.current);
        }} />
      {renderAfter?.(pick)}
      <div className="photo-add">
        <Button variant="outline" iconStart={<Camera aria-hidden="true" size={18} />} disabled={disabled} onClick={() => pick()}>Aggiungi foto</Button>
        {phases && <PhaseButtons onPick={pick} disabled={disabled} />}
      </div>
      {storageAvailable && quota && quota.limitBytes > 0 && (
        <p className="attachments__quota">Hai usato {formatBytes(quota.usedBytes)} di {formatBytes(quota.limitBytes)}</p>
      )}
    </section>
  );
}

export default AttachmentUploader;
