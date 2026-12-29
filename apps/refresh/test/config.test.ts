import { describe, expect, test } from 'vitest';
import { readConfig } from '../src/config.ts';

const r2 = {
  STORE: 'r2',
  DATA_DIR: '/data',
  SITE_URL: 'https://site.example',
  R2_ENDPOINT: 'https://account.example',
  R2_BUCKET: 'prices',
  R2_ACCESS_KEY_ID: 'id',
  R2_SECRET_ACCESS_KEY: 'secret',
};

test('a folder needs no other settings', () => {
  expect(readConfig({ STORE: 'folder' })).toEqual({ store: 'folder', dataDir: './data', siteUrl: 'http://localhost' });
});
test('R2 settings are read', () => {
  expect(readConfig(r2)).toEqual({
    store: 'r2',
    dataDir: '/data',
    siteUrl: 'https://site.example',
    r2: { endpoint: 'https://account.example', bucket: 'prices', accessKeyId: 'id', secretAccessKey: 'secret' },
  });
});
describe('problems are named without showing any values', () => {
  test.each(['SITE_URL', 'R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'])('%s', (name) => {
    expect(() => readConfig({ ...r2, [name]: '' })).toThrow(`${name} is not set`);
  });
  test('STORE', () => {
    expect(() => readConfig({})).toThrow('STORE must be "folder" or "r2"');
  });
});
