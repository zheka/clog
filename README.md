# clog

Climbing LOGger — a small offline-first web app for logging climbing sessions and attempts.
Data lives in the browser's `localStorage`; use the menu to export/import JSON backups.

Live: https://zheka.github.io/clog/

## Development

Requires Node 26 (see `.nvmrc`).

```bash
npm install
npm run dev        # dev server at http://localhost:5190/clog/
npm test           # unit and UI tests (Vitest, jsdom)
npm run test:e2e   # end-to-end tests: the production build in Chromium (Playwright)
npm run lint       # ESLint
npm run typecheck  # TypeScript
npm run build      # type-check + production build into dist/
npm run preview    # serve dist/ at http://localhost:4190/clog/ (try offline mode and updates)
```

## Layout

```
index.html            page head and the #app mount point
src/
  main.tsx            startup: create the store and views, render the App
  store.ts            saved data: state and status (signals), the only functions that change
                      it (they return a Result, never throw), and keeping windows in step
  config.ts           what the app offers: activities, fields, fixed outcomes, constants
  core/               pure logic, no DOM or storage
    types.ts            Session, Attempt, Outcome, Rating, Category
    attempt.ts          create and update attempts, normalise tags
    sessions.ts         create/update sessions, active-session detection, date formatting
    stats.ts            on-the-fly stats: cross-gym grade calibration, color-grade ordering,
                        uncoupled Volume & Intensity (mean/peak/zones), outcome mix, grade
                        spread, period timeline, session trail & live block hints
    text.ts             cleaning and normalising typed text
    suggestions.ts      recency chip suggestions for locations, activity fields, and tags
  data/
    storage.ts          where the saved text lives (localStorage), parsing and checking it
    backup.ts           JSON backup format "clog 0.2.0" (export, strict import)
  ui/                 Preact components
    App.tsx             navigation (smart launch), header, problem screen, Home/Session, sheets
    HomeScreen.tsx      periodization graph card + flat newest-first recent sessions list
    PeriodGraph.tsx     uncoupled Intensity (% max) & Zone-Stacked Volume timeline (4w/8w/all)
    SessionCompass.tsx  2D Live Session Compass (Peak % max × Volume) with block target boxes
    SessionScreen.tsx   collapsible session details, live compass/block hints/stats, attempts list
    OutcomeMixBar.tsx   stacked outcome mix bar (onsight/flash | send | fail | working)
    attemptForm.ts      the attempt form's state (signals) and actions, no markup
    AttemptSheet.tsx    new/edit attempt sheet (Kind bar, fields, tags, outcomes, delete)
    TextField.tsx       a required activity field with its chip row
    TagsField.tsx       optional multi-select "what was hard" tag chips + "+ <name>"
    OutcomeField.tsx    fixed per-activity 1-tap outcome chips
    ChipRow.tsx         one-line chip row that scrolls sideways, with edge fades
    DoneInput.tsx       text input whose keyboard key is "Done"
    MenuSheet.tsx       backup menu, app version, and saved data size
    ProblemScreen.tsx   shown instead of the app when saved data can't be used
    TwoTapButton.tsx    two-tap confirmation inside a button
    Chevron.tsx, Icon.tsx, dom.ts   small shared pieces
  style.css
  ui/*.test.ts        UI tests per screen: the whole app in jsdom (helpers in ui/test-app.ts)
  **/*.test.ts        unit tests next to the code they test
scripts/
  migrate-v1-to-v2.mjs  one-time converter from clog 0.1.x backups to clog 0.2.0
e2e/                  end-to-end tests (Playwright) and a made-up backup fixture
```

See [docs/design.md](docs/design.md) for how the app works and
[docs/decisions.md](docs/decisions.md) for why.

Data flows one way: UI event → store action → new state → saved → views that read it update.
A store action returns a `Result`; the UI turns a failure into a popup in one place
(`reported` in `ui/dom.ts`).

## Migrating a `clog 0.1.x` backup

`clog 0.2.0` is strict and does not keep legacy migration code in the app. Convert an existing
`0.1.x` backup file once before importing:

```bash
node scripts/migrate-v1-to-v2.mjs path/to/clog_backup_v1.json path/to/clog_backup_v2.json
```

## Installing on a phone

CLog is a PWA: open https://zheka.github.io/clog/ in Chrome and choose **Install app** (or
**Add to Home screen**). It then opens full-screen and works offline; the data stays on the
device. A new version downloads in the background and takes over on the next launch, or right
away from the menu (**App Version**).

## Dependencies

The only runtime dependencies are `preact` and `@preact/signals` (the UI); everything else
in `package.json` is build tooling. CI runs
`npm audit --omit=dev`, which covers what ships. For the tooling, `overrides` in `package.json`
force patched `minimatch` and `glob`. The remaining low advisory (`deepmerge`, used by Workbox
to build the offline cache) has no patched release; it only merges our own build config.
Drop the overrides once the tools depend on fixed versions themselves.

## Deployment

GitHub Actions (`.github/workflows/deploy.yml`) lints, tests, builds and runs the end-to-end
tests on every PR,
and deploys `dist/` to GitHub Pages on every push to `main`.

GitHub Pages serves all of `zheka.github.io`'s projects from one browser origin, so they share
`localStorage`, IndexedDB and their quota. The rules for using them are in
[zheka.github.io/SHARED-ORIGIN.md](https://github.com/zheka/zheka.github.io/blob/main/SHARED-ORIGIN.md):
every key, database and cache clog keeps is named `clog` or starts with `clog-`, and clog never
clears anything else.
