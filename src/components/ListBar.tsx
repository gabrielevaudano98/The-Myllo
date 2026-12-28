import { flushSync } from 'react-dom';
import React, { useRef, useState } from 'react';
import { ChevronRight, Search, SlidersHorizontal } from 'lucide-react';
import { Button } from '../../components/ui';
import { useCrm } from '../contexts/CrmContext';
import { useMoreChips } from '../hooks/useMoreChips';
import { ArchiveSearch } from './ArchiveRow';

/** The one bar of the client and quote lists: situations, «Cerca», «Filtra» and, where there is room, the order. */
export const ListBar: React.FC<{
  chips?: React.ReactNode;
  /** What changes the width of the chips: their counts and whether there are any. */
  counts: unknown;
  data: unknown;
  moreLabel: string;
  searchTerm: string;
  setSearchTerm: (value: string) => void;
  searchLabel: string;
  placeholder: string;
  /** Filters on (badge) and their panel open. */
  active: number;
  filtersOpen: boolean;
  onFilters: () => void;
  order?: React.ReactNode;
}> = ({ chips, counts, data, moreLabel, searchTerm, setSearchTerm, searchLabel, placeholder, active, filtersOpen, onFilters, order }) => {
  // «Cerca» becomes the field; a search still on keeps it open on return.
  // Without the situations beside it («Stati e richiami» off) there is room for the field: it is always open.
  const crm = useCrm();
  const [searching, setSearching] = useState(!!searchTerm);
  const searchField = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const openSearch = () => { flushSync(() => setSearching(true)); searchField.current?.focus(); };
  const closeSearch = () => { flushSync(() => setSearching(false)); searchButton.current?.focus(); };
  const { bar, moreChips, showMoreChips } = useMoreChips(counts, data);
  return <div className="clients__panel">
    <div ref={bar} className="clients__bar" data-searching={searching || !crm || undefined}>
      {chips}
      <div className="clients__tools" data-more={moreChips || undefined}>
        {moreChips && <button type="button" className="clients__more" aria-label={moreLabel} onClick={showMoreChips}><ChevronRight aria-hidden="true" size={20} /></button>}
        {searching || !crm
          ? <ArchiveSearch inputRef={searchField} value={searchTerm} onChange={setSearchTerm} onClose={crm ? closeSearch : undefined}
            label={searchLabel} placeholder={placeholder} />
          : <Button ref={searchButton} variant="outline" className="clients__tool" iconStart={<Search aria-hidden="true" size={18} />} onClick={openSearch}><span>Cerca</span></Button>}
        <Button variant="outline" className="clients__tool" aria-haspopup="dialog" aria-expanded={filtersOpen} data-active={active > 0 || undefined}
          iconStart={<SlidersHorizontal aria-hidden="true" size={18} />} onClick={onFilters}><span>Filtra</span>{active > 0 && <b className="clients__tool-count">{active}</b>}</Button>
        {order}
      </div>
    </div>
  </div>;
};
