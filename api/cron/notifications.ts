// Notifications on the devices for tasks and calls that are due (migration 0018). Started every 15
// minutes from 5 to 22, Italian time (vercel.json, `schedules`), and protected by CRON_SECRET.
//
// The Vercel Hobby plan starts a schedule at most every 15 minutes, up to 15 minutes late: two runs can be
// 30 minutes apart. A task with a time is therefore announced up to LEAD_MINUTES early, never late. On a
// plan with one run per minute, set the schedule to `* 5-22 * * *` and LEAD_MINUTES to 1.
//
// The database decides what is due and hands out each item once. Texts are encrypted for the device
// (RFC 8291): the push service of the browser does not read them. Nothing personal is logged.
import * as webpush from 'web-push';
import { isCronCall, maintenanceCall, type CronRequest, type CronResponse } from '../_lib/cron.ts';
import { errorReason } from '../_lib/errorReason.ts';
import { fetchWithTimeout } from '../_lib/limits.ts';
import { dueMessages, type DueItem, type PushMessage } from '../../src/domain/notifications.ts';
import { createLogger, newRequestId } from '../../src/services/logger.ts';

export const LEAD_MINUTES = 30;
const PARALLEL = 10;
const PUSH_TIMEOUT_MS = 8_000;

interface Device { id: string; endpoint: string; p256dh: string; auth: string }
interface Person { user: string; items: DueItem[]; devices: Device[] }
interface Vapid { subject: string; publicKey: string; privateKey: string }

/** `gone` = the browser removed the subscription. A refused key (403) is our mistake and must not cost people their devices. */
async function send(device: Device, message: PushMessage, vapid: Vapid): Promise<'sent' | 'gone' | 'failed'> {
  try {
    const { title, body, url, tag } = message;
    const request = webpush.generateRequestDetails(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify({ title, body, url, tag }),
      { vapidDetails: vapid, TTL: message.ttl, urgency: 'high' },
    );
    const response = await fetchWithTimeout(request.endpoint, {
      method: 'POST', headers: request.headers as Record<string, string>, body: new Uint8Array(request.body as Buffer), redirect: 'error',
    }, PUSH_TIMEOUT_MS);
    if (response.ok) return 'sent';
    return [404, 410].includes(response.status) ? 'gone' : 'failed';
  } catch { return 'failed'; }
}

export default async function handler(req: CronRequest, res: CronResponse) {
  const log = createLogger({ context: { route: 'cron-notifications', requestId: newRequestId() } });
  res.setHeader?.('Cache-Control', 'no-store');
  const { CRON_SECRET: secret, MAINTENANCE_DATABASE_URL: databaseUrl, VITE_PUSH_PUBLIC_KEY: publicKey, PUSH_PRIVATE_KEY: privateKey } = process.env;
  // Schedules run on preview deployments too: only production writes to people.
  if (!secret || !databaseUrl || !publicKey || !privateKey || (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production')) {
    res.status(503).json({ status: 'not_configured' });
    return;
  }
  if (!isCronCall(req, secret)) {
    res.status(401).json({ status: 'unauthorized' });
    return;
  }
  try {
    const people = await maintenanceCall(databaseUrl, 'SELECT public.myllo_notifications_claim($1) AS r', [LEAD_MINUTES]) as Person[] | null;
    if (!Array.isArray(people)) {
      res.status(503).json({ status: 'unavailable' });
      return;
    }
    const vapid: Vapid = { subject: process.env.PUBLIC_APP_URL || 'https://myllo.tyave.com', publicKey, privateKey };
    const jobs = people.flatMap(({ user, items, devices }) => dueMessages(items).map(message => ({ user, message, devices: devices ?? [] })));
    const gone = new Set<string>();
    const retry: { user: string; item: string; due: string }[] = [];
    let sent = 0;
    for (let i = 0; i < jobs.length; i += PARALLEL) {
      await Promise.all(jobs.slice(i, i + PARALLEL).map(async ({ user, message, devices }) => {
        const results = await Promise.all(devices.map(async device => {
          const result = await send(device, message, vapid);
          if (result === 'gone') gone.add(device.id);
          return result;
        }));
        if (results.includes('sent')) sent++;
        // No device got it, and at least one may still answer: the next run tries again.
        else if (results.includes('failed')) retry.push(...message.items.map(({ item, due }) => ({ user, item, due })));
      }));
    }
    if (gone.size || retry.length) await maintenanceCall(databaseUrl, 'SELECT public.myllo_notifications_done($1::jsonb, $2::jsonb) AS r', [JSON.stringify([...gone]), JSON.stringify(retry)]);
    const summary = { sent, gone: gone.size, retry: retry.length };
    if (jobs.length) log.warn('notifications_done', summary);
    res.status(200).json({ status: 'ok', ...summary });
  } catch (error) {
    log.error('notifications_failed', { error: errorReason(error) });
    res.status(502).json({ status: 'failed' });
  }
}
