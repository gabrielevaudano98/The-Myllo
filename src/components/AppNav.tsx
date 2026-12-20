import React from 'react';
import { FileText, House, Settings, UsersRound, type LucideIcon } from 'lucide-react';
import { formatRoute, sectionRoot, type Section } from '../navigation/routes';

export const navSections: readonly { id: Section; label: string; Icon: LucideIcon }[] = [
  { id: 'home', label: 'Home', Icon: House },
  { id: 'clients', label: 'Clienti', Icon: UsersRound },
  { id: 'quotes', label: 'Preventivi', Icon: FileText },
  { id: 'settings', label: 'Impostazioni', Icon: Settings },
];

const modified = (event: React.MouseEvent) => event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;

/**
 * The four fixed destinations (#41). One <nav> landmark: in the header from
 * 600px, docked to the bottom edge below (thumb reach). Real links, so a
 * destination can also be opened in a new tab; never hidden or disabled.
 */
export function AppNav({ section, onNavigate }: { section: Section; onNavigate: (section: Section) => void }) {
  return <nav className="app-nav" aria-label="Navigazione principale">
    <ul>
      {navSections.map(({ id, label, Icon }) => <li key={id}>
        <a href={formatRoute(sectionRoot[id])} aria-current={section === id ? 'page' : undefined}
          onClick={event => { if (modified(event)) return; event.preventDefault(); onNavigate(id); }}>
          <span className="app-nav__icon" aria-hidden="true"><Icon size={22} strokeWidth={section === id ? 2.25 : 1.9} /></span>
          <span className="app-nav__label">{label}</span>
        </a>
      </li>)}
    </ul>
  </nav>;
}

export default AppNav;
