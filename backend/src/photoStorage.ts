import { createHash } from 'crypto';

/**
 * Stores the original of a submitted photograph in the private Azure container `originals`.
 *
 * Nothing here makes a photograph public. The resized public copies are made when a reviewer
 * approves it in the archive. The database row points to both.
 *
 * File names and ids follow the image archive (jamesburk/tms-image-archive), so a photograph
 * that is already there is recognised instead of being stored twice.
 */

const ID_SPACE = '6f0c2f0e7d0b5a539d0e1a7f5f1c2b10';
const TIMEOUT_MS = 60_000;

export interface PhotoType { ext: string; mime: string }
export interface StoredPhoto { id: string; sha256: string; key: string; mime: string; size: number; width: number | null; height: number | null }

export class PhotoStorageError extends Error {}

/** The kind of image, from its first bytes and not from its name. Null when it is not one we accept. */
export function photoType(data: Buffer): PhotoType | null {
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (data.length > 24 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (data.length > 16 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

/** Width and height as stored in the file. Null when they cannot be read: they are only informative. */
export function photoSize(data: Buffer, type: PhotoType): { width: number | null; height: number | null } {
  try {
    if (type.ext === 'png') return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
    if (type.ext === 'jpg') {
      for (let at = 2; at + 9 < data.length;) {
        if (data[at] !== 0xff) break;
        const marker = data[at + 1];
        if (marker === 0xff) { at += 1; continue; }
        // SOF markers hold the size. C4, C8 and CC are other things.
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
        }
        at += 2 + data.readUInt16BE(at + 2);
      }
    }
  } catch { /* a truncated header */ }
  return { width: null, height: null };
}

/** uuid5 of the file's SHA-256 in the image archive's namespace. */
export function assetId(sha256: string): string {
  const hash = createHash('sha1').update(Buffer.from(ID_SPACE, 'hex')).update(sha256, 'utf8').digest().subarray(0, 16);
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  return hash.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

function settings(): { base: string; sas: string } | null {
  const account = process.env.IMAGE_STORAGE_ACCOUNT?.trim();
  const sas = process.env.IMAGE_ORIGINALS_SAS?.trim().replace(/^IMAGE_ORIGINALS_SAS=/, '').replace(/^"|"$/g, '').replace(/^\?/, '');
  const base = process.env.IMAGE_STORAGE_URL?.trim() || (account ? `https://${account}.blob.core.windows.net` : '');
  return base && sas ? { base, sas } : null;
}

export const photoStorageReady = (): boolean => settings() !== null;

/** Store one original. Throws PhotoStorageError, whose message never holds the address, because the address holds the token. */
export async function storeOriginal(data: Buffer, type: PhotoType): Promise<StoredPhoto> {
  const target = settings();
  if (!target) throw new PhotoStorageError('photo storage is not set up');
  const sha256 = createHash('sha256').update(data).digest('hex');
  const key = `${sha256.slice(0, 2)}/${sha256}.${type.ext}`;
  let status = 0, reason = '';
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 500 * 2 ** attempt));
    try {
      const response = await fetch(`${target.base}/originals/${key}?${target.sas}`, {
        method: 'PUT',
        headers: { 'x-ms-blob-type': 'BlockBlob', 'x-ms-version': '2021-08-06', 'Content-Type': type.mime, 'If-None-Match': '*' },
        body: new Uint8Array(data),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      reason = response.headers.get('x-ms-error-code') || '';
      await response.arrayBuffer();
    } catch (error) {
      status = 0;
      reason = error instanceof Error ? error.name : 'unknown';
    }
    // The token may add files and not replace them. Azure says so with 409, or with 403 and this code: it is already stored.
    if (status === 201 || status === 409 || (status === 403 && reason === 'UnauthorizedBlobOverwrite')) {
      return { id: assetId(sha256), sha256, key, mime: type.mime, size: data.length, ...photoSize(data, type) };
    }
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) break;
  }
  throw new PhotoStorageError(`photo storage answered ${status || 'nothing'} ${reason}`.trim());
}
