import { useId } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { Button } from '../../components/ui';
import { searchSettings, type SettingsEntryGroup, type SettingsMatch } from './SettingsPageEntries';
import { SETTINGS_ICONS, SettingsLink } from './SettingsNav';

interface SettingsSearchProps {
  groups: SettingsEntryGroup[];
  query: string;
  onQueryChange: (query: string) => void;
  onOpen: (match: SettingsMatch) => void;
}

/** Search by topic, field or everyday word; Enter opens the first result, Escape clears. */
export function SettingsSearch({ groups, query, onQueryChange, onOpen }: SettingsSearchProps) {
  const id = useId();
  const results = searchSettings(groups, query);
  const searching = Boolean(query.trim());
  return (
    <div className="settings-search" role="search">
      <label className="sr-only" htmlFor={id}>Cerca nelle impostazioni</label>
      <div className="settings-search__box">
        <Search size={18} aria-hidden="true" />
        <input id={id} className="ui-input" type="search" autoComplete="off" spellCheck={false} enterKeyHint="go" value={query}
          placeholder="Cerca: IVA, logo, prezzi…"
          onChange={event => onQueryChange(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && results[0]) { event.preventDefault(); onOpen(results[0]); }
            else if (event.key === 'Escape' && query) { event.preventDefault(); onQueryChange(''); }
          }} />
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {!searching ? '' : results.length === 1 ? '1 risultato' : results.length ? `${results.length} risultati` : 'Nessun risultato'}
      </p>
      {searching && (results.length ? (
        <ul className="settings-rows" aria-label="Risultati della ricerca">
          {results.map(match => {
            const Icon = SETTINGS_ICONS[match.entry.id];
            return (
              <li key={match.key}>
                <SettingsLink route={match.entry.route} className="settings-link" onOpen={() => onOpen(match)}>
                  <span className="settings-link__icon" aria-hidden="true"><Icon size={20} /></span>
                  <span className="settings-link__text">
                    <span className="settings-link__title">{match.title}</span>
                    <span className="settings-link__summary">{match.context}</span>
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </SettingsLink>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="settings-search__empty">
          <p>Nessuna voce per «{query.trim()}». Prova con una parola sola, ad esempio «logo».</p>
          <Button variant="outline" onClick={() => onQueryChange('')}>Mostra tutte le voci</Button>
        </div>
      ))}
    </div>
  );
}

export default SettingsSearch;
