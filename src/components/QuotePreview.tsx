"use client";

import React, { useState, useEffect } from 'react';
import { Quote, CalculatedRoom, ClientInfo, CompanySettings, RenderingPhoto } from '../types';
import { Button } from './Button';
import { FileDown, Briefcase, Trash2, Mail } from 'lucide-react';
import { generatePDF } from '../services/pdfService';
import { NumberInput } from './ui/NumberInput';
import { PdfViewerModal } from './PdfViewerModal';
import { LanguageSelectModal } from './LanguageSelectModal';
import { RenderingPhotosSection } from './RenderingPhotosSection';
import toast from 'react-hot-toast';
import { supabase } from '../integrations/supabase/client';

interface QuotePreviewProps {
  rooms: CalculatedRoom[];
  onAddRoom: () => void;
  onEditRoom: (room: CalculatedRoom) => void;
  onRemoveRoom: (id: string) => void;
  clientInfo: ClientInfo;
  discount: number;
  companySettings: CompanySettings;
  onChangeDiscount?: (value: number) => void;
  quote?: Quote;
  onUpdateQuote?: (updated: Quote) => void;
  onBack?: () => void;
  onNext?: () => void;
  quoteId?: string;
  quoteDate?: string;
}

export const QuotePreview: React.FC<QuotePreviewProps> = ({
  rooms,
  onAddRoom,
  onEditRoom,
  onRemoveRoom,
  clientInfo,
  discount,
  companySettings,
  onChangeDiscount,
  quote,
  onUpdateQuote,
  onNext
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [pdfDocument, setPdfDocument] = useState<any>(null);
  const [pdfFileName, setPdfFileName] = useState('');
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [localDiscount, setLocalDiscount] = useState<number>(discount || 0);

  const [isLangModalOpen, setIsLangModalOpen] = useState(false);

  useEffect(() => {
    setLocalDiscount(typeof discount === 'number' ? discount : 0);
  }, [discount]);

  const subTotal = rooms.reduce((acc, r) => acc + r.roomTotalCost, 0);
  const totalCost = Math.max(0, subTotal - (isNaN(discount) ? 0 : discount));

  const onPreviewClick = () => {
    setIsLangModalOpen(true);
  };

  const handlePreviewWithLang = async (selectedLang: string, options: { hideFooter: boolean, showDetails: boolean, showImages: boolean }) => {
    setIsLangModalOpen(false);
    if (!quote) return;

    const loadingToast = toast.loading('Generazione PDF in corso...');

    try {
      const doc = await generatePDF({ ...quote, totalCost, pdfLanguage: selectedLang }, clientInfo, companySettings, options);
      if (doc) {
        const safeName = (clientInfo.name || 'cliente').replace(/[^a-z0-9]/gi, '_').toLowerCase();
        setPdfDocument(doc);
        setPdfFileName(`Preventivo_${safeName}.pdf`);
        setIsModalOpen(true);
        toast.success('PDF generato con successo.', { id: loadingToast });
      } else {
        toast.error('Errore durante la generazione del PDF.', { id: loadingToast });
      }
    } catch (err) {
      console.error('PDF generation error', err);
      toast.error('Errore critico nella generazione del PDF.', { id: loadingToast });
    }
  };

  const handleSendEmail = async () => {
    if (!pdfDocument || !quote) return;
    setIsSendingEmail(true);
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data?.session?.access_token;
      if (!accessToken) throw new Error('La sessione è scaduta. Accedi di nuovo.');

      const dataUrl = pdfDocument.output('datauristring') as string;
      const pdfBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      const response = await fetch('/api/send-quote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          clientId: clientInfo.id,
          quoteId: quote.id,
          pdfBase64,
          fileName: pdfFileName,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Invio email non riuscito.');
      toast.success(`Preventivo inviato a ${clientInfo.email}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Invio email non riuscito.');
    } finally {
      setIsSendingEmail(false);
    }
  };

  const commitDiscount = () => {
    const sanitized = isNaN(localDiscount) ? 0 : Math.max(0, localDiscount);
    if (onChangeDiscount) onChangeDiscount(sanitized);
  };

  const handlePhotosChange = (photos: RenderingPhoto[]) => {
    if (quote && onUpdateQuote) {
      onUpdateQuote({ ...quote, renderingPhotos: photos });
    }
  };

  return (
    <div className="h-full bg-white dark:bg-slate-800 rounded-3xl border border-slate-100 dark:border-slate-700 shadow-sm overflow-hidden flex flex-col">
      <div className="flex-1 overflow-y-auto p-4 space-y-6 no-scrollbar">
        <section>
          <h3 className="text-[10px] font-black uppercase text-slate-400 tracking-widest mb-3 px-1">Ambienti Selezionati</h3>
          {rooms.length === 0 ? (
            <div onClick={onAddRoom} className="cursor-pointer text-center py-10 bg-slate-50/50 dark:bg-slate-900/30 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 hover:border-brand-300 transition-all">
              <div className="w-12 h-12 mx-auto mb-3 flex items-center justify-center rounded-2xl bg-white dark:bg-slate-800 text-slate-300 shadow-sm">
                <Briefcase size={24} />
              </div>
              <div className="font-bold text-slate-500 uppercase text-xs">Nessun ambiente inserito</div>
            </div>
          ) : (
            <div className="grid gap-2">
              {rooms.map((room, idx) => (
                <div
                  key={room.id}
                  onClick={() => onEditRoom(room)}
                  className="bg-white dark:bg-slate-900/50 rounded-xl p-3 border border-slate-100 dark:border-slate-700 flex items-center justify-between gap-3 cursor-pointer hover:border-brand-400 transition-all shadow-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-slate-900 dark:bg-slate-700 text-white flex items-center justify-center text-[10px] font-black">{idx + 1}</div>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 dark:text-white text-sm truncate uppercase tracking-tight">{room.name}</div>
                      <div className="text-[9px] text-slate-400 font-bold uppercase">{room.totalArea.toFixed(1)} mq • {room.extras.length} lavorazioni</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <div className="text-xs font-black text-slate-900 dark:text-white mr-2">€ {room.roomTotalCost.toFixed(0)}</div>
                    <button onClick={(e) => { e.stopPropagation(); onRemoveRoom(room.id); }} className="p-2 text-slate-300 hover:text-red-500 transition-colors">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
              <button onClick={onAddRoom} className="w-full py-3 rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase text-slate-400 hover:border-brand-400 hover:border-brand-500 transition-all mt-2">
                + Aggiungi Ambiente
              </button>
            </div>
          )}
        </section>

        <section>
          <RenderingPhotosSection 
            photos={quote?.renderingPhotos || []} 
            onChange={handlePhotosChange} 
          />
        </section>
      </div>

      <div className="p-4 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-700 shadow-[0_-4px_12px_rgba(0,0,0,0.03)]">
        <div className="space-y-2 mb-4">
          <div className="flex justify-between items-center text-[10px] font-bold text-slate-500 uppercase tracking-widest">
            <span>Imponibile Lordo</span>
            <span className="text-slate-900 dark:text-white">€ {subTotal.toFixed(2)}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-[10px] font-bold text-red-500 uppercase tracking-widest">Sconto Cassa</span>
            <div className="flex items-center bg-slate-50 dark:bg-slate-900 rounded-lg px-2 py-1 border border-slate-200 dark:border-slate-700 mt-1"><span className="text-slate-400 text-xs mr-1">€</span><NumberInput value={localDiscount} onChange={setLocalDiscount} onBlur={commitDiscount as any} className="w-16 text-right font-black text-xs text-red-600 dark:text-red-400 bg-transparent outline-none" /></div>
          </div>
        </div>

        <div className="bg-slate-900 dark:bg-white p-4 rounded-2xl text-center mb-3">
          <div className="text-[9px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-[0.2em] mb-1">Totale Netto Preventivato</div>
          <div className="text-2xl font-black text-white dark:text-slate-900 tracking-tighter">€ {totalCost.toFixed(2)}</div>
        </div>

        <Button onClick={onNext || onPreviewClick} fullWidth className="py-4 rounded-2xl shadow-xl shadow-brand-600/20 active:scale-[0.98] transition-all">
          {onNext ? <><FileDown size={18} /> Prosegui alle Note</> : <><FileDown size={18} /> Anteprima & Scarica PDF</>}
        </Button>
      </div>

      <LanguageSelectModal isOpen={isLangModalOpen} onClose={() => setIsLangModalOpen(false)} onConfirm={handlePreviewWithLang} initialShowImages={quote?.showImages} />
      <PdfViewerModal isOpen={isModalOpen} pdfDoc={pdfDocument} fileName={pdfFileName} onClose={() => setIsModalOpen(false)} clientEmail={clientInfo.email} onSendEmail={handleSendEmail} isSending={isSendingEmail} />
    </div>
  );
};

export default QuotePreview;