import type { QuoteModuleInstance } from '../../types.ts';
import { confirmModule } from './modules.ts';

/**
 * Editing a module of a quote (#88): the temporary copy stays separate from the document items until
 * it is confirmed. Cancel restores the initial value; a second confirm is a no-op.
 */
export interface ModuleDraft {
  instanceId: string;
  isNew: boolean;
  initialTitle: string;
  initialContent: string;
  title: string;
  content: string;
}

/** Element to focus after the editor closes: an instance, or the "Nuovo modulo" button. */
export type ModuleFocus = { instanceId: string } | 'new' | null;

export interface ModuleEditorState {
  items: QuoteModuleInstance[];
  draft: ModuleDraft | null;
  focus: ModuleFocus;
}

export type ModuleEditorAction =
  | { type: 'reset'; items: QuoteModuleInstance[] }
  | { type: 'setItems'; items: QuoteModuleInstance[] }
  | { type: 'startNew'; id: string }
  | { type: 'startEdit'; id: string }
  | { type: 'resume'; draft: ModuleDraft }
  | { type: 'title'; value: string }
  | { type: 'content'; value: string }
  | { type: 'cancel' }
  | { type: 'confirm' };

export const initialModuleEditor = (items: QuoteModuleInstance[] = []): ModuleEditorState =>
  ({ items: items.map(item => ({ ...item })), draft: null, focus: null });

/** Rich-text placeholders such as `<p><br></p>` are the same as no content. */
export function normalizedModuleContent(html: string | undefined): string {
  const value = (html || '').trim();
  const withoutEmpty = value.replace(/<(p|div)>(\s|&nbsp;|<br\s*\/?>)*<\/\1>/gi, '').trim();
  return withoutEmpty ? value : '';
}

export function isDraftDirty(draft: ModuleDraft | null): boolean {
  if (!draft) return false;
  return draft.title.trim() !== draft.initialTitle.trim()
    || normalizedModuleContent(draft.content) !== normalizedModuleContent(draft.initialContent);
}

export const canConfirmDraft = (draft: ModuleDraft | null) => Boolean(draft?.title.trim());

export function moduleEditorReducer(state: ModuleEditorState, action: ModuleEditorAction): ModuleEditorState {
  switch (action.type) {
    case 'reset':
      return initialModuleEditor(action.items);
    case 'setItems':
      return state.draft ? state : { ...state, items: action.items, focus: null };
    case 'startNew':
      if (state.draft) return state;
      return { ...state, focus: null, draft: { instanceId: action.id, isNew: true, initialTitle: '', initialContent: '', title: '', content: '' } };
    case 'startEdit': {
      if (state.draft) return state;
      const item = state.items.find(entry => entry.id === action.id);
      if (!item) return state;
      const title = item.title || '';
      const content = item.content || '';
      return { ...state, focus: null, draft: { instanceId: item.id, isNew: false, initialTitle: title, initialContent: content, title, content } };
    }
    case 'resume': {
      if (state.draft) return state;
      // The module may have been removed meanwhile: its text comes back as a new one.
      const isNew = !state.items.some(item => item.id === action.draft.instanceId);
      return { ...state, focus: null, draft: { ...action.draft, isNew } };
    }
    case 'title':
      return state.draft ? { ...state, draft: { ...state.draft, title: action.value } } : state;
    case 'content':
      return state.draft ? { ...state, draft: { ...state.draft, content: action.value } } : state;
    case 'cancel':
      if (!state.draft) return state;
      return { ...state, draft: null, focus: state.draft.isNew ? 'new' : { instanceId: state.draft.instanceId } };
    case 'confirm': {
      const draft = state.draft;
      if (!draft || !canConfirmDraft(draft)) return state;
      const title = draft.title.trim();
      if (draft.isNew) {
        const instance: QuoteModuleInstance = { id: draft.instanceId, title, content: draft.content };
        return { items: confirmModule(state.items, instance, true), draft: null, focus: { instanceId: draft.instanceId } };
      }
      const existing = state.items.find(item => item.id === draft.instanceId);
      if (!existing) return { ...state, draft: null, focus: null };
      if (!isDraftDirty(draft)) return { ...state, draft: null, focus: { instanceId: draft.instanceId } };
      const updated: QuoteModuleInstance = { ...existing, title, content: draft.content, edited: true };
      return { items: confirmModule(state.items, updated, false), draft: null, focus: { instanceId: draft.instanceId } };
    }
  }
}
