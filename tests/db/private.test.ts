import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as X from '../../src/lib/e2e/crypto';
import { type Fest, setupFest, U } from './harness';

/** Rules from 0007_private_messages.sql, with real libsodium encryption. */

let f: Fest;
const keys: Record<string, X.KeyPair> = {};
const SECRET = 'Sponsor wants out. Do not tell the team until Friday.';
const WORDS = ['Sponsor', 'Friday', 'team'];
let messageId: string;

const send = (from: string, to: string, sealed: X.Sealed, overrides: Partial<Record<'sender_key' | 'recipient_key' | 'sender_member_id', string>> = {}) =>
  f.as(from, () =>
    f.q(
      `insert into private_messages (space_id, sender_member_id, recipient_member_id, sender_key, recipient_key, nonce, ciphertext)
       values ($1, $2, $3, $4, $5, $6, $7) returning id`,
      [
        f.space,
        overrides.sender_member_id ?? f.mid[from],
        f.mid[to],
        overrides.sender_key ?? keys[from].publicKey,
        overrides.recipient_key ?? keys[to]?.publicKey ?? keys[from].publicKey,
        sealed.nonce,
        sealed.ciphertext,
      ],
    ),
  );

beforeAll(async () => {
  f = await setupFest();
  for (const u of [U.MA, U.MB, U.HA]) {
    keys[u] = await X.generateKeyPair();
    await f.as(u, () => f.q('insert into user_public_keys (user_id, public_key) values ($1, $2)', [u, keys[u].publicKey]));
  }
});

afterAll(async () => {
  await f.db.close();
});

describe('sending and reading', () => {
  it('stores only ciphertext, and the recipient can decrypt it', async () => {
    const sealed = await X.encrypt(SECRET, keys[U.MB].publicKey, keys[U.MA].secretKey);
    [{ id: messageId }] = await send(U.MA, U.MB, sealed);
    const [row] = await f.as(U.MB, () => f.q('select * from private_messages where id = $1', [messageId]));
    expect(await X.decrypt({ ciphertext: row.ciphertext, nonce: row.nonce }, row.sender_key, keys[U.MB].secretKey)).toBe(SECRET);
  });

  it('a database dump of the messages and alerts contains no readable text', async () => {
    const dump = JSON.stringify([
      ...(await f.q('select * from private_messages')),
      ...(await f.q('select * from notifications')),
    ]);
    for (const word of WORDS) expect(dump).not.toContain(word);
    const alert = (await f.q(`select title, body from notifications where kind = 'message'`))[0];
    expect(alert).toEqual({ title: 'New message', body: null });
  });

  it('nobody but the two people can read the conversation: not the coordinator, not their heads', async () => {
    for (const u of [U.C, U.HA, U.SA, U.HB, U.OUT]) {
      expect(await f.as(u, () => f.q('select id from private_messages'))).toEqual([]);
    }
    expect(await f.as(U.MA, () => f.q('select id from private_messages'))).toHaveLength(1);
  });

  it('even someone with the row cannot decrypt it with their own key', async () => {
    const [row] = await f.q('select * from private_messages where id = $1', [messageId]);
    expect(await X.decrypt({ ciphertext: row.ciphertext, nonce: row.nonce }, row.sender_key, keys[U.HA].secretKey)).toBeNull();
  });
});

describe('rules on sending', () => {
  it('cannot send as someone else', async () => {
    const sealed = await X.encrypt('x', keys[U.MB].publicKey, keys[U.HA].secretKey);
    // No RETURNING, so only the rule on sending is tested, not the rule on reading.
    await expect(
      f.as(U.HA, () =>
        f.q(
          `insert into private_messages (space_id, sender_member_id, recipient_member_id, sender_key, recipient_key, nonce, ciphertext)
           values ($1, $2, $3, $4, $5, $6, $7)`,
          [f.space, f.mid[U.MA], f.mid[U.MB], keys[U.HA].publicKey, keys[U.MB].publicKey, sealed.nonce, sealed.ciphertext],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('must use the sender’s own current key and the recipient’s current key', async () => {
    const eve = await X.generateKeyPair();
    const sealed = await X.encrypt('x', keys[U.MB].publicKey, keys[U.MA].secretKey);
    await expect(send(U.MA, U.MB, sealed, { sender_key: eve.publicKey })).rejects.toThrow(/your encryption key has changed/);
    await expect(send(U.MA, U.MB, sealed, { recipient_key: eve.publicKey })).rejects.toThrow(/their encryption key has changed/);
  });

  it('cannot message someone who has not turned it on, or someone outside the space', async () => {
    const sealed = await X.encrypt('x', keys[U.MA].publicKey, keys[U.MA].secretKey);
    await expect(send(U.MA, U.SA, sealed)).rejects.toThrow(/not turned on private messages/);
    await expect(
      f.as(U.MA, () =>
        f.q(
          `insert into private_messages (space_id, sender_member_id, recipient_member_id, sender_key, recipient_key, nonce, ciphertext)
           values ($1, $2, gen_random_uuid(), $3, $3, $4, $5)`,
          [f.space, f.mid[U.MA], keys[U.MA].publicKey, sealed.nonce, sealed.ciphertext],
        ),
      ),
    ).rejects.toThrow(/foreign key|not turned on/);
  });

  it('messages cannot be edited, and only the sender can delete one', async () => {
    await expect(f.as(U.MA, () => f.q(`update private_messages set ciphertext = 'x' where id = $1`, [messageId]))).rejects.toThrow(/permission denied/);
    expect(await f.as(U.MB, () => f.q('delete from private_messages where id = $1 returning id', [messageId]))).toEqual([]);
    const sealed = await X.encrypt('unsend me', keys[U.MB].publicKey, keys[U.MA].secretKey);
    const [{ id }] = await send(U.MA, U.MB, sealed);
    expect(await f.as(U.MA, () => f.q('delete from private_messages where id = $1 returning id', [id]))).toHaveLength(1);
  });

  it('sends at most one "New message" alert per sender per hour', async () => {
    for (let i = 0; i < 3; i++) await send(U.MA, U.MB, await X.encrypt(`ping ${i}`, keys[U.MB].publicKey, keys[U.MA].secretKey));
    expect(await f.q(`select id from notifications where kind = 'message' and member_id = $1`, [f.mid[U.MB]])).toHaveLength(1);
  });

  it('the server sets the time, not the sender', async () => {
    const sealed = await X.encrypt('x', keys[U.MB].publicKey, keys[U.MA].secretKey);
    const [row] = await f.as(U.MA, () =>
      f.q(
        `insert into private_messages (space_id, sender_member_id, recipient_member_id, sender_key, recipient_key, nonce, ciphertext, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, '2020-01-01') returning created_at`,
        [f.space, f.mid[U.MA], f.mid[U.MB], keys[U.MA].publicKey, keys[U.MB].publicKey, sealed.nonce, sealed.ciphertext],
      ),
    );
    expect(new Date(row.created_at).getFullYear()).toBeGreaterThan(2020);
  });
});

describe('keys', () => {
  it('a public key is visible to people in a shared space only', async () => {
    expect(await f.as(U.MB, () => f.q('select public_key from user_public_keys where user_id = $1', [U.MA]))).toHaveLength(1);
    expect(await f.as(U.OUT, () => f.q('select public_key from user_public_keys where user_id = $1', [U.MA]))).toEqual([]);
  });

  it('nobody can set or change someone else’s public key', async () => {
    const eve = await X.generateKeyPair();
    await expect(f.as(U.HA, () => f.q('insert into user_public_keys (user_id, public_key) values ($1, $2)', [U.SA, eve.publicKey]))).rejects.toThrow(/row-level security/);
    expect(await f.as(U.HA, () => f.q('update user_public_keys set public_key = $2 where user_id = $1 returning user_id', [U.MA, eve.publicKey]))).toEqual([]);
    expect((await f.q('select public_key from user_public_keys where user_id = $1', [U.MA]))[0].public_key).toBe(keys[U.MA].publicKey);
  });

  it('a key backup is readable only by its owner, and holds no usable key', async () => {
    const backup = await X.wrapSecretKey(keys[U.MA], 'a very long passphrase', { opsLimit: 1, memLimit: 8 * 1024 * 1024 });
    await f.as(U.MA, () =>
      f.q(
        'insert into user_key_backups (user_id, public_key, wrapped_key, nonce, salt, ops_limit, mem_limit) values ($1, $2, $3, $4, $5, $6, $7)',
        [U.MA, backup.publicKey, backup.wrappedKey, backup.nonce, backup.salt, backup.opsLimit, backup.memLimit],
      ),
    );
    for (const u of [U.MB, U.C, U.HA]) expect(await f.as(u, () => f.q('select * from user_key_backups'))).toEqual([]);
    const [row] = await f.as(U.MA, () => f.q('select * from user_key_backups'));
    expect(JSON.stringify(row)).not.toContain(keys[U.MA].secretKey);
    expect(
      await X.unwrapSecretKey(
        { publicKey: row.public_key, wrappedKey: row.wrapped_key, nonce: row.nonce, salt: row.salt, opsLimit: row.ops_limit, memLimit: Number(row.mem_limit) },
        'a very long passphrase',
      ),
    ).toEqual(keys[U.MA]);
  });

  it('rejects malformed keys', async () => {
    await expect(f.as(U.SA, () => f.q('insert into user_public_keys (user_id, public_key) values ($1, $2)', [U.SA, 'not a key']))).rejects.toThrow(/key_b64/);
  });
});

describe('read markers', () => {
  it('are private to each person', async () => {
    await f.as(U.MB, () => f.q('insert into private_reads (member_id, other_member_id, space_id) values ($1, $2, $3)', [f.mid[U.MB], f.mid[U.MA], f.space]));
    expect(await f.as(U.MA, () => f.q('select * from private_reads'))).toEqual([]);
    await expect(
      f.as(U.MA, () => f.q('insert into private_reads (member_id, other_member_id, space_id) values ($1, $2, $3)', [f.mid[U.MB], f.mid[U.HA], f.space])),
    ).rejects.toThrow(/row-level security/);
  });
});

describe('encrypted files', () => {
  const path = (from: string, to: string) => `dm/${f.space}/${f.mid[from]}/${f.mid[to]}/file-1`;
  it('only the sender can upload, and only the two people can download', async () => {
    await f.as(U.MA, () => f.q(`insert into storage.objects (bucket_id, name) values ('private-files', $1)`, [path(U.MA, U.MB)]));
    await expect(f.as(U.HA, () => f.q(`insert into storage.objects (bucket_id, name) values ('private-files', $1)`, [path(U.MA, U.MB).replace('file-1', 'file-2')]))).rejects.toThrow(/row-level security/);
    // The recipient cannot put files in the sender's name either.
    await expect(f.as(U.MB, () => f.q(`insert into storage.objects (bucket_id, name) values ('private-files', $1)`, [path(U.MA, U.MB).replace('file-1', 'file-3')]))).rejects.toThrow(/row-level security/);
    expect(await f.as(U.MB, () => f.q('select id from storage.objects where name = $1', [path(U.MA, U.MB)]))).toHaveLength(1);
    for (const u of [U.HA, U.C, U.SA]) expect(await f.as(u, () => f.q('select id from storage.objects where name = $1', [path(U.MA, U.MB)]))).toEqual([]);
    expect(await f.as(U.MB, () => f.q('delete from storage.objects where name = $1 returning id', [path(U.MA, U.MB)]))).toEqual([]);
  });
});
