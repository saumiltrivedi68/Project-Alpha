# Sangam: build brief

You are continuing a half-built app. Read this whole file, then `supabase/migrations/0001_init.sql` and `src/lib/`, before writing anything.

## 1. What this is

Sangam helps a group coordinate a high-stakes event or project: Antaragni and other fests at IIT Kanpur, club projects, group projects. The owner is Dr. Bhanu Pratap Trivedi. Users are mostly students on phones, some on laptops. The app must work well on both, phone first.

It has to solve four problems:
1. **Structure.** A graphical tree of teams and sub-teams, so anyone can see what is happening.
2. **Accountability.** Clear owners, deadlines, early warnings, escalation up the chain.
3. **Contribution.** It must be easy for many people to pick up work and speak up.
4. **Imbalance.** Make visible that some people carry the load while others do nothing.

## 2. What already exists (verify it, do not trust this list blindly)

- Next.js 16 (App Router, `src/proxy.ts`, async `cookies()`), React 19, TypeScript strict, plain CSS, Vitest, Supabase.
- `supabase/migrations/0001_init.sql`: tables, row-level security, helper functions, triggers, RPCs `create_space`, `join_space`, `claim_task`.
- `src/lib/`: health roll-up, permissions, tree layout, row mapping, demo data. Tests in `src/**/*.test.ts` and `tests/db/schema.test.ts` (in-memory Postgres via PGlite, tests rules as different users).
- UI: tree map, outline (phone), attention list, detail panel, demo at `/demo`.
- Google sign-in, spaces list, create space, join by invite link, loading a real space, empty state, invite box.
- **A real space is read-only today.** There are no forms to change anything. No messaging. No alerts.
- Never touched a live Supabase project. Sign-in with Google has never been tested end to end.

## 3. Permission rules (already enforced by the database; keep them)

- Authority runs down the reporting chain (`members.parent_member_id`).
- Only someone above you can create or edit tasks for people below them.
- A person whose task came from above can change only its status, blocked reason and notes.
- A plain member can create tasks only for themselves, and only if the space setting `members_can_self_create` is on. Coordinators, heads and sub-heads can always create tasks for themselves. Anyone can fully edit a task they created for themselves.
- Open-board tasks (no owner, `open_to_claim`) are made by managers and claimed by any member through `claim_task`.
- Tree visibility is a space setting: `heads` (coordinator and heads see everything; others see their own branch: the path up, themselves, everyone below) or `team` (everyone sees everything).
- Every new rule goes in a new migration (`0002_...`) and is tested as different users. Deliberately break the rule and confirm a test fails.

## 4. Features. All of these are V1. Anything new the owner adds later is V2.

**Structure**
- Forms to add teams and sub-teams, assign heads, set who reports to whom, change roles, rename, move, delete.
- Tree visibility setting and the self-create setting, editable by the coordinator.
- Templates: copy a ready-made tree (a "fest" template with typical teams) into a new space.

**Tasks**
- Create with owner, due date, size, notes, following the permission rules. Edit, reassign, delete where allowed.
- Change status; blocked needs a reason.
- Checklists inside a task. File and photo attachments.
- "My day": only my tasks, soonest first.
- Open board: unowned work anyone can claim.
- Dependencies between teams (already drawn on the tree).

**Alerts and accountability**
- Reminder before a task is due. Overdue alerts the owner, then the person above, then the coordinator if still untouched. A task blocked for too long escalates too.
- Daily summary for each head.
- Delivery: in-app, phone push (installed web app; iPhone only works after "add to home screen", say so in the UI), and email through a free-tier email service. **WhatsApp alerts need a paid WhatsApp Business account and approval; do not build them. Say so.**
- Quiet hours setting.

**Imbalance view** (heads and coordinator only)
- Per person: open, done, overdue, plus weekly contribution history.
- Flag people with nothing assigned and people far above or below the team's average.
- Tone matters: this is for a head to rebalance work, not to shame. Use plain words and show numbers.

**Requests**
- Ask for an extension, ask for help, or hand a task over. The person above approves or declines.

**Event-day mode**
- Countdown, run-of-show timeline, checklists, contact sheet, live status board.

**Messaging: exactly two kinds, see section 5.**

**Basics**
- Google sign-in, invite links, installable on a phone, search, dark mode, CSV export, activity feed.

## 5. Messaging (a must-have)

### 5a. Group chats

- Every leader (coordinator, head, sub-head) automatically has a group containing that leader and **everyone beneath them**. Membership follows the reporting lines automatically when they change.
- Everyone in the group can post by default. The leader can switch a group to announcements-only.
- Messages: text, photo or file, reply to a message, @mention, small reaction set, edit and delete your own (deleted shows "message deleted"), pin a message, unread counts, realtime (Supabase Realtime), search within groups.
- A message can link to a task. The "I'm blocked" button on a task posts to the owner's group and marks the task blocked.
- New members see the full history.
- **Group chats are encrypted in transit and at rest, and protected by access rules, but they are not end-to-end encrypted.** The person running the Supabase project can technically read them. Say this plainly in the app. Do not call them end-to-end encrypted.
- Access is enforced by row-level security and tested as different users, including: a person outside the group cannot read it; a person removed from the chain stops seeing new messages; nobody can edit someone else's message.

### 5b. Private messages (1 to 1), end-to-end encrypted

- Any two members of the same space can message each other. Nobody else can read the messages: not the coordinator, not heads, not the app's operator.
- Design (use an audited library, `libsodium` or the browser's WebCrypto; never invent your own cryptography):
  - Each person has a key pair created in their browser. The public key is stored on their profile. The private key never leaves the device unencrypted.
  - Each message is encrypted in the browser before upload. The server stores only ciphertext, a nonce, sender, recipient and time.
  - Backup and new devices: the private key is wrapped with a key derived from a recovery passphrase the person chooses (use a slow, salted derivation such as Argon2id) and the wrapped copy is stored on the server. A new device asks for the passphrase.
  - If someone forgets the passphrase, their old private messages are gone for good. Say that clearly before they set it, and let them start a new key.
  - Attachments in private messages are encrypted in the browser too.
- State the limits in the app in plain words: the server can see who messaged whom and when; push notifications say only "New message"; there is no server-side search of private messages; this has not been independently audited.
- Tests required: encrypt then decrypt works; the wrong key fails; a tampered message fails; a database dump of the messages table contains no readable text.
- If this takes more effort than expected, tell the owner and ask. Never ship something labelled "end-to-end encrypted" that is not.

## 6. Design

The owner wants the best-looking UI he can get, and it must **not look AI-made**.

**Phase 0: before building more screens, make three visual directions** for two screens (the tree map and a group chat), each on phone and laptop, using real Antaragni team names. The owner picks one. Suggested directions: (A) editorial, warm paper, deliberate serif headings; (B) dense control-room, dark-first, mono numerals; (C) your own idea that is clearly different from A and B. Show them as screenshots or an artifact the owner can open.

**Avoid:** purple or blue-to-purple gradients; glassmorphism; the same rounded card with a shadow on everything; emoji as icons; sparkle icons; generic copy ("Welcome back! 👋", lorem ipsum); default font stacks (pick and self-host a deliberate pairing); evenly distributed pastel colours.

**Do:** a restrained palette with one accent, and status colours (green, amber, red) used only for status; a clear type scale; consistent spacing; hand-drawn or carefully chosen consistent icons; specific, human empty states ("No teams yet. Add Hospitality, Sponsorship...") ; status always shown by shape and word, never colour alone; 44px touch targets; real-looking sample data; restrained motion; light and dark both finished; check contrast.

## 7. Build order

1. Phase 0 design directions, owner picks.
2. Design system (tokens, components) applied to existing screens.
3. Editing forms for structure and tasks, with migrations and tests.
4. My day, open board, checklists, attachments.
5. Group chats.
6. Alerts and escalation (in-app, then push, then email).
7. Imbalance view.
8. Requests.
9. Private messages (end-to-end encrypted).
10. Templates, event-day mode, search, export, activity feed, dark mode finish.

After each phase: run `npm run typecheck`, `npm test`, `npm run build`; screenshot at 1440x900 and 390x844 with headless Chromium and look at them; fix what is wrong; commit and push.

## 8. How to work

- Before each phase, say in plain words what you are about to do and why, then do it. Ask only when a decision is the owner's and cannot be undone or could reasonably go either way.
- Verify against sources: read the installed package types and docs before using an API. Do not rely on memory.
- Catch errors and say so. Never claim something works unless you ran it. Keep a running list of what is untested (anything needing a live Supabase project, Google sign-in, push, email).
- The credit expires **5 November 2026, 1:29 PM IST**. Stop building new features by the evening of 4 November and use the rest for fixes. Push to GitHub after every phase; this workspace is temporary.
- Use only free tiers. List every account the owner must create and what to paste back (Supabase URL and key, Vercel, an email service). Never write secrets into the repo.
- Do not describe security properties the app does not have.
