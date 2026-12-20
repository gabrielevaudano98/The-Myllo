import React, { useEffect, useRef, useState } from 'react';
import { RenderingPhoto } from '../../types';
import { Camera, Trash2, Type, Image as ImageIcon } from 'lucide-react';
import toast from 'react-hot-toast';
import { compressImage } from '../utils/imageCompressor';
import { checkPhotoFile, uploadSummary, type FileOutcome, type PhotoCommand } from '../domain/photoCommands';

interface RenderingPhotosSectionProps {
  photos: RenderingPhoto[];
  /** Applies a command by id to the editor's current photos (never a stale copy). */
  onCommand: (command: PhotoCommand, removed: ReadonlySet<string>) => void;
  /** Document the photos belong to: completions that arrive after it changes are discarded. */
  documentId?: string;
}

export const RenderingPhotosSection: React.FC<RenderingPhotosSectionProps> = ({ photos, onCommand, documentId }) => {
  const command = useRef(onCommand);
  command.current = onCommand;
  // Generation of the document: bumped on change and unmount, so late completions are ignored.
  const generation = useRef(0);
  const removed = useRef(new Set<string>());
  const [uploads, setUploads] = useState(0);
  useEffect(() => {
    const current = ++generation.current;
    removed.current = new Set();
    // Uploads of the previous document no longer count: their completions are discarded.
    setUploads(0);
    return () => { if (generation.current === current) generation.current++; };
  }, [documentId]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (!files.length) return;
    const batch = generation.current;
    const alive = () => generation.current === batch;
    setUploads(count => count + 1);
    const loading = toast.loading(files.length === 1 ? 'Elaborazione dell’immagine…' : `Elaborazione di ${files.length} immagini…`);
    const outcomes: FileOutcome[] = [];
    try {
      for (const file of files) {
        const check = checkPhotoFile(file);
        if (check !== 'ok') { outcomes.push({ name: file.name, result: check }); continue; }
        try {
          const dataUrl = await compressImage(file, { maxWidth: 1600, targetSizeKB: 500 });
          if (!alive()) { outcomes.push({ name: file.name, result: 'discarded' }); continue; }
          // Each file is committed on its own, as a patch on the current list.
          command.current({ type: 'add', photos: [{ id: crypto.randomUUID(), dataUrl, description: '' }] }, removed.current);
          outcomes.push({ name: file.name, result: 'added' });
        } catch (err) {
          console.error('Image processing failed', err);
          outcomes.push({ name: file.name, result: alive() ? 'failed' : 'discarded' });
        }
      }
    } finally {
      if (alive()) setUploads(count => Math.max(0, count - 1));
    }
    const summary = uploadSummary(outcomes);
    if (!alive()) { toast.dismiss(loading); return; }
    if (summary.tone === 'success') toast.success(summary.message, { id: loading });
    else if (summary.tone === 'partial') toast(summary.message, { id: loading, icon: '⚠️', duration: 8000 });
    else toast.error(summary.message, { id: loading, duration: 8000 });
  };

  const updateDescription = (id: string, description: string) => command.current({ type: 'caption', id, description }, removed.current);

  const removePhoto = (id: string) => {
    removed.current.add(id);
    command.current({ type: 'remove', id }, removed.current);
  };

  return (
    <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-sm p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-2 bg-brand-50 dark:bg-brand-500/10 text-brand-600 rounded-xl">
            <ImageIcon size={20} />
          </div>
          <h3 className="font-bold text-slate-800 dark:text-white uppercase text-sm tracking-wider">Allegati</h3>
        </div>
        <span className="text-[10px] font-bold text-slate-400 uppercase">{photos.length} Elementi</span>
      </div>

      {photos.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {photos.map(photo => (
            <div key={photo.id} className="bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-700 p-3 space-y-3 group transition-all hover:border-brand-300">
              <div className="relative aspect-video rounded-xl overflow-hidden shadow-inner bg-slate-200 dark:bg-slate-800">
                <img src={photo.dataUrl} alt={photo.description || "Allegato"} loading="lazy" className="w-full h-full object-cover" />
                <button
                  onClick={() => removePhoto(photo.id)} aria-label="Rimuovi foto"
                  className="absolute top-2 right-2 w-8 h-8 rounded-full bg-red-500 text-white flex items-center justify-center opacity-100 transition-opacity shadow-lg"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="relative">
                <div className="absolute left-3 top-3 text-slate-400 pointer-events-none">
                  <Type size={14} />
                </div>
                <textarea
                  value={photo.description || ''}
                  onChange={(e) => updateDescription(photo.id, e.target.value)}
                  aria-label="Descrizione foto"
                  placeholder="Aggiungi una descrizione..."
                  className="w-full h-20 pl-9 pr-3 py-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium outline-none focus:ring-2 focus:ring-brand-500 transition-all resize-none"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/30 focus-within:ring-2 focus-within:ring-brand-500 focus-within:border-brand-500 transition-all group">
        <div className="flex flex-col items-center justify-center pt-5 pb-6">
          <Camera size={28} className="text-slate-300 group-hover:text-brand-500 transition-colors mb-2" />
          <p className="text-xs font-bold text-slate-500 dark:text-slate-300 group-hover:text-slate-700 dark:group-hover:text-white transition-colors">{uploads > 0 ? "Elaborazione… Puoi aggiungerne altre" : "Aggiungi foto o rendering"}</p>
          <p className="text-[10px] text-slate-400 mt-1 uppercase">Max 8MB - Ottimizzazione AVIF</p>
        </div>
        <input type="file" multiple accept="image/*" className="sr-only" aria-label="Aggiungi foto o rendering" onChange={handlePhotoUpload} />
      </label>
    </div>
  );
};

export default RenderingPhotosSection;
