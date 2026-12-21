# Protocollo di test di usabilità con utenti ICP (USABILITY-ICP-003)

Stato: protocollo pronto. Il test è spostato alla versione 1.0.0 (decisione del 21 dicembre 2026) e non è più richiesto dal gate 0.0.3. Le sessioni non sono ancora state eseguite: questo documento non contiene risultati.
Riferimenti: issue #42 (Home operativa, onboarding e primo preventivo, criterio "test con 5 utenti target") e issue #48 (gate di rilascio che esegue questo test). Contesto di diagnosi: [UX-CLIENT-QUOTE-AUDIT.md](UX-CLIENT-QUOTE-AUDIT.md).

Percorso UX da verificare: Home → Nuovo preventivo → cliente/dati essenziali → misure/lavorazioni → prezzi/condizioni → anteprima → invio.
Schermate e etichette reali nel codice: Home (primo avvio "Crea il primo preventivo", altrimenti "Nuovo preventivo"; sezione "Riprendi da dove eri rimasto" con pulsante "Riprendi preventivo"), Archivio preventivi, dettaglio cliente, editor misure e lavorazioni, note/importi, anteprima PDF, invio.

## 1. Obiettivo e criteri di successo

Obiettivo: verificare con persone del target che un titolare possa creare un preventivo semplice in tempo ragionevole, riprendere un lavoro interrotto senza passare da un wizard obbligatorio, e capire gli stati di caricamento, vuoto ed errore.

Criteri (tutti richiesti per la chiusura del criterio di #42):
- Tempo al primo preventivo (task T1): mediana < 5 minuti e almeno 4 partecipanti su 5 sotto 5 minuti. Il tempo è misurato con i timer della sezione 5.
- Zero errori bloccanti (P0, vedi sezione 7) durante i task T1–T5.
- Chi ritorna (T2) raggiunge "Riprendi preventivo" dalla Home senza passare da un wizard obbligatorio, in 5 partecipanti su 5.
- Stati verificati: caricamento (T5 con rete lenta), vuoto (primo avvio, T1), errore con possibilità di riprovare (T5 o invio fallito simulato).

Criteri secondari (non bloccanti da soli): SEQ medio ≥ 5 su 7 nei task T1 e T3; SUS ≥ 68 come riferimento comune di usabilità.

## 2. Partecipanti

Cinque partecipanti, un profilo ciascuno (alias P1–P5). Obiettivo di reclutamento: 5 persone, con almeno 2 iOS e 2 Android sui telefoni propri.

| Alias | Profilo ICP | Dimensione attività | Esperienza digitale attesa |
| --- | --- | --- | --- |
| P1 | Imbianchino titolare, lavora da solo | 1–2 cantieri al mese | Usa WhatsApp e foto, poco altro |
| P2 | Decoratore con 1–2 collaboratori | 3–5 cantieri al mese | Usa app di preventivi generici |
| P3 | Imbianchino con piccola squadra | 5+ cantieri al mese | Usa smartphone per tutto il lavoro |
| P4 | Ristrutturatore piccola impresa (bagno, cucina, interni) | 2–4 lavori al mese | Usa Excel o carta per i preventivi |
| P5 | Titolare/socio che scrive i preventivi in ufficio | Delega ai cantieri | Usa computer e telefono |

Screening (domande di ingresso, si/no):
1. Sei titolare, socio o responsabile di un'attività di pittura, decorazione o ristrutturazione?
2. Scrivi tu o la tua impresa i preventivi per i clienti almeno una volta al mese?
3. Usi uno smartphone ogni giorno di lavoro?
4. Hai già usato Myllo o un'app di preventivi per questo scopo? (se sì, il partecipante va in un gruppo "ritorno" separato e non conta per T1)
5. Lavori nel settore dell'IT, dell'UX o sei un collaboratore del team Myllo? (se sì, escludi)

Consenso informato (prima della sessione, in italiano):
- scopo del test, durata (circa 45 minuti), possibilità di interrompere in ogni momento senza conseguenze;
- nessun dato di clienti reali: il partecipante lavora solo con lo scenario sintetico della sezione 4;
- le note sono anonime con alias; la registrazione audio o video è opzionale e richiede un consenso separato;
- la lista nominativa e i consensi firmati restano fuori dal repository, presso il moderatore.

## 3. Ambiente

- Staging isolato: istanza separata dalla produzione (https://myllo.tyave.com non si usa mai per il test), con database dedicato e account sintetici creati per la sessione. Nessun dato di produzione è copiato in staging.
- Account: un account sintetico per partecipante, con archivio vuoto per T1 e con un preventivo già salvato per T2–T4 (vedi sezione 4).
- Email: in staging l'invio è bloccato o limitato a un indirizzo sintetico allowlisted (es. `prova.cliente@example.com`). Ogni altro destinatario deve essere rifiutato. Nessuna email reale parte dal test.
- Dispositivi: telefono proprio del partecipante (iOS o Android) per tutti i task; una postazione desktop del team per il confronto e per il task T5 con rete limitata.
- Rete: per T5 il desktop usa un profilo di rete lento (es. Slow 3G nei DevTools) e il telefono passa in modalità aereo per il momento offline. Negli altri task la rete è normale.
- Verifica prima di ogni sessione: staging raggiungibile, account sintetico attivo, invio verso l'indirizzo sintetico funzionante, nessun dato reale presente nell'account.

## 4. Scenario sintetico

Il partecipante riceve una scheda con questo scenario, senza altri dati:

- Cliente: "Cliente Prova" (dati inventati: nome, email di prova `prova.cliente@example.com`, telefono fittizio).
- Lavoro: una stanza di 4 × 5 m, altezza 2,70 m.
- Lavorazione principale: tinteggiatura di pareti e soffitto.
- Riga extra a ore: 1,25 h × 40 € l'ora (totale riga atteso 50,00 €).
- Invio: anteprima e invio del PDF all'indirizzo sintetico della scheda.

Regola per il partecipante: "Usa i dati della scheda; se un campo non c'è, scegli il valore più ragionevole e dillo ad alta voce." Il moderatore non suggerisce valori.

## 5. Task, eventi di avvio e stop, osservazioni

Per ogni task il moderatore annota: evento di START (il partecipante inizia a leggere o toccare il primo controllo), evento di STOP (vedi sotto), tempo, errori, assistenze (ogni volta che il moderatore dà un aiuto verbale o tocca lo schermo).

**T1 — Primo preventivo da account vuoto**
- Punto di partenza: Home con account vuoto (stato vuoto "Crea il primo preventivo").
- START: il partecipante tocca la prima azione o legge la prima schermata.
- STOP: preventivo salvato con cliente, una stanza con misure, la lavorazione principale e la riga a ore, visibile in anteprima. L'invio è un tempo separato (T1b), non conta nella soglia dei 5 minuti.
- Osservare: il partecipante capisce il passaggio Home → Nuovo preventivo? Quante schermate tocca? Compila i dati essenziali prima dei facoltativi? Capisce l'unità "h" e il prezzo orario?
- Successo: STOP raggiunto in autonomia (zero assistenze sostanziali) entro 5 minuti.
- Fallimento: STOP non raggiunto entro 10 minuti, oppure errore bloccante (P0), oppure abbandono.

**T1b — Invio del primo preventivo**
- START: tocco su anteprima o invio. STOP: conferma di invio mostrata nell'app.
- Successo: conferma mostrata; l'indirizzo sintetico è l'unico destinatario.

**T2 — Interruzione e ripresa dalla Home (chi ritorna)**
- Dopo T1 il partecipante crea una bozza di un secondo preventivo fino a metà (solo cliente, nessuna lavorazione), poi chiude l'app.
- START: il partecipante riapre l'app. STOP: il partecipante è nella schermata del preventivo lasciato.
- Osservare: vede "Riprendi preventivo" in Home? Passa da un wizard o da una schermata obbligatoria che blocca il ritorno? Capisce cosa deve fare?
- Successo: STOP in non più di 2 tocchi dalla Home, senza wizard obbligatorio.
- Fallimento: passa da un wizard obbligatorio, non trova la bozza, perde dati.

**T3 — Modifica e nuovo invio**
- Il partecipante cambia il prezzo della riga a ore da 40 € a 45 € (valore di prova), aggiorna l'anteprima e invia di nuovo al medesimo indirizzo sintetico.
- START: apertura del preventivo salvato. STOP: seconda conferma di invio.
- Successo: totale aggiornato (riga a ore 1,25 × 45 = 56,25 €), nessun preventivo duplicato creato, seconda conferma mostrata.

**T4 — Ritrovare il preventivo in archivio**
- Dalla Home il partecipante cerca il preventivo di "Cliente Prova" (ricerca o archivio) e lo apre.
- START: primo tocco su Archivio o ricerca. STOP: dettaglio del preventivo aperto.
- Successo: STOP senza assistenze. Soglia proposta: entro 30 secondi.
- Può essere eseguito sul desktop per il confronto.

**T5 — Momento offline e rete lenta**
- Desktop con rete lenta simulata: il partecipante apre la Home e l'archivio. Osservare se compare uno stato di caricamento leggibile e se non mostra nulla di sbagliato come completato.
- Telefono in modalità aereo: il partecipante modifica una misura del preventivo (es. altezza 2,70 → 2,60 m) e controlla l'indicatore di salvataggio/sincronizzazione.
- Rete ripristinata: il partecipante verifica che la modifica sia salvata e visibile. Se l'invio fallisce per assenza di rete, osservare il messaggio di errore e il pulsante per riprovare.
- Successo: nessuna perdita di dato, stato offline o errore comprensibile, possibilità di riprovare, nessun falso "completato".

## 6. Metriche e raccolta

Per ogni partecipante e task:
- tempo (mm:ss) tra START e STOP;
- esito: successo / successo con assistenza / fallimento;
- errori: bloccanti (P0) o non bloccanti (P1/P2), con schermata e descrizione breve;
- assistenze: numero;
- SEQ: una domanda dopo ogni task, scala 1 (molto difficile) – 7 (molto facile): "In generale, quanto è stato facile completare questo compito?".

Questionario SUS (dopo T5, 10 item, scala 1 "per niente d'accordo" – 5 "completamente d'accordo"):
1. Penso che mi piacerebbe usare spesso questa app.
2. Ho trovato l'app inutilmente complicata.
3. Ho trovato l'app facile da usare.
4. Penso che avrei bisogno dell'aiuto di una persona esperta per usare questa app.
5. Ho trovato che le diverse funzioni dell'app fossero ben integrate tra loro.
6. Ho trovato che l'app fosse troppo incoerente.
7. Immagino che la maggior parte delle persone imparerebbe a usare questa app molto rapidamente.
8. Ho trovato l'app molto macchinosa da usare.
9. Mi sono sentito sicuro nell'usare l'app.
10. Ho dovuto imparare molte cose prima di poter continuare con l'app.

Calcolo SUS: per gli item dispari si usa (punteggio − 1); per gli item pari (5 − punteggio); si sommano i 10 valori e si moltiplica per 2,5 (risultato da 0 a 100).

Tabella dei risultati (compilare una riga per partecipante; le righe sono vuote, non contengono risultati):

| Alias | Profilo | T1 tempo | T1 esito | T1b | T2 | T3 | T4 (s) | T5 | P0 | Assistenze totali | SEQ medio | SUS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | | | | | | | | | | | | |
| P2 | | | | | | | | | | | | |
| P3 | | | | | | | | | | | | |
| P4 | | | | | | | | | | | | |
| P5 | | | | | | | | | | | | |
| Mediana / conteggio | | | | | | | | | | | | |

Calcolare a fine ciclo: mediana T1, numero di partecipanti con T1 < 5 min, numero di P0 totali, numero di ritorni senza wizard.

## 7. Analisi e soglie di rilascio

Definizioni di gravità:
- **P0 (bloccante per #48)**: perdita o corruzione di dati; impossibilità di salvare o completare il preventivo; totale o importo errati; email inviata a un destinatario non sintetico (in staging); chi ritorna costretto a rifare un wizard; stato di caricamento che sembra completato quando è fallito; nessun modo per riprovare dopo un errore di invio; assistenza necessaria per completare T1 in più di un partecipante.
- **P1 (da correggere prima del rilascio o con data di follow-up approvata dal team)**: task completato ma con più di 2 assistenze; passaggio poco chiaro che allunga il tempo oltre 5 minuti senza bloccare; testo non comprensibile per il target.
- **P2 (follow-up)**: problemi estetici, copy migliorabili, scorciatoie mancanti.

Regola di rilascio: #48 si chiude solo con zero P0 aperti e con i criteri della sezione 1 soddisfatti. Un P1 non blocca da solo se il team lo accetta con un follow-up tracciato.

Come riportare i risultati:
- su #42 e #48 si pubblica una sola tabella riassuntiva con alias P1–P5, tempi, esiti, P0/P1/P2 e SUS, senza nomi, email, telefoni o note personali;
- screenshot solo se prodotti con lo scenario sintetico, senza dati reali, senza URL con token o identificativi di sessione;
- i problemi sono descritti per schermata (es. "Home, ritorno da bozza") con la gravità e il task di origine;
- nessun risultato viene annunciato prima che le sessioni siano svolte; le date delle sessioni si scrivono solo quando sono fissate.

## 8. Checklist del moderatore

Prima della sessione:
- [ ] Screening completato e consenso firmato o accettato in modo registrato.
- [ ] Alias assegnato (P1–P5) e nessun dato personale nelle note.
- [ ] Staging verificato: account sintetico vuoto (T1), preventivo di prova presente (T2–T4), invio limitato all'indirizzo sintetico.
- [ ] Desktop con profilo di rete lento pronto per T5; telefono del partecipante con app installata o accesso web.
- [ ] Scheda scenario stampata o mostrata, timer e modulo risultati pronti.

Durante la sessione:
- [ ] Spiegare: "Non stiamo valutando te, ma l'app. Puoi fermarti quando vuoi."
- [ ] Non suggerire valori, né indicare il pulsante. Annotare ogni esitazione di più di 10 secondi.
- [ ] Segnare START e STOP di ogni task; annotare ogni assistenza.
- [ ] Dopo ogni task: domanda SEQ.
- [ ] Alla fine di T5: questionario SUS e domanda aperta "C'è qualcosa che ti ha fatto perdere tempo?".

Dopo la sessione:
- [ ] Riga della tabella compilata; nessun dato personale nelle note.
- [ ] Problemi classificati P0/P1/P2 con schermata e task.
- [ ] Note e screenshot controllati: solo dati sintetici.
- [ ] Ripristino dello staging (cancellazione o reset degli account sintetici di prova, se previsto dal team).
- [ ] Riepilogo condiviso con il team e pubblicato su #42/#48 nel formato della sezione 7.
