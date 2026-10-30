# Sangam: build status

Updated after each phase. The brief is `docs/BUILD_BRIEF.md`.

Next: Phase 5, group chats.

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

## Starting point, checked 30 October 2026

- `npm install`: 78 packages, 0 vulnerabilities. `npm test`, `npm run typecheck`, `npm run build` all passed before any change.

## Untested (needs something this workspace does not have)

- Anything against a live Supabase project: the migrations, row-level security on real Supabase, Realtime.
- The server actions (saving a real space) and file uploads to real Supabase Storage. Their rules are tested in PGlite with a stand-in for Storage; the code has never talked to Supabase.
- Google sign-in end to end.
- The spaces list, join page and a real space were not seen in a browser: without Supabase they redirect to sign-in. The space view's empty state and invite box were checked through a temporary preview page.
- Phone push, email delivery (not built yet).
- Antaragni team names come from public listings found by search; antaragni.in could not be reached from this workspace to confirm them.
