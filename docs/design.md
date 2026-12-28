# Clog design

How the app works and why, as it is now. Planned work is marked **Planned**. The reasoning
behind the choices, the alternatives that were rejected and the history of the changes are in
[decisions.md](decisions.md). The code layout is in the [README](../README.md).

## Goals and principles

- **Purpose.** Log climbing attempts so their history can be analysed over time (by an AI) to
  help with training periodization, session focus, and volume/effort recommendations.
- **Personal tool first.** Built for my own use. Friendliness to new users is secondary.
- **Fastest possible logging.** Every tap counts while training: no confirmations for adding or
  editing, prefill everything, one tap to log.
- **Concepts are still evolving.** Data must stay easy to inspect, back up, and fix with scripts.
- **Where configuration lives:**
  - what the user **enters in the app** (sessions, attempts, `"what was hard"` tags) is data and
    lives in the **backup**;
  - everything else (activities, their fields, fixed outcomes, constants) is **built into the
    code**, in one explicit, typed file: `src/config.ts`. Category colours are in `src/style.css`.

## Names

The reference list of every name in the schema. The rest of this document uses them.

**Backup file**

| Name         | Meaning                                                   |
| ------------ | --------------------------------------------------------- |
| `version`    | `"clog 0.2.0"`: marks the file as a Clog backup + version |
| `exportedAt` | when the file was written (ISO timestamp)                 |
| `sessions`   | the log: sessions oldest first, each containing attempts  |

**Session**

| Name        | Meaning                                                                   |
| ----------- | ------------------------------------------------------------------------- |
| `id`        | random UUID, generated once, never changes                                |
| `startedAt` | when the session started (ISO timestamp)                                  |
| `location`  | gym or outdoor sector, free text (cleaned, case kept)                     |
| `before`    | optional pre-session rating: `-1` (`weak`), `0` (`ok`), `1` (`strong`)    |
| `after`     | optional post-session rating: `-1` (`easy`), `0` (`normal`), `1` (`hard`) |
| `attempts`  | the session's attempts, oldest first                                      |

**Attempt** (nested inside `session.attempts`)

| Name       | Meaning                                                                  |
| ---------- | ------------------------------------------------------------------------ |
| `id`       | random UUID, generated once, never changes                               |
| `loggedAt` | when the attempt was **logged**, not when the climb happened             |
| `activity` | `boulder`, `route` or `kilter` (can mix freely within a session)         |
| `outcome`  | fixed outcome: `onsight` (routes), `flash`, `send`, `fail`, `working`    |
| `tags`     | optional list of normalised tags, e.g. what felt hard (omitted if empty) |
| `grade`    | activity field (all activities), free text                               |
| `angle`    | activity field of `kilter`, free text (e.g. `"40"`)                      |

**Code configuration (`src/config.ts`)**

| Name                  | Meaning                                                            |
| --------------------- | ------------------------------------------------------------------ |
| `fields`              | activity fields, each defined once (no properties yet)             |
| `outcomes`            | fixed outcomes and their categories (`success`, `failure`, `work`) |
| `activities`          | the activity list, in tab order                                    |
| `name`                | activity name                                                      |
| `fields` (activity)   | the fields this activity uses, in form order                       |
| `outcomes` (activity) | which fixed outcomes this activity offers, in button order         |
| `sameSessionHours`    | inactivity window after which an open session auto-closes          |
| `maxChips`            | most chips in one chip row                                         |

**Elsewhere**

| Name       | Meaning                                                           |
| ---------- | ----------------------------------------------------------------- |
| `clog`     | the `localStorage` key: one value shaped like the backup          |
| `--chip-*` | CSS variables for every chip's size, shape and text (`style.css`) |

## Data model

### Session and attempts

A **session** represents one gym or crag visit (`id`, `startedAt`, `location`, optional `before`
and `after`, and its nested `attempts`). One session can freely mix activities (e.g. `boulder`
and `kilter` at the same gym), and multiple sessions on the same day at the same gym are stored
as separate sessions.

```json
{
  "id": "2c9a…",
  "startedAt": "2026-12-27T10:50:00.000Z",
  "location": "BW Ost",
  "before": 0,
  "after": 0,
  "attempts": [
    {
      "id": "6f1c…",
      "loggedAt": "2026-12-27T11:40:12.000Z",
      "activity": "kilter",
      "angle": "40",
      "grade": "v5",
      "outcome": "send",
      "tags": ["crimp", "body tension"]
    }
  ]
}
```

**Session vs. per-attempt.** The test is _what belongs to the visit vs. each climb_:

- **session:** `startedAt`, `location`, `before` (`-1` weak / `0` ok / `1` strong), `after`
  (`-1` easy / `0` normal / `1` hard);
- **attempt:** `loggedAt`, `activity` (`boulder` / `route` / `kilter`), activity fields
  (`grade`, `angle`, …), `outcome`, and optional `tags`.

**Why attempts are nested inside sessions.** An attempt belongs to exactly one session. Nesting
guarantees referential integrity (no dangling `sessionId`), avoids repeating a session UUID and
location on every attempt, and makes backups self-contained and easy for both humans and AI to
read.

**No derived fields in the schema.**

- **No `endedAt` or `active` flag:** the active session is derived — the latest session (by
  `startedAt`) when `after` is unset and its last activity (last attempt's `loggedAt`, or
  `startedAt` if empty) is within `sameSessionHours`. Setting `after` closes it immediately;
  starting a new session supersedes it; forgotten sessions auto-close after `sameSessionHours`.
- **Duration, intensity, volume, and periodization stats** are computed on the fly from the raw
  sessions and attempts (duration uses first/start to last attempt, never when `after` was
  tapped). Cross-gym grade calibration, intensity zones, and live block guidance are derived on
  the fly as specified in [stats-model.md](stats-model.md).
- **No top-level `tags` registry:** attempt tags have no per-tag metadata, so chip
  suggestions derive directly from `attempts` by recency (just like `location` and `grade`).
  Deleting or editing an attempt never leaves orphaned tags behind.

**Grades are deliberately vague.** Scales differ between gyms and drift over time; boards are
the exception. Within a session, grade + outcome + `"what was hard"` tags show the warmup vs.
working vs. limit spread without requiring cross-gym grade conversion.

**No problem identity.** Attempts on the same problem are not linked (too costly to log in
bouldering).

**Time.** Attempts may be logged live or in short bursts, so `loggedAt` is the logging time.
Analysis should rely on attempt order, counts, and overall session span rather than exact gaps
between consecutive attempts.

### Activities and fixed outcomes (in the code)

An activity is an objective type of effort, named as a shortened activity: `boulder`(ing),
`route` (climbing), `kilter`(boarding). Values that change often within a session (like the
board angle) are **activity fields**, not separate activities.

**Outcomes are fixed** in `src/config.ts` with fixed categories (`success`, `failure`, `work`):

- `onsight` (`success`, `route` only)
- `flash` (`success`)
- `send` (`success`)
- `fail` (`failure`)
- `working` (`work`)

```ts
// src/config.ts
export const config: AppConfig = {
  fields: { grade: {}, angle: {} },
  outcomes: [
    { name: 'onsight', category: 'success' },
    { name: 'flash', category: 'success' },
    { name: 'send', category: 'success' },
    { name: 'fail', category: 'failure' },
    { name: 'working', category: 'work' },
  ],
  activities: [
    { name: 'boulder', fields: ['grade'], outcomes: ['flash', 'send', 'fail', 'working'] },
    { name: 'route', fields: ['grade'], outcomes: ['onsight', 'flash', 'send', 'fail', 'working'] },
    { name: 'kilter', fields: ['angle', 'grade'], outcomes: ['flash', 'send', 'fail', 'working'] },
  ],
  sameSessionHours: 4,
  maxChips: 8,
};
```

- Activities appear as tabs in this order, named exactly as written (lowercase).
- Activity fields appear in the form in the listed order. All are free text with chips, per
  attempt, required, and prefilled. Grade is one of them, not a special field.
- Each field is defined once in `fields`, so it means the same in every activity that uses it.
  **Planned:** field properties (a `°` suffix, a label, a placeholder) when a need shows up.
- Field names are keys in the flat attempt record, so (checked by `src/config.test.ts`) they
  are lowercase letters and digits, not one of `id`, `loggedAt`, `activity`, `location`,
  `outcome`, `tags`, `updatedAt`, `deletedAt`, defined in `fields`, and unique within an
  activity.
- Activity names must be unique and normalised like tag names.
- Renaming or removing an activity or field that saved data uses needs a migration of the data;
  otherwise the next load shows the problem screen.

### "What was hard" tags (on attempts)

Instead of failure-reason outcomes, each attempt may record **what felt hard on this climb**
(`tags?: string[]`), **regardless of outcome** (on a `flash` or `send` just as much as on a
`fail` or `working` try).

- Optional, multi-select, omitted when empty (easy warmups take 0 extra taps).
- Each tag is a **normalised name** (`Body  Tension` → `body tension`), unique within an
  attempt.
- No separate tag list in the backup: candidates come from existing attempts by recency (same
  activity first, then all activities).

## Normalisation and matching

User input falls into two classes: **names**, which are ids, and **values**, where letter case
can carry meaning (`6a` vs `6A`).

**Cleaning** applies to everything the user types: Unicode NFC, trim, and collapse any run of
whitespace into one space. A value that is empty after cleaning is empty.

| Class      | Examples                                                  | Stored as               | Same when         |
| ---------- | --------------------------------------------------------- | ----------------------- | ----------------- |
| **Names**  | `"what was hard"` tags; activity, outcome and field names | cleaned + **lowercase** | equal             |
| **Values** | location, grade, angle, any activity field                | cleaned, **case kept**  | **exactly** equal |

- `BW Ost` and `bw ost` are **two different locations**. The app never changes the case of a
  value, also not when displaying it. Tapping a chip reuses an existing spelling.
- No other folding: `Öst` ≠ `Ost`, `40` ≠ `40°`.
- Chip filtering while typing **ignores case**: a value matches if it contains the typed text.
  Typos are not handled (`crnp` does not match `crimp`).

## Backup format

One JSON file holds the complete backup (all sessions with their nested attempts), for full
restore and for scripts.

```json
{
  "version": "clog 0.2.0",
  "exportedAt": "2026-12-27T22:30:00.000Z",
  "sessions": [
    {
      "id": "2c9a…",
      "startedAt": "2026-12-27T10:50:00.000Z",
      "location": "BW Ost",
      "before": 0,
      "after": 0,
      "attempts": [
        {
          "id": "6f1c…",
          "loggedAt": "2026-12-27T11:40:12.000Z",
          "activity": "boulder",
          "grade": "6",
          "outcome": "send",
          "tags": ["crimp"]
        }
      ]
    }
  ]
}
```

### Versioning

`version` is `"clog <semver>"`: one field marks the file as a Clog backup and versions it. It
is the **schema** version, independent of app releases. While it is `0.x`:

- **Minor** (`0.1` → `0.2`): may break (a field renamed, removed, or changed in meaning); needs a
  migration.
- **Patch** (`0.2.0` → `0.2.1`): a new optional field or a clarification; older files stay valid.

The app accepts **the same `0.minor` with a patch up to its own**. Newer files ("update the
app") and older minors ("upgrade the file") are refused; `0.1.x` backups are converted once
with a standalone script (`scripts/migrate-v1-to-v2.mjs`) rather than keeping legacy migration
code in the app:

- Consecutive same-day, same-location attempts group into sessions (`startedAt` = first
  attempt's `loggedAt`; `before` and `after` omitted).
- `success` outcomes keep `onsight`, `flash`, `send` (other `success` → `send`); `work`
  outcomes (`working`, `bailed off`) map to `working`.
- All `failure` outcomes move as-is to `outcome: "fail"` + `tags: [name]` (lossless; old
  fall-mechanics tags naturally roll off the recency chip row).

### Import is strict

Import **replaces all data** (no merge) and is **all-or-nothing**: nothing is fixed silently.
A file with any problem is refused with a list of what is wrong, e.g.
`session #2, attempt #5 (id 6f1c…): outcome "flashh" is not valid`. Checked: version, session
structure (`id`, `startedAt`, cleaned `location`, valid `before`/`after`), unknown activity,
field or outcome, invalid or unnormalised/duplicate `tags`, missing or duplicate ids (across
all sessions and across all attempts), invalid times, non-text field values, values that are not
cleaned.

"All fields required" is enforced by the **form**, not on stored data: attempts may lack a
field added to their activity later, and a field still defined in `fields` but no longer listed
for an activity is kept (and not shown).

### Saved data

The app keeps its data under the `localStorage` key `clog`, in the same shape as the backup.
The origin `zheka.github.io` is shared with other projects, whose rules
([SHARED-ORIGIN.md](https://github.com/zheka/zheka.github.io/blob/main/SHARED-ORIGIN.md)) clog
follows: every key it keeps is `clog` or starts with `clog-`, and it removes only its own. The
menu shows the size of the saved data and turns it red past 1 MB (1 million characters, about
7,000 attempts).

**More than one window:** the installed app and a browser tab (or two tabs) share the saved
data. Every change first takes in what another window saved since this one last read or wrote
it, so no window saves over another's attempts with stale data. A window also shows another's
saves when they happen and when it comes back to the front. If another window saved data this
one can't read (a newer version of the app), nothing is saved over it and the problem screen
(below) replaces the app, mid-session too: usually as soon as the window comes to the front,
at the latest on the next change (whose attempt is then entered again after updating).

On every load the data is **checked exactly like an import**. **Planned:** after a schema
change, old saved data is migrated silently on load.

If the check fails, the app shows only a **problem screen**: the list of problems and two
buttons, **Download saved data** (the raw data, unchanged) and a two-tap **Start fresh** (deletes
it and starts the app empty). So you can either stop until it is fixed (usually a config
mistake: fix and deploy) or reset and keep logging.

When a **newer version of the app** saved the data (e.g. a browser tab already runs a new
version while the installed app still runs the old one), the data is fine and the fix is to
update: the problem screen says so and offers **Update app** (switches to a waiting new version,
or checks and reloads; offline it says so) and **Download saved data**, but **no Start fresh**.

## Screens

The app has two screens (**Home** and **Session**) and two top-opening modal sheets (**Attempt
sheet** and **Backup menu**).

- **Launch:** if the latest session is active (`after` unset and its last activity — last attempt
  or `startedAt` — is within `sameSessionHours`), the app opens directly on **Session**;
  otherwise it opens on **Home**.

### Home screen

- **Header:** `Climbing Log` and the backup menu button.
- **Periodization graph card** (`4w` / `8w` / `all`): two aligned inline-SVG tracks sharing a
  real calendar X-axis (so rest days and illness gaps show up naturally as empty space, with the
  line broken across gaps > 10 days), backed by cross-gym grade calibration
  ([stats-model.md](stats-model.md)):
  - **Intensity** (`% max` — calibrated relative grade level per `(activity, location)`, or
    globally for `kilter`), plotted over subtle `Deload` / `Capacity` / `Strength` / `Project`
    bands with mode-colored mean dots (hollow ring when projecting: `send% < 20%` and
    `Peak ≥ 100%`) and vertical stems up to top-25% **Peak** intensity;
  - **Volume** (uncoupled boulder-equivalent tries, `route = 3×`), plotted as zone-stacked
    vertical bars (`Easy` / `Capacity` / `Strength` / `Project`) with a dashed recent 8-week
    median Volume reference line;
  - Below the tracks, a 1-line **Window Volume Split** stacked bar + zone percentage legend,
    followed by top tags in the selected window (hidden when empty).
- **Recent sessions:** flat newest-first list (no week grouping). Each row shows date,
  location, activities, duration, tries, volume, `% max`, `after` (`easy` / `normal` / `hard`,
  omitted when not set so unfinished sessions stand out), and a thin stacked outcome mix bar.
  Tapping a row opens it on the **Session** screen.
- **`+` button (`New session`):** immediately opens the **Session** screen for a new session
  (prefilled with the previous session's `location`, or a draft awaiting `location` on a fresh
  install).

### Session screen

Used for both the active session and any opened past session.

- **Header:** `←` back to Home, and `Location · Date`.
- **Section 1 · Session details (collapsible):** starts expanded for a new session or when
  `location` is empty; starts collapsed on existing sessions as a one-line summary
  (`BW Ost · Dec 27 · ok → normal ▸`). Contains:
  - `Location` input + recent location chips (`maxChips`, newest first);
  - `Before`: `weak` (`-1`) / `ok` (`0`) / `strong` (`1`) toggle buttons (second tap clears);
  - `After`: `easy` (`-1`) / `normal` (`0`) / `hard` (`1`) toggle buttons (second tap clears);
  - `Delete session` with two-tap confirmation (returns to Home).
- **Section 2 · Session stats:** headline Volume (boulder-equivalent tries + raw try count),
  Intensity (mean + top-25% peak `% max`), and duration; a **2D Live Session Compass**
  (`Peak % max` × `Volume`) with the four shaded block target boxes, faint recent-session dots,
  session trail, and current-session marker (`NOW` when active); on **active sessions**, 4-row
  `"To finish this session as…"` block hints with this gym's calibrated grade badge inline
  (scaling remaining volume to `routes` ÷ 3 on route sessions); on **completed sessions**, a
  compact zone-volume split bar and calibrated gym grade guide; stacked outcome mix bar
  (`onsight/flash` | `send` | `fail` | `working`) with counts; zone-colored per-activity grade
  spread (using inferred color order for pure color circuits); and top tags in this session.
  Replaced by a short prompt when the session has 0 attempts.
- **Section 3 · Attempts:** newest first. Each card shows time, optional activity badge (only
  when the session mixes >1 activity), the activity's fields as badges, the outcome badge in its
  category colour, and any `"what was hard"` tags. Tapping a card opens the Attempt sheet to
  edit/delete it.
- **`+` button (`New attempt`):** opens the Attempt sheet (inactive while session `location` is
  empty).

## Attempt form

### Prefill and kind

- `Location` lives on the session and is not part of the attempt form.
- A new attempt is **prefilled from the previous attempt** (in this session, or at this location,
  or overall) for `activity` (kind) and its activity fields.
- The **Kind** section (`boulder` / `route` / `kilter`) starts **collapsed** to the most recent
  attempt's kind. Expanding it and switching kind loads that kind's previous fields (same
  location first, then any location).
- `"What was hard"` tags always start **empty** on a new attempt (so easy warmups take 0 extra
  taps).

### Inputs and chips

- Text fields (`location` on the session screen, activity fields, and `"what was hard"`) are
  **text first with a chip row below**.
- Sheets (attempt form and backup menu) **open from the top**, so the keyboard (at the bottom)
  doesn't cover the fields. The keyboard's action key is **Done**: it closes the keyboard and
  saves nothing.
- A chip row is **one line that scrolls sideways**, with at most `maxChips` chips, an edge fade
  on the side with more, and no space when empty. All chips are pills of the same size (at least
  64×48px); outcome chips are bold and coloured by category.
- **Candidates come in pools**, most recent first within each, each distinct value once:

  | Chip row        | Pool 1                   | Pool 2        | Pool 3         |
  | --------------- | ------------------------ | ------------- | -------------- |
  | activity fields | same activity + location | same activity | all activities |
  | location        | all sessions             | –             | –              |
  | what was hard   | used with this activity  | used with any | –              |

- **Typed text ranks them:** values starting with it, then values containing it, then the rest
  (backfill for activity fields and location; no backfill for `"what was hard"`). A prefilled
  value does not filter; only typed text does.
- The **highlighted chip is the field's current value** (or selected tags for `"what was hard"`).

### "What was hard" and Outcomes

- **`"What was hard"`** is optional and multi-select: tapping a chip selects it without saving,
  moving it into a dedicated selected-tags row **above** the search input (tapping a selected tag
  removes it). The row below shows unselected history candidates. While typing a normalised tag
  not already in history or selected, a `+ <name>` chip appears below: tapping it selects the tag
  on this attempt and clears the input.
- **Outcomes** are a single fixed row per activity (`flash`, `send`, `fail`, `working`; plus
  `onsight` for `route`). Tapping an outcome chip **saves the attempt immediately**. The
  previous attempt's outcome (or when editing, the attempt's own) is highlighted.

### Saving and deleting

- **All activity fields are required.** An empty field shows a red hint ("add grade"), which is
  never part of the value. While any field is empty, the outcome chips are faded and inactive.
- **Popups only for what the app can't fix:** when the browser's storage fails (full, or
  blocked for the site). Saving or deleting then changes nothing and the sheet stays open with
  what was entered. If the storage can't be read at start, the app doesn't start (so it can't
  overwrite data that is only unreadable for now); a reload after allowing storage starts it.
- **Editing an attempt another window deleted** is refused with a popup ("it was deleted in
  another window") and the sheet closes; nothing is saved. Deleting an attempt or session that is
  already gone counts as done.
- **Editing keeps fields the form doesn't show** (defined but not listed for the activity).
  Fields the previous activity listed and the new one doesn't are dropped (kilter → boulder
  drops the angle).
- Adding and editing are **instant**: no confirmation.
- **Delete** (attempt or session) uses a two-tap confirmation inside the button: "Delete" →
  "Tap again to delete".

## Phones

The same layout on Android (Pixel 8a/9a, 412px wide) and iPhone (375–440px): the app is full
width up to 480px; the header, sheets, + button and list keep clear of the notch, status bar,
home indicator and gesture bar (safe-area insets, `viewport-fit=cover`); the installed iPhone app
draws under a translucent status bar like Android's coloured one. Icons are SVG and category marks
are CSS dots, not font glyphs or emoji, which differ between Roboto/Noto and SF/Apple. Inputs use
16px text (iPhone zooms into smaller), native control styling is reset, tap feedback uses
`:active` (sticky `:hover` is dropped on touch screens) and works on iPhone too.

## Backup menu

Export (JSON), import (JSON) and **App Version**, which shows the build and can check for and
install an update. Below them, the size of the saved data (red past 1 MB, see Saved data).
Import and export report with the browser's `alert`/`confirm`, kept for events the app can't fix
itself. A valid empty backup (`sessions: []`) can be imported.

## Planned

- **Backup scripts** (`npm run backup -- check | upgrade | rename-outcome | merge`), reusing the
  app's own validation, when first needed.
- **CSV export for analysis**, one-way, with outcomes expanded (`fell`, `failure`).
- **Sync** through one JSON file in Google Drive's app folder, in the backup format, merged by
  `session.id` and nested `attempt.id`. Needs `updatedAt` and `deletedAt` (a patch version);
  until then deletes are real deletes.
- **Subjective divergence signals** (Stage 3 of [stats-model.md](stats-model.md)): surfacing
  mismatches between objective Volume/Intensity and subjective `before`/`after` ratings once
  more `0.2.0` data is collected.

## Open questions

- After real-life use: the top sheets, outcomes on one line or two, chips above the fields, the
  chip count, whether the edge fade is clear enough.
- Long headers and card values wrap; shortening them with "…" was postponed.
- Editing an attempt's time, if it can be made unobtrusive.
- A `style` field for routes (autobelay, lead, top rope…), on hold.
