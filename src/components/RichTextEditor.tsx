import React, { useRef, useEffect, useId, useState } from 'react';
import { Bold, Italic, List, Heading3 } from 'lucide-react';
import { insertUnorderedList } from '../utils/editor';
import { nextToolbarIndex } from '../utils/richTextToolbar';

const DEFAULT_LABEL = 'Descrizione del lavoro';
// Toolbar buttons in order: bold, italic, heading, list.
const TOOLBAR_SIZE = 4;

// Rebuild only formatting supported by the editor, without attributes or URLs.
function formattedText(html: string) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const allowed = new Set(['P','BR','B','STRONG','I','EM','U','UL','OL','LI','H1','H2','H3','DIV','SPAN']);
  for (const element of Array.from(template.content.querySelectorAll('*')).reverse()) {
    if (!allowed.has(element.tagName)) {
      element.replaceWith(...Array.from(element.childNodes));
    } else {
      for (const attribute of Array.from(element.attributes)) element.removeAttribute(attribute.name);
    }
  }
  return template.content;
}

interface RichTextEditorProps {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: string;
  /** Accessible name of the editing area, e.g. "Contenuto del modulo". */
  label?: string;
  /** Optional instructions read by screen readers via aria-describedby. */
  hint?: string;
}

export const RichTextEditor: React.FC<RichTextEditorProps> = ({ 
  content, 
  onChange, 
  minHeight = "200px",
  label = DEFAULT_LABEL,
  hint
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const savedRangeRef = useRef<Range | null>(null);
  const hintId = useId();
  const [focusIndex, setFocusIndex] = useState(0);
  const [pressed, setPressed] = useState({ bold: false, italic: false });

  useEffect(() => {
    if (editorRef.current && editorRef.current.innerHTML !== content) {
      editorRef.current.replaceChildren(formattedText(content || '<p><br></p>'));
    }
  }, []);

  // Remember the caret/selection inside the editor so toolbar clicks can restore it.
  const saveSelection = () => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (editor.contains(range.commonAncestorContainer)) savedRangeRef.current = range.cloneRange();
  };

  const restoreSelection = () => {
    const editor = editorRef.current;
    const saved = savedRangeRef.current;
    const selection = window.getSelection();
    if (!editor || !saved || !selection || !editor.contains(saved.commonAncestorContainer)) return;
    selection.removeAllRanges();
    selection.addRange(saved);
  };

  // Reflect bold/italic state of the current selection on the toolbar.
  const updateFormatState = () => {
    const editor = editorRef.current;
    const selection = window.getSelection();
    if (!editor || !selection || selection.rangeCount === 0) return;
    if (!selection.anchorNode || !editor.contains(selection.anchorNode)) return;
    saveSelection();
    const bold = document.queryCommandState('bold');
    const italic = document.queryCommandState('italic');
    setPressed(previous => (previous.bold === bold && previous.italic === italic ? previous : { bold, italic }));
  };

  useEffect(() => {
    document.addEventListener('selectionchange', updateFormatState);
    return () => document.removeEventListener('selectionchange', updateFormatState);
  }, []);

  const handleInput = () => {
    if (!editorRef.current) return;
    
    // Get current HTML and check for MD shortcuts
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) {
      onChange(editorRef.current.innerHTML);
      return;
    }

    const range = selection.getRangeAt(0);
    const container = range.commonAncestorContainer;
    const textNode = container.nodeType === 3 ? (container as Text) : null;

    if (textNode) {
      const text = textNode.textContent || '';
      
      // 1. Block shortcuts (Headings and Lists)
      const parentElement = textNode.parentElement;
      
      if (parentElement && (parentElement.tagName === 'P' || parentElement.tagName === 'DIV')) {
        // Unordered List: * + space
        if (text.startsWith('* ')) {
          textNode.textContent = text.substring(2);
          insertUnorderedList(editorRef.current);
          return;
        }
        // Headings: #, ##, ### + space
        if (text.startsWith('### ')) {
          textNode.textContent = text.substring(4);
          document.execCommand('formatBlock', false, 'h3');
          return;
        }
        if (text.startsWith('## ')) {
          textNode.textContent = text.substring(3);
          document.execCommand('formatBlock', false, 'h2');
          return;
        }
        if (text.startsWith('# ')) {
          textNode.textContent = text.substring(2);
          document.execCommand('formatBlock', false, 'h1');
          return;
        }
      }

      // 2. Inline shortcuts (Bold/Italic)
      // Bold: *text*
      const boldMatch = text.match(/\*([^*]+)\*/);
      if (boldMatch) {
        const fullMatch = boldMatch[0];
        const innerText = boldMatch[1];
        const offset = text.indexOf(fullMatch);
        
        // Only trigger if the cursor is right after the closing *
        if (range.startOffset === offset + fullMatch.length) {
          const before = text.substring(0, offset);
          const after = text.substring(offset + fullMatch.length);
          
          // Use document.execCommand for history compatibility
          textNode.textContent = before + innerText + after;
          
          // Restore selection over the matched text and apply bold
          const newRange = document.createRange();
          newRange.setStart(textNode, offset);
          newRange.setEnd(textNode, offset + innerText.length);
          selection.removeAllRanges();
          selection.addRange(newRange);
          document.execCommand('bold');
          
          // Move cursor to end
          selection.collapseToEnd();
          return;
        }
      }

      // Italic: _text_
      const italicMatch = text.match(/_([^_]+)_/);
      if (italicMatch) {
        const fullMatch = italicMatch[0];
        const innerText = italicMatch[1];
        const offset = text.indexOf(fullMatch);
        
        if (range.startOffset === offset + fullMatch.length) {
          const before = text.substring(0, offset);
          const after = text.substring(offset + fullMatch.length);
          
          textNode.textContent = before + innerText + after;
          
          const newRange = document.createRange();
          newRange.setStart(textNode, offset);
          newRange.setEnd(textNode, offset + innerText.length);
          selection.removeAllRanges();
          selection.addRange(newRange);
          document.execCommand('italic');
          
          selection.collapseToEnd();
          return;
        }
      }
    }

    onChange(editorRef.current.innerHTML);
  };

  // Focus the editor and put the caret back where it was before the toolbar was used.
  const focusEditorAtSavedSelection = () => {
    editorRef.current?.focus();
    restoreSelection();
  };

  const execCommand = (command: string, value: string | undefined = undefined) => {
    focusEditorAtSavedSelection();
    document.execCommand(command, false, value);
    updateFormatState();
    if (editorRef.current) onChange(editorRef.current.innerHTML);
  };

  const handleList = () => {
    focusEditorAtSavedSelection();
    insertUnorderedList(editorRef.current);
    updateFormatState();
    if (editorRef.current) onChange(editorRef.current.innerHTML);
  };

  const onToolbarKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = buttonRefs.current.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    const next = nextToolbarIndex(index, event.key, TOOLBAR_SIZE);
    if (next === null) return;
    event.preventDefault();
    setFocusIndex(next);
    buttonRefs.current[next]?.focus();
  };

  const toolbarButtonProps = (index: number) => ({
    ref: (node: HTMLButtonElement | null) => { buttonRefs.current[index] = node; },
    tabIndex: focusIndex === index ? 0 : -1,
    onFocus: () => setFocusIndex(index),
    onMouseDown: saveSelection,
    className: "p-2 hover:bg-white dark:hover:bg-slate-700 rounded-lg text-slate-600 dark:text-slate-300 transition-colors",
  });

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden focus-within:ring-2 focus-within:ring-brand-500/20 transition-all">
      {hint && <p id={hintId} className="sr-only">{hint}</p>}
      {/* Toolbar */}
      <div
        role="toolbar"
        aria-label={`Formattazione: ${label}`}
        onKeyDown={onToolbarKeyDown}
        className="flex items-center gap-1 p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/50"
      >
        <button 
          {...toolbarButtonProps(0)}
          onClick={() => execCommand('bold')}
          aria-label="Grassetto"
          aria-pressed={pressed.bold}
          title="Grassetto"
        >
          <Bold size={16} />
        </button>
        <button 
          {...toolbarButtonProps(1)}
          onClick={() => execCommand('italic')}
          aria-label="Corsivo"
          aria-pressed={pressed.italic}
          title="Corsivo"
        >
          <Italic size={16} />
        </button>
        <button 
          {...toolbarButtonProps(2)}
          onClick={() => execCommand('formatBlock', 'h3')}
          aria-label="Titolo"
          title="Titolo"
        >
          <Heading3 size={16} />
        </button>
        <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-1" aria-hidden="true" />
        <button 
          {...toolbarButtonProps(3)}
          onClick={handleList}
          aria-label="Elenco puntato"
          title="Elenco puntato"
        >
          <List size={16} />
        </button>
      </div>

      {/* Editor Area */}
      <div 
        ref={editorRef}
        role="textbox"
        aria-label={label}
        aria-describedby={hint ? hintId : undefined}
        aria-multiline="true"
        onBlur={saveSelection}
        onMouseUp={updateFormatState}
        onKeyUp={updateFormatState}
        onPaste={event => {
          event.preventDefault();
          document.execCommand('insertText', false, event.clipboardData.getData('text/plain'));
        }}
        onDrop={event => event.preventDefault()}
        contentEditable
        onInput={handleInput}
        className="p-4 outline-none prose prose-sm max-w-full dark:prose-invert text-slate-800 dark:text-slate-200"
        style={{ minHeight }}
      />
    </div>
  );
};