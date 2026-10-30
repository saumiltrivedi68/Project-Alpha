# Sangam: build status

Updated after each phase. The brief is `docs/BUILD_BRIEF.md`.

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

## Starting point, checked 30 October 2026

- `npm install`: 78 packages, 0 vulnerabilities. `npm test`, `npm run typecheck`, `npm run build` all passed before any change.

## Untested (needs something this workspace does not have)

- Anything against a live Supabase project: the migration, row-level security on real Supabase, Realtime.
- Google sign-in end to end.
- The spaces list, join page and a real space were not seen in a browser: without Supabase they redirect to sign-in. The space view's empty state and invite box were checked through a temporary preview page.
- Phone push, email delivery (not built yet).
- Antaragni team names come from public listings found by search; antaragni.in could not be reached from this workspace to confirm them.
