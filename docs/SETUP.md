# Setting up Sangam for real use

The sample at `/demo` needs nothing. To run Sangam with real people, you need the
free accounts below. Every one is free; none needs a card at the time of writing,
but check each provider's pricing page, as free limits change.

**Never put a key in the repository, in a chat, or in an issue.** Keys go into
Vercel's environment variables and, for local work, into `.env.local`, which git
ignores. `.env.example` lists every name with no values.

## What to send back to the person building this

Only these. None of them is a secret:

1. The Supabase project URL (`https://xxxx.supabase.co`).
2. The address the app is deployed at (`https://….vercel.app`).
3. Which email provider you picked (Resend or Brevo), and the sender address.
4. Whether each check at the end of this page worked, and what you saw if not.

Do not send the service-role key, the alerts secret, the VAPID private key or any
email API key. If one is ever pasted somewhere public, make a new one (each
section says where) and replace it in Vercel.

## 1. Supabase (database, sign-in, files, live updates)

1. Create an account at supabase.com and a new project. Pick the region closest to
   your users (Mumbai for India). Save the database password in a password manager.
2. **Run the migrations, in order.** In the dashboard, open SQL Editor, and paste and
   run each file from `supabase/migrations/` one at a time, in number order, starting
   with `0001_init.sql` and ending with the highest number. Each should finish with
   "Success".
   (With the Supabase CLI installed, `supabase link` then `supabase db push` does the same.)
3. Project Settings → API (or "API Keys"). Copy:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - the anon / publishable key → `NEXT_PUBLIC_SUPABASE_ANON_KEY` (safe in a browser)
   - the service_role / secret key → `SUPABASE_SERVICE_ROLE_KEY` (**secret**: it skips
     every access rule; only the alert sender on the server uses it)
4. Authentication → URL Configuration: set Site URL to your app's address, and add
   `https://YOUR-APP/auth/callback` (and `http://localhost:3000/auth/callback` for
   local work) under Redirect URLs.
5. Database → Extensions: check that **pg_cron** and **pg_net** are on. `0005` turns
   them on itself where it can; if it could not, turn them on here, then run:
   ```sql
   select cron.schedule('sangam-alerts', '5 * * * *', 'select private.run_alerts()');
   ```

Free-tier note: Supabase pauses a free project after about a week with no use.
Opening the dashboard and pressing Restore brings it back; data is kept.

## 2. Google sign-in

1. At console.cloud.google.com, create a project, then APIs & Services → OAuth
   consent screen (External; add your app name and email).
2. Credentials → Create credentials → OAuth client ID → Web application. Under
   Authorized redirect URIs, add the callback URL Supabase shows in
   Authentication → Sign In / Providers → Google.
3. Paste the client ID and client secret into that Google provider page in
   Supabase and turn it on. These stay in Supabase; the app never sees them.

## 3. Vercel (hosting)

1. At vercel.com, sign in with GitHub and import this repository. The Hobby plan
   is free and is meant for personal, non-commercial projects.
2. Settings → Environment Variables: add every name from `.env.example` that you
   use (sections 1, 4 and 5). Then redeploy, because `NEXT_PUBLIC_…` values are
   built into the pages.
3. Set `APP_URL` to the deployed address, e.g. `https://sangam.vercel.app`.

## 4. Alerts: the hourly check and phone push

1. Make the alerts secret: `openssl rand -hex 32` (or any 32+ random characters).
   Put it in Vercel as `ALERTS_SECRET`.
2. Make the push keys on any computer with Node: `npx web-push generate-vapid-keys`.
   Public key → `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, private key → `VAPID_PRIVATE_KEY`
   (**secret**). Set `VAPID_SUBJECT` to `mailto:` and an address you read.
   Changing these later signs everyone's devices out of push; they turn it on again.
3. Tell Supabase where to send alerts. In SQL Editor, run (with your values):
   ```sql
   insert into private.alert_config (deliver_url, secret)
   values ('https://YOUR-APP/api/alerts/deliver', 'THE-SAME-ALERTS-SECRET');
   ```
   To change it later: `update private.alert_config set secret = '…';`

Every hour (at five past), Supabase works out the alerts, writes them to each
person's in-app list, then calls `/api/alerts/deliver`, which sends push and email
to those who want them outside their quiet hours.

**iPhones and iPads** only allow push for an app on the home screen: open the app
in Safari, Share → Add to Home Screen, open it from there, then Alerts → Turn on.

**WhatsApp alerts are not built.** They need a paid WhatsApp Business account and
Meta's approval of each message template.

## 5. Email (pick one)

**Brevo** is quicker to start: verify one sender address you own (no domain needed).
At brevo.com: Settings → Senders → add and verify your address; then SMTP & API →
API Keys → generate. Set `EMAIL_PROVIDER=brevo`, `BREVO_API_KEY`, and
`EMAIL_FROM=Sangam <that-address>`.

**Resend** needs a domain you control to email anyone other than yourself. At
resend.com: Domains → add your domain and the DNS records it lists; then API Keys
→ create. Set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and
`EMAIL_FROM=Sangam <alerts@your-domain>`.

Each person gets at most one email per hour, listing what is new.

## 6. Checks once it is deployed

1. Open the app, sign in with Google, create a space. Open it on a second account
   with the invite link.
2. Add a team and a task; open the same space in two browsers and see the change appear.
3. Post in a group chat; mention the other account; the bell on their side shows 1.
4. On a laptop in Chrome: bell → Turn on for this device → allow.
5. Make a task overdue (due yesterday). Then, to skip waiting an hour, run in SQL Editor:
   ```sql
   select public.generate_alerts(now());
   select private.run_alerts();
   ```
   Within a minute: a push on the laptop, an email to the owner, and the alert in the bell.
6. In Supabase → Table Editor → `notifications`, delivered rows have `pushed_at` and
   `emailed_at` filled in. If not, Vercel → your project → Logs shows what
   `/api/alerts/deliver` said.
