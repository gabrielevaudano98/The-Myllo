/** Dictation with the speech recognition of the phone or of the browser. Myllo never hears nor keeps the audio. */

interface SpeechResult { readonly isFinal: boolean; readonly 0?: { readonly transcript: string } }
interface SpeechEvent { readonly resultIndex: number; readonly results: ArrayLike<SpeechResult> }
export interface Recogniser {
  lang: string; continuous: boolean; interimResults: boolean; processLocally?: boolean;
  onstart: (() => void) | null; onend: (() => void) | null;
  onresult: ((event: SpeechEvent) => void) | null; onerror: ((event: { readonly error: string }) => void) | null;
  start(): void; stop(): void; abort(): void;
}
interface LocalOptions { langs: string[]; processLocally: true }
export interface RecogniserClass {
  new (): Recogniser;
  /** Recognition inside the device, only in the browsers that have it. */
  available?(options: LocalOptions): Promise<string>;
}

export type DictationProblem = 'denied' | 'no-microphone' | 'network' | 'unavailable' | 'failed';
export interface DictationEvents {
  /** What is being said and may still change. */
  onInterim(text: string): void;
  /** A piece that no longer changes. */
  onText(text: string): void;
  /** The end, asked for or not. */
  onEnd(problem: DictationProblem | null): void;
}
export interface Dictation { stop(): void; cancel(): void }

const LANG = 'it-IT';

export function recogniserClass(scope: object = globalThis): RecogniserClass | null {
  const found = scope as { SpeechRecognition?: RecogniserClass; webkitSpeechRecognition?: RecogniserClass };
  return found.SpeechRecognition ?? found.webkitSpeechRecognition ?? null;
}

/** True when Italian is already on the device: then the audio does not leave it. Never downloads anything. */
export async function understandsLocally(Recognition: RecogniserClass): Promise<boolean> {
  try { return await Recognition.available?.({ langs: [LANG], processLocally: true }) === 'available'; } catch { return false; }
}

const PROBLEMS: Record<string, DictationProblem> = {
  'not-allowed': 'denied', 'audio-capture': 'no-microphone', network: 'network', 'service-not-allowed': 'unavailable', 'language-not-supported': 'unavailable',
};

/** Must be called inside the tap: Safari asks for the microphone only then. */
export function startDictation(Recognition: RecogniserClass, events: DictationEvents, { local = false, userAgent = globalThis.navigator?.userAgent ?? '' } = {}): Dictation {
  // Chrome on Android repeats the same words when it listens without pauses: there one phrase follows the other.
  const phrases = /Android/i.test(userAgent);
  let wanted = true;
  let over = false;

  let current: Recogniser;
  const finish = (problem: DictationProblem | null) => { if (!over) { over = true; events.onInterim(''); events.onEnd(problem); } };

  const listen = () => {
    const recogniser = new Recognition();
    current = recogniser;
    recogniser.lang = LANG;
    recogniser.continuous = !phrases;
    recogniser.interimResults = true;
    if (local) recogniser.processLocally = true;
    let started = false;
    let taken = 0;
    let pending = '';
    let heard = false;
    let problem: DictationProblem | null = null;

    recogniser.onstart = () => { started = true; };
    recogniser.onresult = event => {
      if (over) return;
      pending = '';
      for (let index = Math.min(taken, event.resultIndex); index < event.results.length; index++) {
        const text = event.results[index][0]?.transcript.trim() ?? '';
        if (!event.results[index].isFinal) { if (text) pending = pending ? `${pending} ${text}` : text; continue; }
        if (index < taken) continue;
        taken = index + 1;
        if (text) { heard = true; events.onText(text); }
      }
      events.onInterim(pending);
    };
    recogniser.onerror = ({ error }) => {
      // Silence is not a mistake, and «aborted» after the start is our own stop or another app taking the microphone.
      if (error === 'no-speech') return;
      if (error === 'aborted') { if (!started && wanted) problem = 'unavailable'; else wanted = false; return; }
      problem = PROBLEMS[error] ?? 'failed';
    };
    recogniser.onend = () => {
      if (over) return;
      // Safari may stop without confirming the last words.
      if (pending) { heard = true; events.onText(pending); }
      // The service of an iPhone web app ends at once, without saying why.
      if (!problem && wanted && !started) problem = 'unavailable';
      if (!problem && wanted && phrases && heard) { events.onInterim(''); listen(); return; }
      finish(problem);
    };
    try { recogniser.start(); } catch { finish('unavailable'); }
  };
  listen();

  return {
    stop: () => { wanted = false; if (!over) current.stop(); },
    cancel: () => { wanted = false; over = true; current.abort(); },
  };
}
