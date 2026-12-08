/**
 * User templates as a file: a zip (".pstemplates") with templates.json and the image blobs.
 * Imported templates get new ids so they never overwrite existing ones.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { newId } from '@/core/ids';
import type { UserTemplateRecord } from './model';

export const TEMPLATES_FILE_EXT = '.pstemplates';
const MANIFEST = 'templates.json';
const FORMAT = 'poststudio-templates';

interface ManifestAsset {
  meta: UserTemplateRecord['assets'][number]['meta'];
  file: string;
}
type ManifestRecord = Omit<UserTemplateRecord, 'assets' | 'thumbnail'> & {
  assets: ManifestAsset[];
  thumbnail: { file: string; type: string } | null;
};

export async function exportTemplatesFile(recs: UserTemplateRecord[]): Promise<Blob> {
  const files: Zippable = {};
  const manifest: ManifestRecord[] = [];
  for (const rec of recs) {
    const assets: ManifestAsset[] = [];
    for (const a of rec.assets) {
      const file = `assets/${rec.id}/${a.meta.id}`;
      files[file] = [new Uint8Array(await a.blob.arrayBuffer()), { level: 0 }];
      assets.push({ meta: a.meta, file });
    }
    let thumbnail: ManifestRecord['thumbnail'] = null;
    if (rec.thumbnail) {
      const file = `thumbs/${rec.id}`;
      files[file] = [new Uint8Array(await rec.thumbnail.arrayBuffer()), { level: 0 }];
      thumbnail = { file, type: rec.thumbnail.type || 'image/jpeg' };
    }
    manifest.push({ ...rec, assets, thumbnail });
  }
  files[MANIFEST] = strToU8(JSON.stringify({ format: FORMAT, version: 1, templates: manifest }));
  return new Blob([zipSync(files) as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

/** Parse a templates file. Throws on anything that is not one. */
export async function importTemplatesFile(file: Blob, now = Date.now()): Promise<UserTemplateRecord[]> {
  const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const raw = entries[MANIFEST];
  if (!raw) throw new Error('Not a templates file');
  const data = JSON.parse(strFromU8(raw)) as { format?: string; templates?: ManifestRecord[] };
  if (data.format !== FORMAT || !Array.isArray(data.templates)) throw new Error('Not a templates file');
  return data.templates
    .filter((r) => r && typeof r.name === 'string' && Array.isArray(r.layers) && Array.isArray(r.rootIds))
    .map((r) => {
      const blobOf = (path: string, type: string) => {
        const bytes = entries[path];
        return bytes ? new Blob([bytes as Uint8Array<ArrayBuffer>], { type }) : null;
      };
      const assets = (r.assets ?? []).flatMap((a) => {
        const blob = blobOf(a.file, a.meta.mime);
        return blob ? [{ meta: a.meta, blob }] : [];
      });
      return {
        ...r,
        id: newId('tpl'),
        version: 1 as const,
        createdAt: now,
        updatedAt: now,
        slots: Array.isArray(r.slots) ? r.slots : [],
        assets,
        thumbnail: r.thumbnail ? blobOf(r.thumbnail.file, r.thumbnail.type) : null,
      };
    });
}
