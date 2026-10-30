# Sangam: build status

Updated after each phase. The brief is `docs/BUILD_BRIEF.md`.

## Phase 0: visual directions (waiting for the owner's choice)

Three directions for the tree map and a group chat, phone and laptop, light and dark:
`design/phase0/` (open `compare.html`, or `a.html`, `b.html`, `c.html` with `#tree`, `#chat`, `#chat-dark` and so on).
No app screens have changed. Phase 2 starts once a direction is chosen.

## Starting point, checked 30 October 2026

- `npm install`: 78 packages, 0 vulnerabilities.
- `npm test`: 7 files, 106 tests pass (41 of them run the real migration in PGlite as different users).
- `npm run typecheck`: clean.
- `npm run build`: Next.js 16.4.3 builds all routes.

## Untested (needs something this workspace does not have)

- Anything against a live Supabase project: the migration, row-level security on real Supabase, Realtime.
- Google sign-in end to end.
- Phone push, email delivery (not built yet).
- Antaragni team names used in the mock-ups come from public listings found by search; antaragni.in could not be reached from this workspace to confirm them.
