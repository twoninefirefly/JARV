// Preview stand-in for uploads and downloads: files never leave the page.
import { useEffect, useState } from 'react';

export type EncryptedFile = { url: string };

export const plainUrl = (mxc: string): Promise<string> => Promise.resolve(mxc);
export const decryptedUrl = (file: EncryptedFile): Promise<string> => Promise.resolve(file.url);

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

export async function uploadEncrypted(file: Blob, name: string, extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  if (file.size > MAX_UPLOAD) throw new Error('Die Datei ist größer als 50 MB.');
  const mimetype = file.type || 'application/octet-stream';
  const msgtype = mimetype.startsWith('image/') ? 'm.image' : mimetype.startsWith('video/') ? 'm.video' : mimetype.startsWith('audio/') ? 'm.audio' : 'm.file';
  let size: { w: number; h: number } | undefined;
  if (msgtype === 'm.image') {
    try {
      const bmp = await createImageBitmap(file);
      size = { w: bmp.width, h: bmp.height };
      bmp.close();
      name = 'Foto.jpg';
    } catch {
      /* shown in the default shape */
    }
  }
  await new Promise((r) => setTimeout(r, 500));
  return { msgtype, body: name, info: { mimetype, size: file.size, ...size }, file: { url: URL.createObjectURL(file) }, ...extra };
}

export const thumbOf = (_info: unknown): EncryptedFile | undefined => undefined;
