import React, { useRef } from 'react';
import { noteFields, richNote } from '../domain/richText';
import { RichTextEditor, type RichTextEditorProps } from './RichTextEditor';

interface NoteFieldProps extends Omit<RichTextEditorProps, 'content' | 'onChange'> {
  text: string | undefined;
  /** The same words with their formatting, when there is some. */
  html: string | undefined;
  onChange: (note: { text: string; html: string | undefined }) => void;
}

/** A note kept as plain text, with its formatting beside it (src/domain/richText.ts). */
export const NoteField: React.FC<NoteFieldProps> = ({ text = '', html, onChange, ...editor }) => {
  // What was just written comes back trimmed: the editor must not lose the space or the line being typed.
  const written = useRef<{ text: string; html: string | undefined; source: string } | null>(null);
  const last = written.current;
  const content = last && last.text === text && last.html === html ? last.source : richNote(text, html);
  return <RichTextEditor {...editor} content={content} onChange={source => {
    const note = noteFields(source);
    written.current = { ...note, source };
    onChange(note);
  }} />;
};
