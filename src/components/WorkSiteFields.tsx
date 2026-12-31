import { useId, useState } from 'react';
import { MapPin, Plus } from 'lucide-react';
import type { WorkSite } from '../../types';
import { Button, TextAreaField, TextField, buttonClass } from '../../components/ui';
import { addressLine, mapsPlatform, mapsUrl, normalizeWorkSite } from '../domain/workSite';
import '../styles/work-site.css';

/**
 * Slot `work-site` (docs/UI-SLOTS-004.md, #62): closed by default, so whoever does not need it sees
 * one button and no extra step. Values are passed on as typed (normalizeWorkSite trims on use).
 * Not mounted yet (P3-A mounts it).
 */
export interface WorkSiteFieldsProps {
  value: WorkSite | undefined;
  /** Indirizzo del cliente su una riga, per «uguale al cliente». */
  clientAddress: string;
  onChange: (next: WorkSite) => void;
  readOnly?: boolean;
}

const MapsLink = ({ site }: { site: WorkSite }) => {
  const platform = typeof navigator === 'undefined' ? 'web' : mapsPlatform(navigator.userAgent, navigator.maxTouchPoints);
  const href = mapsUrl(normalizeWorkSite(site), platform);
  if (!href) return null;
  // geo: is handed to the system; a new tab would be left empty.
  const external = platform === 'android' ? {} : { target: '_blank', rel: 'noopener noreferrer' };
  return (
    <a className={buttonClass('outline', 'md', false, 'work-site__maps')} href={href} {...external}>
      <MapPin aria-hidden="true" size={18} />Apri in Mappe
    </a>
  );
};

export function WorkSiteFields({ value, clientAddress, onChange, readOnly }: WorkSiteFieldsProps) {
  const filled = Boolean(value && !value.sameAsClient && normalizeWorkSite(value));
  const [opened, setOpened] = useState(false);
  const bodyId = useId();
  const site: WorkSite = value ?? { address: '' };
  const set = (patch: Partial<WorkSite>) => onChange({ ...site, ...patch });

  if (readOnly) {
    if (!filled) return null;
    return (
      <section className="work-site" aria-label="Luogo dei lavori">
        <p className="work-site__title">Luogo dei lavori</p>
        <p className="work-site__text">{addressLine(site)}</p>
        {site.notes && <p className="work-site__text work-site__text--muted">{site.notes}</p>}
        <MapsLink site={site} />
      </section>
    );
  }

  if (!filled && !opened) {
    return (
      <div className="work-site">
        <Button variant="ghost" className="work-site__add" aria-expanded={false}
          iconStart={<Plus aria-hidden="true" size={18} />} onClick={() => setOpened(true)}>
          Aggiungi luogo dei lavori
        </Button>
      </div>
    );
  }

  const same = site.sameAsClient === true;
  return (
    <section className="work-site" aria-label="Luogo dei lavori">
      <p className="work-site__title">Luogo dei lavori</p>
      <label className="work-site__check">
        <input type="checkbox" checked={same} aria-controls={bodyId} onChange={event => {
          // What was typed stays: unticking brings it back.
          setOpened(true);
          set({ sameAsClient: event.target.checked });
        }} />
        <span>Il lavoro è all'indirizzo del cliente</span>
      </label>
      <div id={bodyId} className="work-site__body">
        {same ? (
          <p className="work-site__text work-site__text--muted">{clientAddress || 'Il cliente non ha ancora un indirizzo.'}</p>
        ) : (
          <>
            <TextField label="Indirizzo del lavoro" autoComplete="off" value={site.address} onChange={e => set({ address: e.target.value })} />
            <div className="work-site__row">
              <TextField label="CAP" inputMode="numeric" autoComplete="off" value={site.zip ?? ''} onChange={e => set({ zip: e.target.value })} />
              <TextField label="Città" autoComplete="off" value={site.city ?? ''} onChange={e => set({ city: e.target.value })} />
              <TextField label="Prov." maxLength={2} autoCapitalize="characters" autoComplete="off" value={site.province ?? ''} onChange={e => set({ province: e.target.value })} />
            </div>
            <TextAreaField label="Indicazioni sul posto (piano, citofono, accesso)" hint="Chiavi, parcheggio, animali in casa…" rows={3}
              value={site.notes ?? ''} onChange={e => set({ notes: e.target.value })} />
            <label className="work-site__check">
              <input type="checkbox" checked={site.notesInPdf === true} onChange={e => set({ notesInPdf: e.target.checked })} />
              <span>Stampa le indicazioni nel PDF</span>
            </label>
            <p className="work-site__text work-site__text--muted">
              {site.notesInPdf ? 'Il cliente leggerà queste indicazioni nel PDF.' : 'Le indicazioni restano a te: non vanno nel PDF.'}
            </p>
            <MapsLink site={site} />
          </>
        )}
      </div>
    </section>
  );
}

export default WorkSiteFields;
