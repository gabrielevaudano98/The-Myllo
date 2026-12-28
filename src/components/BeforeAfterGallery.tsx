// Galleria «prima e dopo» (#61 C4). Presentational: photos, display URLs and callbacks come from the
// screen that mounts it (QuotePhotosScreen, WorkSitesScreen). `onSetPhase` absent = read only.
import { ImageOff, PanelLeft, PanelRight } from 'lucide-react';
import { Button, SegmentedControl, InlineStatus } from '../../components/ui';
import { beforeAfterPairs, pairSummary, PHASE_LABELS, type GalleryPhoto, type PhotoPhase } from '../domain/beforeAfter';
import '../styles/sites.css';

type PhaseValue = PhotoPhase | 'none';

/** «Prima / Dopo» on one photo. Usable inside the photo list of a room (slot `photos`). */
export function PhotoPhaseToggle({ label, value, onChange, disabled }: { label: string; value?: PhotoPhase; onChange: (phase: PhotoPhase | null) => void; disabled?: boolean }) {
  const options = (['none', 'before', 'after'] as PhaseValue[]).map(id => ({ value: id, label: PHASE_LABELS[id], disabled }));
  return <SegmentedControl label={`Prima o dopo: ${label}`} hideLabel options={options} value={value ?? 'none'}
    onChange={next => onChange(next === 'none' ? null : next)} />;
}

/** The two halves of a comparison, added already marked. */
export function PhaseButtons({ onPick, disabled }: { onPick: (phase: PhotoPhase) => void; disabled?: boolean }) {
  return <>
    <Button variant="outline" iconStart={<PanelLeft size={18} aria-hidden />} disabled={disabled} onClick={() => onPick('before')}>Foto prima</Button>
    <Button variant="outline" iconStart={<PanelRight size={18} aria-hidden />} disabled={disabled} onClick={() => onPick('after')}>Foto dopo</Button>
  </>;
}

function Photo({ photo, url }: { photo: GalleryPhoto; url?: string }) {
  return <span className="ba-photo">
    {url ? <img src={url} alt={photo.label} loading="lazy" decoding="async" />
      : <span><ImageOff size={20} aria-hidden="true" /><br />Su un altro dispositivo</span>}
  </span>;
}

/** The comparisons side by side, one per pair. `onAdd` offers to add the photo a pair is missing. */
export function BeforeAfterPairs({ photos, urls, onAdd }: { photos: GalleryPhoto[]; urls: Record<string, string | undefined>; onAdd?: (phase: PhotoPhase) => void }) {
  return <ul className="ba-grid" aria-label="Confronti prima e dopo">
    {beforeAfterPairs(photos).map((pair, i) => <li key={`${pair.groupId}-${i}`} className="catalog__group">
      {!onAdd && <h3 className="catalog-row__meta">{pair.groupLabel}</h3>}
      <div className="ba-pair">
        {(['before', 'after'] as const).map(phase => {
          const photo = pair[phase];
          const missing = `Manca la foto «${PHASE_LABELS[phase].toLowerCase()}»`;
          return <figure key={phase} className="ba-pair__cell">
            {photo ? <Photo photo={photo} url={urls[photo.key]} />
              : onAdd ? <button type="button" className="ba-photo ba-photo--add" onClick={() => onAdd(phase)}>{missing}<strong>Aggiungila</strong></button>
              : <span className="ba-photo">{missing}</span>}
            <figcaption><strong>{PHASE_LABELS[phase]}</strong>{photo && !onAdd ? ` · ${photo.label}` : ''}</figcaption>
          </figure>;
        })}
      </div>
    </li>)}
  </ul>;
}

/** Before and after of one room, while its photos are being added. */
export function RoomBeforeAfter({ photos, urls, onAdd }: {
  photos: readonly { id: string; dataUrl?: string; attachmentId?: string; name?: string; phase?: PhotoPhase }[]; urls: Record<string, string | undefined>; onAdd: (phase: PhotoPhase) => void;
}) {
  const marked = photos.filter(photo => photo.phase);
  if (!marked.length) return null;
  return <section className="ba-room" aria-label="Prima e dopo">
    <h4>Prima e dopo</h4>
    <BeforeAfterPairs onAdd={onAdd} urls={urls} photos={marked.map((photo, index) => ({
      key: photo.id, quoteId: '', groupId: 'room', groupLabel: '', label: photo.name || `Foto ${index + 1}`, dataUrl: photo.dataUrl ?? '', phase: photo.phase, visibleToClient: true,
    }))} />
  </section>;
}

export interface BeforeAfterGalleryProps {
  photos: GalleryPhoto[];
  urls: Record<string, string | undefined>;
  /** Absent: the role or the screen does not allow changes. */
  onSetPhase?: (photo: GalleryPhoto, phase: PhotoPhase | null) => void;
  /** PDF option; absent = not offered here. */
  inPdf?: boolean;
  onInPdfChange?: (value: boolean) => void;
  busy?: boolean;
}

export function BeforeAfterGallery({ photos, urls, onSetPhase, inPdf, onInPdfChange, busy }: BeforeAfterGalleryProps) {
  if (!photos.length) return <p className="catalog__muted">Ancora nessuna foto. Le aggiungi nelle stanze o in «Rendering e allegati» del preventivo.</p>;
  const pairs = beforeAfterPairs(photos);
  const summary = pairSummary(photos);
  return <div className="catalog__group">
    {pairs.length > 0 ? <BeforeAfterPairs photos={photos} urls={urls} />
    : <p className="catalog__muted">Segna almeno una foto come «Prima» e una come «Dopo» per vedere il confronto.</p>}

    {onInPdfChange && <>
      <label className="ba-check">
        <input type="checkbox" checked={!!inPdf} disabled={busy} onChange={event => onInPdfChange(event.target.checked)} />
        <span>Aggiungi la pagina «Prima e dopo» al PDF</span>
      </label>
      <p className="catalog__muted">{summary.complete
        ? `${summary.complete === 1 ? '1 confronto' : `${summary.complete} confronti`} da stampare. Le foto «Solo per te» restano fuori.`
        : 'Nel PDF vanno solo le coppie complete di foto visibili al cliente.'}</p>
      {inPdf && !summary.complete && <InlineStatus tone="warning">Nessuna coppia completa: la pagina non verrà stampata.</InlineStatus>}
    </>}

    {onSetPhase && <section className="catalog__group" aria-labelledby="ba-mark-title">
      <h3 id="ba-mark-title" className="catalog__muted">Segna le foto</h3>
      <ul className="ba-list">
        {photos.map(photo => <li key={photo.key} className="ba-mark">
          <Photo photo={photo} url={urls[photo.key]} />
          <div className="ba-mark__text">
            <p className="ba-mark__label">{photo.label}<br /><span className="catalog-row__meta">{photo.groupLabel}{photo.visibleToClient ? '' : ' · Solo per te'}</span></p>
            <PhotoPhaseToggle label={photo.label} value={photo.phase} disabled={busy} onChange={phase => onSetPhase(photo, phase)} />
          </div>
        </li>)}
      </ul>
    </section>}
  </div>;
}

export default BeforeAfterGallery;
