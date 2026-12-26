// One line of the page in the editor: its sign or tick, the text, and for tasks the deadline and the person.
// Plain DOM: a page can have hundreds of lines and each keystroke redraws only its own.
import type { NodeViewRenderer } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import type { ClientNoteKind } from '../../../types';
import { dueLabel } from '../../domain/clientNotes';
import { placeholderOf, type LineAttrs } from './noteSchema';

/** Asks every line to be drawn again. */
export const REDRAW = 'note-redraw';

export interface LineTools {
  /** Name of a member, for the task assigned to them. */
  nameOf: (userId: string) => string;
  onDetails: (id: string) => void;
  onTick: (id: string, done: boolean) => void;
  onGrip: (event: PointerEvent, id: string) => void;
}

// Paths of the lucide icons used elsewhere through React.
const ICONS = {
  due: '<path d="M16 14v2.2l1.6 1"/><path d="M16 2v4"/><path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"/><path d="M3 10h5"/><path d="M8 2v4"/><circle cx="16" cy="16" r="6"/>',
  addDue: '<path d="M16 19h6"/><path d="M16 2v4"/><path d="M19 16v6"/><path d="M21 12.598V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8.5"/><path d="M3 10h18"/><path d="M8 2v4"/>',
  person: '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>',
  grip: '<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>',
};
const icon = (name: keyof typeof ICONS, size = 16) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

export const noteLineView = (tools: LineTools): NodeViewRenderer => ({ node: first }) => {
  let node = first;
  const attrs = () => node.attrs as LineAttrs;
  const id = () => attrs().id ?? '';
  const dom = element('div', 'note-line');
  const text = element('div', 'note-line__text');

  const side = element('div', 'note-line__side', { contenteditable: 'false', 'aria-hidden': 'true' });
  const grip = element('button', 'note-line__grip', { type: 'button', tabindex: '-1', title: 'Trascina per spostare' });
  grip.innerHTML = icon('grip', 18);
  grip.addEventListener('pointerdown', event => tools.onGrip(event, id()));
  side.append(grip);

  const check = element('label', 'note-line__check', { contenteditable: 'false' });
  const box = element('input', '', { type: 'checkbox' });
  box.addEventListener('change', () => tools.onTick(id(), box.checked));
  check.append(box);

  const body = element('div', 'note-line__body');
  const meta = element('div', 'note-line__meta', { contenteditable: 'false' });
  body.append(text, meta);
  const details = element('button', 'note-line__add-due', { type: 'button', contenteditable: 'false', title: 'Aggiungi scadenza' });
  details.innerHTML = icon('addDue', 20);
  details.addEventListener('click', () => tools.onDetails(id()));
  dom.append(side, check, body, details);

  const chip = (name: 'due' | 'person', label: string, hint: string, tone?: string) => {
    const button = element('button', 'note-line__due', { type: 'button', ...(tone ? { 'data-tone': tone } : {}) });
    button.innerHTML = icon(name);
    const more = element('span', 'sr-only');
    more.textContent = hint;
    button.append(label, more);
    button.addEventListener('click', () => tools.onDetails(id()));
    return button;
  };

  let shown = '';
  const draw = () => {
    const { kind, dueOn, dueTime, assignee, doneAt } = attrs();
    const task = kind === 'task';
    dom.dataset.kind = kind;
    dom.toggleAttribute('data-done', !!doneAt);
    dom.toggleAttribute('data-empty', !node.content.size);
    text.dataset.placeholder = placeholderOf(kind as ClientNoteKind);
    const said = node.textContent.trim() || 'attività senza testo';
    check.hidden = !task;
    box.checked = !!doneAt;
    if (task) {
      box.setAttribute('aria-label', `Fatta: ${said}`);
      details.setAttribute('aria-label', `Aggiungi scadenza: ${said}`);
    }
    details.hidden = !task || !!doneAt || !!dueOn || !!assignee;
    if (kind === 'heading' || kind === 'subheading') { text.setAttribute('role', 'heading'); text.setAttribute('aria-level', kind === 'heading' ? '3' : '4'); }
    else { text.removeAttribute('role'); text.removeAttribute('aria-level'); }
    const due = task && dueOn && !doneAt ? dueLabel(dueOn, Date.now(), dueTime ?? undefined) : null;
    const name = task && assignee ? tools.nameOf(assignee) : '';
    const next = `${due?.text}|${due?.tone}|${name}`;
    if (next === shown) return;
    shown = next;
    meta.replaceChildren(...(due ? [chip('due', due.text, ', cambia scadenza', due.tone)] : []), ...(name ? [chip('person', name, ', cambia persona')] : []));
    meta.hidden = !due && !name;
  };
  draw();
  // The name of a person can arrive after the line that shows it.
  dom.addEventListener(REDRAW, draw);

  return {
    dom, contentDOM: text,
    update: (next: PmNode) => { if (next.type !== node.type) return false; node = next; draw(); return true; },
    // The controls of the line are not text: the editor neither reads them nor takes their events.
    ignoreMutation: mutation => mutation.type !== 'selection' && !text.contains(mutation.target),
    stopEvent: event => event.target instanceof Node && !text.contains(event.target) && event.target !== dom && event.target !== body,
  };
};
