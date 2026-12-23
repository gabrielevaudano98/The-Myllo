# Documenti legali di Myllo (bozze)

Bozze per le prove interne. **Non sono approvate da un avvocato** e non vanno usate con clienti reali.
Myllo è solo un software: non vende i lavori, non fa da intermediario e non è parte dei contratti fra
l'impresa e il suo cliente.

| Documento | Per chi | Dove |
| --- | --- | --- |
| Informativa della pagina cliente | cliente dell'impresa | `src/public/privacy.ts` (mostrata nella pagina) |
| Accordo sul trattamento dei dati | impresa | `src/legal/dataAgreement.ts` (mostrato e accettato nell'app) |
| Diritto di recesso, modulo, inizio anticipato | cliente privato | `src/legal/withdrawal.ts` (stampato nel PDF) |
| [Registro dei trattamenti](REGISTRO-TRATTAMENTI.md) | interno | questa cartella |
| [Procedura per le violazioni dei dati](PROCEDURA-VIOLAZIONI.md) | interno | questa cartella |
| [Informativa per gli utenti di Myllo](INFORMATIVA-UTENTI.md) | chi ha un account | questa cartella, non ancora pubblicata |
| [Condizioni d'uso](CONDIZIONI-USO.md) | chi ha un account | questa cartella, non ancora pubblicate |

## Prima dei clienti reali

- [ ] Dati di chi gestisce Myllo (nome o società, indirizzo, P. IVA, email) nei testi segnati «da completare».
- [ ] Approvazione di un avvocato per tutti i testi di questa tabella.
- [ ] Vercel Pro: il piano Hobby non ammette uso commerciale. Va bene solo per prove interne con dati inventati.
- [ ] Accordi sul trattamento con Neon, Vercel, Resend e Google archiviati.
- [ ] Chiave a pagamento per la traduzione (API Gemini), oppure traduzione spenta.
- [ ] Migrazione 0013 applicata in produzione, poi variabili della pagina cliente.
- [ ] Informativa e condizioni pubblicate e collegate dalla registrazione.

## Cambiare un testo

Ogni modifica richiede una versione nuova (`PRIVACY_VERSION`, `AGREEMENT_VERSION`). Con una versione nuova
dell'accordo l'app chiede di nuovo l'accettazione al Titolare prima del prossimo link.
