# Sangam: build status

Updated after each phase. The brief is `docs/BUILD_BRIEF.md`.

**All ten phases are built.** From here until the credit ends (5 November 2026, 1:29 PM IST), only fixes, no new features. The biggest open risk is that nothing has run against a live Supabase project yet: see "Untested" at the end, and `docs/SETUP.md` for the steps to try it.

To run it with real people, follow `docs/SETUP.md`.

## Phase 0: visual directions (done)

Mock-ups in `design/phase0/` (open `compare.html`). The owner chose **B, Control room**.

## Phase 2: design system (done, 30 October 2026)

Direction B applied to every existing screen: home, sign-in, spaces list, join, the space view and `/demo`.

- Tokens in `src/app/globals.css`: colour (dark first, light finished; follows the device setting, a manual switch comes in the last phase), type scale, spacing, 44px tap size.
- Fonts: IBM Plex Sans Condensed and Plex Mono from `src/app/fonts`, loaded with `next/font/local` (OFL, licences alongside).
- Components: `Icon`, `StatusMark` and `Shape`, `Ticks` (one square per task), `PageTop`; the rail, status strip, tree map, phone outline, attention table and detail panel restyled.
- Tree layout (`src/lib/layout.ts`): no separate event box; "waits on" arrows run through the gutters and a lane under the tree, so they never cross a box. Tests rewritten for it.
- New tested helpers: task mix per team (`rollUp` → `mix`), `dueShort`.
- `/demo` now uses Antaragni team and event names with made-up people and tasks.
- Checks: typecheck clean, 111 tests pass, build passes. Screens checked at 1440 × 900 and 390 × 844 in dark and light: no sideways scroll, no console errors, every button and link at least 44px, all colour pairs at least 4.5:1.

## Phase 3: editing structure and tasks (done, 30 October 2026)

Forms for everything section 4 lists under Structure and Tasks, except templates (last phase), checklists and attachments (next phase).

- Teams: add, rename, move, delete (with a confirmation that states what goes with it), set the head, set what a team waits on.
- People (coordinator): role, who someone reports to, team. Space settings (coordinator): who sees the tree, whether members add their own tasks.
- Tasks: add with owner, due date, size, notes; edit, reassign, delete; status, with a reason required when blocked; claim from the open board. The form gives full editing, status and notes only, or read-only, by the same rules as the database, and says why.
- Real spaces save through server actions in `src/app/spaces/edit-actions.ts`; the database's row-level security decides. `/demo` applies the same rules in the browser (`src/lib/edits.ts`) and has a "Viewing as" picker to try each role. Nothing in the demo is saved.
- `supabase/migrations/0002_editing_rules.sql`: deleting, renaming, moving a team or changing its head needs rights over the team above it; no team or reporting loops; a space keeps a coordinator; a space's creator is fixed; a blocked task needs a reason (cleared when unblocked); notes and reasons have length limits; tasks move only to teams the mover can see.
- Fixed a 0001 bug: a sub-head could create a sub-team but not read it back (the new row was checked against a table it was not in yet), which made the insert fail from the app. You can now always see teams you may edit.
- Tests: 154 pass. The database tests now load every migration in order. Each new rule was broken on purpose and a test failed each time (11 of 11). A browser script drives the demo forms through 20 checks (add, refuse a blocked task with no reason, mark done, link, delete, status-only as a member, people, settings), with no console errors. Phone dialogs: no sideways scroll; every control 44px on phones and touch screens.

## Phase 4: My day, open board, checklists, attachments (done, 30 October 2026)

- Tabs (and rail links on a laptop): Tree map, My day (`#my-day`), Open board (`#board`).
- My day: only my unfinished tasks, grouped Overdue, Due today, This week, Later, No due date; blocked work first within a group.
- Open board: unowned work anyone can claim with one tap; heads and above can post to it.
- Tasks now load even when they sit in a team your tree does not show (your own, or open-board ones), exactly as the database allows; the tree still shows only what you may see.
- Checklists inside tasks: full rights add and remove steps; an owner of work from above may only tick them.
- Files and photos, up to 10 MB each, in the private `attachments` storage bucket at `<space>/<task>/<file>`. The browser uploads straight to storage; opening a file uses a link that lasts 5 minutes. The uploader or someone with full rights can remove one. In the demo, files stay in the browser tab.
- `supabase/migrations/0003_checklists_attachments.sql`: tables, row-level security and storage policies. Database tests stub Supabase Storage's tables to test the storage policies.
- Tests: 175 pass. Each new rule was broken on purpose (8 of 8 caught; two tests were first passing for the wrong reason and were tightened). Browser script: 32 checks on laptop and phone, plus the Phase 3 script again (20 of 20).

## Phase 5: group chats (done, 30 October 2026)

- Every coordinator, head and sub-head has a group of themselves and everyone below them. Membership is worked out from the reporting lines on every read, so it follows changes at once: someone moved out of the chain stops seeing the group, someone moved in sees its whole history.
- Text, photo or file (10 MB), reply, @mention with suggestions, reactions (+1, Seen, On it, Thanks), edit and delete your own ("message deleted" keeps its place), pin (leader), unread counts and a "New" marker, search within a group, link a task, announcements-only switch for the leader.
- "I'm blocked" on a task asks for the reason, marks the task blocked and posts the reason with the task to the group run by the owner's boss.
- Every chat says plainly that group chats are encrypted in transit and at rest but not end-to-end, and that whoever runs the database can read them.
- Real spaces read and write chat straight from the browser under row-level security and listen for changes with Supabase Realtime. The demo has sample conversations; "Viewing as" shows each person's groups.
- `supabase/migrations/0004_group_chats.sql`. Tests as different users include: an outsider cannot read a group; someone moved out of the chain loses it; nobody can edit or delete someone else's message. 12 rules broken on purpose, 12 caught.
- Tests: 201 pass. Browser scripts: chat 31 checks (laptop and phone), Phase 4 32, Phase 3 20, all passing, no console errors.
- Fixed while testing: a linked task's title was shown in the demo to people who may not read that task; cards now show only tasks the viewer may read.

## Phase 6: alerts and escalation (done, 30 October 2026)

- Every hour, the database (`generate_alerts`, run by pg_cron) writes alerts, at most once each:
  - due tomorrow → the owner;
  - overdue → the owner;
  - overdue 2 days and untouched → the owner's boss;
  - 4 days → the coordinators;
  - blocked and untouched 2 days → the boss, 4 days → the coordinators;
  - from 7 am in the space's time zone, a one-line summary for each coordinator, head and sub-head.
- Being @mentioned in a chat writes an alert at once.
- In-app: a bell in the status strip with an unread count, and an Alerts dialog. It lists alerts by kind (shape and word), opens the task when you tap one, and has mark read and mark all read. It updates live through Realtime.
- Push to phones and laptops through a service worker (`public/sw.js`), with the standard Web Push keys (VAPID). The app can be installed (manifest and icons) because iPhones only allow push from a home-screen app; the dialog says so.
- Email, one digest per person per run, through Resend or Brevo's free tier (chosen by `EMAIL_PROVIDER`).
- Delivery: after writing alerts, Supabase calls `/api/alerts/deliver` with a shared secret. That route groups each person's alerts, waits during their quiet hours (default 22:00 to 07:00, set per person), sends, records what was sent, and forgets devices the push service says are gone.
- **WhatsApp alerts are not built.** They need a paid WhatsApp Business account and Meta's approval; the app says so.
- `supabase/migrations/0005_alerts.sql`: notifications, alert settings, push devices, each readable and changeable only by its owner; alerts can only be marked read, nothing else about them can change; the delivery functions run only with the server key. 11 rules broken on purpose, 11 caught.
- `docs/SETUP.md`: every account to create, what to put where, and checks to run once deployed.
- Tests: 229 pass. Browser checks: alerts 33 of 33 on laptop, phone and light theme, with no push key set (then no service worker is installed, and the dialog says push is not set up). A second build with a throwaway push key passed 4 of 4: the worker registers, the dialog offers "Turn on for this device", and the demo explains that push needs a real space. A browser that blocks notifications is told how to allow them. The Phase 3, 4 and 5 scripts pass again (20, 32, 31).
- Fixed while testing: alert times showed in the browser's time zone; they now show in the space's.

## Phase 7: workload, the imbalance view (done, 30 October 2026)

- A Workload tab for coordinators, heads and sub-heads; members do not see it, and a link to it takes them to the tree. Sub-heads are included because each leads a sub-team; the brief says "heads and coordinator", and this is my reading of it.
- A coordinator sees everyone; a head or sub-head sees themselves and the people below them. People are grouped by top-level team.
- Per person: open, overdue, blocked and done, a load bar against the team average, and tasks finished in each of the last 6 weeks (from the time the database stamps when a task is marked done).
- Load counts open tasks by size: small 1, medium 2, large 3. The page states this rule.
- Notes, each shown as a shape and a word:
  - "Nothing open";
  - "Far above average": at least 1.75 times the team average, and 3 points more;
  - "Room for more": under half the average, when the average is at least 3.
- People are compared only within their own team, and only in teams of three or more. A coordinator is listed but never flagged.
- Tone: the page says what it is for (sharing work out), that it counts only tasks in Sangam the viewer can see, and to talk to someone before reading much into their numbers.
- Tapping a person lists their open tasks, most urgent first. Each opens the task form, where it can be handed to someone else.
- No new database rule: everything is counted from tasks the viewer may already read.
- The sample data now has an uneven team: in Show Management, Dhruv carries far more than average and Kabir Malik, a new volunteer, has nothing yet.
- Tests: 238 pass. The workload rules were broken on purpose 11 times; three were first missed (the thresholds and a done date ahead of today), the tests were tightened, and all 11 are caught. Browser script: 23 checks, including the full hand-over (Dhruv's load drops from 9 to 7, Kabir's note clears) and the phone layout. Phases 3 to 6 scripts pass again (20, 32, 31, 33).

## Phase 8: requests (done, 30 October 2026)

- The owner of a task can ask for more time (a new date), for help (saying what they need), or to hand it over (optionally suggesting who to). "More time" and "hand over" are offered only when the owner cannot make that change themselves; help is always offered.
- The owner's direct boss gets an alert; anyone above the asker can answer. Approving with a note or declining with a reason both alert the asker.
- Approving makes the change at once: the due date moves, or the task goes to the new owner. For a hand-over, the person approving picks from the people they may give tasks to, starting with the asker's suggestion.
- My day shows "Waiting for your answer" and "Your requests" at the top. Each task shows its own requests and their answers. The asker can withdraw a request that is still waiting.
- `supabase/migrations/0006_requests.sql`:
  - only the owner asks, about their own unfinished task, and only if someone is above them;
  - one waiting request of each kind per task;
  - only the asker and the people above them see a request, and only those above can answer;
  - an answer is final, and a request cannot be edited once sent;
  - approving goes through `decide_request`, which runs as the person answering, so a request can never do more than they could do by hand. It cannot be marked approved without the change being made, and it refuses if the task changed hands since the request was sent.
- Tests: 268 pass. 20 request rules were broken on purpose; one was first missed (the test used someone who could not see the task at all), the test was tightened, and all 20 are caught. Browser script: 28 checks, the full round trip on laptop and phone; Phases 3 to 7 scripts pass again (20, 32, 31, 33, 23).
- Found while testing: `npm run typecheck` could pass on stale results, because TypeScript's incremental cache (`tsconfig.tsbuildinfo`, not in git) was out of date. Earlier phases were safe because each clean `next build` runs a full type check. Every check now starts with the cache deleted.

## Phase 9: private messages, end-to-end encrypted (done, 30 October 2026)

- Any two members of a space can message each other privately, with text and files, from Chats → "Private · end-to-end encrypted".
- **Library:** libsodium (`libsodium-wrappers-sumo` 0.8.4, libsodium 1.0.22). Nothing is home-made: messages use `crypto_box` (X25519 with XSalsa20-Poly1305), files use `crypto_secretbox` with a new random key per file, and the backup uses Argon2id (`crypto_pwhash`: 3 passes, 64 MiB, random salt). The standard libsodium build has no Argon2id, which is why the larger "sumo" build is used. It loads only when private messages are in use (a separate 537 KB file).
- **Keys:**
  - Each person makes a key pair in their browser. The public key is stored on the server; the private key stays in this browser's storage.
  - The server keeps only a copy wrapped with the person's passphrase.
  - A new device asks for the passphrase.
  - Before setting it, people must tick a box saying they understand that a forgotten passphrase means their old private messages are gone for good. "Start over" makes a new key and says the same.
- **What the server stores:** ciphertext, nonce, the two public keys used, sender, recipient and time. File names, sizes and types are inside the encrypted message, and stored files have random names. The demo has a "show what the server stores" button.
- **Safety codes and key changes:** each conversation has a 12-digit safety code that matches on both phones when nobody has swapped a key. If someone's key changes, the conversation shows a warning and sending is paused until the person confirms they compared codes. This is the defence against a dishonest server operator swapping keys, which the server could otherwise do because it hands out the public keys.
- **Limits stated in the app:** the server sees who messaged whom, when, and roughly how long each message is; alerts say only "New message"; private messages cannot be searched, edited or recovered without the passphrase; Sangam has not been independently audited (libsodium has been).
- **`supabase/migrations/0007_private_messages.sql`:**
  - only the two people can read a conversation, not the coordinator and not their heads;
  - nobody can send as someone else, and messages cannot be edited; only the sender can unsend;
  - a message must use the sender's own current key and the recipient's current key;
  - the server sets the time;
  - public keys are visible only to people who share a space, and only their owner can set them;
  - key backups are readable only by their owner; read markers are private;
  - in the private file bucket, only the sender uploads and deletes, and only the two people can download.
- **Tests:** 296 pass.
  - The ones the brief asks for: encrypt then decrypt works; the wrong key fails; a tampered message fails (a changed byte, a changed nonce, a cut-off message); a dump of the messages and alerts tables contains none of the words. All use real libsodium.
  - 19 database rules were broken on purpose. Three were first missed (a test passing for the wrong reason, a mutation that changed nothing, and the recipient uploading in the sender's name); all 19 are now caught.
  - Browser script: 38 checks, including setup, unlock, a wrong passphrase, starting over, a message sent to an old key showing as unreadable, the key-change warning, an encrypted file round trip, unsend, and the phone layout. Key creation with Argon2id took 339 ms in headless Chromium here; a budget phone will be slower.
- **Fixed while testing:**
  - an open safety code and a half-typed message carried over when switching conversations (each conversation now starts fresh);
  - the passphrase hint was read as part of the field's name;
  - the send button in both chats was 40px tall on phones, not 44px (missed in Phase 5).

## Phase 10: theme, export, search, templates, activity, event day (done, 30 October 2026)

- **Theme:** System, Dark or Light, in the page header and the laptop rail, kept per browser. A small script applies it before the page paints, so it never flashes the wrong theme.
- **CSV export:** the tasks you can read (tree, My day and board views), and the workload table. Cells a spreadsheet would run as formulas (starting with `=`, `+`, `-`, `@`) are neutralised. A byte-order mark makes Excel read Indian names and ₹ correctly.
- **Search** (`/` or the magnifier):
  - covers tasks, teams, people and messages in your group chats;
  - ignores case and accents;
  - lists open work first;
  - a result opens the task, the team on the tree, a private chat with the person, or the group chat.
  Private messages are never searched (only the two devices can read them), and the dialog says so. Chats can now be linked directly (`#chats:group:<id>`, `#chats:dm:<member>`).
- **Templates:** in an empty space, the coordinator can start from "College fest" (9 teams, 24 sub-teams) or "Group project" (5 teams). Adding to an existing tree isn't offered, so nothing is merged into someone's work.
- **Activity:** a tab in the bell's dialog, in plain sentences ("Pooja Verma marked Barricades blocked: …"). `0008_activity.sql`:
  - the database writes entries itself from triggers;
  - you see an entry only if you can read the task or team it is about;
  - nobody can write entries directly;
  - deleting a task deletes its entries, so its title cannot outlive the right to read it.
- **Event day** (tap the countdown, or `#event-day`):
  - large countdown, what's on now and next;
  - live status board for every team;
  - run of show with a now line, and a flag on anything past its time but not done;
  - checklists still to finish, and a contact sheet.

  `0009_event_day.sql`:
  - everyone in the space reads the run of show;
  - the coordinator and the heads above a team edit its items;
  - the person running an item can change only its status and note;
  - phone numbers are shared only by their owner (through `set_my_phone`), never set by anyone else, the coordinator included.

  Times are entered and shown on the space's clock, tested across a daylight-saving change. The demo can preview the evening of the fest.
- **Tests:** 341 pass.
  - Rules broken on purpose: activity 9 of 9 caught, event day 10 of 10.
  - Unit tests for CSV escaping, search ranking and visibility, templates, activity sentences, time zones and the event-day rules.
  - Browser scripts for this phase: 15 + 19 + 8 + 26 checks.
  - All earlier scripts pass again: 273 browser checks in total, across Phases 3 to 10.
- **Fixed while testing:**
  - a link to a chat was overridden by "open the first group";
  - the template message said "34 teams" for 9 teams and 24 sub-teams;
  - finished tasks ranked above open ones in search.

## UI redesign: "calm control room" (done, 31 October 2026)

The owner found direction B too cramped and asked for a more professional look, taking cues from Linear and Vercel: the same information, far less noise. Branch `ui/calm-redesign`.

- Type: IBM Plex Sans (normal width) replaces Plex Sans Condensed; body 15px at 1.5. Plex Mono only for numbers. Labels are sentence case, no uppercase mono.
- Theme: light is the default. Dark and "system" are opt-in from the theme control and kept per browser (`src/lib/theme.ts`).
- Tokens: warmer greys, softer lines, 6px and 10px radius, one deep-teal accent. Every text colour pair is at least 4.5:1 in both themes.
- Shell: a labelled sidebar (collapsible to icons, remembered) replaces the rail and the tab bar. One page header holds the title, one primary action and a More menu (export, people, settings). The status strip became one summary line on the tree; "tree visible to" lives in Settings only. Phone: one-line header and a bottom tab bar.
- Tree: team details slide in when a team is picked and close with Esc or the close button. Boxes are slightly larger (`L` in `src/lib/layout.ts`, tests updated) so long names fit on two lines. The legend is behind a help button.
- Every screen, dialog and the home page restyled to match.
- Checks: typecheck clean, 341 tests pass, build passes. All six views, home and sign-in checked at 1440 x 900 and 390 x 844, light and dark: no sideways scroll, no console errors, phone tap targets at least 44px.

## Round 2: easier to work in (done, 2 November 2026)

Branch `improve/round-2`, built on the redesign. All of it runs in the browser on data the app already loads; the only server change is Space settings saving two more columns the database already let the coordinator change.

- **Tasks view** (`#tasks`): every task you can read. Presets (All open, Mine, Overdue, Blocked, Due this week, Done, Everything) with counts; filter by team (sub-teams included), person, open board or words; group by due date, team, person or status; export exactly what is shown. **Calendar** layout: a month of deadlines, event day marked, overdue in red, a day's tasks listed when picked. Logic in `src/lib/taskList.ts`.
- **Quick capture:** New task in the sidebar and the page header, starting in the team in view. Keyboard: `C` new task, `/` search, `Ctrl/⌘ K` command bar, `1`–`7` views, `[` sidebar, `?` the list; shortcuts wait while typing. The search dialog doubles as a command bar (arrow keys and Enter). Due-date picks in the task form.
- **Setup guide** (`src/lib/setup.ts`): for the coordinator on the tree, six steps that tick themselves off; it replaces the always-on invite box. Copy invite link moved to the More menu and the command bar.
- **Space settings** now change the space's name and event date (before, only at creation). `spaces_update` already allowed the coordinator; a database test checks heads, members and outsiders cannot.
- **Phone navigation:** Tree, My day, Tasks, Chats and a More sheet (Open board, Workload, Event day, theme, home).
- **Front page** rebuilt around a live, inert render of the tree map from the sample data; sections on the four problems, getting started, event day and privacy (wording matches section 5 of the brief). **Sign-in, join and the spaces list** redesigned (`src/components/AuthCard.tsx`, `src/app/spaces/SpacesBody.tsx`). Loading skeleton for a space.
- **Event day: Print a paper copy.** Print styles give a sheet with the status board, run of show, open checklists and shared numbers (two A4 pages for the sample).
- **Fixed:** dialogs opened with focus on the close button, so typing into search did nothing (React's `autoFocus` cannot reach a closed `<dialog>`; fields marked `data-autofocus` now take focus); due dates misaligned in rows without a checklist.
- **Checks:** typecheck clean, 369 tests pass (28 new; mutations broken on purpose were caught, one test tightened after a mutation slipped through), build passes. 42 page checks on the production build at 1440 × 900 and 390 × 844, light and dark: no sideways scroll, no console errors, phone tap targets at least 44px.
- **Not checked here:** the spaces list, sign-in card and join card against real Supabase; they were checked through temporary preview pages that were not committed.

## Starting point, checked 30 October 2026

- `npm install`: 78 packages, 0 vulnerabilities. `npm test`, `npm run typecheck`, `npm run build` all passed before any change.

## Untested (needs something this workspace does not have)

- Anything against a live Supabase project: the migrations, row-level security on real Supabase, Realtime.
- The server actions (saving a real space) and file uploads to real Supabase Storage. Their rules are tested in PGlite with a stand-in for Storage; the code has never talked to Supabase.
- Group chat against real Supabase: Realtime delivery, read markers, chat file uploads. The rules are tested in PGlite; the browser code has never talked to Supabase.
- Google sign-in end to end.
- The spaces list, join page and a real space were not seen in a browser: without Supabase they redirect to sign-in. The space view's empty state and invite box were checked through a temporary preview page.
- Alerts against real services: pg_cron and pg_net on Supabase calling the app, real push delivery through Google, Mozilla or Apple push servers, and email through Resend or Brevo. The request formats were copied from each provider's own SDK source; the delivery planning, quiet hours and the route's secret check have unit tests; nothing has been sent for real.
- Push on an actual iPhone (home-screen app) and Android phone.
- Private messages against real Supabase: key and backup upserts, sending, Realtime, and encrypted file upload and download in the `private-files` bucket. The rules are tested in PGlite and the encryption in Node and Chromium; the browser code has not talked to Supabase.
- Argon2id at 64 MiB on a real low-end phone (it may be slow or run short of memory; the settings are stored with each backup, so they can be changed later without losing keys).
- Templates, activity and event day against real Supabase (the server actions, the activity triggers firing on real edits, phone sharing through `set_my_phone`). The rules are tested in PGlite.
- Requests against real Supabase: the server actions and `decide_request` over the network. The rules are tested in PGlite.
- Antaragni team names come from public listings found by search; antaragni.in could not be reached from this workspace to confirm them.
