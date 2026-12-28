# Clog decisions

Why the app is the way it is: the decisions, their reasons, and the alternatives that were
rejected, in the order they were made. The current design is in [design.md](design.md).

## 2026-11-15 · Tooling and structure

- **Vite + TypeScript (strict) + Vitest**, built and deployed to GitHub Pages by GitHub
  Actions. Node 26 (the current LTS) via fnm.
- **Structure:** pure logic in `core/`, storage and backups in `data/`, one store that is the
  only place state changes, views in `ui/`.
- **UI tests drive the real page** in jsdom (load the page, click, type, check), so refactors can
  be checked against unchanged behaviour. They pinned the old app's quirks until each was
  decided on deliberately.

## 2026-11-15 · Old quirks

| Quirk                                      | Decision                                                             |
| ------------------------------------------ | -------------------------------------------------------------------- |
| Fresh install has no outcomes              | Keep; no built-in defaults (outcomes come from the form or a backup) |
| Unknown outcomes shown red                 | Can't occur any more: imports and saved data are checked             |
| Editing highlights the most recent outcome | The highlighted chip is the field's current value                    |
| Delete without confirmation                | Two-tap confirmation inside the button                               |
| Tapping an outcome saves immediately       | Keep: logging must be one tap                                        |
| Interleaving activities splits groups      | Keep: intended                                                       |
| Outcome capitalisation inconsistent        | Outcome names are normalised ids                                     |
| Attempt time can't be edited               | Low priority; only if unobtrusive                                    |
| Import replaces everything                 | Keep: merging is a job for sync                                      |

**Rejected:** an undo bar after logging (clutter; may be revisited); confirmations for adding
or editing (cost taps while training).

## 2026-11-15/16 · Data model

- **Kind → activity**, an objective type of effort; values that change often within a session
  (board angle, route style) are fields, not activities.
- **Built-in vs configured:** what the user enters (outcomes) is data in the backup; everything
  else (activities, fields, constants) is code in `config.ts`, because a code change reaches
  every device by itself while a configuration file would need importing on each one.
- **Activity fields** replace fixed grade/angle inputs: all text, all required, all with chips.
- **No grade frames, no problem identity:** the AI infers difficulty from outcomes; linking
  attempts to problems costs too many taps.
- **Fixed categories** `success`/`failure`/`work` (`work` replaces `skip`), because the analysis
  relies on their meaning.
- **Names vs values:** outcome, activity and field names are normalised lowercase ids; values keep
  their case (`6a` ≠ `6A`). The old "reuse the earlier spelling" rewrite was dropped.
- **Backup version `"clog 0.1.0"`:** one field marks and versions the file; a schema version
  (semver) independent of app releases.
- **Strict, all-or-nothing import**; broken or old files are fixed with scripts outside the app
  rather than with migration UI.

## 2026-11-16 · Switching to 0.1.0

The single existing backup (`1.2.0`, 171 attempts) was converted once by a script outside the
repo instead of an in-app migration: outcome names normalised, `skip` → `work`, kinds renamed,
`sent` and `warmup` merged into `send`, `foot out` into `foot slipped`, unused outcomes removed.
The new app reads only the `clog` key; the old keys are removed after the first successful
import on each device.

## 2026-11-16 · Saved data that can't be used

Saved data is checked like an import on every load. When the check fails, a problem screen
offers **Download saved data** and a two-tap **Start fresh**, so you can stop until fixed or reset
and keep logging.

**Rejected:**

- loading anyway with a warning (the app would run on data that breaks its rules);
- starting fresh with a hidden copy (a hidden data split);
- blocking until fixed with no way to keep logging (bad in the gym).

**Postponed:** bug reports (saving problems and unexpected errors in the browser for download).

## 2026-11-16 · Form rounds

**Round 1:** fields from the config, chip pools with backfill, required fields, outcome chips
only from the list, switching activity loads that activity's previous attempt, two-tap delete,
badge-only cards.

**Round 2** (from a UX interview: Android + Chrome; usually grade + outcome change per attempt;
mistakes are fixed by editing from the history):

- sheets open from the top, so the keyboard doesn't cover the fields;
- the keyboard's Done key closes it;
- one-line chip rows that scroll sideways, at most 8 chips;
- the outcome as a text-first field with new-outcome chips per category (replacing the
  custom-outcome block);
- later tweaks: 48px-tall, at least 64px-wide pill chips, even spacing, a chevron instead of
  Change/Hide, white headers without the pin icon, "attempt" instead of "entry" everywhere,
  activity before location in summaries, no forced capitals.

**Measured on the real log (171 attempts):** ordering chips by frequency instead of recency
gained little for fields and lost for outcomes, so all rows use recency; with 8 chips about
99% of the values a chip could offer were among them.

**Rejected:**

- a numeric keyboard for the angle (all fields stay equal);
- resizing the page when the keyboard opens (looks ugly);
- shortening long headers with "…" (postponed);
- remembering which history groups were opened.

**Messages:** the form shows no popups (red "add …" hints and faded save chips instead); the
backup menu keeps `alert`/`confirm` for now.

## 2026-11-16 · PWA

Installable as "CLog" with a climbing-holds icon, offline, persistent storage. Updates download
in the background and take over on the next launch, or right away from the menu's App Version
item; the app never reloads by itself, so an update can't interrupt logging.

## 2026-11-17 · Storage and sync

- **Stay on localStorage** (about 5 MB, roughly 20,000 attempts) until there is a concrete reason
  for IndexedDB: data near 2 MB, slow saves, or sync needing per-record writes. (Since 2026-11-22
  the trigger is the size warning at 1 MB: see Shared origin.)
- **Sync through one JSON file in Google Drive**, in the backup format, merged by id, rather than
  Google Sheets; viewing and analysis come from the separate CSV export.

## 2026-11-17 · Preact

The UI moved from hand-written DOM code to **Preact components with signals** (`preact`,
`@preact/signals`, about 8 KB gzipped): state is a few signals and everything shown is derived
from them, instead of refresh calls that must not be forgotten. The UI tests ran unchanged
before and after. Updates that must not flash on screen use layout effects.

## 2026-11-19 · Clean-up after the audit

Clearer names (`field-badge`, `attempt-status-<category>`, "sheet" ids), dead fallbacks removed,
collapsed history groups build no cards, the store holds its state in a signal read by all
views, the attempt sheet split into form state (`attemptForm.ts`) and small components.

**Testing:** real-browser tests with Playwright on the production build; Testing Library was
discussed and not adopted for now.

## 2026-11-19 · Final audit

- **Storage failures get a popup** (saving, deleting, reading at start, starting fresh): the
  one kind of problem the app can't fix itself. At start, the app then doesn't run at all
  rather than start empty and risk overwriting data that is only unreadable for now.
- **Popups stay for fatal events**; replacing the menu's `alert`/`confirm` with inline
  messages was dropped.
- **Sessions are keyed by the full local date**; the header still shows it without the year.
- **Empty backups import** (a valid file with only outcomes).
- Switching to an activity with no previous attempt highlights no outcome (editing keeps the
  attempt's own).

## 2026-11-20 · Goat icon

The gym-holds icon became a cartoon goat balancing on two small ledges of a steep rock face (white
goat, slate rock, amber sky), after a photo of ibex on a dam wall. Flat colours and one thick
outline keep goat and rock readable down to 32px; the scene fits Android's round safe zone.

The PNG and ICO sizes are no longer committed: vite-plugin-pwa generates them from
`public/icon.svg` on every build (and in dev), and adds them to the manifest and the page head. A
browser test checks that every listed icon loads.

The installed app on a Pixel 9a kept the holds icon for days: Android only rebuilds an installed
app's icon when the manifest changes, and the new PNGs had the old file names. The PNG names now
end in a hash of `icon.svg` (`pwa-192x192-a3bc705b.png`), so each redrawing changes the manifest.

## 2026-11-22 · Shared origin

All of `zheka.github.io`'s projects share one browser origin, and so `localStorage` and its
quota; clog follows their rules
([SHARED-ORIGIN.md](https://github.com/zheka/zheka.github.io/blob/main/SHARED-ORIGIN.md)).

- **Names:** the saved data was already under `clog`. The prototype's keys
  (`climb_attempts_history`, `climb_outcomes_registry`), which the app used to remove after the
  first import on a device, are deleted by hand on each device instead, and the code for them
  was removed.
- **Size:** the menu shows the size of the saved data, in red past 1 MB (about 7,000 attempts,
  at about 140 characters each), without advice. The trigger for IndexedDB is now that warning
  rather than 2 MB. Failed saves already keep what was entered (see Final audit).
- Nothing else needed changing: the service worker and its caches are scoped to `/clog/`, and
  there are no cookies, secrets or third-party scripts. The Drive sync's token will fall under
  the same rules.

## 2026-11-26 · Same look on Pixel and iPhone

A polish pass so the app looks the same on a Pixel 8a/9a and on iPhones (see Phones in
design.md): safe-area insets with `viewport-fit=cover` and a translucent iPhone status bar, `dvh`
instead of `vh` (Safari's toolbars), app width up to 480px (the Pro Max models were boxed in at
412px), SVG icons for menu, + and close (the close button got a 38px tap area), CSS dots instead
of the 🟢🔴⚪ emoji on new-outcome chips, 16px input text, reset iOS button/input styling,
`:active` instead of `:hover` feedback, and a touch listener so iPhone shows it. An e2e test
checks the layout at 375, 393, 412 and 440px.

## 2026-11-26 · Two windows lost attempts

A user reported lost data on a Pixel 9a. Found: with the app open in two windows (installed app
and a Chrome tab, or a tab kept in the background), each window kept its own copy and saved the
whole of it, so a save in one window erased what the other had logged since it loaded.

- **Every change is made on the latest saved data:** before changing anything, the store takes
  in what another window saved (compared by the saved text). Windows also refresh on the
  `storage` event and when brought to the front.
- **Data a window can't read is never saved over** (e.g. a newer version saved it): the change
  is refused with a popup asking to reload.

**Rejected:** a lock so only one window can write (the installed app and a forgotten tab would
block each other); per-record merging (not needed while every change starts from the latest data).

## 2026-11-27 · Newer saved data: update, don't start fresh

Found in an audit: data saved by a newer version of the app (the next schema change, e.g. for
sync) showed the same problem screen as broken data, whose only way to keep logging was **Start
fresh**, which deletes it. This happens whenever two windows run different versions: the
installed app switches to a new version only on its next launch, while a browser tab may
already run it. So a two-tap mistake in the gym would have wiped a valid log.

- The problem screen tells the two cases apart. For newer data it offers **Update app** and
  **Download saved data**; Start fresh is not offered.
- **Rejected:** keeping Start fresh for newer data as a last resort (being stuck offline on an
  old version is better than deleting valid data; the other window still works).

## 2026-11-27 · One store for the saved data

Also from the audit: keeping windows in step was split between `storage.ts` (a module-level
"last seen" text), `store.ts` and `main.tsx`; failures were exceptions caught in three places
in three ways; unreadable data had two paths (the problem screen at start, a "Reload the app"
popup mid-session); and editing an attempt another window had deleted closed the sheet as if
saved while the edit was lost.

- The **store owns the saved data**: it loads and checks it, keeps what it last saw, and has a
  `status` (`ready` or `problem`). The app shows the problem screen whenever the status is
  `problem`, so a window on an old version gets **Update app** mid-session too.
- **Changes return a `Result`** (`ok`, or `gone` / `storage` / `unreadable` with a message)
  instead of throwing; the UI reports them in one helper. `storage.ts` is only where the text
  lives (a small interface, so the store tests run two "windows" on one in-memory storage).
- **Edit of a deleted attempt** is refused (`gone`) with a popup, and the sheet closes (there is
  nothing to save it to); deleting an already deleted attempt is fine.
- `Updates.status` became a signal, read by the menu and the problem screen.

**Rejected:** keeping the edit sheet open after `gone` (it can't save anywhere) or offering to
save it as a new attempt (rare; not worth the UI).

## 2026-12-27 · Schema `0.2.0`: sessions with nested attempts, fixed outcomes, "what was hard"

Reviewing two months of real data (312 attempts, 17 sessions) showed that logging 19 custom
failure-reason outcomes did not give actionable focus or periodization signal: outcomes drifted
between physical limiters (`crimp`, `power`, `body tension`) and fall mechanics (`swung off`,
`missed move`), gym grades didn't compare across locations, mixing `boulder`/`route`/`kilter`
within one gym visit was split into separate sessions, and sessions had no readiness or RPE
context.

- **Explicit `Session` records with nested `attempts`:** a session holds `id`, `startedAt`,
  `location`, optional `before` (`-1` weak / `0` ok / `1` strong), optional `after` (`-1` easy /
  `0` normal / `1` hard), and `attempts[]`. Storing `-1 / 0 / 1` numbers decouples UI wording
  from the schema and keeps ratings directly numeric for analysis. Nesting eliminates dangling
  `sessionId`s, drops repeated `location` and `sessionId` fields from attempts, and keeps
  backups self-contained for humans and AI.
- **No `endedAt` or `active` flag:** the active session is derived from `startedAt` / latest
  attempt time (`sameSessionHours`) and whether `after` is set. Duration is computed from
  attempts rather than when `after` was tapped.
- **Fixed outcomes in `config.ts`:** `onsight` (routes), `flash`, `send`, `fail`, `working`.
- **Optional multi-select tags (`tags?: string[]`, prompted as `"what was hard"`) on attempts:** recorded
  regardless of outcome (sent or failed), normalised lowercase names. Named `tags` in the schema
  to avoid confusion with `after: 1` ("hard") and `% hard` intensity. No top-level `tags`
  registry: chip suggestions derive directly from existing attempts by recency, so typos or
  deleted attempts never leave ghost tags behind.
- **No stored session classes or text notes yet:** periodization stats and future objective
  session classification (`deloading` / `capacity` / `strength` / `power` / `projecting`) are
  computed on the fly rather than stored; free-text session notes are postponed (can be added as
  an optional `0.2.1` field if a concrete need appears).
- **One-time conversion script (`0.1.x` → `0.2.0`):** like the `1.2.0` → `0.1.0` switch, old
  backups are converted once by a standalone script (`scripts/migrate-v1-to-v2.mjs`) so the app
  stays strictly `0.2.0`. Consecutive same-day/same-location attempts group into sessions
  (`before`/`after` omitted to keep historical data honest), `work` outcomes map to `working`,
  and all `failure` outcomes move as-is to `outcome: "fail"` + `tags: [name]` (lossless; old
  fall-mechanics tags naturally roll off the recency chip row).

**Rejected:**

- Top-level `tags` registry (no per-tag metadata to store; risks orphaned tags).
- Flat `attempts[]` with `sessionId` foreign key (harder to inspect, larger JSON, extra orphan
  handling; nested still merges cleanly by `id` for future Drive sync).
- Storing `active` or `endedAt` on sessions (`startedAt` + `after` + `sameSessionHours` is
  objective and sufficient).
- Global median comparisons for session duration/intensity (skewed by whatever training block
  preceded the current session).

## 2026-12-27 · Two-screen UI (`Home` and `Session`)

Since past sessions are rarely opened in detail and past attempts are rarely inspected while
climbing, the single history list was replaced by two focused screens without a tab bar:

- **Screen 1 · Home:** periodization graph (aligned Intensity `% hard` and Volume tracks over a
  real calendar X-axis, `[4w][8w][all]`) at the top, flat newest-first recent sessions below
  (no week grouping; each row shows `after` only so omitted `after` stands out naturally), and
  `+` (`New session`) opening Screen 2 directly.
- **Screen 2 · Session:** collapsible per-session details (`location`, `before`, `after`,
  two-tap `Delete session`) at the top, live session stats/intensity breakdown in the middle
  (tries, hard %, duration, stacked outcome bar, per-activity grade spread, hard tags), recent
  attempts at the bottom (tapping a card opens the Attempt sheet), and `+` (`New attempt`).
- **No separate New/Edit Session modal:** tapping `New session` opens Screen 2 immediately with
  the Session details section expanded.
- **Smart launch:** opens on Screen 2 when the latest session is active (`!after` and within
  `sameSessionHours`), otherwise Screen 1.

**Rejected:**

- Tab bar (`Sessions | Stats`) and separate New/Edit Session modal sheet (unnecessary navigation
  and sheet overhead).
- Separate active-session banner on Home (the active session is already the top recent session;
  highlighting sessions without `after` handles both in-progress and unfinished sessions).
- Week grouping on the recent sessions list (the calendar X-axis on the graph already shows
  weekly rhythm and rest gaps).

## 2026-12-28 · Cross-gym grade calibration, uncoupled periodization graphs, and live session compass

Analysing the real 17-session log showed three gaps in the initial per-gym `maxSent` stats:
easy 1-visit travel gyms inflated to `100% max`, pure color circuits fell back to alphabetical
order, and grade-weighted Load correlated heavily (`r = 0.85`) with Difficulty so high-volume
capacity sessions visually mirrored low-volume strength sessions.

- **Calibrated cross-gym baseline (no schema changes):** 12-week benchmark scales (`>= 2`
  sessions, `>= 3` fails, `>= 1` send) anchor directly to `maxSent` and fit per-activity MAP
  logistic outcome curves (with universal climbing priors below threshold); non-benchmark scales
  estimate `M_L` via regularized log-likelihood (sharing priors within standard systems `v`,
  `french`, `yds`, UIAA, while plain integers and colors stay gym-local); opaque color grades
  infer easiest-to-hardest order via within-session first-appearance precedence + empirical
  hardness; old unvisited gyms (> 12w) age by contemporaneous benchmark progression.
- **Uncoupled Intensity & Zone-Stacked Volume on Home:** dropping `2^Δ` from the bottom track
  makes Deload, Capacity, Strength, and Projecting visually distinct (`r = 0.23`), paired with
  mean + peak stems, hollow projecting dots, 8-week median Volume reference line, and a 1-line
  Window Volume Split.
- **2D Live Session Compass & gym-native block hints on Session:** plots `Peak % max` × `Volume`
  against the four block target boxes with recent-session context and progression trail. Active
  sessions show 4-row `"To finish this session as…"` hints using the current gym's own calibrated
  grades (scaling route volume ÷ 3); completed sessions collapse them into a compact zone split
  and gym grade guide.

**Rejected:**

- Manual grade conversion tables or per-gym settings (adds maintenance burden and schema bloat;
  inferred calibration works directly from `clog 0.2.0` attempts).
- Keeping Load on the Home bottom track (exponential `2^Δ` hides high-volume sub-max capacity
  blocks).
