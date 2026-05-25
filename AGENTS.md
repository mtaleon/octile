# Octile Development Guide

## Build Commands
```bash
npm run build     # concat + minify → dist/web/
npm run dev       # build + watch + dev server (port 8371)
npm run watch     # build + watch for changes
```

## Key Directories
| Dir | Purpose |
|-----|---------|
| `src/js/` | Game source (numbered 00-11 for build order) |
| `src/web/` | Static assets (HTML, CSS, icons) |
| `dist/web/` | Built output (gitignored) |
| `electron/` | Desktop app (Electron 41.x) |
| `workers/octile-proxy/` | Cloudflare worker (API proxy) |
| `tests/` | Playwright E2E tests (27 spec files) |
| `octile-core/` | Platform-agnostic puzzle solver |

## Entry Points
- Web: `src/web/index.html` → loads `app.min.js` (built from `src/js/*.js`)
- Desktop: `electron/main.js`

## Source Code Order
JS modules must stay numbered for concatenation:
- `00-core.js` - piece definitions, error handling, localStorage
- `01-data.js` - puzzles, levels, board state
- `02-config.js` - API URLs, config loader
- `03-sound-fx.js` - audio, particles
- `04-infra.js` - Turnstile, OTA, offline queue
- `05-board.js` - timer, rendering, drag/drop
- `06-economy.js` - energy, EXP, diamonds
- `07-game.js` - scoreboard, win flow
- `08-ui.js` - splash, settings
- `09-auth.js` - auth, Google OAuth
- `10-profile.js` - player profile, ELO
- `11-init.js` - startup, event listeners

## Testing
```bash
npx playwright test                    # run all
npx playwright test tests/board.spec.js # run single file
```
Tests run against built `dist/web/` — rebuild after code changes.

## External APIs
- Worker: `https://api.octile.eu.cc`
- Backend: `https://m.taleon.work.gd`
- Cloudflare Turnstile: `https://challenges.cloudflare.com/turnstile/v0/siteverify`

## Important Files
- `scripts/build.sh` - main build script
- `scripts/web-bundle-manifest.txt` - file copy list
- `src/web/sw.js` - service worker (PWA offline)
- `src/web/version.json` - version source of truth

## Gotchas
- Edit `src/web/version.json` to bump version (syncs to `electron/package.json`)
- After build, update `CACHE_NAME` in `src/web/sw.js` before deploy
- Source files are concatenated in alphanumeric order — keep numbering
- No lint/typecheck commands — build.sh only runs terser minification

## Related Docs
- `README.md` - project overview, math proof
- `docs/auth-system.md` - authentication design
- `docs/proof.md` - puzzle count proof