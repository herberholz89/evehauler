import { rename, writeFile } from 'node:fs/promises';

/** Writes a file so that a crash part-way never leaves half of it behind. */
export async function writeWhole(path: string, content: string | Uint8Array): Promise<void> {
  await writeFile(`${path}.partial`, content);
  await rename(`${path}.partial`, path);
}
