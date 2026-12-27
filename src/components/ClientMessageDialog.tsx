import React, { useState } from 'react';
import { Mail, MessageCircle } from 'lucide-react';
import { buttonClass, Dialog, TextAreaField } from '../../components/ui';
import { mailtoMessage, type MessageId, type ReadyMessage } from '../domain/clientMessages';
import { whatsappUrl } from '../services/shareLinks';

/** «Scrivi»: a ready text to correct, then WhatsApp or the email app opens with it. Mounted only while open. */
export const ClientMessageDialog: React.FC<{ name: string; phone?: string; email?: string; messages: readonly ReadyMessage[]; onClose: () => void }> = ({ name, phone, email, messages, onClose }) => {
  const [chosen, setChosen] = useState<MessageId>(messages[0].id);
  // What was written is kept for each message: trying another one loses nothing.
  const [texts, setTexts] = useState<Partial<Record<MessageId, string>>>({});
  const message = messages.find(item => item.id === chosen) ?? messages[0];
  const text = texts[message.id] ?? message.text;
  return <Dialog open onClose={onClose} variant="sheet" title="Scrivi un messaggio" description={name}
    footer={<>
      {email && <a className={buttonClass(phone ? 'outline' : 'primary')} href={mailtoMessage(email, message.subject, text)} onClick={onClose}><Mail aria-hidden="true" size={18} />Email</a>}
      {phone && <a className={buttonClass('primary')} href={whatsappUrl(phone, text.trim())} target="_blank" rel="noopener noreferrer" onClick={onClose}><MessageCircle aria-hidden="true" size={18} />WhatsApp</a>}
    </>}>
    <div className="client-message">
      <div role="group" aria-label="Messaggi pronti" className="filter-chips">
        {messages.map(item => <button key={item.id} type="button" className="filter-chip" aria-pressed={item.id === message.id} onClick={() => setChosen(item.id)}>{item.label}</button>)}
      </div>
      <TextAreaField label="Testo" rows={7} value={text} placeholder="Scrivi il messaggio" onChange={event => setTexts(all => ({ ...all, [message.id]: event.target.value }))} />
      <p className="client-message__hint">Puoi correggerlo. Parte solo quando lo invii tu dall’app che si apre.</p>
    </div>
  </Dialog>;
};
