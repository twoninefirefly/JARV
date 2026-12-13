// Media never leaves the device unencrypted: files are encrypted here, uploaded
// as opaque bytes, and decrypted again only in the recipient's browser.
import { useEffect, useState } from 'react';
import { decryptAttachment, encryptAttachment, type IEncryptedFile } from 'matrix-encrypt-attachment';
import { BASE, mx } from './mx';

/** Encryption details of an attachment plus where its ciphertext is stored. */
export type EncryptedFile = IEncryptedFile & { url: string };

const cache = new Map<string, Promise<string>>();
// Decrypted pictures stay in memory while they are in use. Beyond this many,
// the oldest are let go so a long session does not fill the phone's memory.
const KEEP = 240;
function keep(key: string, hit: Promise<string>): void {
  cache.set(key, hit);
  if (cache.size <= KEEP) return;
  const [oldest, gone] = cache.entries().next().value!;
  cache.delete(oldest);
  void gone.then((url) => URL.revokeObjectURL(url), () => {});
}

async function download(mxc: string, thumb?: number): Promise<Blob> {
  const m = /^mxc:\/\/([^/]+)\/([^/?#]+)$/.exec(mxc);
  if (!m) throw new Error('bad media address');
  const path = thumb
    ? `/_matrix/client/v1/media/thumbnail/${m[1]}/${m[2]}?width=${thumb}&height=${thumb}&method=crop`
    : `/_matrix/client/v1/media/download/${m[1]}/${m[2]}`;
  const res = await fetch(BASE + path, { headers: { Authorization: `Bearer ${mx().getAccessToken()}` } });
  if (!res.ok) throw new Error(`media ${res.status}`);
  return res.blob();
}

/** Plain media (profile pictures) as an object URL. */
export function plainUrl(mxc: string, thumb = 192): Promise<string> {
  const key = `${mxc}#${thumb}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = download(mxc, thumb).then((b) => URL.createObjectURL(b));
    hit.catch(() => cache.delete(key));
    keep(key, hit);
  }
  return hit;
}

/** Encrypted attachment, decrypted locally, as an object URL. */
export function decryptedUrl(file: EncryptedFile, mimetype: string): Promise<string> {
  const key = file.url;
  let hit = cache.get(key);
  if (!hit) {
    hit = download(file.url)
      .then((b) => b.arrayBuffer())
      .then((buf) => decryptAttachment(buf, file))
      .then((plain) => URL.createObjectURL(new Blob([plain], { type: safeType(mimetype) })));
    hit.catch(() => cache.delete(key));
    keep(key, hit);
  }
  return hit;
}

/** A small encrypted copy that came with a photo, if it is well-formed. */
export function thumbOf(info: unknown): EncryptedFile | undefined {
  const t = (info as { thumbnail_file?: Partial<EncryptedFile> } | undefined)?.thumbnail_file;
  return t && typeof t.url === 'string' && t.url.startsWith('mxc://') && t.key && t.iv && t.hashes ? (t as EncryptedFile) : undefined;
}

/** Only let harmless types render inline; everything else becomes a download. */
function safeType(mimetype: string): string {
  return /^(image\/(png|jpeg|gif|webp|avif|heic)|audio\/|video\/)/.test(mimetype) ? mimetype : 'application/octet-stream';
}

export function useUrl(load: (() => Promise<string>) | null, dep: string | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let alive = true;
    setUrl(undefined);
    if (load && dep) load().then((u) => alive && setUrl(u), () => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dep]);
  return url;
}

export const MAX_UPLOAD = 50 * 1024 * 1024;

/**
 * Photos carry hidden data: where and when they were taken, which phone took
 * them. Redrawing the picture keeps the image and drops all of that.
 */
async function cleanPhoto(file: Blob): Promise<{ blob: Blob; w: number; h: number } | null> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return null;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.88));
    return blob ? { blob, w, h } : null;
  } catch {
    return null;
  }
}

/** A small copy for the chat, so the full photo is only fetched when it is opened. */
async function smallCopy(photo: Blob): Promise<{ blob: Blob; w: number; h: number } | null> {
  try {
    const bmp = await createImageBitmap(photo);
    const scale = Math.min(1, 560 / Math.max(bmp.width, bmp.height));
    // Not worth a second upload when the photo is small already.
    if (scale > 0.6 || photo.size < 120_000) {
      bmp.close();
      return null;
    }
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.72));
    return blob ? { blob, w, h } : null;
  } catch {
    return null;
  }
}

/** Encrypt and upload a file, returning the message content that points at it. */
export async function uploadEncrypted(file: Blob, name: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const photo = await cleanPhoto(file);
  if (photo) {
    file = photo.blob;
    // The original file name can give away the camera, the date or the sender's habits.
    name = photo.blob.type === 'image/png' ? 'Foto.png' : 'Foto.jpg';
  } else if (/^image\/(jpeg|png|webp|heic|heif|tiff)$/.test(file.type)) {
    throw new Error('Dieses Foto konnte nicht von versteckten Daten befreit werden und wurde nicht gesendet.');
  }
  if (file.size > MAX_UPLOAD) throw new Error('Die Datei ist größer als 50 MB.');
  const mimetype = file.type || 'application/octet-stream';
  const { data, info } = await encryptAttachment(await file.arrayBuffer());
  const { content_uri } = await mx().uploadContent(new Blob([data], { type: 'application/octet-stream' }), {
    type: 'application/octet-stream',
    includeFilename: false,
  });
  const msgtype = mimetype.startsWith('image/')
    ? 'm.image'
    : mimetype.startsWith('video/')
      ? 'm.video'
      : mimetype.startsWith('audio/')
        ? 'm.audio'
        : 'm.file';
  const size: Record<string, unknown> | undefined = photo ? { w: photo.w, h: photo.h } : undefined;
  // A photo meant to be seen once gets no second copy anywhere.
  const small = photo && size && !extra['de.kimbo.once'] ? await smallCopy(photo.blob) : null;
  if (small && size) {
    try {
      const enc = await encryptAttachment(await small.blob.arrayBuffer());
      const up = await mx().uploadContent(new Blob([enc.data], { type: 'application/octet-stream' }), { type: 'application/octet-stream', includeFilename: false });
      size.thumbnail_file = { ...enc.info, url: up.content_uri };
      size.thumbnail_info = { w: small.w, h: small.h, mimetype: 'image/jpeg', size: small.blob.size };
    } catch {
      // without the small copy the photo simply loads in full
    }
  }
  return {
    msgtype,
    body: name,
    info: { mimetype, size: file.size, ...size },
    file: { ...info, url: content_uri },
    ...extra,
  };
}
