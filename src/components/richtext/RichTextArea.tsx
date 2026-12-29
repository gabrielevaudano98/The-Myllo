import React, { useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Bold, ChevronRight, Heading1, Heading2, Highlighter, ImagePlus, Italic, Link2, List, ListOrdered, Minus, Redo2, Strikethrough, Underline, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button, Dialog, IconButton, SegmentedControl, TextField } from '../../../components/ui';
import { toLink } from '../../domain/clientNotes';
import { countImages, IMAGE_SIZES, imageSize, type ImageSize } from '../../domain/richText';
import { useMoreChips } from '../../hooks/useMoreChips';
import { nextToolbarIndex } from '../../utils/richTextToolbar';
import { cleanHtml, richTextExtensions } from './richTextSchema';
import { imageForText } from './textImage';

export interface RichTextAreaProps {
  id?: string;
  content: string;
  onChange: (html: string) => void;
  label: string;
  labelId: string;
  hintId?: string;
  placeholder?: string;
  minHeight: string;
  /** Images this text may hold; 0 = no image button. */
  maxImages: number;
  divider?: boolean;
}

/** An image or a rule, with a line to go on writing. The items of a list hold words only: there it goes after the list. */
function insertBlock(editor: Editor, node: { type: string; attrs?: Record<string, unknown> }) {
  const { $to } = editor.state.selection;
  const content = [node, { type: 'paragraph' }];
  if ($to.depth <= 1) { editor.chain().focus().insertContent(content).run(); return; }
  const after = $to.after(1);
  editor.chain().focus().insertContentAt(after, content).setTextSelection(after + 2).run();
}

const LinkDialog: React.FC<{ first: string; words: string; onClose: () => void; onSave: (href: string | null, words: string) => void }> = ({ first, words, onClose, onSave }) => {
  const [value, setValue] = useState(first.replace(/^(?:mailto|tel):/, ''));
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const save = () => { const href = toLink(value); if (href) onSave(href, text.trim() || value.trim()); else setError('Scrivi un sito, un’email o un numero di telefono.'); };
  return <Dialog open onClose={onClose} title={first ? 'Modifica collegamento' : 'Aggiungi collegamento'} variant="sheet" initialFocus={field} footer={<>
    {first && <Button className="rich-text__remove" variant="ghost" onClick={() => onSave(null, '')}>Togli collegamento</Button>}
    <Button variant="outline" onClick={onClose}>Annulla</Button><Button onClick={save}>Salva</Button>
  </>}>
    <form className="rich-text__form" onSubmit={event => { event.preventDefault(); event.stopPropagation(); save(); }}>
      <TextField ref={field} label="Sito, email o telefono" value={value} error={error || undefined} inputMode="url" autoCapitalize="none" placeholder="Ad esempio www.sito.it"
        onChange={event => { setValue(event.target.value); setError(''); }} />
      {!first && !words && <TextField label="Testo da mostrare" optional value={text} onChange={event => setText(event.target.value)} />}
      <button type="submit" hidden />
    </form>
  </Dialog>;
};

interface PictureDraft { src: string; alt: string; size: ImageSize; existing: boolean }
const SizeControl = SegmentedControl<ImageSize>;

const PictureDialog: React.FC<{ first: PictureDraft; onClose: () => void; onSave: (picture: PictureDraft | null) => void }> = ({ first, onClose, onSave }) => {
  const [picture, setPicture] = useState(first);
  return <Dialog open onClose={onClose} title={first.existing ? 'Modifica immagine' : 'Aggiungi immagine'} variant="sheet" footer={<>
    {first.existing && <Button className="rich-text__remove" variant="ghost" onClick={() => onSave(null)}>Togli immagine</Button>}
    <Button variant="outline" onClick={onClose}>Annulla</Button><Button onClick={() => onSave(picture)}>{first.existing ? 'Salva' : 'Aggiungi'}</Button>
  </>}>
    <div className="rich-text__form">
      <div className="rich-text__preview"><img src={picture.src} alt="" data-size={picture.size} /></div>
      <SizeControl label="Grandezza" value={picture.size} onChange={size => setPicture({ ...picture, size })}
        options={(Object.keys(IMAGE_SIZES) as ImageSize[]).map(size => ({ value: size, label: IMAGE_SIZES[size].label }))} />
      <TextField label="Che cosa mostra" optional hint="Aiuta chi non può vedere l’immagine" value={picture.alt} maxLength={160} onChange={event => setPicture({ ...picture, alt: event.target.value })} />
    </div>
  </Dialog>;
};

const apple = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
const keys = (letter: string) => apple ? ` (⌘${letter})` : ` (Ctrl+${letter})`;

interface Tool { name: string; hint?: string; icon: React.ReactNode; pressed?: boolean; disabled?: boolean; run: () => void; group?: boolean }

const Toolbar: React.FC<{ editor: Editor; label: string; onLink: () => void; onPicture?: () => void; divider: boolean }> = ({ editor, label, onLink, onPicture, divider }) => {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [stop, setStop] = useState(0);
  const { bar, moreChips, showMoreChips } = useMoreChips(undefined, undefined, '.rich-text__toolbar');
  const state = useEditorState({ editor, selector: ({ editor }) => ({
    bold: editor.isActive('bold'), italic: editor.isActive('italic'), underline: editor.isActive('underline'), strike: editor.isActive('strike'), highlight: editor.isActive('highlight'),
    title: editor.isActive('heading') && !editor.isActive('heading', { level: 4 }), subtitle: editor.isActive('heading', { level: 4 }),
    bullet: editor.isActive('bulletList'), number: editor.isActive('orderedList'), link: editor.isActive('link'), image: editor.isActive('image'),
    undo: editor.can().undo(), redo: editor.can().redo(),
  }) });
  const heading = (level: 3 | 4, active: boolean) => {
    const chain = editor.chain().focus();
    if (active) chain.setNode('paragraph').run();
    else (editor.isActive('listItem') ? chain.liftListItem('listItem') : chain).setNode('heading', { level }).run();
  };
  const mark = (name: string) => () => { editor.chain().focus().toggleMark(name).run(); };
  const list = (name: string) => () => {
    const chain = editor.chain().focus();
    (editor.isActive('heading') ? chain.setNode('paragraph') : chain).toggleList(name, 'listItem').run();
  };
  const tools: Tool[] = [
    { name: 'Grassetto', hint: keys('B'), icon: <Bold size={18} />, pressed: state.bold, run: mark('bold') },
    { name: 'Corsivo', hint: keys('I'), icon: <Italic size={18} />, pressed: state.italic, run: mark('italic') },
    { name: 'Sottolineato', hint: keys('U'), icon: <Underline size={18} />, pressed: state.underline, run: mark('underline') },
    { name: 'Barrato', icon: <Strikethrough size={18} />, pressed: state.strike, run: mark('strike') },
    { name: 'Evidenziato', icon: <Highlighter size={18} />, pressed: state.highlight, run: mark('highlight') },
    { name: 'Titolo', icon: <Heading1 size={18} />, pressed: state.title, run: () => heading(3, state.title), group: true },
    { name: 'Sottotitolo', icon: <Heading2 size={18} />, pressed: state.subtitle, run: () => heading(4, state.subtitle) },
    { name: 'Elenco puntato', icon: <List size={18} />, pressed: state.bullet, run: list('bulletList'), group: true },
    { name: 'Elenco numerato', icon: <ListOrdered size={18} />, pressed: state.number, run: list('orderedList') },
    { name: 'Collegamento', icon: <Link2 size={18} />, pressed: state.link, run: onLink, group: true },
    ...(onPicture ? [{ name: 'Immagine', icon: <ImagePlus size={18} />, pressed: state.image, run: onPicture }] : []),
    ...(divider ? [{ name: 'Linea di separazione', icon: <Minus size={18} />, run: () => { insertBlock(editor, { type: 'horizontalRule' }); } }] : []),
    { name: 'Annulla modifica', hint: keys('Z'), icon: <Undo2 size={18} />, disabled: !state.undo, run: () => { editor.chain().focus().undo().run(); }, group: true },
    { name: 'Ripeti modifica', icon: <Redo2 size={18} />, disabled: !state.redo, run: () => { editor.chain().focus().redo().run(); } },
  ];
  // One stop for the Tab key, then the arrows. The caret and the keyboard of the phone stay where they are.
  return <div ref={bar} className="rich-text__bar" data-more={moreChips || undefined} onMouseDown={event => event.preventDefault()}>
  <div role="toolbar" aria-label={`Formattazione: ${label}`} className="rich-text__toolbar"
    onKeyDown={event => {
      const next = nextToolbarIndex(buttons.current.indexOf(event.target as HTMLButtonElement), event.key, tools.length);
      if (next === null) return;
      event.preventDefault();
      setStop(next);
      buttons.current[next]?.focus();
    }}>
    {tools.map((tool, index) => <IconButton key={tool.name} ref={node => { buttons.current[index] = node; }} label={tool.name} title={tool.name + (tool.hint ?? '')} icon={tool.icon}
      className={`rich-text__format${tool.group ? ' rich-text__format--group' : ''}`} aria-pressed={tool.pressed} aria-disabled={tool.disabled || undefined}
      tabIndex={Math.min(stop, tools.length - 1) === index ? 0 : -1} onFocus={() => setStop(index)} onClick={() => { if (!tool.disabled) tool.run(); }} />)}
  </div>
  {moreChips && <button type="button" className="rich-text__more" tabIndex={-1} aria-hidden="true" onClick={showMoreChips}><ChevronRight size={20} /></button>}
  </div>;
};

/** The editor itself, loaded only when a text is opened. */
export const RichTextArea: React.FC<RichTextAreaProps> = ({ id, content, onChange, label, labelId, hintId, placeholder = '', minHeight, maxImages, divider = true }) => {
  const [link, setLink] = useState<{ href: string; words: string } | null>(null);
  const [picture, setPicture] = useState<PictureDraft | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const emit = useRef(onChange);
  emit.current = onChange;
  const shown = useRef(content);
  const limit = useRef(maxImages);
  limit.current = maxImages;
  const held = useRef<Editor | null>(null);

  const addFile = async (file: File | undefined) => {
    if (!file || !held.current) return;
    if (countImages(held.current.getHTML()) >= limit.current) {
      toast.error('Hai raggiunto il numero massimo di immagini nei testi. Togline una per aggiungerne un’altra.', { id: 'text-images' });
      return;
    }
    try { setPicture({ src: await imageForText(file), alt: '', size: 'medium', existing: false }); }
    catch { toast.error('Non riesco a leggere questa immagine. Prova con una foto JPG o PNG.', { id: 'text-images' }); }
  };
  const pictureFrom = (files: FileList | undefined) => Array.from(files ?? []).find(file => file.type.startsWith('image/'));

  const editor = useEditor({
    extensions: richTextExtensions(placeholder),
    content,
    editorProps: {
      attributes: {
        ...(id ? { id } : {}), role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': labelId, ...(hintId ? { 'aria-describedby': hintId } : {}),
        class: 'rich-text__editor', style: `min-height: ${minHeight}`,
      },
      // An image pasted with other content would come in at its full size.
      transformPastedHTML: html => html.replace(/<img\b[^>]*>/gi, ''),
      handlePaste: (_view, event) => {
        const file = !event.clipboardData?.types.includes('text/html') && pictureFrom(event.clipboardData?.files);
        if (!file || !limit.current) return false;
        void addFile(file);
        return true;
      },
      handleDrop: (_view, event, _slice, moved) => {
        const file = !moved && pictureFrom((event as DragEvent).dataTransfer?.files);
        if (!file) return false;
        event.preventDefault();
        if (limit.current) void addFile(file);
        return true;
      },
    },
    onUpdate: ({ editor }) => { shown.current = cleanHtml(editor.getHTML()); emit.current(shown.current); },
  });
  held.current = editor;

  // «Annulla» of the quote, or another device: the page shows what is saved.
  useEffect(() => {
    if (!editor || content === shown.current) return;
    shown.current = content;
    if (cleanHtml(editor.getHTML()) !== content) editor.commands.setContent(content, { emitUpdate: false });
  }, [editor, content]);

  if (!editor) return null;
  const openPicture = () => {
    if (!editor.isActive('image')) { fileInput.current?.click(); return; }
    const attrs = editor.getAttributes('image');
    setPicture({ src: attrs.src, alt: attrs.alt ?? '', size: imageSize(attrs.size), existing: true });
  };
  const openLink = () => {
    const { from, to } = editor.state.selection;
    setLink({ href: (editor.getAttributes('link').href as string | undefined) ?? '', words: editor.state.doc.textBetween(from, to, ' ').trim() });
  };
  const saveLink = (href: string | null, words: string) => {
    const fresh = !link?.href && !link?.words;
    setLink(null);
    // After the dialog has given the focus back.
    requestAnimationFrame(() => {
      const chain = editor.chain().focus();
      if (!href) chain.extendMarkRange('link').unsetMark('link').run();
      else if (fresh) chain.insertContent([{ type: 'text', text: words, marks: [{ type: 'link', attrs: { href } }] }, { type: 'text', text: ' ' }]).run();
      else chain.extendMarkRange('link').setMark('link', { href }).run();
    });
  };
  const savePicture = (next: PictureDraft | null) => {
    const existing = picture?.existing;
    setPicture(null);
    requestAnimationFrame(() => {
      const chain = editor.chain().focus();
      if (!next) { chain.deleteSelection().run(); return; }
      const attrs = { src: next.src, alt: next.alt.trim(), size: next.size };
      if (existing) chain.updateAttributes('image', attrs).run();
      else insertBlock(editor, { type: 'image', attrs });
    });
  };

  return <>
    <div className="rich-text__surface">
      <Toolbar editor={editor} label={label} onLink={openLink} onPicture={maxImages > 0 ? openPicture : undefined} divider={divider} />
      <EditorContent editor={editor} />
    </div>
    {maxImages > 0 && <input ref={fileInput} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="rich-text-image"
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void addFile(file); }} />}
    {link && <LinkDialog first={link.href} words={link.words} onClose={() => setLink(null)} onSave={saveLink} />}
    {picture && <PictureDialog first={picture} onClose={() => setPicture(null)} onSave={savePicture} />}
  </>;
};
