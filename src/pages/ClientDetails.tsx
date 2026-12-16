import React, { useState } from 'react';
import { Client, Quote } from '../../types';
import { ArrowLeft, User, FileText, Plus, PencilLine, Trash2, MapPin, Phone, Mail, ChevronRight } from 'lucide-react';
import QuoteTypeModal from '../components/QuoteTypeModal';
import { QuoteType } from '../../types';
import SubjectModal from '../components/SubjectModal';

interface ClientDetailsProps {
  client?: Client | null;
  onBack: () => void;
  onEditClient: () => void;
  onCreateQuote: (type: QuoteType, subject?: string) => void;
  onOpenQuote: (quoteId: string) => void;
  onDeleteQuote: (quoteId: string) => void;
}

export const ClientDetails: React.FC<ClientDetailsProps> = ({
  client,
  onBack,
  onEditClient,
  onCreateQuote,
  onOpenQuote,
  onDeleteQuote
}) => {
  const [isTypeOpen, setIsTypeOpen] = useState(false);
  const [pendingType, setPendingType] = useState<QuoteType | null>(null);
  const [isSubjectOpen, setIsSubjectOpen] = useState(false);

  if (!client) return null;

  const handleTypeSelect = (t: QuoteType) => {
    setPendingType(t);
    setIsSubjectOpen(true);
  };

  const handleSubjectConfirm = (subject: string) => {
    if (pendingType) {
      onCreateQuote(pendingType, subject);
    }
    setPendingType(null);
    setIsSubjectOpen(false);
  };

  return (
    <div className="max-w-4xl mx-auto animate-slide-in space-y-4 md:space-y-6 px-2 md:px-0">
      <QuoteTypeModal isOpen={isTypeOpen} onClose={() => setIsTypeOpen(false)} onSelect={(t: QuoteType) => { setIsTypeOpen(false); handleTypeSelect(t); }} />
      <SubjectModal isOpen={isSubjectOpen} initial={''} onCancel={() => { setIsSubjectOpen(false); setPendingType(null); }} onConfirm={handleSubjectConfirm} />

      <button onClick={onBack} className="text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:white font-bold flex items-center gap-2 text-sm py-2 active:scale-95 transition-all">
        <ArrowLeft size={18} /> Dashboard
      </button>

      <div className="bg-white dark:bg-slate-800 rounded-3xl p-5 md:p-8 shadow-sm border border-slate-100 dark:border-slate-700">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
          <div className="flex items-center gap-5 w-full md:w-auto">
            <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 flex items-center justify-center text-white shadow-lg shadow-brand-500/20 shrink-0">
              <User size={32} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-xl md:text-3xl font-bold text-slate-900 dark:text-white mb-2 truncate leading-tight">{client.info.name}</h2>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-slate-500 dark:text-slate-400 text-xs">
                {client.info.city && <span className="flex items-center gap-1.5"><MapPin size={12} className="text-brand-500"/> {client.info.city}</span>}
                {client.info.phone && <span className="flex items-center gap-1.5"><Phone size={12} className="text-brand-500"/> {client.info.phone}</span>}
                {client.info.email && <span className="flex items-center gap-1.5"><Mail size={12} className="text-brand-500"/> <span className="truncate max-w-[120px]">{client.info.email}</span></span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto pt-4 md:pt-0 border-t md:border-t-0 border-slate-50 dark:border-slate-700">
            <button 
              onClick={onEditClient} 
              className="flex-1 md:flex-none inline-flex items-center justify-center gap-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-4 py-3 rounded-xl font-bold text-xs hover:bg-slate-200 transition active:scale-95"
            >
              <PencilLine size={16} /> <span className="md:inline">Modifica</span>
            </button>

            <button 
              onClick={() => setIsTypeOpen(true)} 
              className="flex-[1.5] md:flex-none bg-brand-600 dark:bg-brand-500 text-white px-5 py-3 rounded-xl text-xs font-bold flex items-center justify-center gap-2 hover:bg-brand-700 transition-all shadow-lg shadow-brand-500/20 active:scale-95"
            >
              <Plus size={16} /> Nuovo Preventivo
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <h3 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2 px-1">
          <FileText className="text-brand-500" size={20} /> Preventivi Emessi
        </h3>

        {client.quotes.length === 0 ? (
          <div className="bg-white dark:bg-slate-800/50 rounded-3xl p-12 text-center border-2 border-dashed border-slate-200 dark:border-slate-700">
            <p className="text-slate-400 font-medium mb-4">Ancora nessun preventivo per questo cliente.</p>
            <button onClick={() => setIsTypeOpen(true)} className="bg-brand-50 dark:bg-brand-500/10 text-brand-600 dark:text-brand-400 px-6 py-2 rounded-full font-bold text-sm border border-brand-100 dark:border-brand-500/20 active:scale-95 transition-all">
               Crea il primo ora
            </button>
          </div>
        ) : (
          <div className="grid gap-3">
            {client.quotes.map((quote: Quote) => {
              // Visualizzazione del numero sequenziale YYYY-NN invece del UUID
              const displayId = quote.quoteNumber || `#${quote.id.substring(0,6).toUpperCase()}`;
              const displayLabel = quote.subject ? `${displayId}: ${quote.subject}` : displayId;

              return (
                <div 
                  key={quote.id} 
                  onClick={() => onOpenQuote(quote.id)}
                  className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm hover:border-brand-300 dark:hover:border-brand-500 active:scale-[0.99] transition-all flex justify-between items-center group cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-400 flex items-center justify-center border border-slate-100 dark:border-slate-700 group-hover:bg-brand-50 dark:group-hover:bg-brand-500/10 group-hover:text-brand-500 transition-colors">
                      <FileText size={18} />
                    </div>
                    <div className="min-w-0">
                      <h4 className="font-bold text-slate-800 dark:text-white text-sm truncate uppercase tracking-tight">{displayLabel}</h4>
                      <div className="flex items-center gap-2 text-[10px] text-slate-400 font-bold uppercase tracking-wider mt-0.5">
                        <span>{quote.date}</span>
                        <span className="w-1 h-1 rounded-full bg-slate-300"></span>
                        <span className="text-brand-500">{quote.type}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0 pl-2">
                    <div className="text-right">
                      <p className="text-base font-black text-slate-900 dark:text-white">€ {quote.totalCost.toFixed(2)}</p>
                      <div className="flex items-center justify-end gap-1 text-[8px] font-bold text-slate-400 uppercase tracking-widest">
                        Apri <ChevronRight size={10} />
                      </div>
                    </div>
                    <button 
                      onClick={(e) => { e.stopPropagation(); onDeleteQuote(quote.id); }} 
                      className="w-9 h-9 flex items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
export default ClientDetails;