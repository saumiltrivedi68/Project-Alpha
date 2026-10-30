/*
 * What goes inside an encrypted private message. The server never sees any of
 * this: not the text, not the file's name, size or type, not its key.
 */

export const DM_TEXT_LIMIT = 4000;
export const DM_FILE_LIMIT = 10 * 1024 * 1024;

export interface DmFile {
  /** Where the encrypted bytes are stored. The name in the path is random. */
  path: string;
  name: string;
  size: number;
  mime: string;
  key: string;
  nonce: string;
}

export interface DmPayload {
  text: string;
  file: DmFile | null;
}

export function encodePayload(p: DmPayload): string {
  return JSON.stringify({ v: 1, text: p.text, file: p.file });
}

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

/** The payload, or null if it is not one this version understands. */
export function decodePayload(json: string): DmPayload | null {
  try {
    const raw = JSON.parse(json) as Record<string, unknown>;
    if (raw.v !== 1 || !str(raw.text, DM_TEXT_LIMIT)) return null;
    let file: DmFile | null = null;
    if (raw.file != null) {
      const f = raw.file as Record<string, unknown>;
      if (!str(f.path, 300) || !str(f.name, 255) || !str(f.mime, 120) || !str(f.key, 60) || !str(f.nonce, 60)) return null;
      if (typeof f.size !== 'number' || f.size < 0 || f.size > DM_FILE_LIMIT) return null;
      file = { path: f.path, name: f.name, size: f.size, mime: f.mime, key: f.key, nonce: f.nonce };
    }
    if (!raw.text && !file) return null;
    return { text: raw.text, file };
  } catch {
    return null;
  }
}
