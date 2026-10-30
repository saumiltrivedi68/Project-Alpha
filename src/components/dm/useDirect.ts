'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditOutcome } from '@/lib/edits';
import type { KeyBackup, KeyPair } from '@/lib/e2e/crypto';
import { forgetDeviceKey, loadDeviceKey, rememberKey, saveDeviceKey, seenKeys } from '@/lib/e2e/device';
import { decodePayload, DM_FILE_LIMIT, DM_TEXT_LIMIT, type DmFile, encodePayload } from '@/lib/e2e/payload';
import type { SpaceSnapshot } from '@/lib/snapshot';
import { createClient } from '@/lib/supabase/client';

/** libsodium is large, so it loads only once private messages are in use. */
const crypto = () => import('@/lib/e2e/crypto');

/** What the server holds for one message: nothing readable. */
export interface CipherRow {
  id: string;
  senderMemberId: string;
  recipientMemberId: string;
  senderKey: string;
  recipientKey: string;
  nonce: string;
  ciphertext: string;
  createdAt: string;
}

export interface DirectMessage {
  id: string;
  otherMemberId: string;
  mine: boolean;
  createdAt: string;
  /** Null when it cannot be read on this key. */
  text: string | null;
  file: DmFile | null;
  /** Why it cannot be read. */
  problem: 'earlier-key' | 'unreadable' | null;
}

/** loading → setup (no key anywhere) | unlock (a backup exists, this device has no key) → ready. */
export type KeyState = 'loading' | 'setup' | 'unlock' | 'ready' | 'error';

export interface DirectApi {
  keyState: KeyState;
  loadError: string | null;
  /** Whether this browser keeps the key between visits. */
  remembered: boolean;
  keyOf(memberId: string): string | null;
  /** True when someone's key differs from the one seen before: compare safety codes. */
  keyChanged(memberId: string): boolean;
  acceptKey(memberId: string): void;
  conversations: { memberId: string; last: DirectMessage | null; unread: number }[];
  unreadTotal: number;
  messages(memberId: string): DirectMessage[];
  /** The raw rows, to show what the server stores. */
  rows(memberId: string): CipherRow[];
  setUp(passphrase: string): Promise<EditOutcome>;
  unlock(passphrase: string): Promise<EditOutcome>;
  startOver(passphrase: string): Promise<EditOutcome>;
  send(memberId: string, text: string, file: File | null): Promise<EditOutcome>;
  remove(id: string): Promise<EditOutcome>;
  markRead(memberId: string): void;
  openFile(file: DmFile): Promise<string | null>;
  safetyCode(memberId: string): Promise<string | null>;
}

const OFFLINE: EditOutcome = { ok: false, error: 'Could not reach the server. Check your connection and try again.' };

type Row = Record<string, any>;
const toRow = (r: Row): CipherRow => ({
  id: r.id,
  senderMemberId: r.sender_member_id,
  recipientMemberId: r.recipient_member_id,
  senderKey: r.sender_key,
  recipientKey: r.recipient_key,
  nonce: r.nonce,
  ciphertext: r.ciphertext,
  createdAt: r.created_at,
});

// ---------------------------------------------------------------- the demo's pretend server

interface DemoWorld {
  keys: Map<string, string>;
  backups: Map<string, KeyBackup>;
  devices: Map<string, KeyPair>;
  rows: CipherRow[];
  files: Map<string, Uint8Array>;
  reads: Map<string, string>;
}

/** The passphrase for the sample person whose key is not on this device. */
export const DEMO_PASSPHRASE = 'stage left stage right';
/** In the sample, this person has a backup but no key on this device; the coordinator has no key at all. */
export const DEMO_LOCKED = 'kabir';

async function buildDemoWorld(s: SpaceSnapshot): Promise<DemoWorld> {
  const X = await crypto();
  const world: DemoWorld = { keys: new Map(), backups: new Map(), devices: new Map(), rows: [], files: new Map(), reads: new Map() };
  for (const m of s.members) {
    if (m.role === 'coordinator') continue;
    const pair = await X.generateKeyPair();
    world.keys.set(m.id, pair.publicKey);
    // Light settings for this one made-up backup, so the sample does not stall every page load;
    // real keys are always wrapped with the full Argon2id settings (crypto.KDF).
    if (m.id === DEMO_LOCKED) world.backups.set(m.id, await X.wrapSecretKey(pair, DEMO_PASSPHRASE, { opsLimit: 1, memLimit: 8 * 1024 * 1024 }));
    else world.devices.set(m.id, pair);
  }
  const at = (minutesAgo: number) => new Date(Date.parse(`${s.today}T12:00:00+05:30`) - minutesAgo * 60000).toISOString();
  const say = async (from: string, to: string, text: string, minutesAgo: number) => {
    const sender = world.devices.get(from)!;
    const sealed = await X.encrypt(encodePayload({ text, file: null }), world.keys.get(to)!, sender.secretKey);
    world.rows.push({
      id: `dm-${world.rows.length + 1}`,
      senderMemberId: from,
      recipientMemberId: to,
      senderKey: sender.publicKey,
      recipientKey: world.keys.get(to)!,
      ...sealed,
      createdAt: at(minutesAgo),
    });
  };
  await say('pooja', 'dhruv', 'The barricade vendor finally called. They can do 40, not 60.', 180);
  await say('dhruv', 'pooja', 'Take the 40. I will ask Tanvi about borrowing the rest from the sports office.', 172);
  await say('pooja', 'dhruv', 'Also, between us, Siddharth has been covering two shifts. He looks wiped out.', 95);
  await say('tanvi', 'dhruv', 'Can we talk about the pyro sign-off before the heads meeting? Not in the group.', 60);
  world.reads.set('dhruv:pooja', at(170));
  return world;
}

// ---------------------------------------------------------------- the hook

export function useDirect(snapshot: SpaceSnapshot): DirectApi {
  const demo = snapshot.demo;
  const spaceId = snapshot.space.id;
  const me = snapshot.me;
  // Keys belong to a person, not to a space; the demo has no signed-in user, so it keys by member.
  const owner = demo ? `demo:${me.id}` : (me.userId ?? '');
  const membersRef = useRef(snapshot.members);
  membersRef.current = snapshot.members;
  const snapRef = useRef(snapshot);
  snapRef.current = snapshot;

  const [keyState, setKeyState] = useState<KeyState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [remembered, setRemembered] = useState(true);
  const [pair, setPair] = useState<KeyPair | null>(null);
  const [backup, setBackup] = useState<KeyBackup | null>(null);
  const [keys, setKeys] = useState<Map<string, string>>(new Map());
  const [rows, setRows] = useState<CipherRow[]>([]);
  const [reads, setReads] = useState<Map<string, string>>(new Map());
  const [opened, setOpened] = useState<Map<string, DirectMessage>>(new Map());
  const [seen, setSeen] = useState<Record<string, string>>({});
  const world = useRef<Promise<DemoWorld> | null>(null);

  // ---------------------------------------------------------------- load
  const load = useCallback(async () => {
    try {
      if (demo) {
        world.current ??= buildDemoWorld(snapRef.current);
        const w = await world.current;
        setKeys(new Map(w.keys));
        setBackup(w.backups.get(me.id) ?? null);
        setRows(w.rows.filter((r) => r.senderMemberId === me.id || r.recipientMemberId === me.id));
        setReads(new Map([...w.reads].filter(([k]) => k.startsWith(`${me.id}:`)).map(([k, v]) => [k.split(':')[1], v])));
        const device = w.devices.get(me.id) ?? null;
        setPair(device);
        setKeyState(device ? 'ready' : w.backups.has(me.id) ? 'unlock' : 'setup');
        return;
      }
      const supabase = createClient();
      const userIds = membersRef.current.map((m) => m.userId).filter((u): u is string => !!u);
      const [k, b, m, r] = await Promise.all([
        supabase.from('user_public_keys').select('user_id, public_key').in('user_id', userIds),
        supabase.from('user_key_backups').select('public_key, wrapped_key, nonce, salt, ops_limit, mem_limit').maybeSingle(),
        supabase
          .from('private_messages')
          .select('id, sender_member_id, recipient_member_id, sender_key, recipient_key, nonce, ciphertext, created_at')
          .eq('space_id', spaceId)
          .order('created_at'),
        supabase.from('private_reads').select('other_member_id, last_read_at').eq('space_id', spaceId),
      ]);
      if (k.error || b.error || m.error || r.error) throw new Error('load');
      const byUser = new Map((k.data ?? []).map((x) => [x.user_id as string, x.public_key as string]));
      setKeys(new Map(membersRef.current.filter((x) => x.userId && byUser.has(x.userId)).map((x) => [x.id, byUser.get(x.userId!)!])));
      const bk = b.data
        ? { publicKey: b.data.public_key, wrappedKey: b.data.wrapped_key, nonce: b.data.nonce, salt: b.data.salt, opsLimit: b.data.ops_limit, memLimit: Number(b.data.mem_limit) }
        : null;
      setBackup(bk);
      setRows((m.data ?? []).map(toRow));
      setReads(new Map((r.data ?? []).map((x) => [x.other_member_id as string, x.last_read_at as string])));
      const mine = me.userId ? byUser.get(me.userId) : undefined;
      const device = loadDeviceKey(owner);
      if (device && mine === device.publicKey) {
        setPair(device);
        setKeyState('ready');
      } else {
        // A key on this device that no longer matches (they started over elsewhere) is of no use.
        if (device) forgetDeviceKey(owner);
        setPair(null);
        setKeyState(bk ? 'unlock' : 'setup');
      }
      setLoadError(null);
    } catch {
      setLoadError('Private messages could not be loaded. Refresh to try again.');
      setKeyState('error');
    }
  }, [demo, me.id, me.userId, owner, spaceId]);

  useEffect(() => {
    setKeyState('loading');
    setOpened(new Map());
    setSeen(seenKeys(owner));
    void load();
    // Reload when the viewer changes (the demo's "Viewing as"), not on every edit.
  }, [owner]);

  useEffect(() => {
    if (demo) return;
    const supabase = createClient();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void load(), 250);
    };
    const channel = supabase
      .channel(`dm-${spaceId}-${me.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'private_messages', filter: `space_id=eq.${spaceId}` }, soon)
      .subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [demo, load, me.id, spaceId]);

  // ---------------------------------------------------------------- decrypt what is new
  useEffect(() => {
    if (!pair) return;
    const todo = rows.filter((r) => !opened.has(r.id));
    if (todo.length === 0) return;
    let live = true;
    void (async () => {
      const X = await crypto();
      const next = new Map(opened);
      for (const r of todo) {
        const mine = r.senderMemberId === me.id;
        const other = mine ? r.recipientMemberId : r.senderMemberId;
        const myKeyThen = mine ? r.senderKey : r.recipientKey;
        let msg: DirectMessage = { id: r.id, otherMemberId: other, mine, createdAt: r.createdAt, text: null, file: null, problem: null };
        if (myKeyThen !== pair.publicKey) {
          msg = { ...msg, problem: 'earlier-key' };
        } else {
          const plain = await X.decrypt(r, mine ? r.recipientKey : r.senderKey, pair.secretKey);
          const payload = plain === null ? null : decodePayload(plain);
          msg = payload ? { ...msg, text: payload.text, file: payload.file } : { ...msg, problem: 'unreadable' };
        }
        next.set(r.id, msg);
      }
      if (live) setOpened(next);
    })();
    return () => {
      live = false;
    };
  }, [rows, pair, me.id, opened]);

  // ---------------------------------------------------------------- keys
  const publish = useCallback(
    async (fresh: KeyPair, passphrase: string): Promise<EditOutcome> => {
      const X = await crypto();
      const wrapped = await X.wrapSecretKey(fresh, passphrase);
      if (demo) {
        const w = await world.current!;
        w.keys.set(me.id, fresh.publicKey);
        w.backups.set(me.id, wrapped);
        w.devices.set(me.id, fresh);
      } else {
        const supabase = createClient();
        const uid = me.userId!;
        const b = await supabase.from('user_key_backups').upsert({
          user_id: uid,
          public_key: wrapped.publicKey,
          wrapped_key: wrapped.wrappedKey,
          nonce: wrapped.nonce,
          salt: wrapped.salt,
          ops_limit: wrapped.opsLimit,
          mem_limit: wrapped.memLimit,
        });
        if (b.error) return { ok: false, error: 'Your key could not be saved. Try again.' };
        const k = await supabase.from('user_public_keys').upsert({ user_id: uid, public_key: fresh.publicKey });
        if (k.error) return { ok: false, error: 'Your key could not be saved. Try again.' };
      }
      setRemembered(saveDeviceKey(owner, fresh));
      setPair(fresh);
      setBackup(wrapped);
      setKeys((prev) => new Map(prev).set(me.id, fresh.publicKey));
      setOpened(new Map());
      setKeyState('ready');
      return { ok: true };
    },
    [demo, me.id, me.userId, owner],
  );

  const checkPassphrase = (p: string): EditOutcome | null =>
    p.length < 12 ? { ok: false, error: 'Use at least 12 characters. A few unrelated words are easy to remember and hard to guess.' } : null;

  const setUp = useCallback(
    async (passphrase: string): Promise<EditOutcome> => {
      const bad = checkPassphrase(passphrase);
      if (bad) return bad;
      try {
        const X = await crypto();
        return await publish(await X.generateKeyPair(), passphrase);
      } catch {
        return OFFLINE;
      }
    },
    [publish],
  );

  const unlock = useCallback(
    async (passphrase: string): Promise<EditOutcome> => {
      if (!backup) return { ok: false, error: 'There is no saved key to unlock.' };
      const X = await crypto();
      const unlocked = await X.unwrapSecretKey(backup, passphrase);
      if (!unlocked) return { ok: false, error: 'That passphrase does not unlock your key. Check it and try again.' };
      if (demo) (await world.current!).devices.set(me.id, unlocked);
      setRemembered(saveDeviceKey(owner, unlocked));
      setPair(unlocked);
      setOpened(new Map());
      setKeyState('ready');
      return { ok: true };
    },
    [backup, demo, me.id, owner],
  );

  const startOver = useCallback(
    async (passphrase: string): Promise<EditOutcome> => {
      forgetDeviceKey(owner);
      return setUp(passphrase);
    },
    [owner, setUp],
  );

  // ---------------------------------------------------------------- messages
  const send = useCallback(
    async (memberId: string, text: string, file: File | null): Promise<EditOutcome> => {
      if (!pair) return { ok: false, error: 'Unlock private messages first.' };
      const theirs = keys.get(memberId);
      if (!theirs) return { ok: false, error: 'They have not turned on private messages yet.' };
      const body = text.trim();
      if (!body && !file) return { ok: false, error: 'Write a message or attach a file.' };
      if (body.length > DM_TEXT_LIMIT) return { ok: false, error: `Keep a message under ${DM_TEXT_LIMIT} characters.` };
      if (file && file.size > DM_FILE_LIMIT) return { ok: false, error: 'Files can be up to 10 MB.' };
      try {
        const X = await crypto();
        let dmFile: DmFile | null = null;
        if (file) {
          const sealed = await X.encryptFile(new Uint8Array(await file.arrayBuffer()));
          // The stored name is random; the real name travels inside the encrypted message.
          const path = `dm/${spaceId}/${me.id}/${memberId}/${globalThis.crypto.randomUUID()}`;
          if (demo) {
            (await world.current!).files.set(path, sealed.data);
          } else {
            const up = await createClient().storage.from('private-files').upload(path, new Blob([sealed.data as BlobPart]), { contentType: 'application/octet-stream' });
            if (up.error) return { ok: false, error: 'The file could not be uploaded. Try again.' };
          }
          dmFile = { path, name: file.name, size: file.size, mime: file.type || 'application/octet-stream', key: sealed.key, nonce: sealed.nonce };
        }
        const sealed = await X.encrypt(encodePayload({ text: body, file: dmFile }), theirs, pair.secretKey);
        if (demo) {
          const w = await world.current!;
          w.rows.push({
            id: `dm-new-${w.rows.length + 1}`,
            senderMemberId: me.id,
            recipientMemberId: memberId,
            senderKey: pair.publicKey,
            recipientKey: theirs,
            ...sealed,
            createdAt: new Date().toISOString(),
          });
          await load();
          return { ok: true };
        }
        const { error } = await createClient().from('private_messages').insert({
          space_id: spaceId,
          sender_member_id: me.id,
          recipient_member_id: memberId,
          sender_key: pair.publicKey,
          recipient_key: theirs,
          nonce: sealed.nonce,
          ciphertext: sealed.ciphertext,
        });
        if (error) {
          await load();
          return { ok: false, error: /key has changed|not turned on/.test(error.message) ? `${error.message[0].toUpperCase()}${error.message.slice(1)}.` : 'Not sent. Try again.' };
        }
        await load();
        return { ok: true };
      } catch {
        return OFFLINE;
      }
    },
    [demo, keys, load, me.id, pair, spaceId],
  );

  const remove = useCallback(
    async (id: string): Promise<EditOutcome> => {
      if (demo) {
        const w = await world.current!;
        w.rows = w.rows.filter((r) => !(r.id === id && r.senderMemberId === me.id));
        await load();
        return { ok: true };
      }
      const { data, error } = await createClient().from('private_messages').delete().eq('id', id).select('id');
      if (error || !data?.length) return { ok: false, error: 'You can only unsend your own messages.' };
      await load();
      return { ok: true };
    },
    [demo, load, me.id],
  );

  const markRead = useCallback(
    (memberId: string) => {
      const at = new Date().toISOString();
      setReads((prev) => new Map(prev).set(memberId, at));
      if (demo) {
        void world.current?.then((w) => w.reads.set(`${me.id}:${memberId}`, at));
        return;
      }
      void createClient()
        .from('private_reads')
        .upsert({ member_id: me.id, other_member_id: memberId, space_id: spaceId, last_read_at: at });
    },
    [demo, me.id, spaceId],
  );

  const openFile = useCallback(
    async (file: DmFile): Promise<string | null> => {
      const X = await crypto();
      let data: Uint8Array | null = null;
      if (demo) data = (await world.current!).files.get(file.path) ?? null;
      else {
        const { data: blob } = await createClient().storage.from('private-files').download(file.path);
        data = blob ? new Uint8Array(await blob.arrayBuffer()) : null;
      }
      if (!data) return null;
      const plain = await X.decryptFile(data, file.key, file.nonce);
      return plain ? URL.createObjectURL(new Blob([plain as BlobPart], { type: file.mime })) : null;
    },
    [demo],
  );

  const safetyCode = useCallback(
    async (memberId: string) => {
      const theirs = keys.get(memberId);
      if (!pair || !theirs) return null;
      return (await crypto()).safetyCode(pair.publicKey, theirs);
    },
    [keys, pair],
  );

  // Trust on first use: remember each person's key the first time it is seen.
  useEffect(() => {
    if (keyState !== 'ready') return;
    let changed = false;
    const next = { ...seen };
    for (const [memberId, key] of keys) {
      if (memberId !== me.id && !next[memberId]) {
        next[memberId] = key;
        rememberKey(owner, memberId, key);
        changed = true;
      }
    }
    if (changed) setSeen(next);
  }, [keyState, keys, me.id, owner, seen]);

  const keyChanged = useCallback((memberId: string) => !!seen[memberId] && keys.has(memberId) && seen[memberId] !== keys.get(memberId), [keys, seen]);
  const acceptKey = useCallback(
    (memberId: string) => {
      const key = keys.get(memberId);
      if (!key) return;
      rememberKey(owner, memberId, key);
      setSeen((prev) => ({ ...prev, [memberId]: key }));
    },
    [keys, owner],
  );

  // ---------------------------------------------------------------- views of the data
  const list = useMemo(() => rows.map((r) => opened.get(r.id)).filter((m): m is DirectMessage => !!m), [rows, opened]);
  const conversations = useMemo(() => {
    const by = new Map<string, DirectMessage[]>();
    for (const r of rows) {
      const other = r.senderMemberId === me.id ? r.recipientMemberId : r.senderMemberId;
      if (!by.has(other)) by.set(other, []);
    }
    for (const m of list) by.get(m.otherMemberId)?.push(m);
    return [...by.keys()]
      .map((memberId) => {
        const msgs = by.get(memberId)!;
        const since = reads.get(memberId) ?? '';
        const unread = rows.filter((r) => r.senderMemberId === memberId && r.recipientMemberId === me.id && r.createdAt > since).length;
        return { memberId, last: msgs.at(-1) ?? null, unread };
      })
      .sort((a, b) => (b.last?.createdAt ?? '').localeCompare(a.last?.createdAt ?? ''));
  }, [rows, list, reads, me.id]);

  return useMemo<DirectApi>(
    () => ({
      keyState,
      loadError,
      remembered,
      keyOf: (memberId) => keys.get(memberId) ?? null,
      keyChanged,
      acceptKey,
      conversations,
      unreadTotal: conversations.reduce((n, c) => n + c.unread, 0),
      messages: (memberId) => list.filter((m) => m.otherMemberId === memberId),
      rows: (memberId) => rows.filter((r) => r.senderMemberId === memberId || r.recipientMemberId === memberId),
      setUp,
      unlock,
      startOver,
      send,
      remove,
      markRead,
      openFile,
      safetyCode,
    }),
    [keyState, loadError, remembered, keys, keyChanged, acceptKey, conversations, list, rows, setUp, unlock, startOver, send, remove, markRead, openFile, safetyCode],
  );
}
