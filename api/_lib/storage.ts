// S3-compatible object storage adapter (Neon Object Storage, docs/SPIKE-004-provider.md).
// Only SigV4 query presigning is needed, so it is done with node:crypto instead of
// the AWS SDK. Server only: the credentials never leave this module. Changing
// provider means changing this file and the environment variables (ADR 0013).

import { createHash, createHmac } from 'node:crypto';
import { fetchWithTimeout, DATA_API_TIMEOUT_MS } from './limits.ts';

export interface StorageConfig { accessKeyId: string; secretAccessKey: string; endpoint: string; region: string; bucket: string }

/** null when any variable is missing or the endpoint is not https: the feature is "not configured". */
export function storageConfig(env: Record<string, string | undefined> = process.env): StorageConfig | null {
  const { AWS_ACCESS_KEY_ID: accessKeyId, AWS_SECRET_ACCESS_KEY: secretAccessKey, AWS_ENDPOINT_URL_S3: endpoint, AWS_REGION: region, ATTACHMENTS_BUCKET: bucket } = env;
  if (!accessKeyId || !secretAccessKey || !endpoint?.startsWith('https://') || !region || !bucket) return null;
  return { accessKeyId, secretAccessKey, endpoint: endpoint.replace(/\/+$/, ''), region, bucket };
}

export const PUT_EXPIRES_S = 600;
export const GET_EXPIRES_S = 300;
const OBJECT_KEY = /^o\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();
const sha256Hex = (data: string) => createHash('sha256').update(data).digest('hex');

export interface PresignInput {
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE';
  url: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  expiresIn: number;
  now?: Date;
  /** Headers the caller must send with exactly these values (`host` is always signed). */
  headers?: Record<string, string>;
  query?: Record<string, string>;
}

/** AWS Signature Version 4, query-string form, unsigned payload. `url` must have a plain (unencoded) ASCII path. */
export function presignUrl({ method, url, accessKeyId, secretAccessKey, region, expiresIn, now = new Date(), headers = {}, query = {} }: PresignInput): string {
  const target = new URL(url);
  const amzDate = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const date = amzDate.slice(0, 8);
  const scope = `${date}/${region}/s3/aws4_request`;
  const signed = new Map([['host', target.host], ...Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v.trim()] as [string, string])]);
  const names = [...signed.keys()].sort();
  const params: Record<string, string> = {
    ...query,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${accessKeyId}/${scope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(expiresIn),
    'X-Amz-SignedHeaders': names.join(';'),
  };
  const canonicalQuery = Object.keys(params).map(k => [encode(k), encode(params[k])]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  const path = target.pathname.split('/').map(segment => encode(decodeURIComponent(segment))).join('/');
  const canonical = [method, path, canonicalQuery, ...names.map(n => `${n}:${signed.get(n)}`), '', names.join(';'), 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonical)].join('\n');
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, date), region), 's3'), 'aws4_request');
  return `${target.origin}${path}?${canonicalQuery}&X-Amz-Signature=${hmac(signingKey, toSign).toString('hex')}`;
}

/** Path-style object URL. Anything that is not a server-generated key is refused. */
function objectUrl(config: StorageConfig, key: string): string {
  if (!OBJECT_KEY.test(key)) throw new Error('STORAGE_KEY_INVALID');
  return `${config.endpoint}/${config.bucket}/${key}`;
}

const sign = (config: StorageConfig, method: PresignInput['method'], key: string, expiresIn: number, extra: Pick<PresignInput, 'headers' | 'query' | 'now'> = {}) =>
  presignUrl({ method, url: objectUrl(config, key), accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey, region: config.region, expiresIn, ...extra });

/**
 * PUT bound to exact size, type and SHA-256 (spike §2.1: without signing
 * content-type the storage accepts any type). The browser sets Content-Length
 * itself; `headers` are what the client has to add.
 */
export function presignPut(config: StorageConfig, key: string, object: { mime: string; bytes: number; sha256Base64: string }, now?: Date) {
  const headers = { 'Content-Type': object.mime, 'x-amz-checksum-sha256': object.sha256Base64 };
  return { url: sign(config, 'PUT', key, PUT_EXPIRES_S, { now, headers: { ...headers, 'Content-Length': String(object.bytes) } }), method: 'PUT' as const, headers, expiresIn: PUT_EXPIRES_S };
}

export function presignGet(config: StorageConfig, key: string, mime: string, now?: Date) {
  return sign(config, 'GET', key, GET_EXPIRES_S, {
    now,
    query: { 'response-content-type': mime, 'response-content-disposition': 'inline', 'response-cache-control': `private, max-age=${GET_EXPIRES_S}` },
  });
}

/** null = no such object. Any other failure throws. */
export async function headObject(config: StorageConfig, key: string): Promise<{ bytes: number; mime: string; sha256Base64: string } | null> {
  const headers = { 'x-amz-checksum-mode': 'ENABLED' };
  const response = await fetchWithTimeout(sign(config, 'HEAD', key, 60, { headers }), { method: 'HEAD', headers }, DATA_API_TIMEOUT_MS);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`storage_head_${response.status}`);
  return {
    bytes: Number(response.headers.get('content-length')),
    mime: response.headers.get('content-type') ?? '',
    sha256Base64: response.headers.get('x-amz-checksum-sha256') ?? '',
  };
}

export async function deleteObject(config: StorageConfig, key: string): Promise<void> {
  const response = await fetchWithTimeout(sign(config, 'DELETE', key, 60), { method: 'DELETE' }, DATA_API_TIMEOUT_MS);
  if (!response.ok && response.status !== 404) throw new Error(`storage_delete_${response.status}`);
}
