// Runtime-agnostic Web Crypto utilities (Cloudflare Workers + Node 22+)

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function fromHex(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0) throw new Error('Invalid hex string');
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = encoder.encode(a);
  const bb = encoder.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

export async function sha256Hex(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const raw =
    typeof data === 'string'
      ? encoder.encode(data)
      : data instanceof Uint8Array
      ? data
      : new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', raw as BufferSource);
  return toHex(new Uint8Array(digest));
}

export function randomIdHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return toHex(arr);
}

export async function hashPasswordPbkdf2(
  password: string,
  existingSaltHex?: string
): Promise<{ hashHex: string; saltHex: string }> {
  const saltBytes = existingSaltHex
    ? fromHex(existingSaltHex)
    : crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as BufferSource,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    hashHex: toHex(new Uint8Array(bits)),
    saltHex: toHex(saltBytes),
  };
}

export async function verifyPasswordPbkdf2(
  password: string,
  expectedHashHex: string,
  saltHex: string
): Promise<boolean> {
  if (!password || !expectedHashHex || !saltHex) return false;
  const { hashHex } = await hashPasswordPbkdf2(password, saltHex);
  return timingSafeEqualStr(hashHex, expectedHashHex);
}

export interface SignedSessionPayload {
  uid: string;
  email: string;
  orgId: string;
  iat: number;
  exp: number;
}

let volatileFallbackKey = '';
export function getRuntimeSecret(candidate?: string): string {
  const clean = String(candidate || '').trim();
  if (clean) return clean;
  if (!volatileFallbackKey) {
    volatileFallbackKey = randomIdHex(32);
  }
  return volatileFallbackKey;
}

export async function signSessionToken(
  payload: Omit<SignedSessionPayload, 'iat' | 'exp'>,
  secret: string,
  ttlSeconds = 60 * 60 * 12
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const full: SignedSessionPayload = {
    ...payload,
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerB64 = toBase64Url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(full)));
  const signingInput = `${headerB64}.${payloadB64}`;

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
  return `${signingInput}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifySessionToken(
  token: string,
  secret: string
): Promise<SignedSessionPayload | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const sigBytes = fromBase64Url(sigB64);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes as BufferSource,
      encoder.encode(signingInput)
    );
    if (!valid) return null;

    const decoded = JSON.parse(decoder.decode(fromBase64Url(payloadB64))) as SignedSessionPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!decoded.email || !decoded.uid || typeof decoded.exp !== 'number' || decoded.exp < now) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

async function deriveAesKey(secretSeed: string): Promise<CryptoKey> {
  const rawDigest = await crypto.subtle.digest('SHA-256', encoder.encode(secretSeed));
  return crypto.subtle.importKey('raw', rawDigest, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptSecretJson(data: unknown, secretSeed: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(secretSeed);
  const plaintext = encoder.encode(JSON.stringify(data));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext
  );
  return JSON.stringify({
    v: 1,
    iv: toBase64Url(iv),
    ct: toBase64Url(new Uint8Array(ciphertext)),
  });
}

export async function decryptSecretJson<T>(payload: string, secretSeed: string): Promise<T | null> {
  try {
    const parsed = JSON.parse(payload) as { v?: number; iv?: string; ct?: string };
    if (!parsed.iv || !parsed.ct) return null;
    const key = await deriveAesKey(secretSeed);
    const iv = fromBase64Url(parsed.iv);
    const ct = fromBase64Url(parsed.ct);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ct as BufferSource
    );
    return JSON.parse(decoder.decode(new Uint8Array(decrypted))) as T;
  } catch {
    return null;
  }
}

interface JwkCacheEntry {
  fetchedAt: number;
  keys: Array<JsonWebKey & { kid?: string; alg?: string }>;
}
const cfAccessCertCache = new Map<string, JwkCacheEntry>();

export interface CloudflareAccessClaims {
  email: string;
  sub: string;
  name?: string;
  aud: string[];
  iss: string;
}

export async function verifyCloudflareAccessJwt(
  token: string,
  teamDomain: string,
  expectedAud: string
): Promise<CloudflareAccessClaims | null> {
  try {
    const cleanDomain = teamDomain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const cleanAud = expectedAud.trim();
    if (!token || !cleanDomain || !cleanAud) return null;

    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(decoder.decode(fromBase64Url(headerB64))) as {
      kid?: string;
      alg?: string;
    };
    const payload = JSON.parse(decoder.decode(fromBase64Url(payloadB64))) as {
      email?: string;
      sub?: string;
      name?: string;
      aud?: string[] | string;
      iss?: string;
      exp?: number;
      nbf?: number;
    };

    if (header.alg !== 'RS256') return null;

    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp < now) return null;
    if (typeof payload.nbf === 'number' && payload.nbf > now + 60) return null;

    const audList = Array.isArray(payload.aud)
      ? payload.aud
      : typeof payload.aud === 'string'
      ? [payload.aud]
      : [];
    if (!audList.includes(cleanAud)) return null;
    if (
      payload.iss &&
      !payload.iss.toLowerCase().includes(cleanDomain.toLowerCase())
    ) {
      return null;
    }

    let cached = cfAccessCertCache.get(cleanDomain);
    if (!cached || Date.now() - cached.fetchedAt > 10 * 60_000) {
      const certsResp = await fetch(`https://${cleanDomain}/cdn-cgi/access/certs`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!certsResp.ok) return null;
      const certsJson = (await certsResp.json()) as {
        keys?: Array<JsonWebKey & { kid?: string; alg?: string }>;
      };
      cached = {
        fetchedAt: Date.now(),
        keys: Array.isArray(certsJson.keys) ? certsJson.keys : [],
      };
      cfAccessCertCache.set(cleanDomain, cached);
    }

    const candidates = header.kid
      ? cached.keys.filter((k) => k.kid === header.kid)
      : cached.keys;

    const signingInput = encoder.encode(`${headerB64}.${payloadB64}`);
    const sigBytes = fromBase64Url(sigB64);

    let verified = false;
    for (const jwk of candidates) {
      try {
        const key = await crypto.subtle.importKey(
          'jwk',
          jwk,
          { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
          false,
          ['verify']
        );
        const ok = await crypto.subtle.verify(
          'RSASSA-PKCS1-v1_5',
          key,
          sigBytes as BufferSource,
          signingInput
        );
        if (ok) {
          verified = true;
          break;
        }
      } catch {
        // try next key
      }
    }

    if (!verified || !payload.email) return null;

    return {
      email: String(payload.email).trim().toLowerCase(),
      sub: String(payload.sub || payload.email),
      name: payload.name ? String(payload.name) : undefined,
      aud: audList,
      iss: String(payload.iss || ''),
    };
  } catch {
    return null;
  }
}
