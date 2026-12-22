// SigV4 presigning of api/_lib/storage.ts (no AWS SDK). Synthetic credentials only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { presignUrl, presignPut, presignGet, storageConfig } from '../api/_lib/storage.ts';

const env = { AWS_ACCESS_KEY_ID: 'AKIDSYNTHETIC', AWS_SECRET_ACCESS_KEY: 'synthetic-secret', AWS_ENDPOINT_URL_S3: 'https://br-x.storage.example.invalid', AWS_REGION: 'eu-central-1', ATTACHMENTS_BUCKET: 'attachments' };
const key = 'o/00000000-0000-4000-8000-000000000001';

test('matches the published AWS example of a presigned GET', () => {
  const url = presignUrl({
    method: 'GET', url: 'https://examplebucket.s3.amazonaws.com/test.txt', region: 'us-east-1', expiresIn: 86400,
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', now: new Date('2013-05-24T00:00:00Z'), // secret-scan:ignore (dati sintetici)
  });
  assert.equal(new URL(url).searchParams.get('X-Amz-Signature'), 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404');
});

test('the PUT signature binds length, type and checksum, and expires', () => {
  const put = presignPut(storageConfig(env), key, { mime: 'image/jpeg', bytes: 1234, sha256Base64: 'c2hh' });
  const url = new URL(put.url);
  assert.equal(url.pathname, `/attachments/${key}`);
  assert.equal(url.searchParams.get('X-Amz-SignedHeaders'), 'content-length;content-type;host;x-amz-checksum-sha256');
  assert.equal(url.searchParams.get('X-Amz-Expires'), '600');
  assert.deepEqual(put.headers, { 'Content-Type': 'image/jpeg', 'x-amz-checksum-sha256': 'c2hh' });
  const other = (object) => new URL(presignPut(storageConfig(env), key, { mime: 'image/jpeg', bytes: 1234, sha256Base64: 'c2hh', ...object }, new Date(0)).url).searchParams.get('X-Amz-Signature');
  const base = other({});
  for (const change of [{ bytes: 1235 }, { mime: 'text/html' }, { sha256Base64: 'eHh4' }]) assert.notEqual(other(change), base);
  assert.ok(!put.url.includes('synthetic-secret'));
});

test('only server-generated keys can be signed', () => {
  for (const forged of ['../etc', 'o/../secret', 'o/abc', `${key}?x=1`, `userA/${key}`, '']) {
    assert.throws(() => presignGet(storageConfig(env), forged, 'image/jpeg'), /STORAGE_KEY_INVALID/, forged);
  }
  assert.equal(new URL(presignGet(storageConfig(env), key, 'image/jpeg')).searchParams.get('X-Amz-Expires'), '300');
});

test('missing or non-https configuration means "not configured"', () => {
  assert.ok(storageConfig(env));
  for (const name of Object.keys(env)) assert.equal(storageConfig({ ...env, [name]: undefined }), null, name);
  assert.equal(storageConfig({ ...env, AWS_ENDPOINT_URL_S3: 'http://insecure.invalid' }), null);
});

test('no AWS SDK is a dependency and client code never imports the server adapter', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.ok(![...Object.keys(pkg.dependencies), ...Object.keys(pkg.devDependencies)].some(name => /^@aws-sdk|^@smithy|^aws-sdk/.test(name)));
  const src = new URL('../src/', import.meta.url);
  for (const file of readdirSync(src, { recursive: true }).map(String).filter(name => /\.tsx?$/.test(name))) {
    assert.doesNotMatch(readFileSync(new URL(file, src), 'utf8'), /api\/_lib\/storage|@aws-sdk|AWS_SECRET/, file);
  }
});
