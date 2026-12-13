// Opening the app with a fingerprint or face instead of typing the code.
//
// The device's own check (Touch ID, Face ID, Android's fingerprint) hands this
// app a secret that only comes out after a successful check. That secret locks
// away the code. Nothing about the fingerprint itself ever reaches the app.

const KEY = 'kimbo.bio';
type Stored = { v: 1; id: string; salt: string; iv: string; ct: string };

const b64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
const raw = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function stored(): Stored | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return s?.v === 1 ? s : null;
  } catch {
    return null;
  }
}

export const bioOn = (): boolean => stored() !== null;

export function bioOff(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing kept, nothing to remove
  }
}

export async function bioAvailable(): Promise<boolean> {
  try {
    return Boolean(window.PublicKeyCredential) && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

async function keyFrom(secret: BufferSource): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('kimbo-bio-v1') },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

type PrfOut = { prf?: { enabled?: boolean; results?: { first?: BufferSource } } };

async function secretFor(id: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>): Promise<BufferSource | null> {
  const got = (await navigator.credentials.get({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      allowCredentials: [{ type: 'public-key', id }],
      userVerification: 'required',
      timeout: 60_000,
      extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
    },
  })) as PublicKeyCredential | null;
  return (got?.getClientExtensionResults() as PrfOut | undefined)?.prf?.results?.first ?? null;
}

/** Tie the code to the device's fingerprint or face check. 'unsupported' where the device cannot keep such a secret. */
export async function bioEnable(pin: string, appName: string): Promise<'ok' | 'unsupported' | 'cancelled'> {
  try {
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const made = (await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: appName },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: appName, displayName: appName },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        timeout: 60_000,
        extensions: { prf: { eval: { first: salt } } } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
    if (!made) return 'cancelled';
    const ext = made.getClientExtensionResults() as PrfOut;
    if (!ext.prf?.enabled && !ext.prf?.results?.first) return 'unsupported';
    const id = new Uint8Array(made.rawId);
    // Some devices hand the secret out right away, others only on the next check.
    const secret = ext.prf.results?.first ?? (await secretFor(id, salt));
    if (!secret) return 'unsupported';
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(secret), new TextEncoder().encode(pin));
    localStorage.setItem(KEY, JSON.stringify({ v: 1, id: b64(id), salt: b64(salt), iv: b64(iv), ct: b64(new Uint8Array(ct)) } satisfies Stored));
    return 'ok';
  } catch (e) {
    return e instanceof DOMException && e.name === 'NotSupportedError' ? 'unsupported' : 'cancelled';
  }
}

/** Ask for the fingerprint or face and hand back the code it guards. */
export async function bioCode(): Promise<string | null> {
  const s = stored();
  if (!s) return null;
  try {
    const secret = await secretFor(raw(s.id), raw(s.salt));
    if (!secret) return null;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw(s.iv) }, await keyFrom(secret), raw(s.ct));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}
