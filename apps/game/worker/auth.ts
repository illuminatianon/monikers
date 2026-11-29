import type { Env } from './types';

const COOKIE_NAME = 'monikers_session';
const MAX_AGE_SECONDS = 90 * 24 * 60 * 60; // 90 days
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function verifyPasscode(input: string, expected: string): Promise<boolean> {
  if (!expected) {
    throw new Error('APP_PASSCODE secret is not configured');
  }
  const [inputHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(input)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  return constantTimeEqual(new Uint8Array(inputHash), new Uint8Array(expectedHash));
}

export async function createSessionToken(secret: string): Promise<string> {
  if (!secret) {
    throw new Error('COOKIE_SECRET secret is not configured');
  }
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = toBase64Url(nonceBytes);
  const issuedAt = Math.floor(Date.now() / 1000);

  const payload = toBase64Url(encoder.encode(JSON.stringify({ v: 1, iat: issuedAt, n: nonce })));
  const key = await importHmacKey(secret);
  const sigBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  const signature = toBase64Url(new Uint8Array(sigBuffer));
  return `${payload}.${signature}`;
}

export async function verifySessionToken(token: string, secret: string): Promise<boolean> {
  if (!secret || !token || !token.includes('.')) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  if (!payload || !signature) return false;

  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(signature);
    const validSig = await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(payload));
    if (!validSig) return false;

    const parsed = JSON.parse(decoder.decode(fromBase64Url(payload))) as {
      v?: number;
      iat?: number;
    };
    if (parsed.v !== 1 || typeof parsed.iat !== 'number') return false;

    const now = Math.floor(Date.now() / 1000);
    if (now - parsed.iat > MAX_AGE_SECONDS) return false;
    return true;
  } catch {
    return false;
  }
}

export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get('Cookie');
  if (!header) return {};
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export async function isAuthenticated(request: Request, env: Env): Promise<boolean> {
  const cookies = parseCookies(request);
  const token = cookies[COOKIE_NAME];
  if (!token) return false;
  return verifySessionToken(token, env.COOKIE_SECRET);
}

export function buildSessionCookie(request: Request, token: string): string {
  const url = new URL(request.url);
  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  const directives = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${MAX_AGE_SECONDS}`,
  ];
  if (!isLocal && url.protocol === 'https:') {
    directives.push('Secure');
  }
  return directives.join('; ');
}
