import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { CalculatedRoom, ClientInfo, Quote, CompanySettings, QuoteType } from '../../types';
import QuoteWizardStep1 from '../components/QuoteWizardStep1';
import { QuotePreview } from '../components/QuotePreview';
import { RoomForm } from '../../components/RoomForm';
import { Button } from '../components/Button';
import { X, Download, FileDown } from 'lucide-react';
import { PdfViewerModal } from '../components/PdfViewerModal';
import { LanguageSelectModal } from '../components/LanguageSelectModal';
import { generatePDF } from '../services/pdfService';
import ExternalEditor from '../../components/ExternalEditor';
import GenericEditor from '../../components/GenericEditor';
import { RenderingPhotosSection } from '../components/RenderingPhotosSection';
import { NumberInput } from '../../components/ui/NumberInput';
import toast from 'react-hot-toast';

interface QuoteEditorProps {
  selectedQuote?: Quote | null;
  selectedClientInfo?: ClientInfo | null;
  companySettings: CompanySettings;
  editingRoomId?: string | null;
  onAddRoom: () => void;
  onEditRoom: (room: CalculatedRoom) => void;
  onRemoveRoom: (id: string) => void;
  onSaveRoom: (room: CalculatedRoom) => void;
  onCancelRoom: () => void;
  onBack: () => void;
  onUpdateQuote?: (updated: Quote) => void;
  isRoomFormActive?: boolean;
}

export const QuoteEditor: React.FC<QuoteEditorProps> = ({
  selectedQuote, selectedClientInfo, companySettings, editingRoomId, onAddRoom, onEditRoom, onRemoveRoom, onSaveRoom, onCancelRoom, onBack, onUpdateQuote, isRoomFormActive = false
}) => {
  if (!selectedQuote || !selectedClientInfo) return null;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [localQuote, setLocalQuote] = useState<Quote>(selectedQuote);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [isLangModalOpen, setIsLangModalOpen] = useState(false);
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [pdfName, setPdfName] = useState('');

  useEffect(() => { 
    if (selectedQuote.id !== localQuote.id) setLocalQuote(selectedQuote); 
  }, [selectedQuote.id, localQuote.id]);

  const { subtotal, totalCost } = useMemo(() => {
    let sub = 0;
    if (localQuote.type === QuoteType.INTERNI) {
      sub = (localQuote.rooms || []).reduce((acc, r) => acc + (r.roomTotalCost || 0), 0);
    } else {
      sub = (localQuote.workItems || []).reduce((acc, w) => acc + ((w.price || 0) * (w.qty || 1)), 0);
    }
    return { subtotal: sub, totalCost: Math.max(0, sub - (localQuote.discount || 0)) };
  }, [localQuote.rooms, localQuote.workItems, localQuote.type, localQuote.discount]);

  const updateQuoteData = useCallback((patch: Partial<Quote>) => {
    setLocalQuote(prev => {
      const updated = { ...prev, ...patch };
      let sub = 0;
      if (updated.type === QuoteType.INTERNI) {
        sub = (updated.rooms || []).reduce((acc, r) => acc + (updated.rooms.find(rm => rm.id === r.id)?.roomTotalCost || 0), 0);
      } else {
        sub = (updated.workItems || []).reduce((acc, w) => acc + ((w.price || 0) * (w.qty || 1)), 0);
      }
      updated.totalCost = Math.max(0, sub - (updated.discount || 0));
      
      if (onUpdateQuote) onUpdateQuote(updated);
      return updated;
    });
  }, [onUpdateQuote]);

  const handleGeneratePdf = async (selectedLang: string, options: { hideFooter: boolean, showDetails: boolean, showImages: boolean }) => {
    setIsLangModalOpen(false);
    const loadingToast = toast.loading('Generazione PDF...');
    
    try {
      const doc = await generatePDF({ ...localQuote, totalCost, pdfLanguage: selectedLang }, selectedClientInfo!, companySettings, options);
      if (doc) {
        setPdfDoc(doc);
        setPdfName(`Preventivo_${localQuote.quoteNumber || localQuote.id.slice(0, 6)}.pdf`);
        setIsPdfModalOpen(true);
        toast.success("PDF pronto!", { id: loadingToast });
      } else toast.error("Errore generazione.");
    } catch (error) {
      console.error("PDF Error", error);
      toast.error("Errore critico.");
    }
  };

  const EditorHeader = () => (
    <div className="bg-white dark:bg-slate-800 p-3 md:p-4 rounded-2xl md:rounded-3xl border border-slate-100 dark:border-slate-700 flex items-center justify-between shadow-sm mb-4 gap-4">
      <button onClick={onBack} className="text-slate-500 w-10 h-10 bg-slate-50 dark:bg-slate-900 rounded-xl flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"><X size={18} /></button>
      <div className="flex bg-slate-100 dark:bg-slate-900 rounded-xl p-1 gap-1">
        <button onClick={() => setStep(1)} className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase transition-all ${step === 1 ? 'bg-white dark:bg-slate-700 text-brand-600' : 'text-slate-400 hover:text-slate-600'}`}>1. Moduli</button>
        <button onClick={() => setStep(2)} className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase transition-all ${step === 2 ? 'bg-white dark:bg-slate-700 text-brand-600' : 'text-slate-400 hover:text-slate-600'}`}>2. Dati</button>
        <button onClick={() => setStep(3)} className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase transition-all ${step === 3 ? 'bg-white dark:bg-slate-700 text-brand-600' : 'text-slate-400 hover:text-slate-600'}`}>3. Note</button>
      </div>
      <button onClick={() => setIsLangModalOpen(true)} className="w-10 h-10 flex items-center justify-center rounded-xl bg-brand-600 text-white shadow-lg shadow-brand-500/20 active:scale-95 transition-all"><Download size={18} /></button>
    </div>
  );

  return (
    <div className="h-full flex flex-col pb-4 px-2 md:px-0">
      <EditorHeader />
      <div className="flex-1 overflow-hidden">
        {step === 1 ? (
          <div className="h-full overflow-auto no-scrollbar">
            <QuoteWizardStep1 quote={localQuote} templates={companySettings.savedModules || []} onChange={updateQuoteData} />
            <div className="mt-6 flex justify-end"><Button onClick={() => setStep(2)} className="px-8 py-3 uppercase text-xs tracking-widest">Prosegui ai Dati</Button></div>
          </div>
        ) : step === 2 ? (
          <div className="h-full overflow-hidden">
            {localQuote.type === QuoteType.INTERNI ? (
              (isRoomFormActive || !!editingRoomId) ? (
                <RoomForm 
                  initialData={editingRoomId ? localQuote.rooms.find(r => r.id === editingRoomId) : undefined} 
                  onSave={(room) => { 
                    onSaveRoom(room); 
                    const rooms = localQuote.rooms.findIndex(r => r.id === room.id) >= 0 ? localQuote.rooms.map(r => r.id === room.id ? room : r) : [room, ...localQuote.rooms];
                    updateQuoteData({ rooms }); 
                  }} 
                  onCancel={onCancelRoom} 
                />
              ) : (
                <QuotePreview 
                  rooms={localQuote.rooms} onAddRoom={onAddRoom} onEditRoom={onEditRoom} onRemoveRoom={onRemoveRoom} 
                  clientInfo={selectedClientInfo} discount={localQuote.discount} onBack={() => setStep(1)} 
                  companySettings={companySettings} onChangeDiscount={(v) => updateQuoteData({ discount: v })} 
                  quote={localQuote} onUpdateQuote={onUpdateQuote} onNext={() => setStep(3)}
                />
              )
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 h-full">
                <div className="md:col-span-8 overflow-auto no-scrollbar pb-24 md:pb-4 space-y-6">
                  {localQuote.type === QuoteType.ESTERNI ? (
                    <ExternalEditor externalArea={localQuote.externalArea} workItems={localQuote.workItems} setExternalArea={(n) => updateQuoteData({ externalArea: n })} setWorkItems={(items) => updateQuoteData({ workItems: items })} />
                  ) : (
                    <GenericEditor workItems={localQuote.workItems} setWorkItems={(items) => updateQuoteData({ workItems: items })} />
                  )}
                  
                  <RenderingPhotosSection 
                    photos={localQuote.renderingPhotos || []} 
                    onChange={(photos) => updateQuoteData({ renderingPhotos: photos })} 
                  />
                </div>

                <div className="md:col-span-4 bg-white dark:bg-slate-800 rounded-3xl p-6 flex flex-col justify-between border border-slate-100 dark:border-slate-700 shadow-xl self-start sticky top-0">
                  <div className="space-y-6">
                    <div>
                      <h3 className="text-xs font-black uppercase text-slate-400 tracking-widest mb-4">Riepilogo Economico</h3>
                      <div className="space-y-3">
                         <div className="flex justify-between items-center text-sm font-bold">
                            <span className="text-slate-500">Imponibile</span>
                            <span className="text-slate-900 dark:text-white">€ {subtotal.toFixed(2)}</span>
                         </div>
                         <div className="flex justify-between items-center text-sm font-bold">
                            <span className="text-red-500">Sconto Cassa</span>
                            <div className="flex items-center bg-slate-50 dark:bg-slate-900 rounded-lg px-2 py-1 border border-slate-200 dark:border-slate-700">
                               <span className="text-slate-400 text-xs mr-1">€</span>
                               <NumberInput value={localQuote.discount || 0} onChange={(v) => updateQuoteData({ discount: v })} className="w-20 text-right font-black text-red-600 bg-transparent outline-none" />
                            </div>
                         </div>
                      </div>
                    </div>
                    <div className="bg-slate-900 dark:bg-brand-50 p-5 rounded-2xl text-center shadow-inner">
                       <span className="text-[10px] font-black uppercase text-slate-400 dark:text-brand-600 tracking-[0.2em] mb-1 block">Netto a Pagare</span>
                       <div className="text-3xl font-black text-white dark:text-slate-900 tracking-tighter">€ {totalCost.toFixed(2)}</div>
                    </div>
                  </div>
                  <Button onClick={() => setStep(3)} fullWidth className="mt-8 py-4 shadow-xl shadow-brand-600/20 active:scale-95">Prosegui alle Note <FileDown size={18} className="ml-2" /></Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="h-full overflow-auto no-scrollbar space-y-6 pb-20">
            <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-100 dark:border-slate-700 p-8 shadow-sm">
              <div className="flex items-center gap-3 mb-6">
                <div className="p-3 bg-brand-50 dark:bg-brand-500/10 text-brand-600 rounded-2xl">
                  <FileDown size={24} />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 dark:text-white uppercase tracking-wider">Note Finali del Preventivo</h3>
                  <p className="text-xs text-slate-400 font-bold uppercase mt-0.5">Queste note appariranno alla fine del documento PDF</p>
                </div>
              </div>
              
              <textarea
                value={localQuote.notes || ''}
                onChange={(e) => updateQuoteData({ notes: e.target.value })}
                placeholder="Inserisci qui eventuali note finali, condizioni specifiche o ringraziamenti..."
                className="w-full h-64 p-6 bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-700 rounded-2xl text-sm font-medium outline-none focus:ring-4 focus:ring-brand-500/10 focus:border-brand-500 transition-all resize-none shadow-inner text-slate-700 dark:text-slate-200"
              />
              
              <div className="mt-8 flex flex-col md:flex-row gap-4 items-center justify-between bg-slate-50 dark:bg-slate-900/50 p-6 rounded-2xl border border-slate-100 dark:border-slate-700">
                <div className="text-left">
                  <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest block mb-1">Totale da pagare</span>
                  <span className="text-2xl font-black text-slate-900 dark:text-white tracking-tighter">€ {totalCost.toFixed(2)}</span>
                </div>
                <Button 
                  onClick={() => setIsLangModalOpen(true)} 
                  className="px-12 py-5 text-sm uppercase tracking-widest shadow-2xl shadow-brand-500/20 active:scale-95"
                >
                  <FileDown size={18} /> Genera Preventivo Finale
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
      <LanguageSelectModal isOpen={isLangModalOpen} onClose={() => setIsLangModalOpen(false)} onConfirm={handleGeneratePdf} initialShowImages={localQuote.showImages} />
      <PdfViewerModal isOpen={isPdfModalOpen} pdfDoc={pdfDoc} fileName={pdfName} onClose={() => setIsPdfModalOpen(false)} />
    </div>
  );
};
export default QuoteEditor;