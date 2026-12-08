// A folder that stands in for the site's private image storage (R2) in the local preview.
// Opt-in with LOCAL_COVERS=1 so the preview can show saved covers and their small copies; files go to .sites-runtime/covers/.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

export function createLocalBucket(folder = '.sites-runtime/covers') {
  const file = key => path.join(folder, createHash('sha256').update(key).digest('hex'));
  const meta = async key => JSON.parse(await readFile(file(key) + '.json', 'utf8').catch(() => 'null'));
  return {
    head: meta,
    async get(key) {
      const info = await meta(key);
      if (!info) return null;
      const bytes = await readFile(file(key));
      return { ...info, body: new Blob([bytes]).stream() };
    },
    async put(key, body, { onlyIf, httpMetadata } = {}) {
      if (onlyIf?.etagDoesNotMatch === '*' && await meta(key)) return null;
      await mkdir(folder, { recursive: true });
      await writeFile(file(key), Buffer.from(body instanceof ArrayBuffer ? new Uint8Array(body) : body));
      await writeFile(file(key) + '.json', JSON.stringify({ key, httpMetadata }));
      return {};
    },
  };
}
