import React from 'react';
import { logger } from '../../services/logger';
import { ReferencePhoto } from '../../types';
import { FileText, Trash2, Camera, NotebookPen } from 'lucide-react';
import toast from 'react-hot-toast';
import { compressImage } from '../../utils/imageCompressor';

interface InternalSectionProps {
  internalNotes: string;
  setInternalNotes: (val: string) => void;
  clientNotes?: string;
  setClientNotes: (val: string) => void;
  referencePhotos: ReferencePhoto[];
  setReferencePhotos: (photos: ReferencePhoto[]) => void;
}

const MAX_INPUT_BYTES = 8 * 1024 * 1024; // 8MB limit

export const InternalSection: React.FC<InternalSectionProps> = ({ 
  internalNotes, setInternalNotes, clientNotes = '', setClientNotes, referencePhotos, setReferencePhotos 
}) => {
  
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const files = Array.from(e.target.files) as File[];
      const updatedPhotos = [...referencePhotos];
      const loading = toast.loading('Compressione immagini...');
      let hasError = false;

      try {
        for (const file of files) {
          if (!file.type.startsWith('image/')) continue;
          if (file.size > MAX_INPUT_BYTES) {
            toast.error(`Il file "${file.name}" supera il limite di 8MB`);
            hasError = true;
            continue;
          }
          
          const compressedDataUrl = await compressImage(file, {
            maxWidth: 1200,
            targetSizeKB: 400
          });

          updatedPhotos.push({
            id: Math.random().toString(36).substr(2, 9),
            dataUrl: compressedDataUrl,
            name: file.name
          });
        }
        setReferencePhotos(updatedPhotos);
        
        if (!hasError) {
          toast.success('Immagini caricate e ottimizzate', { id: loading });
        } else {
          toast.dismiss(loading);
        }
      } catch (err) {
        logger.error('photo.processing_failed', { error: err });
        toast.error('Errore compressione', { id: loading });
      }
      e.target.value = ''; 
    }
  };

  const removePhoto = (id: string) => {
    setReferencePhotos(referencePhotos.filter((p: ReferencePhoto) => p.id !== id));
  };

  const textareaClasses = "w-full h-20 p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 outline-none transition-all resize-none";

  return (
    <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 mt-4">
      <h3 className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2 mb-3 text-sm">
        <FileText size={16} className="text-accent-500"/> Note e Allegati <span className="text-xs font-normal text-slate-400 ml-1">(Foto visibili opzionalmente nel PDF)</span>
      </h3>
      <div className="space-y-4">
        <div>
          <label className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1">
             <NotebookPen size={12} /> Note per il cliente
          </label>
          <textarea 
            value={clientNotes}
            onChange={(e) => setClientNotes(e.target.value)}
            placeholder="Note aggiuntive visibili solo a schermo..."
            className={textareaClasses}
          />
        </div>
        <div>
          <label className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2 block">Note Interne</label>
          <textarea 
            value={internalNotes}
            onChange={(e) => setInternalNotes(e.target.value)}
            placeholder="Appunti su lavorazioni, materiali..."
            className={textareaClasses}
          />
        </div>
        <div>
          <label className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2 block">Fotografie Ambiente</label>
          {referencePhotos.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mb-3">
              {referencePhotos.map(photo => (
                <div key={photo.id} className="relative group aspect-square">
                  <img src={photo.dataUrl} alt={photo.name} className="w-full h-full object-cover rounded-lg shadow-sm"/>
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-lg">
                    <button onClick={() => removePhoto(photo.id)} className="w-8 h-8 rounded-full bg-red-500 text-white flex items-center justify-center hover:bg-red-600 transition-colors"><Trash2 size={16} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <label htmlFor="photo-upload" className="w-full cursor-pointer bg-white dark:bg-slate-700 border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg p-4 text-center text-slate-500 dark:text-slate-400 hover:border-brand-500 hover:text-brand-600 transition-all flex flex-col items-center justify-center group">
            <Camera size={20} className="mb-1 group-hover:scale-110 transition-transform" />
            <span className="font-semibold text-xs">Aggiungi Foto Stanza</span>
            <span className="text-[10px] opacity-60 mt-1 uppercase">Max 8MB - Ottimizzazione AVIF</span>
          </label>
          <input id="photo-upload" type="file" multiple accept="image/*" className="hidden" onChange={handlePhotoUpload} />
        </div>
      </div>
    </div>
  );
};