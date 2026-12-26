import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { Button } from '../../../components/ui';
import { recogniserClass, startDictation, understandsLocally, type Dictation, type DictationProblem } from '../../services/dictation';

const MESSAGES: Record<Exclude<DictationProblem, 'unavailable'>, string> = {
  denied: 'Il microfono è bloccato. Consentilo a Myllo nelle impostazioni del browser, poi riprova.',
  'no-microphone': 'Nessun microfono trovato.',
  network: 'Per dettare serve la rete.',
  failed: 'La dettatura si è interrotta. Riprova.',
};

/** Where the browser cannot listen, the phone and the computer have a dictation of their own. */
function ownDictation(): string {
  const { userAgent, maxTouchPoints } = navigator;
  if (/Android|iPhone|iPad/.test(userAgent) || (/Mac/.test(userAgent) && maxTouchPoints > 1)) return 'Qui si detta dalla tastiera: tocca le note, poi il microfono della tastiera.';
  if (/Windows/.test(userAgent)) return 'Questo browser non ascolta. Clicca nelle note e premi Windows + H per dettare.';
  if (/Mac/.test(userAgent)) return 'Questo browser non ascolta. Clicca nelle note e scegli Modifica, poi Avvia dettatura.';
  return 'Questo browser non ha la dettatura.';
}

/** What the page does with the words. */
export interface NoteVoice {
  /** Remembers whether the caret is in the page. */
  start(): void;
  write(text: string): void;
  /** Puts the caret in the page, for the dictation of the keyboard. */
  type(): void;
}

/** «Detta» beside the title of the notes: what is said goes where the caret is. */
export const NoteDictation: React.FC<{ voice: React.RefObject<NoteVoice | null>; onEnd: () => void }> = ({ voice, onEnd }) => {
  const [Recognition] = useState(() => recogniserClass());
  const [local, setLocal] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [message, setMessage] = useState('');
  const session = useRef<Dictation | null>(null);

  // Asked before the tap, because the microphone must open inside it.
  useEffect(() => {
    let active = true;
    if (Recognition) void understandsLocally(Recognition).then(yes => { if (active) setLocal(yes); });
    return () => { active = false; };
  }, [Recognition]);
  useEffect(() => {
    // The microphone never stays open on a page that nobody is looking at.
    const onHide = () => { if (document.hidden) session.current?.stop(); };
    document.addEventListener('visibilitychange', onHide);
    return () => { document.removeEventListener('visibilitychange', onHide); session.current?.cancel(); };
  }, []);

  const showOwn = () => { setMessage(ownDictation()); voice.current?.type(); };
  const toggle = () => {
    if (session.current) { session.current.stop(); return; }
    setMessage('');
    if (!Recognition) { showOwn(); return; }
    voice.current?.start();
    setListening(true);
    session.current = startDictation(Recognition, {
      onInterim: setInterim,
      onText: text => voice.current?.write(text),
      onEnd: problem => {
        session.current = null;
        setListening(false);
        onEnd();
        if (problem === 'unavailable') showOwn(); else if (problem) setMessage(MESSAGES[problem]);
      },
    }, { local });
  };

  return <>
    <Button className="note-dictate" variant="ghost" aria-pressed={listening} iconStart={listening ? <Square aria-hidden="true" size={16} fill="currentColor" /> : <Mic aria-hidden="true" size={18} />}
      // The caret and the keyboard of the phone stay where they are.
      onMouseDown={event => event.preventDefault()} onClick={toggle}>{listening ? 'Ferma' : 'Detta'}</Button>
    {listening && <div className="note-dictation">
      <span className="note-dictation__dot" aria-hidden="true" />
      <p><span role="status" className={interim ? 'sr-only' : undefined}>Ti ascolto.</span> {interim
        ? <span className="note-dictation__words">{interim}</span>
        : <span className="note-dictation__hint">{local ? 'La voce resta su questo dispositivo.' : 'La voce passa dal servizio del telefono o del browser, non da Myllo.'}</span>}</p>
    </div>}
    <p role="status" className="note-dictation__message">{message}</p>
  </>;
};
