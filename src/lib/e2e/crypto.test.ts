import { describe, expect, it } from 'vitest';
import * as X from './crypto';

const TEXT = 'Gate 2 at 6. Bring the wristbands — 400 of them.';

describe('messages', () => {
  it('encrypt then decrypt works, for the recipient and for the sender', async () => {
    const a = await X.generateKeyPair();
    const b = await X.generateKeyPair();
    const sealed = await X.encrypt(TEXT, b.publicKey, a.secretKey);
    expect(await X.decrypt(sealed, a.publicKey, b.secretKey)).toBe(TEXT);
    // The sender can read their own sent message too.
    expect(await X.decrypt(sealed, b.publicKey, a.secretKey)).toBe(TEXT);
  });

  it('the ciphertext does not contain the text, and the same text encrypts differently each time', async () => {
    const a = await X.generateKeyPair();
    const b = await X.generateKeyPair();
    const one = await X.encrypt(TEXT, b.publicKey, a.secretKey);
    const two = await X.encrypt(TEXT, b.publicKey, a.secretKey);
    expect(one.ciphertext).not.toContain('Gate');
    expect(Buffer.from(one.ciphertext, 'base64url').toString('latin1')).not.toContain('wristbands');
    expect(one.ciphertext).not.toBe(two.ciphertext);
    expect(one.nonce).not.toBe(two.nonce);
  });

  it('the wrong key fails', async () => {
    const a = await X.generateKeyPair();
    const b = await X.generateKeyPair();
    const eve = await X.generateKeyPair();
    const sealed = await X.encrypt(TEXT, b.publicKey, a.secretKey);
    expect(await X.decrypt(sealed, a.publicKey, eve.secretKey)).toBeNull();
    expect(await X.decrypt(sealed, eve.publicKey, b.secretKey)).toBeNull();
  });

  it('a tampered message fails', async () => {
    const a = await X.generateKeyPair();
    const b = await X.generateKeyPair();
    const sealed = await X.encrypt(TEXT, b.publicKey, a.secretKey);
    const bytes = Buffer.from(sealed.ciphertext, 'base64url');
    for (const at of [0, 20, bytes.length - 1]) {
      const changed = Buffer.from(bytes);
      changed[at] ^= 1;
      expect(await X.decrypt({ ...sealed, ciphertext: changed.toString('base64url') }, a.publicKey, b.secretKey)).toBeNull();
    }
    const otherNonce = (await X.encrypt('x', b.publicKey, a.secretKey)).nonce;
    expect(await X.decrypt({ ...sealed, nonce: otherNonce }, a.publicKey, b.secretKey)).toBeNull();
    expect(await X.decrypt({ ...sealed, ciphertext: sealed.ciphertext.slice(0, -4) }, a.publicKey, b.secretKey)).toBeNull();
  });
});

describe('files', () => {
  it('a file round-trips, and fails with the wrong key or a changed byte', async () => {
    const bytes = new Uint8Array(5000).map((_, i) => i % 251);
    const sealed = await X.encryptFile(bytes);
    expect(Array.from(sealed.data.slice(0, 32))).not.toEqual(Array.from(bytes.slice(0, 32)));
    expect(await X.decryptFile(sealed.data, sealed.key, sealed.nonce)).toEqual(bytes);
    const other = await X.encryptFile(bytes);
    expect(await X.decryptFile(sealed.data, other.key, sealed.nonce)).toBeNull();
    const changed = new Uint8Array(sealed.data);
    changed[100] ^= 1;
    expect(await X.decryptFile(changed, sealed.key, sealed.nonce)).toBeNull();
  });
});

describe('key backup', () => {
  // Small settings keep the test quick; the app uses X.KDF.
  const FAST = { opsLimit: 1, memLimit: 8 * 1024 * 1024 };

  it('wraps with a passphrase and unwraps with the same one only', async () => {
    const pair = await X.generateKeyPair();
    const backup = await X.wrapSecretKey(pair, 'correct horse battery staple', FAST);
    expect(JSON.stringify(backup)).not.toContain(pair.secretKey);
    expect(await X.unwrapSecretKey(backup, 'correct horse battery staple')).toEqual(pair);
    expect(await X.unwrapSecretKey(backup, 'correct horse battery stapler')).toBeNull();
  });

  it('a different salt each time, so the same passphrase gives a different wrapping', async () => {
    const pair = await X.generateKeyPair();
    const one = await X.wrapSecretKey(pair, 'same passphrase here', FAST);
    const two = await X.wrapSecretKey(pair, 'same passphrase here', FAST);
    expect(one.salt).not.toBe(two.salt);
    expect(one.wrappedKey).not.toBe(two.wrappedKey);
  });

  it('refuses a backup whose public key was swapped', async () => {
    const pair = await X.generateKeyPair();
    const other = await X.generateKeyPair();
    const backup = await X.wrapSecretKey(pair, 'a long passphrase', FAST);
    expect(await X.unwrapSecretKey({ ...backup, publicKey: other.publicKey }, 'a long passphrase')).toBeNull();
  });

  it('uses Argon2id with the stated settings by default', async () => {
    const pair = await X.generateKeyPair();
    const backup = await X.wrapSecretKey(pair, 'a long passphrase');
    expect(backup).toMatchObject({ opsLimit: 3, memLimit: 64 * 1024 * 1024 });
    expect(await X.publicKeyOf(pair.secretKey)).toBe(pair.publicKey);
  }, 20000);
});

describe('safety codes', () => {
  it('match on both sides and change when a key is swapped', async () => {
    const a = await X.generateKeyPair();
    const b = await X.generateKeyPair();
    const eve = await X.generateKeyPair();
    const code = await X.safetyCode(a.publicKey, b.publicKey);
    expect(code).toMatch(/^\d{4} \d{4} \d{4}$/);
    expect(await X.safetyCode(b.publicKey, a.publicKey)).toBe(code);
    expect(await X.safetyCode(a.publicKey, eve.publicKey)).not.toBe(code);
  });
});
