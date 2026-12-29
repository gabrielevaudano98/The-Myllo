// The document of the shared text editor (Tiptap). Its HTML is what the PDF and the customer page read:
// p, h3, h4, ul, ol, li, hr, img, br and the marks. Lists are one level deep, as the PDF prints them.
import { mergeAttributes, Node, wrappingInputRule } from '@tiptap/core';
import Bold from '@tiptap/extension-bold';
import Document from '@tiptap/extension-document';
import Highlight from '@tiptap/extension-highlight';
import Italic from '@tiptap/extension-italic';
import Link from '@tiptap/extension-link';
import Strike from '@tiptap/extension-strike';
import Text from '@tiptap/extension-text';
import Underline from '@tiptap/extension-underline';
import { Gapcursor, Placeholder, UndoRedo } from '@tiptap/extensions';
import { imageSize, SAFE_TEXT_IMAGE } from '../../domain/richText';

const Paragraph = Node.create({
  name: 'paragraph', priority: 1000, group: 'block', content: 'inline*',
  parseHTML: () => [{ tag: 'p' }],
  renderHTML: () => ['p', 0],
});

const Heading = Node.create({
  name: 'heading', group: 'block', content: 'inline*', defining: true,
  addAttributes: () => ({ level: { default: 3, rendered: false } }),
  // Texts of earlier versions can hold h1 and h2: they keep their size.
  parseHTML: () => [1, 2, 3, 4].map(level => ({ tag: `h${level}`, attrs: { level } })),
  renderHTML: ({ node }) => [`h${node.attrs.level}`, 0],
  addKeyboardShortcuts: () => ({
    Backspace: ({ editor }) => {
      const { empty, $from } = editor.state.selection;
      return empty && !$from.parentOffset && $from.parent.type.name === 'heading' ? editor.commands.setNode('paragraph') : false;
    },
  }),
});

const HardBreak = Node.create({
  name: 'hardBreak', group: 'inline', inline: true, selectable: false,
  parseHTML: () => [{ tag: 'br' }],
  renderHTML: () => ['br'],
  renderText: () => '\n',
  addKeyboardShortcuts() { return { 'Shift-Enter': () => this.editor.commands.insertContent({ type: 'hardBreak' }) }; },
});

const list = (name: 'bulletList' | 'orderedList', tag: 'ul' | 'ol', find: RegExp) => Node.create({
  name, group: 'block list', content: 'listItem+',
  parseHTML: () => [{ tag }],
  renderHTML: () => [tag, 0],
  addInputRules() { return [wrappingInputRule({ find, type: this.type })]; },
});

const ListItem = Node.create({
  name: 'listItem', content: 'paragraph', defining: true,
  parseHTML: () => [{ tag: 'li' }],
  renderHTML: () => ['li', 0],
  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.splitListItem(this.name),
      Backspace: () => {
        const { empty, $from } = this.editor.state.selection;
        return empty && !$from.parentOffset && this.editor.isActive('listItem') ? this.editor.commands.liftListItem(this.name) : false;
      },
    };
  },
});

const Divider = Node.create({
  name: 'horizontalRule', group: 'block',
  parseHTML: () => [{ tag: 'hr' }],
  renderHTML: () => ['hr'],
});

const Picture = Node.create({
  name: 'image', group: 'block', draggable: true,
  addAttributes: () => ({
    src: { default: null },
    alt: { default: '' },
    size: { default: 'medium', parseHTML: element => imageSize(element.getAttribute('data-size')), renderHTML: attrs => ({ 'data-size': imageSize(attrs.size) }) },
  }),
  // Only what this editor put in: never an address to download from.
  parseHTML: () => [{ tag: 'img[src]', getAttrs: element => SAFE_TEXT_IMAGE.test(element.getAttribute('src') ?? '') ? null : false }],
  renderHTML: ({ HTMLAttributes }) => ['img', mergeAttributes(HTMLAttributes)],
});

export const richTextExtensions = (placeholder: string) => [
  Document, Text, Paragraph, Heading, HardBreak, list('bulletList', 'ul', /^\s*([-*•])\s$/), list('orderedList', 'ol', /^\s*(\d{1,3})[.)]\s$/), ListItem, Divider, Picture,
  Bold, Italic, Underline, Strike, Highlight,
  Link.extend({ inclusive: false }).configure({
    openOnClick: false, autolink: true, linkOnPaste: true, defaultProtocol: 'https', protocols: ['mailto', 'tel'],
    isAllowedUri: url => /^(?:https?:|mailto:|tel:)/i.test(url), HTMLAttributes: { rel: null, target: null, class: null },
  }),
  UndoRedo, Gapcursor, Placeholder.configure({ placeholder }),
];

/** The form the PDF, the comparisons and the older texts use: bare items, `<p><br></p>` for an empty line, nothing for an empty page. */
export function cleanHtml(html: string): string {
  const flat = html.replace(/<li><p>/g, '<li>').replace(/<\/p><\/li>/g, '</li>').replace(/<p><\/p>/g, '<p><br></p>');
  return /^(?:<p><br><\/p>)*$/.test(flat) ? '' : flat;
}
