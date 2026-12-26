// «Salva in rubrica»: a contact file (vCard 3.0) the phone opens in its address book. Pure.
import type { ClientInfo } from '../../types';

const escape = (value: string | undefined) => (value ?? '').trim().replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');

export function clientCard(info: ClientInfo): string {
  const name = escape(info.name);
  const place = [info.address, info.city, info.province, info.zip].some(value => value?.trim());
  return [
    'BEGIN:VCARD', 'VERSION:3.0', `N:;${name};;;`, `FN:${name}`,
    ...(info.phone?.trim() ? [`TEL;TYPE=CELL:${info.phone.replace(/[^\d+]/g, '')}`] : []),
    ...(info.email?.trim() ? [`EMAIL:${escape(info.email)}`] : []),
    ...(place ? [`ADR;TYPE=HOME:;;${escape(info.address)};${escape(info.city)};${escape(info.province)};${escape(info.zip)};Italia`] : []),
    'END:VCARD', '',
  ].join('\r\n');
}

/** A file name every system accepts. */
export const cardFileName = (name: string): string =>
  `${name.normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'cliente'}.vcf`;
