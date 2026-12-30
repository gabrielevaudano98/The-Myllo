import React, { useEffect, useRef } from 'react';
import { Bell, ChevronRight, Database, FileText, Layers, Mail, NotebookPen, Paintbrush, Palette, PhoneCall, Building2, ReceiptEuro, Tags, Trash2, UserRound, Users, type LucideIcon } from 'lucide-react';
import { formatRoute, type Route } from '../navigation/routes';
import type { CompanySettings } from '../../types';
import { HeroArt } from './HeroArt';
import type { SettingsEntry, SettingsEntryGroup, SettingsEntryId } from './SettingsPageEntries';

export const SETTINGS_ICONS: Record<SettingsEntryId, LucideIcon> = {
  azienda: Building2, collaboratori: Users, prezzi: Tags, moduli: Layers, condizioni: ReceiptEuro, pdf: FileText, 'aspetto-pdf': Paintbrush, email: Mail, richiami: PhoneCall, note: NotebookPen, notifiche: Bell,
  account: UserRound, dati: Database, eliminati: Trash2, app: Palette,
};

/** A real address (new tab, copy link), opened by the workspace router on a plain click. */
export function SettingsLink({ route, onOpen, ...rest }: { route: Route; onOpen: () => void } & React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  return <a href={formatRoute(route)} {...rest} onClick={event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen();
  }} />;
}

export interface SettingsIndexLinksProps {
  groups: SettingsEntryGroup[];
  unsaved: ReadonlySet<SettingsEntryId>;
  onOpen: (entry: SettingsEntry) => void;
}

const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase() ?? '').join('');

/** The company at the top of the index: whose settings these are, and what the customer would miss. */
function CompanyPanel({ entry, settings, unsaved, onOpen }: { entry: SettingsEntry; settings: CompanySettings; unsaved: boolean; onOpen: () => void }) {
  const name = settings.name.trim();
  const status = unsaved ? 'Da salvare' : entry.incomplete ? entry.summary : null;
  return (
    <SettingsLink route={entry.route} className="settings-company" onOpen={onOpen}>
      <HeroArt />
      <span className="settings-company__logo" aria-hidden="true">
        {settings.logo ? <img src={settings.logo.dataUrl} alt="" /> : initials(name) || <Building2 size={26} />}
      </span>
      <span className="settings-company__text">
        <span className="settings-company__label">{entry.title}</span>
        <span className="settings-company__name">{name || 'La tua impresa'}</span>
        {status ? <span className="settings-company__status">{status}</span>
          : <span className="settings-company__meta">{settings.city?.trim() || 'Nome, contatti e logo'}</span>}
      </span>
      <ChevronRight size={20} aria-hidden="true" />
    </SettingsLink>
  );
}

/** The index of Impostazioni (#209): the company first, then every topic in sight with what is set now. */
export function SettingsIndex({ groups, settings, unsaved, onOpen }: SettingsIndexLinksProps & { settings: CompanySettings }) {
  const [company, ...rest] = groups;
  return (
    <nav className="settings-groups" aria-label="Sezioni delle impostazioni">
      <section className="settings-groups__company" aria-labelledby="settings-group-0">
        <h2 id="settings-group-0" className="sr-only">{company.label}</h2>
        {company.entries.map(entry => <CompanyPanel key={entry.id} entry={entry} settings={settings} unsaved={unsaved.has(entry.id)} onOpen={() => onOpen(entry)} />)}
      </section>
      {rest.map((group, index) => (
        <section key={group.label} aria-labelledby={`settings-group-${index + 1}`}>
          <h2 id={`settings-group-${index + 1}`}>{group.label}</h2>
          <ul className="settings-rows">
            {group.entries.map(entry => {
              const Icon = SETTINGS_ICONS[entry.id];
              const badge = unsaved.has(entry.id) ? 'Da salvare' : entry.incomplete ? 'Da completare' : null;
              return (
                <li key={entry.id}>
                  <SettingsLink route={entry.route} className="settings-link" onOpen={() => onOpen(entry)}>
                    <span className="settings-link__icon" aria-hidden="true"><Icon size={20} /></span>
                    <span className="settings-link__text">
                      <span className="settings-link__title">{entry.title}</span>
                      <span className="settings-link__summary">{entry.summary}</span>
                    </span>
                    {badge && <span className="settings-link__badge">{badge}</span>}
                    <ChevronRight size={18} aria-hidden="true" />
                  </SettingsLink>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </nav>
  );
}

/** Sidebar of a settings page, from 980px: the same topics, one click away. Scrolls on its own. */
export function SettingsNav({ groups, current, onOpen }: Omit<SettingsIndexLinksProps, 'unsaved'> & { current: SettingsEntryId }) {
  const nav = useRef<HTMLElement>(null);
  // Keeps the current topic in view, scrolling only the navigation.
  useEffect(() => {
    const box = nav.current;
    const link = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !link) return;
    if (link.offsetTop < box.scrollTop || link.offsetTop + link.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTo({ top: link.offsetTop - (box.clientHeight - link.offsetHeight) / 2 });
    }
  }, [current]);

  return (
    <nav ref={nav} className="settings-index" aria-label="Sezioni delle impostazioni">
      {groups.map((group, index) => (
        <div key={group.label} className="settings-index__group">
          <p id={`settings-group-${index}`} className="settings-index__label">{group.label}</p>
          <ul aria-labelledby={`settings-group-${index}`}>
            {group.entries.map(entry => {
              const Icon = SETTINGS_ICONS[entry.id];
              return (
                <li key={entry.id}>
                  <SettingsLink route={entry.route} aria-current={entry.id === current ? 'page' : undefined} onOpen={() => onOpen(entry)}>
                    <Icon size={18} aria-hidden="true" />
                    <span>{entry.title}</span>
                  </SettingsLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export default SettingsNav;
