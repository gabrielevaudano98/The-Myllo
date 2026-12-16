import React from 'react';
import { Client } from '../../types';
import { Plus, Users, Search, Filter, ChevronRight, Trash2 } from 'lucide-react';

interface DashboardProps {
  filteredClients: Client[];
  searchTerm: string;
  setSearchTerm: (s: string) => void;
  sortOption: string;
  setSortOption: (v: any) => void;
  onCreateClient: () => void;
  onOpenClient: (clientId: string) => void;
  onDeleteClient: (clientId: string) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({
  filteredClients,
  searchTerm,
  setSearchTerm,
  sortOption,
  setSortOption,
  onCreateClient,
  onOpenClient,
  onDeleteClient
}) => {
  return (
    <div className="max-w-6xl mx-auto space-y-4 md:space-y-6 animate-fade-in px-2 md:px-0">
      {/* Search and Filters */}
      <div className="bg-white dark:bg-slate-800 p-3 md:p-4 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 flex flex-col gap-4">
        <div className="flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex-1 relative w-full">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18}/>
            <input
              type="text"
              placeholder="Cerca cliente o città..."
              className="w-full pl-10 pr-4 py-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:ring-2 focus:ring-brand-500 outline-none text-slate-800 dark:text-white text-sm"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <button
            onClick={onCreateClient}
            className="w-full md:w-auto bg-brand-600 dark:bg-brand-500 text-white px-6 py-3 rounded-xl font-bold hover:bg-brand-700 dark:hover:bg-brand-600 transition-all flex items-center justify-center gap-2 shadow-lg shadow-brand-500/20 active:scale-95 text-sm"
          >
            <Plus size={18} /> Nuovo Cliente
          </button>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar -mx-1 px-1">
          <div className="flex items-center gap-2 pr-2 border-r border-slate-200 dark:border-slate-700 flex-shrink-0">
             <Filter size={16} className="text-slate-400" />
             <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Ordina</span>
          </div>
          {(['newest', 'oldest', 'alphabetical'] as const).map(opt => (
            <button
              key={opt}
              onClick={() => setSortOption(opt)}
              className={`px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                sortOption === opt
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white shadow-md'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-300'
              }`}
            >
              {opt === 'newest' ? 'Recenti' : opt === 'oldest' ? 'Vecchi' : 'A-Z'}
            </button>
          ))}
        </div>
      </div>

      {filteredClients.length === 0 ? (
        <div className="text-center py-20 bg-white/50 dark:bg-slate-800/30 rounded-3xl border-2 border-dashed border-slate-200 dark:border-slate-700">
          <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-6 text-slate-300 dark:text-slate-600">
            <Users size={40} />
          </div>
          <h3 className="text-xl font-bold text-slate-900 dark:text-white mb-2">Nessun cliente</h3>
          <p className="text-slate-500 dark:text-slate-400 max-w-[250px] mx-auto text-sm">
            {searchTerm ? 'Prova a cambiare i filtri di ricerca.' : 'Inizia creando la tua prima anagrafica cliente.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6">
          {filteredClients.map(client => (
            <div
              key={client.info.id}
              onClick={() => onOpenClient(client.info.id)}
              className="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 hover:shadow-lg active:scale-[0.98] transition-all cursor-pointer group flex flex-col relative"
            >
              <div className="flex justify-between items-start mb-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-brand-50 to-brand-100 dark:from-slate-700 dark:to-slate-800 flex items-center justify-center text-brand-600 dark:text-slate-300 font-bold text-xl shadow-inner">
                  {client.info.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex items-center gap-2">
                  <div className="bg-brand-50 dark:bg-brand-500/10 text-brand-600 dark:text-brand-400 text-[10px] px-2.5 py-1 rounded-full font-bold border border-brand-100 dark:border-brand-500/20 uppercase tracking-tighter">
                    {client.quotes.length} Preventivi
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); onDeleteClient(client.info.id); }}
                    className="w-9 h-9 flex items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-900 text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>

              <h3 className="text-lg font-bold text-slate-900 dark:text-white mb-1 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors truncate">{client.info.name}</h3>
              <div className="space-y-1 mb-4 flex-1">
                {client.info.city && <p className="text-sm text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><ChevronRight size={12} className="text-brand-500"/> {client.info.city}</p>}
                {client.info.phone && <p className="text-sm text-slate-500 dark:text-slate-400 flex items-center gap-1.5"><ChevronRight size={12} className="text-brand-500"/> {client.info.phone}</p>}
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-slate-50 dark:border-slate-700/50">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  {new Date(client.info.createdAt).toLocaleDateString()}
                </span>
                <div className="flex items-center gap-1 text-brand-600 dark:text-brand-400 font-bold text-xs">
                  Dettagli <ChevronRight size={14} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};