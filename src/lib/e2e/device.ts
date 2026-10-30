import type { KeyPair } from './crypto';

/*
 * This device's copy of the private key, and the keys of people messaged
 * before, kept in the browser's own storage for this site. The private key
 * leaves this device only wrapped with the passphrase (see crypto.ts).
 * Storage can be unavailable (private browsing, blocked site data), so every
 * call copes with that.
 */

const keyName = (owner: string) => `sangam.e2e.v1.key.${owner}`;
const seenName = (owner: string) => `sangam.e2e.v1.seen.${owner}`;

function read(name: string): string | null {
  try {
    return window.localStorage.getItem(name);
  } catch {
    return null;
  }
}
function write(name: string, value: string | null): boolean {
  try {
    if (value === null) window.localStorage.removeItem(name);
    else window.localStorage.setItem(name, value);
    return true;
  } catch {
    return false;
  }
}

export function loadDeviceKey(owner: string): KeyPair | null {
  const raw = read(keyName(owner));
  if (!raw) return null;
  try {
    const k = JSON.parse(raw) as KeyPair;
    return typeof k.publicKey === 'string' && typeof k.secretKey === 'string' ? k : null;
  } catch {
    return null;
  }
}

/** False when this browser will not keep it, so the person needs the passphrase each visit. */
export function saveDeviceKey(owner: string, pair: KeyPair): boolean {
  return write(keyName(owner), JSON.stringify(pair));
}

export function forgetDeviceKey(owner: string): void {
  write(keyName(owner), null);
}

/** Keys seen before, per person, to notice when one changes. */
export function seenKeys(owner: string): Record<string, string> {
  try {
    return JSON.parse(read(seenName(owner)) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

export function rememberKey(owner: string, memberId: string, publicKey: string): void {
  write(seenName(owner), JSON.stringify({ ...seenKeys(owner), [memberId]: publicKey }));
}
