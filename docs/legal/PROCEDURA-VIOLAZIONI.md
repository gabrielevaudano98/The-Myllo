# Procedura per le violazioni dei dati (GDPR artt. 33 e 34), bozza

Vale per perdita, accesso, modifica o diffusione non autorizzata di dati personali. Responsabile interno: chi
gestisce Myllo (**nome e recapito da completare**).

## 1. Subito

1. Annotare data e ora in cui si è saputo del problema: da qui partono i termini.
2. Fermare la causa: spegnere la pagina cliente, revocare link o chiavi, bloccare l'accesso
   ([RUNBOOK-OBSERVABILITY](../RUNBOOK-OBSERVABILITY.md), [ROLLBACK](../ROLLBACK.md)).
3. Conservare le prove (log, orari, versioni) senza copiare dati dei clienti fuori dai sistemi.

## 2. Valutare

- Quali dati, quante persone, quali imprese?
- I dati erano leggibili o solo impronte?
- Quale danno possibile: truffe, contatti indesiderati, perdita di documenti?

## 3. Avvisare

| Caso | Chi avvisa | Chi riceve | Quando |
| --- | --- | --- | --- |
| Dati dei clienti delle imprese (Myllo è responsabile) | Myllo | ogni impresa coinvolta | senza ingiustificato ritardo; obiettivo interno 24 ore |
| Gli stessi dati, se c'è un rischio per le persone | l'impresa, titolare | Garante | entro 72 ore da quando lo sa |
| Dati degli utenti di Myllo (Myllo è titolare), se c'è un rischio | Myllo | Garante | entro 72 ore da quando lo sa |
| Rischio elevato per le persone | il titolare | persone coinvolte | senza ingiustificato ritardo |

La notifica al Garante si fa dal servizio online su garanteprivacy.it. Se mancano informazioni si invia
prima quello che si sa e poi si integra.

## 4. Testo per le imprese

> Il [data e ora] abbiamo scoperto [che cosa]. Riguarda [dati] di circa [numero] persone della tua impresa.
> Abbiamo [misure prese]. Le conseguenze possibili sono [quali]. Tu sei il titolare di questi dati: valuta se
> avvisare il Garante entro 72 ore e se avvisare i clienti. Per domande: [contatto].

## 5. Registro

Ogni violazione va annotata, anche se non si notifica: fatti, effetti, decisione e motivo, misure prese.
Il registro si tiene fuori da questo repository e non contiene i dati violati.
