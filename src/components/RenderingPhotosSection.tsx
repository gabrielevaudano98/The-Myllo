import React, { useEffect, useRef, useState } from 'react';
import { RenderingPhoto } from '../../types';
import { Camera, Trash2, Type, Image as ImageIcon } from 'lucide-react';
import toast from 'react-hot-toast';
import { compressImage } from '../utils/imageCompressor';

interface RenderingPhotosSectionProps {
  photos: RenderingPhoto[];
  onChange: (photos: RenderingPhoto[]) => void;
}

const MAX_INPUT_BYTES = 8 * 1024 * 1024; // 8MB limit for input

export const RenderingPhotosSection: React.FC<RenderingPhotosSectionProps> = ({ photos, onChange }) => {

  const latest = useRef({ photos, onChange });
  latest.current = { photos, onChange };
  const mounted = useRef(false);
  const processing = useRef(false);
  const [isProcessing, setIsProcessing] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const change = (next: RenderingPhoto[]) => {
    latest.current = { ...latest.current, photos: next };
    latest.current.onChange(next);
  };
  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && !processing.current) {
      processing.current = true;
      setIsProcessing(true);
      const files = Array.from(e.target.files);
      const newPhotos: RenderingPhoto[] = [];

      const loading = toast.loading('Elaborazione e compressione immagini...');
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
            maxWidth: 1600,
            targetSizeKB: 500
          });

          newPhotos.push({
            id: crypto.randomUUID(),
            dataUrl: compressedDataUrl,
            description: ''
          });
        }
        if (!mounted.current) { toast.dismiss(loading); return; }
        if (newPhotos.length) change([...latest.current.photos, ...newPhotos]);

        if (!hasError) {
          toast.success('Immagini caricate e ottimizzate', { id: loading });
        } else {
          toast.dismiss(loading);
        }
      } catch (err) {
        console.error('Image processing failed', err);
        toast.error('Errore durante l\'elaborazione', { id: loading });
      } finally {
        processing.current = false;
        if (mounted.current) setIsProcessing(false);
        e.target.value = '';
      }
    }
  };

  const updateDescription = (id: string, desc: string) => {
    change(latest.current.photos.map(p => p.id === id ? { ...p, description: desc } : p));
  };

  const removePhoto = (id: string) => {
    change(latest.current.photos.filter(p => p.id !== id));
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

      <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-2xl cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900/30 transition-all group">
        <div className="flex flex-col items-center justify-center pt-5 pb-6">
          <Camera size={28} className="text-slate-300 group-hover:text-brand-500 transition-colors mb-2" />
          <p className="text-xs font-bold text-slate-500 group-hover:text-slate-700 transition-colors">{isProcessing ? "Elaborazione…" : "Aggiungi foto o rendering"}</p>
          <p className="text-[10px] text-slate-400 mt-1 uppercase">Max 8MB - Ottimizzazione AVIF</p>
        </div>
        <input type="file" multiple accept="image/*" className="sr-only" aria-label="Aggiungi foto o rendering" disabled={isProcessing} onChange={handlePhotoUpload} />
      </label>
    </div>
  );
};

export default RenderingPhotosSection;
