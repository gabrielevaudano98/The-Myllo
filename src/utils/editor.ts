import { logger } from '../services/logger';
/**
 * Editor utilities for contenteditable editors.
 * - insertUnorderedList(editorEl): inserts a visible <ul><li>...</li></ul> at current selection inside editorEl.
 *
 * Rules:
 * - Only operates when selection is inside the provided editor element.
 * - First attempts document.execCommand('insertUnorderedList') for native behavior.
 * - If execCommand did not produce a usable UL, falls back to a manual insertion:
 *   extracts the selection, converts it to list items and inserts a UL with 'pl-5 list-disc' Tailwind classes.
 * - Restores caret inside the last inserted <li>.
 *
 * Note: Keep this file small and focused so further editor features (ordered list, indent/outdent, sanitizers)
 * can be added here and used by multiple components (ModulesManager, QuoteWizardStep1, etc.).
 */

export const insertUnorderedList = (editorEl: HTMLElement | null) => {
  if (!editorEl) return;

  // Helper: check if current selection is inside the editor element
  const isSelectionInside = (): boolean => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return false;
    const node = sel.getRangeAt(0).commonAncestorContainer;
    return editorEl === node || editorEl.contains(node);
  };

  if (!isSelectionInside()) return;

  // Try execCommand path first (works in many browsers / provides keyboard behavior)
  try {
    const supported = typeof document !== 'undefined' && (document as any).queryCommandSupported && (document as any).queryCommandSupported('insertUnorderedList');
    if (supported) {
      document.execCommand('insertUnorderedList');

      // Ensure the created UL has visible bullets / left padding: add Tailwind-ish classes so reset/prose styles don't hide them
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        let node: Node | null = sel.getRangeAt(0).commonAncestorContainer;
        while (node && node !== editorEl) {
          if (node.nodeName && node.nodeName.toLowerCase() === 'ul') {
            const ul = node as HTMLElement;
            // Use classList where available; fall back to setting className
            if (ul.classList) {
              ul.classList.add('pl-5', 'list-disc');
            } else {
              ul.className = (ul.className || '') + ' pl-5 list-disc';
            }
            return;
          }
          node = node.parentNode;
        }
      }
      // If execCommand didn't create an ul (some environments), fall through to manual fallback
    }
  } catch (e) {
    // ignore and fallback to manual insertion
    // eslint-disable-next-line no-console
    logger.warn('editor.exec_command_failed', { error: e });
  }

  // Manual fallback
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);

  // If selection is collapsed -> insert empty UL > LI and put caret inside LI
  if (sel.isCollapsed) {
    const ul = document.createElement('ul');
    ul.className = 'pl-5 list-disc';
    const li = document.createElement('li');
    li.innerHTML = '<br>';
    ul.appendChild(li);
    range.insertNode(ul);

    // Place caret inside the new li
    const newRange = document.createRange();
    newRange.setStart(li, 0);
    newRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(newRange);
    return;
  }

  // Extract selected content and normalize lines/blocks into li entries
  const extracted = range.extractContents();
  const container = document.createElement('div');
  container.appendChild(extracted);

  const items: string[] = [];
  const pushTextLines = (text: string) => {
    const lines = text.replace(/\r/g, '').split(/\n/).map(s => s.trim()).filter(Boolean);
    if (lines.length === 0) items.push('');
    else lines.forEach(l => items.push(l));
  };

  const children = Array.from(container.childNodes);
  if (children.length === 0) {
    pushTextLines(container.textContent || '');
  } else {
    children.forEach(node => {
      if (node.nodeType === Node.TEXT_NODE) {
        pushTextLines((node.textContent || ''));
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        const tag = el.tagName.toLowerCase();
        if (tag === 'li') {
          items.push(el.innerHTML);
        } else if (['p', 'div', 'section', 'article', 'blockquote'].includes(tag)) {
          items.push(el.innerHTML);
        } else {
          // Inline element or other -> keep innerHTML
          items.push(el.innerHTML);
        }
      }
    });
  }

  if (items.length === 0) items.push('');

  // Build UL with Tailwind classes to ensure display
  const ul = document.createElement('ul');
  ul.className = 'pl-5 list-disc';
  items.forEach(text => {
    const li = document.createElement('li');
    li.innerHTML = (text && text.trim()) ? text : '<br>';
    ul.appendChild(li);
  });

  // Insert UL at original range position
  range.insertNode(ul);

  // Place caret at end of last li
  const lastLi = ul.lastElementChild as HTMLLIElement | null;
  if (lastLi) {
    const newRange = document.createRange();
    newRange.selectNodeContents(lastLi);
    newRange.collapse(false);
    sel.removeAllRanges();
    sel.addRange(newRange);
  }
};