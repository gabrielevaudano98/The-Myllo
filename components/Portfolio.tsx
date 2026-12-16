import React, { useState } from 'react';
import { Phone, Mail, MapPin, ArrowRight, Star, CheckCircle2, Instagram, Facebook, ArrowUpRight } from 'lucide-react';

// Mock Data for the Portfolio
const PROJECTS = [
  {
    id: 1,
    title: "Restauro Villa Storica",
    category: "Esterni",
    location: "Torino Collina",
    image: "https://images.unsplash.com/photo-1600607686527-6fb886090705?q=80&w=2000&auto=format&fit=crop",
    description: "Ripristino completo della facciata con intonaci a calce e tinteggiatura ai silicati."
  },
  {
    id: 2,
    title: "Modern Living Open Space",
    category: "Interni",
    location: "Milano Centro",
    image: "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?q=80&w=2000&auto=format&fit:crop",
    description: "Tinteggiatura superlavabile opaca Sikkens e decorativo effetto cemento sulla parete TV."
  },
  {
    id: 3,
    title: "Boutique Hotel Hall",
    category: "Decorativi",
    location: "Asti",
    image: "https://images.unsplash.com/photo-1618221195710-dd6b41faaea6?q=80&w=2000&auto=format&fit=crop",
    description: "Applicazione di smalto satinato e finiture in oro su stucchi decorativi."
  },
  {
    id: 4,
    title: "Minimalist Bedroom",
    category: "Interni",
    location: "Chivasso",
    image: "https://images.unsplash.com/photo-1595526114035-0d45ed16cfbf?q=80&w=2000&auto=format&fit=crop",
    description: "Tinteggiatura traspirante con colori rilassanti della palette Sikkens 2024."
  },
  {
    id: 5,
    title: "Uffici Coworking",
    category: "Commerciale",
    location: "Settimo Torinese",
    image: "https://images.unsplash.com/photo-1497366216548-37526070297c?q=80&w=2000&auto=format&fit=crop",
    description: "Tinteggiatura resistente e lavabile per aree ad alto traffico."
  },
  {
    id: 6,
    title: "Facciata Condominiale",
    category: "Esterni",
    location: "Verrua Savoia",
    image: "https://images.unsplash.com/photo-1568605114967-8130f3a36994?q=80&w=2000&auto=format&fit=crop",
    description: "Rifacimento cappotto termico e finitura acrilica al quarzo."
  }
];

const SERVICES = [
  { title: "Tinteggiature Interne", desc: "Lavabili, traspiranti, smalti e finiture di pregio per ogni ambiente." },
  { title: "Decorazioni Artistiche", desc: "Stucco veneziano, velature, effetti materici e metallizzati." },
  { title: "Ripristino Facciate", desc: "Tinteggiature esterne, intonachino, rivestimenti a cappotto." },
  { title: "Cartongesso & Isolamenti", desc: "Controsoffitti, pareti divisorie e isolamento termo-acustico." }
];

export const Portfolio: React.FC = () => {
  const [filter, setFilter] = useState('Tutti');
  const categories = ['Tutti', 'Interni', 'Esterni', 'Decorativi', 'Commerciale'];

  const filteredProjects = filter === 'Tutti' 
    ? PROJECTS 
    : PROJECTS.filter(p => p.category === filter);

  const inputClasses = "w-full p-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 border-l-4 border-l-slate-600 dark:border-l-slate-400 outline-none focus:ring-2 focus:ring-brand-500";

  return (
    <div className="bg-white dark:bg-slate-900 min-h-screen font-sans">
      
      {/* --- HERO SECTION --- */}
      <section className="relative h-[80vh] flex items-center justify-center overflow-hidden">
        {/* Background Image with Overlay */}
        <div className="absolute inset-0 z-0">
          <img 
            src="https://images.unsplash.com/photo-1589939705384-5185137a7f0f?q=80&w=2000&auto=format&fit=crop" 
            alt="Interior Painting" 
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-slate-900/70 via-slate-900/50 to-slate-900/90" />
        </div>

        <div className="relative z-10 container mx-auto px-6 text-center text-white space-y-6 animate-fade-in">
          <div className="inline-block px-4 py-1.5 rounded-full border border-white/30 bg-white/10 backdrop-blur-md text-sm font-bold tracking-widest uppercase mb-4">
            Arti Millo Tinteggiature
          </div>
          <h1 className="text-5xl md:text-7xl font-extrabold tracking-tight leading-tight">
            Diamo Colore <br/> ai Tuoi <span className="text-transparent bg-clip-text bg-gradient-to-r from-brand-400 to-accent-400">Sogni</span>
          </h1>
          <p className="text-lg md:text-xl text-slate-300 max-w-2xl mx-auto font-light">
            Oltre 20 anni di esperienza nel trasformare spazi ordinari in ambienti straordinari. 
            Precisione, pulizia e materiali di prima scelta.
          </p>
          <div className="pt-8 flex flex-col sm:flex-row gap-4 justify-center">
            <a href="#contact" className="px-8 py-4 bg-brand-600 hover:bg-brand-500 text-white rounded-full font-bold text-lg transition-all shadow-lg shadow-brand-600/30 flex items-center justify-center gap-2">
              Richiedi Preventivo <ArrowRight size={20} />
            </a>
            <a href="#gallery" className="px-8 py-4 bg-white/10 hover:bg-white/20 text-white backdrop-blur-sm border border-white/20 rounded-full font-bold text-lg transition-all">
              Vedi i Lavori
            </a>
          </div>
        </div>
      </section>

      {/* --- STATS / TRUST SECTION --- */}
      <section className="py-12 bg-slate-50 dark:bg-slate-800 border-b border-slate-100 dark:border-slate-700">
        <div className="container mx-auto px-6 grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
          {[
            { num: "20+", label: "Anni di Esperienza" },
            { num: "500+", label: "Progetti Completati" },
            { num: "100%", label: "Clienti Soddisfatti" },
            { num: "Sikkens", label: "Partner Certificato" },
          ].map((stat, idx) => (
            <div key={idx} className="space-y-1">
              <p className="text-3xl md:text-4xl font-extrabold text-slate-900 dark:text-white">{stat.num}</p>
              <p className="text-sm font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{stat.label}</p>
            </div>
          ))}
        </div>
      </section>

      {/* --- SERVICES --- */}
      <section className="py-20 bg-white dark:bg-slate-900">
        <div className="container mx-auto px-6">
          <div className="text-center mb-16 space-y-3">
             <h2 className="text-brand-600 dark:text-brand-400 font-bold uppercase tracking-widest text-sm">I Nostri Servizi</h2>
             <h3 className="text-3xl md:text-4xl font-bold text-slate-900 dark:text-white">Qualità senza compromessi</h3>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
            {SERVICES.map((s, i) => (
              <div key={i} className="p-8 rounded-3xl bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 hover:shadow-xl hover:-translate-y-1 transition-all group">
                <div className="w-12 h-12 bg-white dark:bg-slate-700 rounded-2xl flex items-center justify-center text-brand-600 dark:text-brand-400 mb-6 shadow-sm group-hover:scale-110 transition-transform">
                  <CheckCircle2 size={24} />
                </div>
                <h4 className="text-xl font-bold text-slate-900 dark:text-white mb-3">{s.title}</h4>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --- GALLERY SECTION --- */}
      <section id="gallery" className="py-20 bg-slate-900 text-white">
        <div className="container mx-auto px-6">
          <div className="flex flex-col md:flex-row justify-between items-center mb-12 gap-6">
             <div>
                <h2 className="text-brand-400 font-bold uppercase tracking-widest text-sm mb-2">Portfolio</h2>
                <h3 className="text-3xl md:text-4xl font-bold">Ultimi Lavori</h3>
             </div>
             
             {/* Filters */}
             <div className="flex flex-wrap gap-2">
               {categories.map(cat => (
                 <button
                   key={cat}
                   onClick={() => setFilter(cat)}
                   className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${
                     filter === cat 
                     ? 'bg-white text-slate-900' 
                     : 'bg-white/10 text-slate-300 hover:bg-white/20'
                   }`}
                 >
                   {cat}
                 </button>
               ))}
             </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {filteredProjects.map((project) => (
              <div key={project.id} className="group relative overflow-hidden rounded-3xl cursor-pointer">
                {/* Image */}
                <div className="aspect-[4/3] overflow-hidden">
                  <img 
                    src={project.image} 
                    alt={project.title} 
                    className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
                  />
                </div>
                
                {/* Overlay Content */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent opacity-90 transition-opacity flex flex-col justify-end p-8">
                  <div className="transform translate-y-4 group-hover:translate-y-0 transition-transform duration-300">
                    <span className="text-brand-400 text-xs font-bold uppercase tracking-wider mb-2 block">{project.category}</span>
                    <h4 className="text-2xl font-bold text-white mb-2">{project.title}</h4>
                    <p className="text-slate-300 text-sm line-clamp-2 mb-4 opacity-0 group-hover:opacity-100 transition-opacity delay-100">{project.description}</p>
                    <div className="flex items-center gap-2 text-white/80 text-xs font-medium">
                      <MapPin size={14} /> {project.location}
                    </div>
                  </div>
                  <div className="absolute top-6 right-6 bg-white/20 backdrop-blur-md p-3 rounded-full opacity-0 group-hover:opacity-100 transition-opacity duration-300 hover:bg-white hover:text-slate-900">
                    <ArrowUpRight size={20} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* --- TESTIMONIALS --- */}
      <section className="py-20 bg-white dark:bg-slate-900">
        <div className="container mx-auto px-6 max-w-4xl text-center">
          <h2 className="text-brand-600 dark:text-brand-400 font-bold uppercase tracking-wider text-sm mb-12">Dicono di noi</h2>
          <div className="grid gap-8 md:grid-cols-2">
            <div className="bg-slate-50 dark:bg-slate-800 p-8 rounded-3xl border border-slate-100 dark:border-slate-700 relative">
               <div className="text-accent-500 flex justify-center gap-1 mb-6">
                 {[...Array(5)].map((_, i) => <Star key={i} size={18} fill="currentColor" />)}
               </div>
               <p className="text-slate-700 dark:text-slate-300 italic text-lg mb-6">"Giovanni e il suo team hanno trasformato il nostro soggiorno. Pulizia impeccabile e velocità di esecuzione. Consigliatissimi!"</p>
               <div className="font-bold text-slate-900 dark:text-white">Marco Rossi</div>
               <div className="text-sm text-slate-500">Torino</div>
            </div>
            <div className="bg-slate-50 dark:bg-slate-800 p-8 rounded-3xl border border-slate-100 dark:border-slate-700 relative">
               <div className="text-accent-500 flex justify-center gap-1 mb-6">
                 {[...Array(5)].map((_, i) => <Star key={i} size={18} fill="currentColor" />)}
               </div>
               <p className="text-slate-700 dark:text-slate-300 italic text-lg mb-6">"Professionalità rara. Hanno saputo consigliarci sui colori migliori per la nostra nuova casa. Il risultato è splendido."</p>
               <div className="font-bold text-slate-900 dark:text-white">Elena Bianchi</div>
               <div className="text-sm text-slate-500">Chivasso</div>
            </div>
          </div>
        </div>
      </section>

      {/* --- CONTACT CTA --- */}
      <section id="contact" className="py-20 relative overflow-hidden">
        <div className="absolute inset-0 bg-brand-600 z-0">
           {/* Decorative circles */}
           <div className="absolute top-0 right-0 w-96 h-96 bg-white/10 rounded-full blur-3xl translate-x-1/2 -translate-y-1/2"></div>
           <div className="absolute bottom-0 left-0 w-64 h-64 bg-black/10 rounded-full blur-3xl -translate-x-1/2 translate-y-1/2"></div>
        </div>
        
        <div className="container mx-auto px-6 relative z-10">
          <div className="bg-white dark:bg-slate-800 rounded-3xl p-8 md:p-12 shadow-2xl max-w-5xl mx-auto flex flex-col md:flex-row items-center gap-12">
            <div className="flex-1 space-y-6">
              <h2 className="text-3xl md:text-4xl font-extrabold text-slate-900 dark:text-white">Pronto a rinnovare i tuoi spazi?</h2>
              <p className="text-slate-500 dark:text-slate-300 text-lg">
                Contattaci oggi per un sopralluogo gratuito e senza impegno. Riceverai un preventivo dettagliato entro 24 ore.
              </p>
              
              <div className="space-y-4 pt-4">
                <div className="flex items-center gap-4 text-slate-700 dark:text-slate-200">
                  <div className="w-12 h-12 rounded-full bg-brand-100 dark:bg-brand-500/20 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                    <Phone size={24} />
                  </div>
                  <div>
                    <div className="text-xs uppercase font-bold text-slate-400">Chiamaci</div>
                    <div className="text-lg font-bold">+39 333 123 4567</div>
                  </div>
                </div>
                
                <div className="flex items-center gap-4 text-slate-700 dark:text-slate-200">
                   <div className="w-12 h-12 rounded-full bg-brand-100 dark:bg-brand-500/20 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                    <Mail size={24} />
                  </div>
                  <div>
                    <div className="text-xs uppercase font-bold text-slate-400">Scrivici</div>
                    <div className="text-lg font-bold">info@artimillo.it</div>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-slate-700 dark:text-slate-200">
                   <div className="w-12 h-12 rounded-full bg-brand-100 dark:bg-brand-500/20 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                    <MapPin size={24} />
                  </div>
                  <div>
                    <div className="text-xs uppercase font-bold text-slate-400">Dove Siamo</div>
                    <div className="text-lg font-bold">Via Verrua Savoia 30, Brusasco (TO)</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex-1 w-full bg-slate-50 dark:bg-slate-900 p-8 rounded-2xl border border-slate-100 dark:border-slate-700">
              <form className="space-y-4" onSubmit={(e) => e.preventDefault()}>
                <h3 className="font-bold text-xl text-slate-900 dark:text-white mb-4">Inviaci un messaggio</h3>
                <div className="grid grid-cols-2 gap-4">
                  <input type="text" placeholder="Nome" className={inputClasses} />
                  <input type="text" placeholder="Cognome" className={inputClasses} />
                </div>
                <input type="email" placeholder="Email" className={inputClasses} />
                <textarea placeholder="Descrivi brevemente il lavoro..." rows={4} className={inputClasses + " resize-none"}></textarea>
                <button className="w-full py-4 bg-brand-600 hover:bg-brand-500 text-white font-bold rounded-xl shadow-lg shadow-brand-500/20 transition-all">Invia Richiesta</button>
              </form>
            </div>
          </div>
        </div>
      </section>

      {/* --- FOOTER --- */}
      <footer className="bg-slate-900 text-slate-400 py-12 border-t border-slate-800">
        <div className="container mx-auto px-6 flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="text-center md:text-left">
            <h4 className="text-2xl font-bold text-white mb-2">Arti Millo</h4>
            <p className="max-w-xs text-sm">Tinteggiature professionali, decorazioni e ristrutturazioni leggere in provincia di Torino.</p>
          </div>
          <div className="flex gap-6">
            <a href="#" className="hover:text-white transition-colors"><Instagram size={24} /></a>
            <a href="#" className="hover:text-white transition-colors"><Facebook size={24} /></a>
          </div>
          <div className="text-sm">
            &copy; {new Date().getFullYear()} Arti Millo. P.IVA 10462280016
          </div>
        </div>
      </footer>
    </div>
  );
};