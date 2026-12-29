"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalculatedRoom } from '../../types';
import { ROOM_PRESETS } from '../constants/rooms';
import { ChevronRight, Copy, Plus, X } from 'lucide-react';
import { Button, Dialog, IconButton, InlineStatus, Menu, TextField } from '../../components/ui';
import { useRoomFormLogic, type RoomCarry } from '../hooks/useRoomFormLogic';
import { DimensionsSection, measureFieldId } from './room-form/DimensionsSection';
import { ExtrasSection } from './room-form/ExtrasSection';
import { InternalSection } from './room-form/InternalSection';
import { roomRows } from '../domain/roomLines';
import type { RowCatalog } from '../hooks/useQuoteCatalog';
import { copyName, duplicateRoom, measureBreakdown } from '../domain/roomMeasurements';
import { money } from '../domain/quote';
import type { MeasureField } from '../utils/roomMeasures';
import '../styles/clients.css'; // .spaced
import { blurField, keepFocus } from '../utils/keepFocus';
import '../styles/measure.css';
import toast from 'react-hot-toast';
import { useMoreChips } from '../hooks/useMoreChips';
import { useAuth } from '../hooks/useAuth';
import { roomSavedMessage, toSaveOutcome, type SaveOutcome } from '../domain/saveOutcome';
import { createDraftWriter, discardRoomDraft, idbDraftStorage, loadRoomDraft, type RoomDraft } from '../services/roomDrafts';

/** `close: false`: another write follows (the copy), so the owner keeps the form open. */
export interface RoomSaveOptions { close?: boolean }

interface RoomFormProps {
  initialData?: CalculatedRoom;
  /** Resolves only after the local commit; the form closes or reports success only for `ok: true`. */
  onSave: (room: CalculatedRoom, options?: RoomSaveOptions) => Promise<SaveOutcome>;
  onCancel: () => void;
  /** Quote the room belongs to; enables local drafts together with the signed-in account. */
  quoteId?: string;
  /** «I miei prezzi» for the works of the room. */
  catalog?: RowCatalog | null;
}

interface DraftScope { userId: string; quoteId: string; roomId?: string }

const formatDraftTime = (ts: number) =>
  new Date(ts).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export const RoomForm: React.FC<RoomFormProps> = ({ initialData, onSave, onCancel, quoteId, catalog }) => {
  const savedPhotoIds = useMemo(() => new Set((initialData?.referencePhotos ?? []).map(photo => photo.id)), [initialData]);
  const { userId } = useAuth();
  const scope: DraftScope | null = userId && quoteId ? { userId, quoteId, roomId: initialData?.id } : null;
  const scopeKey = scope ? `${scope.userId}|${scope.quoteId}|${scope.roomId ?? 'new'}` : '';
  const [draft, setDraft] = useState<RoomDraft | null>(null);
  const [pending, setPending] = useState(!!scope);
  const [resumed, setResumed] = useState<CalculatedRoom | undefined>(undefined);
  const [bodyKey, setBodyKey] = useState(0);
  const [carry, setCarry] = useState<RoomCarry | undefined>(undefined);

  useEffect(() => {
    setDraft(null); setResumed(undefined); setCarry(undefined); setPending(!!scope);
    if (!scope) return;
    let alive = true;
    loadRoomDraft(idbDraftStorage, scope.userId, scope.quoteId, scope.roomId)
      .then(found => { if (alive) { setDraft(found); setPending(!!found); } })
      .catch(() => { if (alive) setPending(false); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey]);

  const resume = () => {
    if (!draft) return;
    setResumed(draft.room); setBodyKey(k => k + 1); setPending(false); setDraft(null);
  };
  /** The room is stored and its draft gone: an empty form starts over, with a new id. */
  const startNext = (next: RoomCarry) => {
    setResumed(undefined); setDraft(null); setPending(false); setCarry(next); setBodyKey(k => k + 1);
  };
  const discard = () => {
    if (scope) void discardRoomDraft(idbDraftStorage, scope.userId, scope.quoteId, scope.roomId).catch(() => {});
    setPending(false); setDraft(null);
  };

  return (
    <>
      {draft && (
        <div role="region" aria-label="Bozza stanza" className="room-draft measure-ui">
          <InlineStatus tone="warning" title="Bozza non salvata"
            action={<div className="room-draft__actions">
              <Button variant="ghost" onClick={discard}>Scarta</Button>
              <Button variant="primary" onClick={resume}>Riprendi</Button>
            </div>}>
            «{draft.room.name}» del {formatDraftTime(draft.savedAt)}: riprendi da dove eri rimasto o scartala.
          </InlineStatus>
        </div>
      )}
      <div {...(draft ? { inert: true } as object : {})} aria-disabled={draft ? true : undefined} style={draft ? { opacity: 0.6, pointerEvents: 'none' } : undefined}>
      <RoomFormBody key={`${scopeKey}#${bodyKey}`} initialData={resumed ?? initialData} onSave={onSave} onCancel={onCancel}
        carry={carry} onSavedNext={initialData ? undefined : startNext}
        resumedDraft={!!resumed} draftScope={scope && !pending ? scope : null} catalog={catalog} quoteId={quoteId} savedPhotoIds={savedPhotoIds} />
      </div>
    </>
  );
};

const newId = () => Math.random().toString(36).slice(2, 11);

type BodyProps = RoomFormProps & {
  draftScope: DraftScope | null;
  savedPhotoIds: ReadonlySet<string>;
  /** Started from a local draft: unsaved even before the next change. */
  resumedDraft: boolean;
  carry?: RoomCarry;
  /** Only for a new room: «Salva e aggiungi un'altra». */
  onSavedNext?: (carry: RoomCarry) => void;
};

const RoomFormBody: React.FC<BodyProps> = ({ initialData, onSave, onCancel, draftScope, catalog, quoteId, savedPhotoIds, carry, onSavedNext, resumedDraft }) => {
  const { state, setters, calculations, measureErrors, constructRoomData, paintRevision } = useRoomFormLogic(initialData, catalog?.paintDefault, carry);
  const heading = useRef<HTMLHeadingElement>(null);
  // Every room starts from the top, where its name is: the list may have been scrolled, and so may the previous room.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [carry]);

  // Errors appear for a field once it has been left, and for every field after a save attempt.
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const [submitted, setSubmitted] = useState(false);
  const onTouch = useCallback((field: MeasureField) => setTouched(prev => prev.has(field) ? prev : new Set(prev).add(field)), []);
  const visibleErrors = useMemo(() => Object.fromEntries(Object.entries(measureErrors)
    .filter(([field]) => submitted || touched.has(field) || field === 'openings')) as Partial<Record<MeasureField, string>>,
  [measureErrors, submitted, touched]);
  const { bar: names, moreChips, showMoreChips } = useMoreChips(undefined, undefined, '.room-presets');
  const [openWork, setOpenWork] = useState<string | null>(null);

  const roomName = state.name === 'Altro' ? state.customName : state.name;
  const setRoomName = (text: string) => {
    const preset = ROOM_PRESETS.find(item => item.toLocaleLowerCase('it-IT') === text.trim().toLocaleLowerCase('it-IT'));
    if (preset && preset === text) { setters.setName(preset); setters.setCustomName(''); }
    else { setters.setName('Altro'); setters.setCustomName(text); }
  };

  const breakdown = useMemo(() => measureBreakdown({
    mode: state.calcMode, surfaceType: state.surfaceType, dimensions: state.dims,
    manualWalls: state.manualWalls, manualCeiling: state.manualCeiling,
  }), [state.calcMode, state.surfaceType, state.dims, state.manualWalls, state.manualCeiling]);

  const snapshot = constructRoomData();
  const pricing = roomRows(snapshot);
  const pricingIssue = pricing.issues[0];
  const measureIssue = Object.keys(measureErrors).length > 0;
  const [formError, setFormError] = useState('');

  /** Moves focus to the first thing to fix; false when the room cannot be saved yet. */
  const validate = () => {
    const firstMeasure = Object.keys(measureErrors)[0] as MeasureField | undefined;
    if (firstMeasure) {
      setSubmitted(true);
      const count = Object.keys(measureErrors).length;
      setFormError(count === 1 ? 'Controlla la misura evidenziata.' : `Controlla le ${count} misure evidenziate.`);
      requestAnimationFrame(() => {
        const target = firstMeasure === 'openings' ? document.getElementById('room-openings-title') : document.getElementById(measureFieldId(firstMeasure));
        target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        (target as HTMLElement | null)?.focus?.();
      });
      return false;
    }
    if (pricingIssue) {
      const row = pricing.rows.find(item => item.issue);
      setFormError(pricingIssue);
      if (row?.extraId) setOpenWork(row.extraId);
      requestAnimationFrame(() => document.getElementById(row?.extraId ? `room-work-${row.extraId}` : 'room-works-title')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      return false;
    }
    setFormError('');
    return true;
  };
  useEffect(() => { if (formError && !measureIssue && !pricingIssue) setFormError(''); }, [formError, measureIssue, pricingIssue]);

  // Debounced local draft: written only after the user changes something, removed on save.
  const baseline = useRef<string | null>(null);
  const writer = useRef<ReturnType<typeof createDraftWriter> | null>(null);
  const done = useRef(false);
  const scopeId = draftScope ? `${draftScope.userId}|${draftScope.quoteId}|${draftScope.roomId ?? 'new'}` : '';
  useEffect(() => {
    if (!draftScope) return;
    const w = createDraftWriter(idbDraftStorage, draftScope.userId, draftScope.quoteId, draftScope.roomId);
    writer.current = w;
    return () => {
      writer.current = null;
      if (done.current) w.cancel(); else void w.flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeId]);
  const snapshotJson = JSON.stringify(snapshot);
  const seen = useRef({ json: snapshotJson, paintRevision });
  const [, setBaselineMoved] = useState(0);
  useEffect(() => {
    const before = seen.current;
    seen.current = { json: snapshotJson, paintRevision };
    // Own prices that arrived late are the starting point of an untouched room, not a change.
    if (before.paintRevision !== paintRevision && before.json === baseline.current) {
      baseline.current = snapshotJson;
      setBaselineMoved(count => count + 1); // `dirty` was read before this effect
    }
    if (baseline.current === null) { baseline.current = snapshotJson; return; }
    if (!draftScope || done.current || snapshotJson === baseline.current) return;
    writer.current?.schedule(snapshot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshotJson, scopeId]);

  // Unsaved changes: the workspace router (isLeaveBlocked) and the browser ask before leaving.
  const dirty = baseline.current !== null && snapshotJson !== baseline.current;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (done.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const saving = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [copyDialog, setCopyDialog] = useState(false);
  const [copyLabel, setCopyLabel] = useState('');

  /** Saves the room and then, when asked, a copy of it as a new room or starts the next one. */
  const save = async (copyAs?: string, next?: boolean) => {
    // One save at a time: a second tap while the first is in flight does nothing.
    if (saving.current || !validate()) return;
    saving.current = true;
    setIsSaving(true);
    setSaveError('');
    try {
      const room = constructRoomData();
      // With a copy to write, the form stays open until the copy: it closes exactly once.
      const outcome = toSaveOutcome(await onSave(room, { close: !copyAs && !next }), navigator.onLine);
      if (!outcome.ok) { setSaveError(outcome.message); return; }
      done.current = true;
      writer.current?.cancel();
      if (draftScope) void discardRoomDraft(idbDraftStorage, draftScope.userId, draftScope.quoteId, draftScope.roomId).catch(() => {});
      if (!copyAs) {
        toast.success(roomSavedMessage(outcome));
        if (next) onSavedNext?.({ height: state.dims.height > 0 ? state.dims.height : 0, paintType: state.paintType, price: state.basePrice });
        return;
      }
      const copied = toSaveOutcome(await onSave(duplicateRoom(room, copyAs, newId), { close: true }), navigator.onLine);
      if (copied.ok) toast.success(`«${room.name}» salvata e duplicata come «${copyAs}».`);
      else {
        toast.error(`«${room.name}» è salvata, ma la copia non è riuscita: ${copied.message}`, { duration: 7000 });
        // The room itself is saved: close the form as a plain save would.
        onCancel();
      }
    } catch {
      setSaveError('Salvataggio non riuscito. Le modifiche restano aperte. Riprova.');
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  };

  // The X never loses work in silence: with unsaved changes it asks first.
  const [leaveAsk, setLeaveAsk] = useState(false);
  const continueRef = useRef<HTMLButtonElement>(null);
  const close = () => { if (dirty || resumedDraft) setLeaveAsk(true); else onCancel(); };
  const leaveWithoutSaving = () => {
    done.current = true; // no leave warning, and the unmount does not write the draft back
    writer.current?.cancel();
    if (draftScope) void discardRoomDraft(idbDraftStorage, draftScope.userId, draftScope.quoteId, draftScope.roomId).catch(() => {});
    setLeaveAsk(false);
    onCancel();
  };

  const openCopy = () => {
    if (!validate()) return;
    setCopyLabel(copyName(constructRoomData().name, [constructRoomData().name]));
    setCopyDialog(true);
  };

  // A resumed draft of a new room is still a new room.
  const title = onSavedNext ? 'Nuova stanza' : 'Modifica stanza';
  const amount = pricingIssue || measureIssue ? null : calculations.totalCost;

  return (
    <div className="room-form measure-ui">
      <header className="room-form__header">
        <div className="room-form__heading">
          <h1 className="room-form__title" ref={heading} tabIndex={-1}>{title}</h1>
        </div>
        <div className="room-form__tools">
          <Menu label="Altre azioni per la stanza" items={[
            { id: 'duplicate', label: 'Duplica stanza', icon: <Copy size={18} />, onSelect: openCopy, disabled: isSaving },
          ]} />
          <IconButton label="Chiudi" icon={<X size={22} />} onClick={close} disabled={isSaving} />
        </div>
      </header>

      <div className="room-form__grid">
        <div className="room-form__column">
          <section className="room-section" aria-labelledby="room-name-title">
            <h2 id="room-name-title" className="sr-only">Stanza</h2>
            <TextField id="room-name" label="Nome stanza" value={roomName} placeholder="Ad esempio Cucina"
              autoComplete="off" onChange={event => setRoomName(event.target.value)} />
            <div ref={names} className="room-presets-row" data-more={moreChips || undefined}>
              <div className="room-presets" role="group" aria-label="Nomi frequenti">
                {ROOM_PRESETS.map(item => (
                  <button key={item} type="button" className="room-chip" aria-label={`Seleziona stanza ${item}`} aria-pressed={item === roomName} onClick={() => setRoomName(item)}>{item}</button>
                ))}
              </div>
              {moreChips && <button type="button" className="room-presets__more" tabIndex={-1} aria-hidden="true" onClick={showMoreChips}><ChevronRight size={20} /></button>}
            </div>
          </section>

          <DimensionsSection
            calcMode={state.calcMode} setCalcMode={setters.setCalcMode}
            dims={state.dims} setDims={setters.setDims}
            manualWalls={state.manualWalls} setManualWalls={setters.setManualWalls}
            manualCeiling={state.manualCeiling} setManualCeiling={setters.setManualCeiling}
            surfaceType={state.surfaceType} setSurfaceType={setters.setSurfaceType}
            breakdown={breakdown} errors={visibleErrors} onTouch={onTouch}
          />
        </div>

        <div className="room-form__column">
          <ExtrasSection
            areaWalls={calculations.areaWalls} areaCeiling={calculations.areaCeiling}
            selectedExtras={state.selectedExtras} setSelectedExtras={setters.setSelectedExtras}
            surfaceType={state.surfaceType} priceMode={state.priceMode} setPriceMode={setters.setPriceMode}
            paintType={state.paintType} setPaintType={setters.setPaintType}
            basePrice={state.basePrice} setBasePrice={setters.setBasePrice}
            customPaintColor={state.customPaintColor} setCustomPaintColor={setters.setCustomPaintColor}
            ceilingPaintType={state.ceilingPaintType} setCeilingPaintType={setters.setCeilingPaintType}
            ceilingBasePrice={state.ceilingBasePrice} setCeilingBasePrice={setters.setCeilingBasePrice}
            ceilingCustomPaintColor={state.ceilingCustomPaintColor} setCeilingCustomPaintColor={setters.setCeilingCustomPaintColor}
            openId={openWork} setOpenId={setOpenWork} catalog={catalog}
          />

          <InternalSection
            internalNotes={state.internalNotes} internalNotesHtml={state.internalNotesHtml}
            setInternalNotes={note => { setters.setInternalNotes(note.text); setters.setInternalNotesHtml(note.html); }}
            clientNotes={state.clientNotes} clientNotesHtml={state.clientNotesHtml}
            setClientNotes={note => { setters.setClientNotes(note.text); setters.setClientNotesHtml(note.html); }}
            clientNotesReviewed={state.clientNotesReviewed} legacyClientNote={state.legacyClientNote}
            setClientNotesReviewed={setters.setClientNotesReviewed}
            referencePhotos={state.referencePhotos} setReferencePhotos={setters.setReferencePhotos}
            quoteId={quoteId} savedPhotoIds={savedPhotoIds}
          />
        </div>
      </div>

      <div className="room-form__bar">
        {saveError
          ? <InlineStatus tone="danger" title="Stanza non salvata." className="room-form__status"
              action={<Button variant="outline" {...keepFocus} onClick={() => { blurField(); void save(); }} disabled={isSaving}>Riprova</Button>}>{saveError}</InlineStatus>
          : formError && <InlineStatus tone="danger" live="polite" className="room-form__status">{formError}</InlineStatus>}
        <div className="room-form__bar-row">
          <p className="room-form__total" aria-live="polite">
            <span className="room-form__total-label">Totale stanza</span>
            <strong className={`room-form__total-amount ${amount === null ? 'is-pending' : ''}`}>{amount === null ? 'Da completare' : money(amount)}</strong>
          </p>
          <div className="room-form__actions">
            {onSavedNext && <Button variant="outline" className="room-form__next" aria-label="Salva e aggiungi un’altra stanza" iconStart={<Plus size={18} aria-hidden />}
              {...keepFocus} onClick={() => { blurField(); void save(undefined, true); }} disabled={isSaving}>
              <span className="room-form__short">Altra<span className="room-form__word"> stanza</span></span><span className="room-form__long">Salva e aggiungi un’altra</span>
            </Button>}
            <Button variant="primary" {...keepFocus} onClick={() => { blurField(); void save(); }} loading={isSaving} className="room-form__save">
              {isSaving ? 'Salvataggio…' : 'Salva stanza'}
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={leaveAsk} onClose={() => setLeaveAsk(false)} role="alertdialog" hideCloseButton initialFocus={continueRef} className="room-leave"
        title="Salvare la stanza?" description="Hai modifiche non salvate."
        footer={<>
          <Button variant="ghost" onClick={leaveWithoutSaving}>Esci senza salvare</Button>
          <Button variant="ghost" ref={continueRef} onClick={() => setLeaveAsk(false)}>Continua</Button>
          <Button variant="primary" onClick={() => { setLeaveAsk(false); void save(); }}>Salva stanza</Button>
        </>} />

      <Dialog open={copyDialog} onClose={() => setCopyDialog(false)} title="Duplicare la stanza?"
        description={`Misure, superfici e lavorazioni vengono copiate in una nuova stanza. Note e foto restano solo in «${constructRoomData().name}».${!onSavedNext ? ' Salvo anche le modifiche fatte qui.' : ''}`}
        footer={<>
          <Button variant="outline" onClick={() => setCopyDialog(false)}>Annulla</Button>
          <Button variant="primary" disabled={!copyLabel.trim()} onClick={() => { setCopyDialog(false); void save(copyLabel.trim()); }}>Duplica stanza</Button>
        </>}>
        <TextField label="Nome della copia" value={copyLabel} onChange={event => setCopyLabel(event.target.value)} data-autofocus
          error={copyLabel.trim() ? undefined : 'Scrivi un nome per la copia'} />
      </Dialog>
    </div>
  );
};
