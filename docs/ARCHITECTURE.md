# Myllo · Architettura e revisione

## Percorso di un preventivo
SessionProvider → Workspace per identità → useClientData → IndexedDB e Neon Data API con RLS. Il browser usa la sessione Neon. Il server Vercel controlla la visibilità di cliente e preventivo con lo stesso token e ricava il destinatario dal cliente. La chiave Resend è solo server.

- App gestisce navigazione e conferme. Il cambio di utente ricrea il workspace. La cache aziendale condivisa è stata rimossa.
- src/domain/quote.ts definisce importi e ricerca. Interni somma i costi per stanza, gli altri tipi moltiplicano prezzo per quantità. Ogni riga viene arrotondata ai centesimi prima dello sconto. Quantità assente vale uno, zero resta zero. Verificare anche la convenzione nei singoli editor di riga.
- Il PDF usa l'identità in Impostazioni. I nuovi account partono con anagrafica vuota e cinque modelli modificabili per il cantiere. Verificare e correggere manualmente eventuali dati ereditati negli account già inizializzati. Nessuna riscrittura dello storico.
- Per chi lavora da telefono, accesso diretto ai documenti per oggetto, numero o cliente. Le azioni distruttive sono separate dall'apertura. Riferimenti di progetto su GitHub: Nutlope/hallmark, midday-ai/midday, invoiceninja/web.

## Rischi e prossime modifiche
1. Sincronizzazione. Al caricamento e al ritorno online si tenta prima di svuotare la coda. Se restano operazioni, la copia locale viene conservata. Una prima operazione bloccata richiede diagnosi prima che le successive possano proseguire. Prima di aumentare gli utenti, serializzare per documento, introdurre revisioni lato DB e impedire che il refresh sovrascriva modifiche pendenti. Simulare due schede e una disconnessione durante il salvataggio.
2. Scalabilità. getClientsWithQuotes carica anche i dettagli. Separare indice paginato (cliente, numero, oggetto, totale, data) e dettaglio, poi spostare foto in storage privato con URL temporanei. Misurare i byte trasferiti prima della migrazione.
3. Sicurezza. Il controllo del prefisso PDF filtra errori di formato. Il contenuto resta generato dal browser. Prima di aprire registrazioni su larga scala, introdurre quote di invio per utente, idempotenza, PDF generato da dati validati sul server e sanificazione centralizzata del rich text.
4. Compatibilità. Mantenere gli identificatori di pacchetto nativi fino alla decisione sulla distribuzione. Verificare icone e splash su binari separati.

## Controlli prima del rilascio
Accesso e cambio utente con due aziende, ricerca da telefono, creazione dei tre tipi, aggiunta e rimozione stanza, quantità zero, sconto oltre il totale, riapertura offline, confronto PDF e riepilogo, invio a casella controllata. Verificare contrasto e tastiera anche in tema scuro. Rollback tramite deploy precedente, senza migrazioni DB.

## Integrazione

- stageQuote salva documento e operazione nello stesso commit IndexedDB. Aggiornamenti consecutivi dello stesso preventivo sostituiscono la coda più recente con una nuova chiave. Il replay è serializzato nella singola scheda e parte dopo 400 ms di inattività. La barra di stato consente di riprovare.
- La sostituzione di clienti e preventivi usa una sola transazione. Le foto di riferimento sono locali e vengono riassociate per ID. Le immagini di rendering e le note vengono lette da quote_data.
- useQuoteEmail serve tutte le anteprime. Controlla sessione e dimensione prima dell'invio. Il destinatario effettivo viene letto dal server. I dati della scheda devono essere sincronizzati.
- Per le anteprime usare l'alias di ramo autorizzato in Neon. Le URL temporanee delle singole build non sono autorizzate automaticamente.
