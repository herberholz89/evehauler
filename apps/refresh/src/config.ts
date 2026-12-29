export type Config = { dataDir: string; siteUrl: string } & (
  | { store: 'folder' }
  | { store: 'r2'; r2: { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string } }
);

export function readConfig(env: Record<string, string | undefined>): Config {
  const need = (name: string): string => {
    const value = env[name];
    if (!value) throw new Error(`${name} is not set`);
    return value;
  };
  const dataDir = env['DATA_DIR'] || './data';
  if (env['STORE'] === 'folder') return { store: 'folder', dataDir, siteUrl: env['SITE_URL'] || 'http://localhost' };
  if (env['STORE'] !== 'r2') throw new Error('STORE must be "folder" or "r2"');
  return {
    store: 'r2',
    dataDir,
    siteUrl: need('SITE_URL'),
    r2: {
      endpoint: need('R2_ENDPOINT'),
      bucket: need('R2_BUCKET'),
      accessKeyId: need('R2_ACCESS_KEY_ID'),
      secretAccessKey: need('R2_SECRET_ACCESS_KEY'),
    },
  };
}
