/**
 * Where to send someone after sign-in. Only same-site paths are allowed, so a
 * crafted link cannot bounce a signed-in person to another site.
 */
export function safeNext(value: string | null | undefined, fallback = '/spaces'): string {
  if (!value) return fallback;
  if (!value.startsWith('/')) return fallback;
  if (value.startsWith('//') || value.startsWith('/\\')) return fallback;
  if (/[\u0000-\u001f]/.test(value)) return fallback;
  return value;
}

/** Accepts a pasted invite link or a bare code and returns just the code. */
export function inviteCodeFrom(input: string): string {
  // Drop any ?query or #fragment first, then take the last path segment.
  const path = input.trim().split(/[?#]/)[0];
  const last = path.split('/').filter(Boolean).pop() ?? '';
  return last.replace(/[^A-Za-z0-9_-]/g, '');
}
