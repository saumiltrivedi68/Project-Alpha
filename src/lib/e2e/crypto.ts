import sodium from 'libsodium-wrappers-sumo';

/*
 * End-to-end encryption for private messages, using libsodium only. Nothing
 * here is home-made cryptography: each function is one libsodium primitive.
 *
 *   Messages:  crypto_box (X25519 key agreement, XSalsa20-Poly1305). Sender
 *              and recipient derive the same shared key, so both can read a
 *              message; anyone else, the server included, cannot. Any change
 *              to the ciphertext makes decryption fail.
 *   Files:     a fresh random key per file, crypto_secretbox. The key travels
 *              inside the encrypted message.
 *   Backup:    the private key is wrapped with crypto_secretbox under a key
 *              derived from the person's passphrase with Argon2id and a random
 *              salt. Only the wrapped copy is ever stored on the server.
 *
 * Everything is base64 (libsodium's URL-safe variant, no padding) for storage.
 */

export async function ready(): Promise<typeof sodium> {
  await sodium.ready;
  return sodium;
}

export interface KeyPair {
  publicKey: string;
  secretKey: string;
}

/** Argon2id settings: 3 passes over 64 MiB. Stored with each backup, so they can be raised later. */
export const KDF = { opsLimit: 3, memLimit: 64 * 1024 * 1024 } as const;

/** A passphrase shorter than this is refused. */
export const MIN_PASSPHRASE = 12;

export interface KeyBackup {
  publicKey: string;
  wrappedKey: string;
  nonce: string;
  salt: string;
  opsLimit: number;
  memLimit: number;
}

export interface Sealed {
  ciphertext: string;
  nonce: string;
}

const b64 = (bytes: Uint8Array) => sodium.to_base64(bytes);
const unb64 = (text: string) => sodium.from_base64(text);

export async function generateKeyPair(): Promise<KeyPair> {
  await sodium.ready;
  const pair = sodium.crypto_box_keypair();
  return { publicKey: b64(pair.publicKey), secretKey: b64(pair.privateKey) };
}

/** The public key that belongs to a secret key, to check a key unlocked from a backup. */
export async function publicKeyOf(secretKey: string): Promise<string> {
  await sodium.ready;
  return b64(sodium.crypto_scalarmult_base(unb64(secretKey)));
}

export async function encrypt(plaintext: string, theirPublicKey: string, mySecretKey: string): Promise<Sealed> {
  await sodium.ready;
  const nonce = sodium.randombytes_buf(sodium.crypto_box_NONCEBYTES);
  const ciphertext = sodium.crypto_box_easy(sodium.from_string(plaintext), nonce, unb64(theirPublicKey), unb64(mySecretKey));
  return { ciphertext: b64(ciphertext), nonce: b64(nonce) };
}

/** The plaintext, or null if the keys are wrong or the message was changed. */
export async function decrypt(sealed: Sealed, theirPublicKey: string, mySecretKey: string): Promise<string | null> {
  await sodium.ready;
  try {
    const opened = sodium.crypto_box_open_easy(unb64(sealed.ciphertext), unb64(sealed.nonce), unb64(theirPublicKey), unb64(mySecretKey));
    return sodium.to_string(opened);
  } catch {
    return null;
  }
}

export async function encryptFile(bytes: Uint8Array): Promise<{ data: Uint8Array; key: string; nonce: string }> {
  await sodium.ready;
  const key = sodium.crypto_secretbox_keygen();
  const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
  return { data: sodium.crypto_secretbox_easy(bytes, nonce, key), key: b64(key), nonce: b64(nonce) };
}

export async function decryptFile(data: Uint8Array, key: string, nonce: string): Promise<Uint8Array | null> {
  await sodium.ready;
  try {
    return sodium.crypto_secretbox_open_easy(data, unb64(nonce), unb64(key));
  } catch {
    return null;
  }
}

async function passphraseKey(passphrase: string, salt: Uint8Array, opsLimit: number, memLimit: number): Promise<Uint8Array> {
  await sodium.ready;
  return sodium.crypto_pwhash(
    sodium.crypto_secretbox_KEYBYTES,
    passphrase.normalize('NFKC'),
    salt,
    opsLimit,
    memLimit,
    sodium.crypto_pwhash_ALG_ARGON2ID13,
  );
}

/** Wraps a secret key with a passphrase, for the server to keep. */
export async function wrapSecretKey(pair: KeyPair, passphrase: string, kdf: { opsLimit: number; memLimit: number } = KDF): Promise<KeyBackup> {
  await sodium.ready;
  const salt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
  const key = await passphraseKey(passphrase, salt, kdf.opsLimit, kdf.memLimit);
  const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
  const wrapped = sodium.crypto_secretbox_easy(unb64(pair.secretKey), nonce, key);
  sodium.memzero(key);
  return { publicKey: pair.publicKey, wrappedKey: b64(wrapped), nonce: b64(nonce), salt: b64(salt), opsLimit: kdf.opsLimit, memLimit: kdf.memLimit };
}

/** The key pair from a backup, or null if the passphrase is wrong or the backup was changed. */
export async function unwrapSecretKey(backup: KeyBackup, passphrase: string): Promise<KeyPair | null> {
  await sodium.ready;
  const key = await passphraseKey(passphrase, unb64(backup.salt), backup.opsLimit, backup.memLimit);
  try {
    const secret = sodium.crypto_secretbox_open_easy(unb64(backup.wrappedKey), unb64(backup.nonce), key);
    const pair = { publicKey: b64(sodium.crypto_scalarmult_base(secret)), secretKey: b64(secret) };
    // A backup whose public key does not match what it unlocks has been tampered with.
    return pair.publicKey === backup.publicKey ? pair : null;
  } catch {
    return null;
  } finally {
    sodium.memzero(key);
  }
}

/**
 * A safety code for a conversation: the same 12 digits on both phones when
 * both people have each other's real keys. If the server swapped a key, the
 * codes differ. Order does not matter.
 */
export async function safetyCode(publicKeyA: string, publicKeyB: string): Promise<string> {
  await sodium.ready;
  const [first, second] = [publicKeyA, publicKeyB].sort();
  const hash = sodium.crypto_generichash(16, sodium.from_string(`sangam-safety-v1:${first}:${second}`), null);
  let digits = '';
  for (let i = 0; i < 6; i++) digits += String(((hash[2 * i] << 8) | hash[2 * i + 1]) % 100).padStart(2, '0');
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}
