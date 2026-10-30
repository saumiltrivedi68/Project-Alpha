# Phase 0: visual directions

Static mock-ups, not app code. Nothing here is imported by the app.

- `compare.html`: the three directions side by side with screenshots.
- `a.html` Paper, `b.html` Control room, `c.html` Poster lanes. Add `#tree` or `#chat`, and `-light` or `-dark` (for example `b.html#chat-light`). Each page lays out for a phone below 900px wide and for a laptop above.
- `shared.js`: the sample data (Antaragni team and event names; invented people and tasks) and the icon set.
- `fonts/`: self-hosted font files from `@fontsource`, SIL Open Font License 1.1 (licences alongside).
- `shots/`: screenshots at 1440 × 900 and 390 × 844, taken with headless Chromium at 2× scale.

To view locally: `python3 -m http.server` in this folder, then open `http://localhost:8000/compare.html`.
