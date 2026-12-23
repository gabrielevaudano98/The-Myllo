// Right of withdrawal printed in the PDF of a private customer (Codice del consumo artt. 49, 52-57; model
// instructions and form of Allegato I). Italian for Italian documents, English for every other language.
// DRAFT: a lawyer must approve the wording. The 14 days become 30 when the contract follows a visit to the
// customer's home that they did not ask for: the app tells the company, this text covers the usual case.
export interface WithdrawalText {
  title: string;
  before: string;
  paragraphs: string[];
  formTitle: string;
  formIntro: string;
  formFields: string[];
  earlyTitle: string;
  early: string;
  signature: string;
}

export function withdrawalText(lang: string, company: { name: string; address: string; email: string }, quoteRef: string): WithdrawalText {
  const recipient = [company.name, company.address, company.email].filter(Boolean).join(', ');
  if (lang !== 'it') return {
    title: 'Right of withdrawal',
    before: 'Before signing, read the information on the right of withdrawal on the next page.',
    paragraphs: [
      'You have the right to withdraw from the contract within 14 days without giving any reason. The withdrawal period expires 14 days after the day the contract is concluded.',
      `To withdraw, inform ${recipient} with an unequivocal statement, for example a letter or an email. You may use the form below, but it is not mandatory. It is enough to send the communication before the period expires.`,
      'Effects of withdrawal. The payments received from you will be reimbursed without undue delay and in any event within 14 days from the day the company receives your communication, using the same means of payment unless agreed otherwise, at no cost to you.',
      'If you asked for the work to begin during the withdrawal period, you pay an amount proportionate to what has already been carried out.',
    ],
    formTitle: 'Withdrawal form',
    formIntro: `To ${recipient}. I hereby give notice that I withdraw from the contract relating to quote no. ${quoteRef}.`,
    formFields: ['Concluded on', 'Name of the consumer', 'Address of the consumer', 'Date', 'Signature (only if this form is on paper)'],
    earlyTitle: 'Only if you want the work to start straight away',
    early: 'I expressly ask for the work to begin during the withdrawal period. I know that I will lose the right of withdrawal once the contract has been fully performed.',
    signature: 'Date and signature',
  };
  return {
    title: 'Diritto di recesso',
    before: 'Prima di firmare leggi le informazioni sul diritto di recesso, nella pagina seguente.',
    paragraphs: [
      'Hai il diritto di recedere dal contratto, senza indicare le ragioni, entro 14 giorni. Il periodo di recesso scade dopo 14 giorni dal giorno della conclusione del contratto.',
      `Per recedere, informa ${recipient}, con una dichiarazione esplicita, per esempio una lettera o un’email. Puoi usare il modulo qui sotto, ma non è obbligatorio. Basta inviare la comunicazione prima della scadenza.`,
      'Effetti del recesso. Ti saranno rimborsati i pagamenti effettuati, senza ritardo e comunque entro 14 giorni da quando l’impresa riceve la comunicazione, con lo stesso mezzo di pagamento salvo diverso accordo e senza costi per te.',
      'Se hai chiesto di iniziare i lavori durante il periodo di recesso, paghi un importo proporzionale a quanto già eseguito.',
    ],
    formTitle: 'Modulo di recesso',
    formIntro: `A ${recipient}. Con la presente comunico il recesso dal contratto relativo al preventivo n. ${quoteRef}.`,
    formFields: ['Concluso il', 'Nome del consumatore', 'Indirizzo del consumatore', 'Data', 'Firma (solo se il modulo è su carta)'],
    earlyTitle: 'Solo se vuoi iniziare subito i lavori',
    early: 'Chiedo espressamente che i lavori inizino durante il periodo di recesso. So che perderò il diritto di recesso quando il contratto sarà stato eseguito interamente.',
    signature: 'Data e firma',
  };
}
