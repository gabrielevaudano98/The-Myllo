// «Segna l'esito», «Cambia stato» and «Ricordami di richiamare», from the lists and the client sheet.
import React, { useId, useRef, useState } from 'react';
import { CircleCheck, CircleX, FilePen, PencilLine, PhoneMissed, Send } from 'lucide-react';
import { Button, Dialog, InlineStatus, Select, TextField } from '../../components/ui';
import { ACTION_TARGET, REJECT_REASONS, type QuoteStatus, type RejectReason, type StatusAction } from '../domain/quoteLifecycle';
import { followUpIn } from '../domain/followUp';
import { isAbout, newNote } from '../domain/clientNotes';
import { noteLinesFromHtml } from '../domain/noteFromHtml';
import { RichTextEditor } from './RichTextEditor';
import type { ClientNotesSource } from '../hooks/useClientNotes';
import type { Outcome } from '../hooks/useCommercialActions';
import type { TeamMember } from '../hooks/useTeam';
import '../styles/registry.css';

function Choice({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" className="filter-chip" aria-pressed={pressed} onClick={onClick}>{children}</button>;
}

const ReasonPicker: React.FC<{ reason: RejectReason | null; onChange: (reason: RejectReason | null) => void }> = ({ reason, onChange }) => <div>
  <p className="outcome__label" id="outcome-reason">Perché? (facoltativo)</p>
  <div role="group" aria-labelledby="outcome-reason" className="filter-chips">
    {REJECT_REASONS.map(option => <Choice key={option.id} pressed={reason === option.id}
      onClick={() => onChange(reason === option.id ? null : option.id)}>{option.label}</Choice>)}
  </div>
</div>;

interface Target { quoteId: string; clientId?: string; clientName: string; title: string }
export type CommercialTarget = Target;

const About: React.FC<{ target: Target }> = ({ target }) => <span className="spaced"><span>{target.title}</span><span>{target.clientName}</span></span>;

type Answer = Outcome | 'later' | 'change';
interface AnswerOption { id: Answer; label: string; line: string; icon: typeof CircleCheck }
const ANSWERS: readonly AnswerOption[] = [
  { id: 'accept', label: 'Accettato', line: 'Il lavoro si fa', icon: CircleCheck },
  { id: 'reject', label: 'Rifiutato', line: 'Il lavoro non si fa', icon: CircleX },
  { id: 'later', label: 'Non ha ancora risposto', line: 'Lo richiami più avanti', icon: PhoneMissed },
  { id: 'change', label: 'Vuole un altro preventivo', line: 'Parti da una copia di questo', icon: FilePen },
];
const REMIND_IN = [['Domani', 1], ['Tra 3 giorni', 3], ['Tra 7 giorni', 7]] as const;

export interface OutcomeDialogProps {
  target: Target | null;
  onClose: () => void;
  onConfirm: (quoteId: string, outcome: Outcome, reason?: RejectReason) => void;
  /** «Non ha ancora risposto»: the day to call again. */
  onRemind?: (quoteId: string, on: string) => void;
  /** «Vuole un altro preventivo»: opens a copy, this one stays as it is. */
  onChange?: (target: Target) => void;
  /** Where the note goes: the notes of the quote. Without them the field is not shown. */
  notes?: ClientNotesSource;
}

/** «Com’è andata?»: every answer a customer can give, what follows from it, and a note. */
export const OutcomeDialog: React.FC<OutcomeDialogProps> = props => props.target ? <OutcomeSheet {...props} target={props.target} /> : null;

const OutcomeSheet: React.FC<OutcomeDialogProps & { target: Target }> = ({ target, onClose, onConfirm, onRemind, onChange, notes }) => {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reason, setReason] = useState<RejectReason | null>(null);
  const [on, setOn] = useState(() => followUpIn(3));
  const [note, setNote] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  /** Lines already kept when a later one failed: a second try writes the same rows. */
  const lineIds = useRef<string[]>([]);
  const group = useId();
  const canNote = !!notes?.available && notes.canWrite && !!target.clientId;
  const answers = ANSWERS.filter(({ id }) => id === 'later' ? !!onRemind : id === 'change' ? !!onChange : true);
  const tomorrow = followUpIn(1);
  const ready = !!answer && (answer !== 'later' || (!!on && on >= tomorrow));
  const confirm = async () => {
    if (!answer || !ready || busy) return;
    const lines = canNote ? noteLinesFromHtml(note) : [];
    if (lines.length) {
      const about = { clientId: target.clientId!, quoteId: target.quoteId };
      const last = notes!.notes.filter(other => isAbout(other, about)).reduce((max, other) => Math.max(max, other.position), 0);
      setBusy(true);
      // The note first: if it cannot be kept, nothing else is done and the text stays here.
      try {
        for (const [index, line] of lines.entries()) {
          const kept = index < lineIds.current.length;
          const id = kept ? lineIds.current[index] : crypto.randomUUID();
          await notes!.save(newNote(line, { ...about, id, position: last + 1024 * (index + 1) }), !kept);
          if (!kept) lineIds.current.push(id);
        }
      }
      catch { setFailed(true); setBusy(false); return; }
    }
    if (answer === 'later') onRemind!(target.quoteId, on);
    else if (answer === 'change') onChange!(target);
    else onConfirm(target.quoteId, answer, answer === 'reject' ? reason ?? undefined : undefined);
    onClose();
  };
  return <Dialog open onClose={onClose} dismissible={!busy} title="Com’è andata?" variant="sheet" className="outcome-dialog" description={<About target={target} />}
    footer={<>
      <Button variant="outline" onClick={onClose} disabled={busy}>Annulla</Button>
      <Button disabled={!ready} loading={busy} onClick={() => { void confirm(); }}>{answer === 'later' ? 'Salva richiamo' : answer === 'change' ? 'Crea la copia' : 'Salva esito'}</Button>
    </>}>
    <div className="outcome">
      <div role="radiogroup" aria-label="Risposta del cliente" className="outcome__answers">
        {answers.map(({ id, label, line, icon: Icon }, index) => <label key={id} className="outcome__answer" data-answer={id}>
          <input type="radio" name={group} value={id} checked={answer === id} aria-labelledby={`${group}-${id}`} aria-describedby={`${group}-${id}-line`}
            onChange={() => setAnswer(id)} {...(index === 0 ? { 'data-autofocus': true } : {})} />
          <Icon aria-hidden="true" size={24} />
          <span className="outcome__text"><span id={`${group}-${id}`} className="outcome__name">{label}</span><span id={`${group}-${id}-line`} className="outcome__line">{line}</span></span>
        </label>)}
      </div>
      {answer === 'reject' && <ReasonPicker reason={reason} onChange={setReason} />}
      {answer === 'later' && <div className="outcome__when">
        <p className="outcome__label" id="outcome-when">Quando lo richiami?</p>
        <div role="group" aria-labelledby="outcome-when" className="filter-chips">
          {REMIND_IN.map(([label, days]) => <Choice key={days} pressed={on === followUpIn(days)} onClick={() => setOn(followUpIn(days))}>{label}</Choice>)}
        </div>
        <TextField label="Oppure scegli la data" type="date" min={tomorrow} value={on} onChange={event => setOn(event.target.value)} />
      </div>}
      {answer === 'change' && <p className="outcome__label">Si apre una copia da modificare. Questo preventivo resta in attesa, finché non segni com’è andata.</p>}
      {canNote && <div className="outcome__note">
        <RichTextEditor label="Note interne" optional minHeight="96px" divider={false} content={note} placeholder="Es. Vuole iniziare a marzo"
          hint="Restano a te, il cliente non le vede. Le ritrovi nel preventivo, alla voce «Note interne»." onChange={html => { setNote(html); setFailed(false); }} />
        {failed && <InlineStatus tone="danger">Note non salvate. Riprova.</InlineStatus>}
      </div>}
    </div>
  </Dialog>;
};

const STATES: readonly { action: StatusAction; label: string; line: string; icon: typeof CircleCheck }[] = [
  { action: 'draft', label: 'Bozza', line: 'Non ancora inviato', icon: PencilLine },
  { action: 'send', label: 'Inviato', line: 'Aspetti la risposta', icon: Send },
  { action: 'accept', label: 'Accettato', line: 'Il lavoro si fa', icon: CircleCheck },
  { action: 'reject', label: 'Rifiutato', line: 'Il lavoro non si fa', icon: CircleX },
];

interface StatusDialogProps {
  target: Target | null;
  /** The state now; null = unknown. */
  status: QuoteStatus | null;
  onClose: () => void;
  onConfirm: (quoteId: string, action: StatusAction, reason?: RejectReason) => void;
}

/** «Cambia stato»: from any state to any other, to correct a mistake or follow a change of mind. */
export const StatusDialog: React.FC<StatusDialogProps> = props => props.target ? <StatusSheet {...props} target={props.target} /> : null;

const StatusSheet: React.FC<StatusDialogProps & { target: Target }> = ({ target, status, onClose, onConfirm }) => {
  const [action, setAction] = useState<StatusAction | null>(() => STATES.find(state => ACTION_TARGET[state.action] === status)?.action ?? null);
  const [reason, setReason] = useState<RejectReason | null>(null);
  const group = useId();
  const changed = !!action && ACTION_TARGET[action] !== status;
  const confirm = () => {
    if (!action || !changed) return;
    onConfirm(target.quoteId, action, action === 'reject' ? reason ?? undefined : undefined);
    onClose();
  };
  return <Dialog open onClose={onClose} title="Cambia stato" variant="sheet" className="outcome-dialog" description={<About target={target} />}
    footer={<>
      <Button variant="outline" onClick={onClose}>Annulla</Button>
      <Button disabled={!changed} onClick={confirm}>Salva stato</Button>
    </>}>
    <div className="outcome">
      <div role="radiogroup" aria-label="Stato del preventivo" className="outcome__answers">
        {STATES.map(({ action: id, label, line, icon: Icon }) => <label key={id} className="outcome__answer" data-answer={id}>
          <input type="radio" name={group} value={id} checked={action === id} aria-labelledby={`${group}-${id}`} aria-describedby={`${group}-${id}-line`}
            onChange={() => setAction(id)} {...(action === id ? { 'data-autofocus': true } : {})} />
          <Icon aria-hidden="true" size={24} />
          <span className="outcome__text"><span id={`${group}-${id}`} className="outcome__name">{label}</span><span id={`${group}-${id}-line`} className="outcome__line">{ACTION_TARGET[id] === status ? 'Stato attuale' : line}</span></span>
        </label>)}
      </div>
      {changed && action === 'reject' && <ReasonPicker reason={reason} onChange={setReason} />}
      <p className="outcome__label">Cambia solo lo stato. Al cliente non parte nulla.</p>
    </div>
  </Dialog>;
};

export const FollowUpDialog: React.FC<{
  target: Target | null;
  /** The people it can be given to; empty = no choice. */
  team?: readonly TeamMember[];
  assignee?: string | null;
  onClose: () => void;
  onPick: (quoteId: string, on: string, assignee?: string | null) => void;
}> = ({ target, team = [], assignee = null, onClose, onPick }) => {
  const [date, setDate] = useState('');
  /** null = not touched: as it is now. */
  const [chosen, setChosen] = useState<string | null>(null);
  const known = team.some(member => member.userId === assignee) ? assignee! : '';
  const who = chosen ?? known;
  const close = () => { setDate(''); setChosen(null); onClose(); };
  const pick = (on: string) => { if (target) onPick(target.quoteId, on, team.length ? who || null : undefined); close(); };
  const tomorrow = followUpIn(1);
  return <Dialog open={!!target} onClose={close} title="Quando lo richiami?" variant="sheet"
    description={target ? <About target={target} /> : undefined}
    footer={<>
      <Button variant="outline" onClick={close}>Annulla</Button>
      <Button disabled={!date || date < tomorrow} onClick={() => pick(date)}>Salva richiamo</Button>
    </>}>
    <div className="outcome">
      {team.length > 0 && <Select label="Chi lo richiama" value={who} onChange={event => setChosen(event.target.value)}
        options={[{ value: '', label: 'Nessuno in particolare' }, ...team.map(member => ({ value: member.userId, label: member.isMe ? `${member.name} (tu)` : member.name }))]} />}
      <div role="group" aria-label="Richiama" className="filter-chips">
        {REMIND_IN.map(([label, days]) =>
          <button key={days} type="button" className="filter-chip" onClick={() => pick(followUpIn(days))}>{label}</button>)}
      </div>
      <TextField label="Oppure scegli la data" type="date" min={tomorrow} value={date} onChange={event => setDate(event.target.value)} />
    </div>
  </Dialog>;
};
