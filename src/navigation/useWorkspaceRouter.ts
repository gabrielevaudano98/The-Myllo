// Minimal history router for the workspace (#41): hash URL for the resource,
// history.state for the context (origin, tab, scroll, focus). No dependency.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  backTarget, defaultSection, findFocusIndex, formatRoute, nextSection, parseHash, readEntryState,
  sameRoute, type EntryState, type FocusMemo, type Route, type Section,
} from './routes';
import { afterDialogsUnwound, claimDialogPop } from './dialogHistory';

export type NavigationKind = 'initial' | 'push' | 'replace' | 'pop';
export interface RouterLocation { route: Route; entry: EntryState; kind: NavigationKind; serial: number }
export interface NavigateOptions {
  replace?: boolean;
  /** Skip the unsaved-changes guard: the screen itself has already decided (save, discard). */
  force?: boolean;
}
export interface PendingLeave { confirm: () => void; cancel: () => void }

/**
 * A screen with unsaved work already registers a `beforeunload` listener that
 * calls preventDefault(). Dispatching a cancelable synthetic event asks every
 * such screen the same question for in-app navigation, without coupling.
 */
export function isLeaveBlocked(): boolean {
  if (typeof window === 'undefined') return false;
  const probe = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(probe);
  return probe.defaultPrevented;
}

/**
 * Dispatched on window when the user confirms «Esci senza salvare» (router leave dialog or
 * sign-out): screens that keep an in-memory draft across navigations discard it.
 */
export const LEAVE_DISCARD_EVENT = 'myllo:leave-discard';
export const announceDiscard = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(LEAVE_DISCARD_EVENT)); };

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const mainElement = () => document.getElementById('workspace-main');
const candidatesIn = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE))
  .filter(element => element.getClientRects().length > 0);
const nameOf = (element: HTMLElement) => (element.getAttribute('aria-label') || element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 160);

function captureFocus(): FocusMemo | undefined {
  const main = mainElement();
  const active = document.activeElement;
  if (!main || !(active instanceof HTMLElement) || !main.contains(active) || active === main) return undefined;
  const candidates = candidatesIn(main);
  return { id: active.id || undefined, label: nameOf(active) || undefined, index: candidates.indexOf(active) };
}

function focusHeading(): boolean {
  const heading = document.querySelector<HTMLElement>('#workspace-main h1');
  if (!heading) return false;
  if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  return true;
}

/**
 * Runs `attempt` on the next frames until it succeeds or `timeoutMs` pass: a lazy screen
 * (slow chunk on a phone network) may render its H1 seconds later. Gives up as soon as
 * the user moves focus themselves, so a late heading never steals it.
 */
export function untilReady(attempt: () => boolean, timeoutMs = 10_000) {
  const started = performance.now();
  let expected = document.activeElement;
  let handle = 0;
  const step = () => {
    const active = document.activeElement;
    // Focus that left an element on its own (it was removed) falls back to <body>: not the user.
    if (active !== expected && active && active !== document.body) return;
    if (attempt()) return;
    expected = document.activeElement;
    if (performance.now() - started >= timeoutMs) return;
    handle = requestAnimationFrame(step);
  };
  handle = requestAnimationFrame(step);
  return () => cancelAnimationFrame(handle);
}

const urlFor = (hash: string) => `${location.pathname}${location.search}${hash}`;

function initialLocation(initialRoute?: Route): RouterLocation {
  const parsed = initialRoute ?? parseHash(location.hash) ?? { name: 'home' as const };
  const saved = initialRoute ? null : readEntryState(history.state);
  const entry: EntryState = saved ?? { myllo: 1, idx: 0, section: defaultSection(parsed) };
  return { route: parsed, entry, kind: 'initial', serial: 0 };
}

export function useWorkspaceRouter(initialRoute?: Route) {
  const [loc, setLoc] = useState<RouterLocation>(() => initialLocation(initialRoute));
  const current = useRef(loc);
  current.current = loc;
  const bypassPop = useRef(false);
  const [pending, setPending] = useState<PendingLeave | null>(null);

  // Normalise the first entry (keeps search params such as ?auth=… for their owners).
  useLayoutEffect(() => {
    const { route, entry } = current.current;
    history.replaceState(entry, '', urlFor(formatRoute(route)));
  }, []);

  const commit = useCallback((route: Route, entry: EntryState, kind: NavigationKind) => {
    setLoc(previous => ({ route, entry, kind, serial: previous.serial + 1 }));
  }, []);

  /** Saves scroll and focus in the entry being left, so Back restores them. */
  const rememberHere = useCallback(() => {
    const { route, entry } = current.current;
    const saved: EntryState = { ...entry, scrollY: window.scrollY, focus: captureFocus() };
    history.replaceState(saved, '', urlFor(formatRoute(route)));
    current.current = { ...current.current, entry: saved };
  }, []);

  const performNow = useCallback((route: Route, options: NavigateOptions) => {
    const { route: here, entry: hereEntry } = current.current;
    if (options.replace) {
      const entry: EntryState = { myllo: 1, idx: hereEntry.idx, section: nextSection(route, hereEntry.section), from: hereEntry.from };
      history.replaceState(entry, '', urlFor(formatRoute(route)));
      commit(route, entry, 'replace');
      return;
    }
    if (sameRoute(route, here)) return;
    rememberHere();
    const entry: EntryState = { myllo: 1, idx: hereEntry.idx + 1, section: nextSection(route, hereEntry.section), from: formatRoute(here) };
    history.pushState(entry, '', urlFor(formatRoute(route)));
    commit(route, entry, 'push');
  }, [commit, rememberHere]);

  const perform = useCallback((route: Route, options: NavigateOptions) => {
    // A dialog's Back marker on top: remove it first, so the change applies to the screen entry.
    afterDialogsUnwound(() => performNow(route, options));
  }, [performNow]);

  const guarded = useCallback((action: () => void, force?: boolean) => {
    if (force || !isLeaveBlocked()) { action(); return; }
    setPending({
      confirm: () => { setPending(null); announceDiscard(); action(); },
      cancel: () => setPending(null),
    });
  }, []);

  const navigate = useCallback((route: Route, options: NavigateOptions = {}) => {
    guarded(() => perform(route, options), options.force);
  }, [guarded, perform]);

  /** Back to the screen of origin (history), else to the archive fallback (replace). */
  const back = useCallback((options: { force?: boolean; fallback?: Route } = {}) => {
    const { route, entry } = current.current;
    const target = backTarget(route, entry);
    const go = () => {
      if (target?.viaHistory) { afterDialogsUnwound(() => { bypassPop.current = true; history.back(); }); return; }
      perform(target?.route ?? options.fallback ?? { name: 'home' }, { replace: true });
    };
    guarded(go, options.force);
  }, [guarded, perform]);

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      // Back that closed a dialog (or our own marker clean-up): the screen stays.
      if (claimDialogPop(event)) return;
      const route = parseHash(location.hash);
      if (route === null) return; // in-page anchor, not a screen
      const here = current.current;
      let entry = readEntryState(history.state);
      if (!entry) {
        // Typed or external hash change: a new entry opened from the current screen.
        // Typed or external link: highlight the destination's own tab.
        entry = { myllo: 1, idx: here.entry.idx + 1, section: defaultSection(route), from: formatRoute(here.route) };
        history.replaceState(entry, '', urlFor(formatRoute(route)));
      }
      if (bypassPop.current) { bypassPop.current = false; commit(route, entry, 'pop'); return; }
      if (isLeaveBlocked()) {
        // History cannot be cancelled: put the current screen back, then ask.
        const target = { route, entry };
        history.pushState(here.entry, '', urlFor(formatRoute(here.route)));
        setPending({
          confirm: () => {
            setPending(null);
            announceDiscard();
            afterDialogsUnwound(() => {
              if (target.entry.idx < here.entry.idx) { bypassPop.current = true; history.back(); }
              else { history.pushState(target.entry, '', urlFor(formatRoute(target.route))); commit(target.route, target.entry, 'pop'); }
            });
          },
          cancel: () => setPending(null),
        });
        return;
      }
      commit(route, entry, 'pop');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [commit]);

  // Scroll and focus after each screen change (BBC GEL routing guidance):
  // new screen → top and its H1; Back/Forward → saved scroll and the same row.
  useEffect(() => {
    if (loc.kind === 'initial') return;
    if (loc.kind === 'pop') {
      const { scrollY = 0, focus } = loc.entry;
      return untilReady(() => {
        const main = mainElement();
        if (!main || !main.querySelector('h1')) return false;
        const reachable = document.documentElement.scrollHeight - window.innerHeight >= scrollY - 1;
        window.scrollTo(0, scrollY);
        const candidates = candidatesIn(main);
        const index = findFocusIndex(focus, candidates.map(element => ({ id: element.id || undefined, label: nameOf(element) })));
        if (index >= 0) candidates[index].focus({ preventScroll: true });
        else focusHeading();
        return reachable;
      });
    }
    window.scrollTo(0, 0);
    return untilReady(() => {
      const main = mainElement();
      const active = document.activeElement;
      // A screen that focused its own first field (or a dialog) keeps it.
      if (main && active instanceof HTMLElement && active !== main && active !== document.body && (main.contains(active) || active.closest('dialog'))) return true;
      return focusHeading();
    });
  }, [loc]);

  const section: Section = loc.entry.section;
  return { route: loc.route, entry: loc.entry, kind: loc.kind, serial: loc.serial, section, navigate, back, pending };
}
