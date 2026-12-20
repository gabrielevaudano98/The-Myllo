// Chooses where keyboard focus goes when a modal screen closes.
// 1. The control that opened the screen, if it is still in the document.
// 2. A control with the same stable id (the opener may have been re-mounted by the screen change).
// 3. The page heading, so focus never falls back to the document body.
export interface FocusNode {
  readonly isConnected: boolean;
}

export function pickFocusTarget<T extends FocusNode>(
  opener: T | null,
  byId: () => T | null,
  heading: () => T | null,
): T | null {
  if (opener?.isConnected) return opener;
  const replacement = byId();
  if (replacement?.isConnected) return replacement;
  const fallback = heading();
  return fallback?.isConnected ? fallback : null;
}
