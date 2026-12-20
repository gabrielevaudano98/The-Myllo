# Myllo — UX clienti e preventivi
Audit del 19 dicembre 2026, baseline `23b306d3f1ae8903d6780b434226a4d2a1bceaa8`. Specifica di migrazione per #36, non un secondo registro di avanzamento: stato e prove finali risiedono nelle issue/PR GitHub. Nessun dato di clienti reali.

## Metodo e riferimenti
Run locale Chromium sull'app con sessione e IndexedDB sintetici, rete simulata/offline; 100 catture e misure DOM, a 320/390/768/1440 CSS px in chiaro e 390 in scuro. Percorsi: archivio, dettaglio, creazione, scelta tipo e oggetto, descrizione/modulo in bozza, lavori vuoti e popolati (interni, esterni, generici), misurazione stanza, note, opzioni PDF e toolbar della fixture PDF isolata. La fixture usa un contenuto PDF finto: l'audit non attesta la fedeltà grafica del documento consegnato. Non è stato osservato overflow del documento nel campione; ciò non esclude clipping interno. Non è un test con utenti reali, screen reader o dispositivi fisici.

Principi applicati, senza installare estensioni esterne né copiare interfacce/codice:
- [Hallmark](https://github.com/Nutlope/hallmark): token semantici, gerarchia e superfici sobrie, focus, wrapping, movimento mirato.
- [Impeccable](https://github.com/pbakaus/impeccable): audit di accessibilità, temi, responsive, integrità e prestazioni; eliminare decorazioni senza significato.
- [Midday](https://github.com/midday-ai/midday): riferimento di prodotto per workflow autonomi di piccoli professionisti, non codice/asset.
- [GOV.UK Design System](https://design-system.service.gov.uk/patterns/question-pages/): chiedere il minimo indispensabile, etichette esplicite, dettagli facoltativi.
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/): contrasto, focus visibile, reflow, navigazione e feedback. Standard interno Myllo: target 44×44 CSS px.

## Diagnosi
| Percorso | Evidenza osservata | Decisione / criterio di qualità | Issue |
| --- | --- | --- | --- |
| Archivio clienti e preventivi | Titoli Georgia e lista su avorio risultano moderni; ricerca, numero risultati e azioni già identificabili. Nomi lunghi e azioni distruttive richiedono comunque test. | Una struttura coerente di ricerca, ordinamento, vuoto, menu azioni e dettaglio; mantenere i dati e i criteri di ricerca. | #38 #39 #95 #96 #124 |
| Nuovo/modifica cliente | A 390, form full-screen con quattro pannelli legacy, label uppercase 14px, icona decorativa, campi tutti aperti, CTA fissa; titolo Work Sans 18px a differenza dell'archivio. Dark slate/brand divergente. Label e lock submit già esistono. | Nome come unica informazione necessaria; dettagli contatto, fiscali e lingua progressivi; input semanticamente etichettati, validazione specifica, focus, annulla protetto, retry, suggerimento non bloccante. | #40 #92 |
| Crea preventivo | Modali tipo/oggetto si sovrappongono a schermata diversa; linguaggio grafico più denso. | Scelta tipo con tre descrizioni concrete; passaggio prevedibile, oggetto modificabile, Annulla non crea bozza involontaria, collegamento diretto/cliente coerente. | #39 #41 #42 #44 |
| Descrizione/moduli | Card annidate e label fino a 10px, stato vuoto 9px, allegati con riquadri e badge legacy. | Un piano di lavoro con azione “Aggiungi” evidente, bozza/anteprima/commit distinguiti, testo leggibile e dettagli solo quando servono. Stessa superficie tra moduli, descrizione e allegati. | #44 #45 #87–89 #97 #98 #100 |
| Misure interni | 390px: preset 34px, superficie 38px, toggle Auto/Manuale circa 38×26px, X 36×36px; stili blu/slate rispetto all'editor. | Input numerici chiari e unità esplicite, riepilogo live sempre confermabile, target 44px, errori inline; preservare formule e dati. | #43 #51 #84 |
| Lavori generici/esterni | Fieldset migliorati rispetto alle tabelle; 3 righe generiche espanse = documento 1484px vs viewport 844px; unità selezione troncata e totale fuori vista. | Righe sintetiche con titolo, unità/quantità, importo e modifica accessibile; espansione contestuale senza perdita focus; totale visibile senza coprire editor. | #44 #84 #100 |
| Note e importi | Step note già più sobrio; il passaggio da schermate legacy a nuove è evidente. | Stesse primitive, errori e precisione finanziaria; note preservate e totale/CTA coerenti tra step; niente alterazioni a formule/PDF. | #44 #85 #98 |
| PDF | Opzioni tema verde, altri modali slate. A 390px la toolbar spezza “Scarica” in tre righe, “Apri per stampare” in più righe e X è circa 22×44px. | Toolbar con un'azione primaria e azioni secondarie intere, nome accessibile, focus e testo 200%, email mancante esplicita, mantenere fallback. | #141 (nuova), #46 #93 #113–115 |
| Stati e accessibilità | Campo nuovo cliente e dark legacy: brand-600 #105347 su slate-800 #1e293b riduce contrasto; molti controlli piccoli. | Consistenza di errori, conferme, stato vuoto/attesa/sync e tema; niente stato ottimistico falso. | #36 #51 #104 #105 #129 |

## Nuova grammatica di design
- Interfaccia e controlli in Work Sans; Georgia solo titoli di pagina e documento chiari, con pesi sobri. Corpo leggibile, niente micro-label in maiuscolo come struttura primaria.
- Usare `src/index.css` (sheet, panel, ink, muted, rule, soft) e `src/styles/workspace.css` (primary-action, on-primary, accent, danger, radius-control, font-display); palette petrolio, avorio, ocra, scuro semanticamente equivalente. No colori inventati nelle feature.
- Button canonico: `components/Button.tsx` (alias `src/components/Button.tsx`); contrasto e varianti condivise. Un solo componente per comportamento: i wrapper sono re-export, non implementazioni parallele. Sezioni con bordo/divisore e spazio, non pile di card o ombre.
- Un'azione principale per decisione. Secondary per alternative, danger esplicito solo per distruttive. Testi dei controlli interi (wrapping in parole, non sillabe). Target minimo 44×44; focus visibile e restituito al punto di ingresso. Le barre non coprono input e contenuto, anche con tastiera/zoom.
- Campi label persistenti sopra input, errori vicino al campo, autocomplete e tipi semantici. Informazioni opzionali collassabili senza perdita dei valori. Nessun loader che faccia sembrare completata un'operazione fallita.
- Desktop non è mobile ingrandito: form leggibile a larghezza limitata, liste dense ma accessibili; griglie progettate per collassare in una colonna a 320/390. Test su long text e dark.

## Lotti, in ordine di dipendenza
1. Form cliente #40 e toolbar PDF #141 (difetto riprodotto), guardia incrementale #140. Integrare suggerimenti duplicati nel punto d'ingresso dopo il rilascio del lease DATA.
2. #38/#39/#95: ricerca e accesso diretto, clienti omonimi, creazione preventivo e ritorno al dettaglio; #92 ID idempotente.
3. #43/#44/#84: misure, shell editor e voci di lavoro per tutti e tre i tipi. Verificare formule e output anche in #85/#127.
4. #87–89/#97/#98/#100: moduli, rich text, template, allegati, riordino, note e impostazioni con la stessa grammatica.
5. #46/#93/#113–115: consegna, PDF e invio, poi #51/#129/#36 e gate #48/#75: prove visive, contrasto/accessibilità e usabilità end-to-end con utenti target. Restano richiesti staging, device e ICP secondo criteri delle rispettive issue.

Criterio per ogni tranche: screenshot prima/dopo almeno 390/768/1440, light/dark; 320 e testo 200% per critica leggibilità; caso vuoto, popolato, errore, retry, tastiera, salvataggio/annulla e ritorno al flusso. Test sintetici per tutte le azioni del percorso, review indipendente, gate CI e verifica di produzione su SHA. Non dichiarare concluso #36 perché un singolo componente è migrato.

## Guardia di migrazione #140
`tests/design-system.test.mjs` è eseguito dal gate esistente `npm test`: applica policy a una allowlist di superfici migrate; verifica alias senza duplicazioni, primitive e utilità cromatiche/dichiarazioni CSS legacy. La policy è deliberatamente incrementale: rileva costruzioni dirette comuni, non tutti i possibili stili generati dinamicamente o propagati tramite dipendenze; non dimostra contrasto, semantica o comportamento. Browser test e revisioni visive rimangono obbligatori. Estendere l'allowlist quando si migra una feature, non come sostituto della migrazione.


## Evidenze della prima tranche
A 390 CSS px; form su app locale con sessione e archivio sintetici, PDF sulla fixture con contenuto finto. Le immagini non sono prove sui dati di produzione.

| | Prima (baseline) | Dopo |
| --- | --- | --- |
| Creazione cliente | [Screenshot](ux-evidence/client-before.jpg) | [Screenshot](ux-evidence/client-after.jpg) |
| Anteprima e consegna PDF | [Screenshot](ux-evidence/pdf-before.jpg) | [Screenshot](ux-evidence/pdf-after.jpg) |

Riproducibilità: `tests/browser/customer-form.spec.ts`, `tests/browser/pdf-delivery.spec.ts` (matrice 320/390/768/1440, light/dark, 100/200% font, email presente/assente), `tests/design-system.test.mjs`. Review indipendente e suite completa: 48 test Node, 72 browser. Il suggerimento duplicati è disponibile e testato nella fixture ma deve ancora essere collegato all'archivio effettivo in App.tsx; ripristino del focus dopo salvataggio/annullamento e test dispositivo rimangono in #40. Il componente non dimostra idempotenza end-to-end #92.

## Verifica dei residui dopo #156/#159 (baseline `9def36d`)

La costruzione del cliente, il dialog unico di creazione del preventivo, il percorso a quattro passi,
le righe lavoro compatte, i token della nuova UI e il Dialog condiviso risultano già migrati.
`QuoteTypeModal` e `SubjectModal` non esistono più. Non replicare gli interventi chiusi.

Residuo mirato: l'editor rich text dei moduli del preventivo e della libreria conservava utility
cromatiche legacy, icone di 16 px con bersaglio di circa 32 px e label disponibile solo
al lettore di schermo. Ora usa `IconButton` da 44 px, token di superficie e contrasto,
label visibile collegata con `aria-labelledby`, testo editabile da 16 px, stato premuto
Grassetto/Corsivo, focus visibile e toolbar a capo senza modificare il formato dei dati.
Le conferme native per la rimozione della copia modificata, l'eliminazione di un modello e
l'uscita dalla libreria passano al Dialog condiviso, con Annulla in focus, conservazione
della bozza e ripristino del focus sull'azione o sulla riga superstite.
Regressioni mirate: `tests/rich-text-a11y.test.mjs`, `tests/browser/rich-text.spec.ts`,
`tests/browser/quote-modules.spec.ts`. I test sono sintetici e non contattano provider reali.

Restano da verificare separatamente tutte le schermate nei viewport 360/390/768/1440
in entrambi i temi e gli stati richiesti da #36, nonché l'autenticazione in coordinamento con
la 0.0.2. Le baseline pixel `tests/visual-regression` coprono oggi 390 e 1280 e
normalizzano Georgia per la riproducibilità: non costituiscono prova del font serif
effettivo. Il nuovo riferimento normativo per token e primitive è
[DESIGN-SYSTEM.md](DESIGN-SYSTEM.md), non gli alias storici della prima diagnosi.
Questo lotto non attesta la chiusura dell'epica #36.
