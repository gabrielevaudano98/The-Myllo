import React from 'react';
import { Plus } from 'lucide-react';
import type { useNewDrop } from '../hooks/useNewDrop';

type Drop = ReturnType<typeof useNewDrop>;

/** On a phone «Nuovo …» is a button of its own above the list: the title keeps its line. */
export const NewRow: React.FC<{ entry: Drop; id: string; label: string; onClick: () => void }> = ({ entry: { newRow, dropState }, id, label, onClick }) => (
  <button ref={newRow} type="button" id={id} className="clients__new" data-landing={dropState === 'returning' || undefined} onClick={onClick}>
    <span className="clients__new-mark" aria-hidden="true"><Plus size={22} /></span><span className="clients__new-label">{label}</span>
  </button>
);

/** The same button once that row has scrolled away. */
export const NewDrop: React.FC<{ entry: Drop; label: string; onClick: () => void }> = ({ entry: { drop, dropState, landed }, label, onClick }) => (
  <button ref={drop} type="button" className="clients__drop" data-state={dropState} onClick={onClick}
    onAnimationEnd={event => { if (event.animationName === 'clients-return') landed(); }}>
    <Plus aria-hidden="true" size={22} /><span>{label}</span>
  </button>
);
