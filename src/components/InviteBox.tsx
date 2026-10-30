'use client';

import { useState } from 'react';
import { Icon } from './Icon';

/** Shows the invite link for a space, with a copy button. */
export function InviteBox({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const link = typeof window === 'undefined' ? `/join/${code}` : `${window.location.origin}/join/${code}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked; the link is also shown in the box so it can be copied by hand.
    }
  }

  return (
    <section className="panel invite" aria-label="Invite people">
      <div>
        <strong>Invite people</strong>
        <p>Anyone with this link joins as a member. You then place them in a team.</p>
      </div>
      <div className="inviteRow">
        <input readOnly value={link} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="button secondary" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={18} />
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </section>
  );
}
