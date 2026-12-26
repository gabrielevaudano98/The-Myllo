// What a notification says. Pure, and used on the server too (api/cron/notifications.ts).

/** One thing to do, as myllo_notifications_claim (migration 0018) returns it. */
export interface DueItem {
  item: string;
  /** Italian day, with the time when there is one. */
  due: string;
  kind: 'task' | 'call';
  /** HH:MM, Italian time. */
  time?: string;
  tomorrow?: boolean;
  clientId: string;
  quoteId?: string;
  client: string;
  text?: string;
}

export interface PushMessage {
  title: string;
  body: string;
  /** Where a tap leads, inside the app. */
  url: string;
  /** A later message with the same tag takes the place of the earlier one. */
  tag: string;
  /** Seconds after which it no longer makes sense to deliver it. */
  ttl: number;
  items: DueItem[];
}

const LISTED = 3;
const cut = (text: string, max: number) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};
const what = (item: DueItem) => item.kind === 'call' ? `Richiama ${cut(item.client, 60)}` : cut(item.text ?? '', 100);
const clientUrl = (item: DueItem) => `/#/clienti/${encodeURIComponent(item.clientId)}`;

/** A task with a time speaks for itself; everything due «today» comes in one message. */
export function dueMessages(items: readonly DueItem[]): PushMessage[] {
  const timed = items.filter(item => item.time);
  const day = items.filter(item => !item.time);
  const messages = timed.map((item): PushMessage => ({
    title: `${item.tomorrow ? 'Domani alle' : 'Alle'} ${item.time}: ${what(item)}`, body: cut(item.client, 80),
    url: clientUrl(item), tag: item.item, ttl: 2 * 3600, items: [item],
  }));
  if (day.length === 1) {
    const [item] = day;
    messages.push({ title: what(item), body: item.kind === 'call' ? 'Da richiamare oggi' : `Oggi, per ${cut(item.client, 60)}`, url: clientUrl(item), tag: item.item, ttl: 12 * 3600, items: [item] });
  } else if (day.length) {
    const more = day.length - LISTED;
    messages.push({
      title: `Oggi hai ${day.length} cose da fare`,
      body: [...day.slice(0, LISTED).map(item => item.kind === 'call' ? what(item) : `${what(item)} (${cut(item.client, 40)})`), ...(more > 0 ? [more === 1 ? 'e un’altra' : `e altre ${more}`] : [])].join('\n'),
      url: '/#/attivita', tag: 'today', ttl: 12 * 3600, items: day,
    });
  }
  return messages;
}
