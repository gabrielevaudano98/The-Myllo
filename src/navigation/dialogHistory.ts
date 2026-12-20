// Back closes the topmost dialog first (hardware Back on Android, browser Back, swipe).
// Each open Dialog pushes one marker entry (same URL, same router state + `mylloDialog`).
// Back pops the marker: the dialog closes and the screen underneath stays. A dialog that
// closes any other way consumes its own marker, and a navigation started while markers
// are on top unwinds them first, so no extra entries are left behind.
//
// The router asks `claimDialogPop(event)` before handling a popstate: true means the pop
// belonged to a dialog (or to our own unwinding) and must not change the screen.

interface Layer {
  id: string;
  /** Closes the dialog; false when it cannot close now (e.g. saving). */
  close: () => boolean;
  /** location.href when the marker was pushed (the screen under the dialog). */
  href: string;
  /** Its marker is no longer in the history (popped by the user or unwound). */
  gone: boolean;
}

const layers: Layer[] = [];
const queue: Array<() => void> = [];
const verdicts = new WeakMap<Event, boolean>();
/** Popstate events still to come from our own history.back()/go(). */
let ownPops = 0;
let listening = false;
let serial = 0;

const markerOf = (state: unknown): string | null => {
  const id = state && typeof state === 'object' ? (state as { mylloDialog?: unknown }).mylloDialog : undefined;
  return typeof id === 'string' ? id : null;
};

const live = () => layers.filter(layer => !layer.gone);

function drain() {
  while (ownPops === 0 && queue.length) queue.shift()!();
}

/** Runs `action` now, or once our own pending history traversals have landed. */
function settle(action: () => void) {
  if (ownPops > 0) queue.push(action); else action();
}

function travel(delta: number) {
  ownPops += 1;
  history.go(delta);
}

function decide(event: PopStateEvent): boolean {
  if (ownPops > 0) {
    // Our own unwinding or marker consumption: never a screen change.
    ownPops -= 1;
    drain();
    return true;
  }
  const open = live();
  if (!open.length) return false;
  const landed = markerOf(event.state ?? history.state);
  const index = landed ? open.findIndex(layer => layer.id === landed) : -1;
  if (landed && index < 0 && !layers.some(layer => layer.id === landed)) {
    // A stale marker below the open dialogs: treat like the screen it copies.
    return false;
  }
  const popped = open.slice(index + 1);
  const bottom = open[0];
  // Back stayed on the screen under the dialogs (a marker or the screen entry itself).
  const sameScreen = index >= 0 || location.href === bottom.href;
  for (const layer of popped) layer.gone = true;
  if (!sameScreen) {
    // A jump further back (history menu): close the dialogs, the router changes screen.
    for (const layer of popped.reverse()) layer.close();
    return false;
  }
  const stuck: Layer[] = [];
  for (const layer of [...popped].reverse()) if (!layer.close()) stuck.push(layer);
  // A dialog that cannot close now keeps its place: put its marker back.
  for (const layer of stuck.reverse()) {
    layer.gone = false;
    history.pushState({ ...(history.state ?? {}), mylloDialog: layer.id }, '', location.href);
  }
  return true;
}

/** True when this popstate belonged to a dialog layer; idempotent per event. */
export function claimDialogPop(event: PopStateEvent): boolean {
  const known = verdicts.get(event);
  if (known !== undefined) return known;
  const verdict = decide(event);
  verdicts.set(event, verdict);
  return verdict;
}

function listen() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  // Capture: at the window target, capture listeners run before the router's own listener.
  window.addEventListener('popstate', event => { claimDialogPop(event); }, { capture: true });
}

/** Registers an open dialog; returns the release to call when it closes (any way). */
export function openDialogLayer(close: () => boolean): () => void {
  if (typeof window === 'undefined') return () => {};
  listen();
  const layer: Layer = { id: `d${Date.now().toString(36)}${(serial += 1)}`, close, href: '', gone: true };
  layers.push(layer);
  settle(() => {
    if (!layers.includes(layer)) return; // released before its marker was pushed
    layer.href = location.href;
    layer.gone = false;
    history.pushState({ ...(history.state ?? {}), mylloDialog: layer.id }, '', location.href);
  });
  return () => {
    const index = layers.indexOf(layer);
    if (index < 0) return;
    layers.splice(index, 1);
    if (layer.gone) return;
    layer.gone = true;
    settle(() => {
      // Consume the marker only while it is the current entry (nothing was pushed on top).
      if (markerOf(history.state) === layer.id) travel(-1);
    });
  };
}

/**
 * Runs a history change (push, replace, back) after removing the markers of open
 * dialogs, so the change applies to the screen entry and not on top of a marker.
 */
export function afterDialogsUnwound(action: () => void) {
  if (typeof window === 'undefined') { action(); return; }
  settle(() => {
    const open = live();
    if (!open.length || markerOf(history.state) === null) { action(); return; }
    for (const layer of open) layer.gone = true;
    queue.push(action);
    travel(-open.length);
  });
}

/** Test hook: number of dialog markers currently believed to be in the history. */
export const openDialogMarkers = () => live().length;
