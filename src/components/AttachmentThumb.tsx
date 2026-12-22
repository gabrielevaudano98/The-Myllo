import { AlertTriangle, CheckCircle2, Clock, CloudOff, ImageOff, Loader2, Smartphone, Trash2, type LucideIcon } from 'lucide-react';
import { Button } from '../../components/ui';
import '../styles/attachments.css';

/** `deleted`: removed here, still shown until the list is refreshed. */
export type UploadState = 'local' | 'queued' | 'waiting-network' | 'uploading' | 'ready' | 'failed' | 'deleted';

export interface AttachmentView {
  id: string;
  name: string;
  /** Local (data/blob) or signed URL; absent when not available on this device yet. */
  thumbUrl?: string;
  caption: string;
  visibility: 'client' | 'internal';
  state: UploadState;
  /** 0–1 while uploading. */
  progress?: number;
  error?: string;
}

export interface AttachmentThumbProps {
  item: AttachmentView;
  onOpen: () => void;
  onRetry?: () => void;
}

const STATES: Record<UploadState, { label: string; icon: LucideIcon }> = {
  local: { label: 'Solo su questo dispositivo', icon: Smartphone },
  queued: { label: 'In coda', icon: Clock },
  'waiting-network': { label: 'In attesa di rete', icon: CloudOff },
  uploading: { label: 'In caricamento', icon: Loader2 },
  ready: { label: 'Caricata', icon: CheckCircle2 },
  failed: { label: 'Non caricata', icon: AlertTriangle },
  deleted: { label: 'Eliminata', icon: Trash2 },
};

const percent = (progress: number | undefined) =>
  typeof progress === 'number' && Number.isFinite(progress) ? Math.round(Math.min(1, Math.max(0, progress)) * 100) : null;

export function uploadStateLabel(item: Pick<AttachmentView, 'state' | 'progress'>): string {
  const value = item.state === 'uploading' ? percent(item.progress) : null;
  return value === null ? STATES[item.state].label : `${STATES[item.state].label} ${value}%`;
}

/** Thumbnail with its upload state, always as text and icon (never colour alone). */
export function AttachmentThumb({ item, onOpen, onRetry }: AttachmentThumbProps) {
  const Icon = STATES[item.state].icon;
  const value = item.state === 'uploading' ? percent(item.progress) : null;
  const deleted = item.state === 'deleted';
  return (
    <div className={`attachment-thumb attachment-thumb--${item.state}`}>
      {item.thumbUrl && !deleted ? (
        <button type="button" className="attachment-thumb__open" onClick={onOpen} aria-label={`Apri la foto ${item.name}`}>
          <img src={item.thumbUrl} alt="" loading="lazy" decoding="async" />
        </button>
      ) : (
        <div className="attachment-thumb__open">
          <span className="attachment-thumb__missing">{deleted ? <Trash2 aria-hidden="true" size={24} /> : <><ImageOff aria-hidden="true" size={24} /><small>Su un altro dispositivo</small></>}</span>
        </div>
      )}
      <p className="attachment-thumb__state">
        <Icon aria-hidden="true" size={16} className={item.state === 'uploading' ? 'ui-spinner' : undefined} />
        <span>{uploadStateLabel(item)}</span>
      </p>
      {value !== null && <progress className="attachment-thumb__progress" max={100} value={value} aria-label={`Caricamento di ${item.name}`} />}
      {item.state === 'failed' && <>
        {item.error && <p className="attachment-thumb__error">{item.error}</p>}
        {onRetry && <Button variant="outline" onClick={onRetry} aria-label={`Riprova a caricare ${item.name}`}>Riprova</Button>}
      </>}
    </div>
  );
}

export default AttachmentThumb;
