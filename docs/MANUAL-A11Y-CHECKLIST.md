# Controllo manuale accessibilità e dispositivi (#36, #51)

Cosa l'automazione (axe, Playwright, test Node) non può verificare. Usa solo dati sintetici e un account di prova. Segna esito e data su #51.

## Dispositivi e lettori di schermo
Prova su: iPhone con Safari + VoiceOver, Android con Chrome + TalkBack, desktop con NVDA o VoiceOver. Ripeti in tema chiaro e scuro.

- [ ] Login, registrazione, recupero password: etichette lette, errori annunciati (messaggio letto senza spostare il focus), pulsante «Continua con Google» ha nome.
- [ ] Cambio schermata (Home, Clienti, Preventivi, Impostazioni): titolo pagina annunciato e focus sul contenuto principale.
- [ ] Nuovo cliente: ogni campo ha etichetta e suggerimento letti; con errore, il focus va al primo campo non valido e l'errore è letto.
- [ ] Editor preventivo: stepper («Passo 2 di 4, corrente»), totale, stato di salvataggio («Salvato sul dispositivo») annunciato senza interrompere la digitazione.
- [ ] Aggiungi stanza, voci lavoro, moduli: ogni pulsante icona (Rimuovi, Duplica, Menu) ha un nome sensato.
- [ ] Ogni dialogo (eliminazione cliente/stanza, uscire senza salvare, ricaricare Myllo, nuovo preventivo, lingua PDF, copia leggera, anteprima PDF): all'apertura il lettore annuncia titolo e descrizione; il focus iniziale è dentro; Tab/Maiusc+Tab restano dentro; Esc (o gesto «Indietro» Android) chiude; il focus torna al pulsante di origine.
- [ ] Errore, annullamento, offline: messaggio annunciato («Non salvato · Riprova», banner offline), nessun messaggio ripetuto in loop.
- [ ] Toast: letti una sola volta.

## Tastiera virtuale e zoom
- [ ] iOS Safari e Android Chrome: con tastiera aperta in un campo di un dialogo («Nuovo cliente» inline, sconto), il pulsante di conferma resta raggiungibile (scorrendo il corpo del dialogo) e non è coperto.
- [ ] Zoom testo 200% (impostazione del sistema) e zoom pagina 200%: nessuna perdita di contenuto o funzione, nessuno scroll orizzontale a 320 px di larghezza.
- [ ] Orientamento orizzontale su telefono: dialoghi scorrevoli, azioni raggiungibili.

## Tastiera fisica (desktop)
- [ ] Skip link visibile al primo Tab; ordine di focus coerente con l'ordine visivo in tutte le schermate core.
- [ ] Anello di focus visibile (ocra, 3 px) su ogni controllo, anche nel tema scuro.
- [ ] Menu ⋮: frecce, Home/End, Esc riporta il focus al pulsante.

## Target, contrasto, movimento
- [ ] Target tattili da 44 px comodi con una mano (guanti sottili): Home, liste, editor, barra inferiore.
- [ ] Sole forte/luminosità alta: testo secondario e bordi dei campi leggibili (chiaro e scuro).
- [ ] Impostazioni di sistema «Riduci movimento»: nessuna animazione di dialoghi o spinner continua.
- [ ] Impostazioni «Testo in grassetto» / dimensione carattere grande: layout intatto.
