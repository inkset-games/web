# Redacted on the web

The browser version of Redacted, live at https://inkset.games/redacted/play/. It is
plain static files with no build step, so this folder is the source.

| File | What it is |
|---|---|
| `index.html` | Markup and styles (colors and type from the iOS app) |
| `game.js` | The game engine, a port of the app's `GameState.swift`. No DOM |
| `app.js` | Loads today's puzzle, draws it, on-screen keyboard, saves progress |
| `words.txt` | English word list for the "Not a word" typo check, fetched on first use. From [word-list](https://github.com/sindresorhus/word-list) (MIT) |
| `fonts/` | Crimson Pro, DM Mono and Special Elite (SIL Open Font License), subset to Latin as woff2 |
| `manifest.webmanifest`, `icon-*.png` | Lets Android and iPhone add it to the home screen as an app |

Puzzles come from the same Supabase `puzzles` table the iOS app reads, by the
player's local date, using the publishable read-only key. Results and the game in
progress stay in the browser's `localStorage`; nothing is sent back.
`?date=YYYY-MM-DD` loads another day's puzzle.

Scoring, reveal pricing, bracket parsing and the share text must match the iOS app
(`games/redacted-ios` in inkset-games/core) and `tools/seed.py` there. Change them
together. Tests: `node --test tests/*.test.mjs` from the repo root.
