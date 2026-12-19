import React from 'react';
import { ReferencePhoto } from '../../types';
import { FileText, Camera, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { compressImage } from '../../src/utils/imageCompressor';

interface InternalSectionProps {
  internalNotes: string;
  setInternalNotes: (val: string) => void;
  clientNotes?: string;
  setClientNotes: (val: string) => void;
  clientNotesReviewed?: boolean;
  legacyClientNote?: boolean;
  setClientNotesReviewed?: (val: boolean) => void;
  referencePhotos: ReferencePhoto[];
  setReferencePhotos: (photos: ReferencePhoto[]) => void;
}

const MAX_FILE_SIZE = 8 * 1024 * 1024; // 8MB

export const InternalSection: React.FC<InternalSectionProps> = (props) => {
  const { internalNotes, setInternalNotes, clientNotes = '', setClientNotes, clientNotesReviewed, legacyClientNote, setClientNotesReviewed, referencePhotos, setReferencePhotos } = props;
  
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const files = Array.from(e.target.files) as File[];
      const loadingToast = toast.loading('Compressione immagini...');
      const newPhotos: ReferencePhoto[] = [...referencePhotos];
      let hasError = false;

      try {
        for (const file of files) {
          if (file.size > MAX_FILE_SIZE) {
            toast.error(`Il file "${file.name}" supera il limite di 8MB`);
            hasError = true;
            continue;
          }

          const compressedDataUrl = await compressImage(file, {
            maxWidth: 1200,
            targetSizeKB: 400
          });

          newPhotos.push({
            id: Math.random().toString(36).substr(2, 9),
            dataUrl: compressedDataUrl,
            name: file.name
          });
        }
        
        setReferencePhotos(newPhotos);
        if (!hasError) {
          toast.success('Immagini caricate e ottimizzate', { id: loadingToast });
        } else {
          toast.dismiss(loadingToast);
        }
      } catch (err) {
        console.error('Image compression error:', err);
        toast.error('Errore durante la compressione', { id: loadingToast });
      }
      
      e.target.value = ''; 
    }
  };

  const removePhoto = (id: string) => {
    setReferencePhotos(referencePhotos.filter((p: ReferencePhoto) => p.id !== id));
  };

  return (
    <div className="bg-slate-50 dark:bg-slate-900/50 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 mt-4">
      <h3 className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2 mb-3 text-sm">
        <FileText size={16} className="text-accent-500"/> Note e Allegati <span className="text-xs font-normal text-slate-400 ml-1">(Foto visibili opzionalmente nel PDF)</span>
      </h3>
      <div className="space-y-4">
        
        <div>
          <label htmlFor="room-client-notes" className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2 block">
            Nota per il cliente — compare nel PDF
          </label>
          <textarea
            id="room-client-notes"
            value={clientNotes}
            onChange={(e) => setClientNotes(e.target.value)}
            placeholder="Testo visibile al cliente nel PDF, sotto questo ambiente..."
            className="w-full h-20 p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 border-l-4 border-l-brand-500 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 outline-none transition-all resize-none"
          />
          {legacyClientNote && clientNotes.trim() && (
            <label className="mt-2 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
              <input type="checkbox" checked={clientNotesReviewed === true} onChange={(e) => setClientNotesReviewed?.(e.target.checked)} className="mt-0.5" />
              <span>Questa nota è precedente alla distinzione e finora non è mai stata nel PDF. Ho verificato il testo: pubblicalo nel PDF. Senza conferma resta interna.</span>
            </label>
          )}
        </div>

        <div>
          <label htmlFor="room-internal-notes" className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2 block">
            Nota interna — non va nel PDF
          </label>
          <textarea
            id="room-internal-notes"
            value={internalNotes}
            onChange={(e) => setInternalNotes(e.target.value)}
            placeholder="Appunti su lavorazioni, materiali... Solo per te: mai nel PDF, nella traduzione o nell'email."
            className="w-full h-20 p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 border-l-4 border-l-slate-600 dark:border-l-slate-400 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 outline-none transition-all resize-none"
          />
        </div>

        {/* Reference Photos */}
        <div>
          <label className="text-xs font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider mb-2 block">Fotografie Ambiente</label>
          
          {/* Photo Grid */}
          {referencePhotos.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 mb-3">
              {referencePhotos.map(photo => (
                <div key={photo.id} className="relative group aspect-square">
                  <img src={photo.dataUrl} alt={photo.name} className="w-full h-full object-cover rounded-lg shadow-sm border border-slate-100 dark:border-slate-700"/>
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded-lg">
                    <button 
                      onClick={() => removePhoto(photo.id)}
                      className="w-8 h-8 rounded-full bg-red-500 text-white flex items-center justify-center hover:bg-red-600 transition-colors shadow-lg"
                      aria-label="Rimuovi foto"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          
          {/* Upload Button */}
          <label htmlFor="photo-upload" className="w-full cursor-pointer bg-white dark:bg-slate-700 border-2 border-dashed border-slate-300 dark:border-slate-600 rounded-lg p-4 text-center text-slate-500 dark:text-slate-400 hover:border-brand-500 hover:text-brand-600 dark:hover:text-brand-400 transition-all flex flex-col items-center justify-center group">
            <Camera size={24} className="mb-2 group-hover:scale-110 transition-transform" />
            <span className="font-semibold text-xs">Aggiungi Foto Stanza</span>
            <span className="text-[10px] opacity-60 mt-1 uppercase">Max 8MB - Ottimizzazione AVIF</span>
          </label>
          <input 
            id="photo-upload"
            type="file" 
            multiple 
            accept="image/*"
            className="hidden"
            onChange={handlePhotoUpload}
          />
        </div>
      </div>
    </div>
  );
};
