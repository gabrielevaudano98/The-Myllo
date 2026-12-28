import type React from 'react';

/**
 * Buttons of a bar fixed above the phone navigation. While a field has the focus the navigation is hidden
 * (workspace.css): a tap that takes the focus away brings it back, the bar moves under the finger and the tap is lost.
 * These handlers keep the focus until the click; then `blurField` lets go of it.
 */
export const keepFocus = {
  onPointerDown: (event: React.PointerEvent) => event.preventDefault(),
  onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
};
export const blurField = () => {
  const field = document.activeElement;
  if (field instanceof HTMLElement && field.matches('input, textarea, select, [contenteditable="true"]')) field.blur();
};
