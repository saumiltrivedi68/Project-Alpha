/**
 * Sends one email through a free-tier provider, chosen by EMAIL_PROVIDER:
 *   resend: needs RESEND_API_KEY and an address on a domain verified with Resend.
 *   brevo:  needs BREVO_API_KEY and a sender address verified with Brevo.
 * EMAIL_FROM is the sender, e.g. "Sangam <alerts@example.org>".
 * Request shapes follow each provider's own SDK (resend 4.8, @getbrevo/brevo 2).
 */
export interface Email {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export function emailConfigured(): boolean {
  const p = process.env.EMAIL_PROVIDER;
  return !!process.env.EMAIL_FROM && ((p === 'resend' && !!process.env.RESEND_API_KEY) || (p === 'brevo' && !!process.env.BREVO_API_KEY));
}

/** "Sangam <alerts@x.org>" -> { name: "Sangam", email: "alerts@x.org" } */
export function parseFrom(from: string): { name: string; email: string } {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return m ? { name: m[1] || 'Sangam', email: m[2] } : { name: 'Sangam', email: from.trim() };
}

export async function sendEmail(email: Email, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const from = process.env.EMAIL_FROM ?? '';
  if (process.env.EMAIL_PROVIDER === 'resend') {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: email.to, subject: email.subject, html: email.html, text: email.text }),
    });
    return res.ok;
  }
  if (process.env.EMAIL_PROVIDER === 'brevo') {
    const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY ?? '', 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: parseFrom(from),
        to: [{ email: email.to }],
        subject: email.subject,
        htmlContent: email.html,
        textContent: email.text,
      }),
    });
    return res.ok;
  }
  return false;
}
