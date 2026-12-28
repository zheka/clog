# Clog stats & periodization model

How Clog turns raw gym, route, and board attempts into cross-gym **Intensity** (`% max`),
uncoupled **Volume**, and explicit visual periodization across training modes.

- **Status:** Stage 1 (calibration), Stage 2 (Home periodization graphs), and Stage 2b
  (per-session live compass & block hints) are **implemented**. Stage 3 (subjective
  ratings) is planned once more `0.2.0` data is collected.
- **No schema changes:** everything is derived on the fly from `clog 0.2.0` sessions and
  attempts (no grade conversion tables, no gym settings, no extra taps while logging).

---

## Roadmap

1. **Stage 1 · Grade & difficulty calibration (shipped):** infer each gym's grade scale and
   offset relative to your current max—handling mixed grading systems, one-off travel gyms,
   and unnumbered color circuits.
2. **Stage 2 · Home periodization graphs (shipped):** uncoupled Intensity (mean + peak over zone
   bands) and Zone-Stacked Volume timeline + window volume split on the Home screen.
3. **Stage 2b · Per-session live compass & block hints (shipped):** Session screen 2D Live
   Session Compass (`Peak Intensity` × `Volume`) paired with dynamic 4-block hints using the
   current gym's calibrated grades.
4. **Stage 3 · Subjective context (planned):** combine external Volume/Intensity with `before`
   (readiness), `after` (RPE), and `"what was hard"` tags—e.g. flagging recovery fatigue when a
   `50% max` session feels `hard`.

---

## Stage 1 · Grade & difficulty calibration

### Why the simple per-gym max breaks

Anchoring every `(activity, location)` independently to its own `maxSent` fails in three
common situations:

1. **Easy visits to a new gym (e.g. travel):** if you visit a gym once and cruise sub-max
   problems (high flash/send rate), your highest cruise grade becomes `100% max`, inflating both
   Difficulty and Load.
2. **Different gyms using the same plain numbers:** `"7"` at Munich Boulderwelt (~12% send
   rate) and `"7"` at Seoul The Climb (~65% send rate) are completely different difficulties.
3. **Unnumbered color grades:** labels like `yellow`, `brown`, `grey` do not parse numerically
   and fall back to alphabetical sort (`blue < brown < grey < red < yellow`).

### 1. Grade parsing & scale types

Every attempt's `grade` string is parsed onto a normalized step scale where `1.0` ≈ one full
boulder-grade step (or one full UIAA number / two French sub-grades):

| Format         | Examples                           | Family    | Step rule                                                           |
| -------------- | ---------------------------------- | --------- | ------------------------------------------------------------------- |
| V-scale        | `v5`, `V4+`, `v4/v5`               | `v`       | `1.0` per V-grade (`±` = `±0.3`)                                    |
| French         | `6a`, `6b+`, `6b/6c`               | `french`  | `0.5` per sub-grade (`6a` → `6b` = `1.0`, `3 · num + sub/2`)        |
| YDS            | `5.11a`, `5.10+`, `5.10-`          | `yds`     | `0.25` per letter (`a=0, b=0.25, c=0.5, d=0.75`; `-=-0.25, +=0.75`) |
| UIAA / numeric | `6-`, `7`, `7/7+`, `7+/8-`         | `numeric` | `1/3` per `±`, midpoint for `/`                                     |
| Numbered color | `7 - grey`, `6: brown`, `5 (blue)` | `numeric` | Leading number parsed as `numeric` (separator `-` is not UIAA)      |
| Opaque / color | `yellow`, `brown`, `grey`, `comp`  | `null`    | Ordered via pairwise inference (below)                              |

**Scale grouping & dominant family:**

- `kilter` shares one global scale across all locations.
- All other activities (`boulder`, `route`) have one scale per `(activity, location)`.
- A scale adopts a parsed `family` only when the most frequent parsed family covers **≥ 50%** of
  attempts in the active pool (falling back to all-time attempts). Otherwise `family === null`
  and all grades on that scale use opaque ordering. Unparseable outlier labels on a parsed scale
  (e.g. `comp` in a numeric gym) are excluded from `maxSent`/calibration and receive neutral
  $\Delta = 0$.
- **Standard systems vs. gym-local circuits:** `v`, `french`, `yds`, and UIAA (a `numeric`
  scale where at least one grade is a pure UIAA modifier/split matching `+`, `-`, or `/`,
  excluding separator dashes in numbered colors like `7 - grey`) are recognized as standard
  cross-gym systems that may share a calibration prior within the same activity. Plain integers
  (`1..8`), numbered colors, and opaque color labels stay strictly gym-local.

### 2. Ordering opaque / color grades (no numeric prefixes needed)

When a scale has no dominant parsed family (`family === null`, e.g. pure color grades), grades
are ordered `0, 1, …, k-1` instead of alphabetically, combining two signals across all sessions
at that gym:

1. **Within-session first-appearance precedence:** for every pair `(A, B)` that appears in the
   same session, if `A` first appears before `B`, add `+1` vote for `A < B` (climbers warm up
   from easier to harder). Using within-session pairs avoids bias when some sessions skip easy
   warmup colors.
2. **Empirical outcome hardness:** for each grade `g`, compute a smoothed hardness score in
   `[0, 1]`:
   $$h(g) = \frac{0 \cdot F + 0.5 \cdot S + 1.0 \cdot X + 0.9 \cdot W + 0.35}{n + 1}$$
   where $F$ = `flash`/`onsight`, $S$ = `send`, $X$ = `fail`, $W$ = `working`, $n = F+S+X+W$.
   The pairwise outcome vote is $(h(B) - h(A)) \cdot \sqrt{\min(n_A, n_B, 6)} \cdot 1.2$.
3. **Rank score:** each grade's score is $\sum_{o \neq g} \tanh(\text{margin}(o, g))$, sorted
   ascending (breaking exact ties by hardness, then natural `compareGrades`).

This same inferred order is reused in `computeGradeSpread` so session grade spreads display
from easiest to hardest color.

_(Validation: stripping numeric labels on all 6 boulder gyms in the real 312-attempt log to
non-alphabetical color names recovered the exact true order on 7/7 test cases, including
1-visit gyms and a session with a fluke warmup fail.)_

### 3. Baseline window (12 weeks / 84 days)

The active window is **12 weeks (`84` days)** ending at the latest session (or `now`).

**Why 12 weeks instead of 4 weeks:**

- **Upward progression is instant either way:** sending a new max updates the baseline the same
  day under both 4w and 12w.
- **Gym rotation & recovery:** rotating across several local gyms leaves only 1–2 visits per
  gym in 4 weeks; a 3–4 week illness, travel, or deload block would cause a 4-week window to
  forget your healthy max and make cautious comeback sessions falsely spike to `95–100% max`.
- **Genuine long detraining** (e.g. a 3-month injury break) still resets the baseline once old
  peak sends roll past 12 weeks.

### 4. Benchmark scales & personal outcome curves

A scale is a **benchmark** when its active pool (recent 12w attempts if any, else all-time)
contains:

- **≥ 2 sessions**,
- **≥ 3 `fail` attempts** (evidence you actually pushed near limit), and
- **≥ 1 send** (`onsight` / `flash` / `send`).

Benchmark scales anchor directly to their recent `maxSent` (transparent and stable).

For each activity (`boulder`, `kilter`, `route`), we maintain two logistic curves mapping
relative grade $\Delta = v - M$ to outcome probabilities:

$$P(\text{send} \mid \Delta) = \sigma(a_s + b_s \Delta), \qquad P(\text{flash/onsight} \mid \Delta) = \sigma(a_f + b_f \Delta)$$

- **Universal climbing priors** (used when an activity has fewer than 15 benchmark non-working
  attempts or fewer than 5 benchmark fails, e.g. routes before redpoint projecting starts):
  - `boulder` / `kilter`: `send (a = -2.0, b = -1.6)`, `flash (a = -3.4, b = -1.8)`
    _(at $\Delta = 0$: ~12% send / 3% flash; at $\Delta = -1$: ~35% / 15%; at $\Delta = -2$: ~75% / 55%)_
  - `route`: `send (a = -1.1, b = -2.0)`, `flash (a = -2.9, b = -2.2)`
    _(at $\Delta = 0$: ~25% send / 5% onsight; at $\Delta = -1$: ~70% / 35%; at $\Delta = -2$: ~95% / 80%)_
- **Personal fit:** once an activity has enough benchmark data (≥ 15 non-working attempts and
  ≥ 5 fails across its benchmark scales), `(a, b)` for each curve are fitted via MAP logistic
  regression maximizing the L2-penalized log-likelihood with prior weight $\tau = 0.5$ toward
  the default prior $(a_0, b_0)$:
  $$\mathcal{L}(a, b) = \sum_{i=1}^{N} \Big[y_i \log \sigma(a + b \Delta_i) + (1 - y_i) \log\big(1 - \sigma(a + b \Delta_i)\big)\Big] - \frac{\tau}{2}\big((a - a_0)^2 + (b - b_0)^2\big)$$
  solved by Newton-Raphson (up to 25 iterations, stopping at $|\Delta a| + |\Delta b| < 10^{-7}$),
  with slope clamped to $b \le -0.2$ to preserve monotonicity.

### 5. Calibrating uncalibrated scales (`M_L`)

For every non-benchmark scale $L$ (e.g. a 1-visit travel gym, a first visit to a new local gym,
or a route gym with only onsights so far), we estimate the single scalar $M_L \ge \text{maxSent}_L$
(what grade on $L$'s scale equals $\Delta = 0$) by maximizing the regularized log-likelihood:

$$\mathcal{J}(M) = \sum_{i \in L} \ell(\text{outcome}_i \mid v_i - M) - \lambda (M - M_{\text{prior}})^2$$

over $M \in [\text{maxSent}_L,\; \max(\text{maxSent}_L, M_{\text{prior}}) + \text{maxShift}]$
(using a 0.05-step grid search refined by 24 iterations of golden-section search), where:

- `flash` / `onsight`: $\log \max(0.001,\; p_f)$
- `send`: $\log \max(0.001,\; p_s - p_f)$
- `fail`: $\log \max(0.001,\; 1 - p_s)$
- `working`: $0.25 \cdot \log \max(0.001,\; 1 - p_s)$ _(weak evidence of limit work, not cruising)_
- `maxShift`: `3.0` for boulders/kilter, `1.5` for routes.
- **Prior center $M\_{\text{prior}}$:**
  - If $L$ uses a standard system (`v`, `french`, `yds`, UIAA), compute a shared standard-system
    anchor $M_{\text{shared}}$ from the mean of calibrated benchmarks in `(activity, system)`
    (preferring recent 12w benchmarks), or—when no benchmarks exist yet and **≥ 2** scales share
    that `(activity, system)`—by running the same 1D calibration on their pooled active-pool
    attempts. Then set $M_{\text{prior}} = \max(\text{maxSent}_L, M_{\text{shared}})$.
  - Otherwise (gym-local integers, numbered colors, opaque colors, or a sole non-benchmark scale
    in its system), $M_{\text{prior}} = \text{maxSent}_L$.
- **Regularization $\lambda$:** light when the gym has failures (`0.15`, letting observed
  send/fail rates locate $M_L$ accurately); stronger when `fails === 0` (`1.0` standalone, `4.0`
  with a shared standard-system prior) so all-flash / all-onsight visits stay cleanly bounded.

### 6. Aging old unvisited gyms as you progress

If a scale $L$ has **no attempts in the last 12 weeks** (e.g. a trip gym from months ago), its
outcomes reflect your ability _at the time of the trip_. To keep historical sessions anchored to
your **current** ability as you improve, we match every same-activity benchmark scale $B$ that
both has attempts in the current 12-week window and had ≥ 1 sent attempt in the contemporaneous
window $[\text{lastVisit}_L - 84\text{d},\; \text{lastVisit}_L + 14\text{d}]$ (where
`AGING_GRACE_DAYS = 14`), and add their average positive progression:

$$M_L \leftarrow M_L + \overline{\max\!\big(0,\; M_B^{\text{now}} - M_B^{\text{at visit}}\big)}$$

### 7. Attempt Effort, Session Load & Difficulty

Given $\Delta = v(g) - M_L$, attempt effort is unchanged from the current model:

- **Grade factor:** $g(\Delta) = \min(1.5,\; 2^{\Delta})$
  _($\Delta = 0 \to 1.0$, $-1 \to 0.5$, $-2 \to 0.25$, $-3 \to 0.125$; projecting caps at $1.5$)_
- **Activity weight:** `boulder = 1`, `kilter = 1`, `route = 3`
- **Outcome effort:**
  - `onsight` / `flash` / `send`: `load = w · g`, `difficulty = g`
  - `fail`: `load = w · 0.8 · g`, `difficulty = g`
  - `working` with tags (crux work): `load = w · 0.5 · g`, `difficulty = g`
  - `working` without tags (rehearsal): `load = w · 0.25 · g`, `difficulty = 0.25 · g`
- **Session metrics:**
  - `Load` = $\sum \text{load}_i$
  - `Difficulty (% max)` = $\text{round}\!\big(100 \cdot \frac{\sum \text{load}_i \cdot \text{difficulty}_i}{\sum \text{load}_i}\big)$
  - `recentMedianLoad`: median non-empty session Load over the last 8 weeks (if ≥ 3 sessions).

---

## Stage 2 · Home screen periodization graphs (shipped)

Once every attempt has a calibrated $\Delta$ across all gyms and grading systems, the Home
screen makes **Deload**, **Capacity**, **Strength / Power**, and **Projecting** visually
distinct by separating **Intensity** from **Volume**.

### Why Volume is uncoupled from `2^Δ`

When the bottom track plots grade-weighted Load ($\sum w_i \cdot o_i \cdot 2^{\Delta_i}$), the
exponential $2^{\Delta}$ multiplies Intensity straight back into Volume. On the real 17-session
log, `Difficulty` and `Load` correlate at **`r = 0.85`**—high-volume sub-max sessions (`Nov 08`
Gangnam, 37 tries; `Dec 20–24` 8–9 route mileage sessions) shrink visually and mirror the top
track.

Dropping $2^{\Delta}$ from the bottom track and plotting **Volume** (boulder-equivalent tries)
stacked by intensity zone drops the correlation to **`r = 0.23`**, so the two tracks measure
genuinely orthogonal periodization axes:

- **Attempt volume:** $v_i = w(\text{activity}) \cdot o(\text{outcome})$, where
  `boulder = 1`, `kilter = 1`, `route = 3`, and `onsight/flash/send = 1.0`, `fail = 0.8`,
  tagged `working = 0.5`, untagged `working = 0.25`.
- **Attempt intensity zones** (by calibrated $\Delta = v(g) - M_L$):
  - **Easy / Deload** (emerald): $\Delta \le -1.75$ ($\le 30\%$ max)
  - **Capacity** (sky blue): $-1.75 < \Delta \le -0.5$ ($30\text{–}65\%$ max)
  - **Strength / Power** (amber): $-0.5 < \Delta \le +0.25$ ($65\text{–}105\%$ max)
  - **Projecting** (red): $\Delta > +0.25$ ($> 105\%$ max)
- **Peak intensity:** mean effective difficulty of the top $k = \max(1,\; \lceil 0.25 \cdot n \rceil)$
  hardest attempts in the session (using `0.25 · g` for untagged `working`, full `g` for sends,
  fails, and tagged `working`), rounded to `% max`, so mixed sessions with warmups still show
  whether you touched limit grades.
- **Session mode & projecting flag:**
  - `sendPct` = $\text{round}(100 \cdot \frac{F + S}{n})$
  - `isProjecting` = `sendPct < 20 && peakDifficultyPct >= 100`
  - `mode`: `project` if `isProjecting` or `difficultyPct > 105`; else `strength` if
    `difficultyPct >= 65`; else `capacity` if `difficultyPct >= 30`; else `easy`.
- **Recent 8-week median Volume (`recentMedianVolume`):** median non-empty session Volume over
  the last 8 weeks (`56` days), computed when ≥ 3 sessions fall in that window.

_(Total grade-weighted `Load` can remain as a combined session stress figure where useful,
while the Home periodization card plots uncoupled **Intensity** over **Zone-Stacked Volume**.)_

### Home card layout (`[4w] [8w] [all]`)

1. **Top track · Intensity (`% max`, calendar X-axis):**
   - Subtle horizontal zone bands (`Deload 0–30%`, `Capacity 30–65%`, `Strength 65–105%`,
     `Project 105–150%`).
   - Connected line across session **mean** Difficulty dots (broken across rest/illness gaps
     `> 10` days), with a vertical stem from each mean dot up to **Peak** (top 25%).
   - Dots colored by session mode; **hollow ring** when projecting (`send% < 20%` and
     `Peak ≥ 100%`) vs. solid when sending.
2. **Bottom track · Zone-Stacked Volume (aligned calendar X-axis):**
   - One vertical bar per session showing total boulder-equivalent Volume, stacked bottom-to-top
     by zone (`Easy` / `Capacity` / `Strength` / `Project`).
   - Dashed horizontal reference line at the recent 8-week median session Volume.
3. **Window Volume Split (1-line summary below the tracks):**
   - Single horizontal stacked bar + compact legend (`Easy % · Capacity % · Strength % · Project %`)
     for the selected `[4w | 8w | all]` window, followed by top tags.

### Visual signature of the four training modes

| Mode                 | Top track (Intensity)                     | Bottom track (Zone-Stacked Volume)                      |
| -------------------- | ----------------------------------------- | ------------------------------------------------------- |
| **Deload**           | Low (`< 30%`, emerald)                    | Short emerald bars (~10–14 tries)                       |
| **Capacity**         | Low–mid (`30–65%`, blue)                  | **Tall blue bars** (~25–38 tries) — tracks diverge      |
| **Strength / Power** | **High** (`65–105%`, amber)               | Moderate amber bars (~16–24 tries)                      |
| **Projecting**       | **Very high** (`> 105%`, red, hollow dot) | Short red bars (~10–16 tries) — tracks diverge opposite |

---

## Stage 2b · Per-session live compass & block hints (shipped)

Goal on the **Session screen**: while climbing, immediately see **where this session stands
right now** and **what to climb next (grade + remaining volume) to land in each block**
(`Deload`, `Capacity`, `Strength`, `Project`).

### Session stats card layout

1. **Headline row:** `Volume` (boulder-equivalent tries + raw try count), `Intensity`
   (`mean % max` + `peak % max`), and `Duration`.
2. **2D Live Session Compass (`Peak Intensity % max` × `Volume`):**
   - Uses the exact same uncoupled axes as the Home screen (`X = Peak % max`, `Y = Volume`).
   - Four softly shaded block target boxes:
     - **Deload** (emerald): Peak `0–35%`, Volume `0–15`
     - **Capacity** (sky blue): Peak `25–70%`, Volume `20–38`
     - **Strength / Power** (amber): Peak `70–108%`, Volume `14–28`
     - **Projecting** (red): Peak `108–145%`, Volume `8–20`
   - Faint muted background dots show up to **20** recent non-empty sessions within **±84 days**
     of the current session for personal reference context.
   - A dashed **session trail** connects cumulative checkpoints `(peakDifficultyPct, volume)`
     through the session (every attempt `1..n` for $n \le 4$; quartiles `25% / 50% / 75% / 100%`
     for $n > 4$) leading to a highlighted **current-session marker** (`NOW` on active sessions;
     final position on past sessions).
3. **4-row Block Hints (`To finish this session as…`, shown on active sessions):**
   - Each row pairs the block name with **this gym's calibrated grade range** derived directly
     from $M_L$ (formatted in the gym's own scale—plain integers, UIAA, V-scale, French, YDS,
     numbered colors, or inferred color names—so no mental conversion is needed), plus a dynamic
     action hint scaled to the latest attempt's activity (`tries` for boulder/kilter, `routes`
     divided by `3` for route):
     - **Deload** (target Peak `0–35%`, Vol `0–15`): `Passed` if `Peak > 35%` or `Vol > 15`;
       otherwise `In zone ✓` (switching to `Stop soon (+N easy max)` once `Vol ≥ 8`).
     - **Capacity** (target Peak `25–70%`, Vol `20–38`, steering range `20–30`): `Passed` if
       `Peak > 70%` or `Vol > 38`; `In zone ✓` if `Vol ≥ 20` and `Peak ≥ 25%`; otherwise
       `+N–M tries on <grade> (keep high send%)` (`on-track` when `Peak ≥ 25%`).
     - **Strength** (target Peak `70–108%`, Vol `14–28`, steering range `14–24`): `Passed` if
       `Peak > 108%` or `Vol > 28`; `In zone ✓` if `Vol ≥ 14` and `Peak ≥ 70%`; otherwise
       `+N–M tries on <grade>` (`on-track` when `Peak ≥ 70%`).
     - **Project** (target Peak `108–145%`, Vol `8–20`, steering range `8–16`): `Passed` if
       `Vol > 20` (`High volume — save for fresh day`); `In zone ✓` if `Vol ≥ 8` and
       `Peak ≥ 108%`; otherwise `Switch to <grade> now (+N–M tries while fresh)` (or
       `+N–M tries on <grade>` once `Peak ≥ 108%`).
   - On **completed / past sessions**, the live `"To finish this session as…"` instructions
     collapse into a compact zone-volume breakdown (`Easy · Capacity · Strength · Project`) and
     calibrated gym grade guide (`Gym scale: Easy · Cap · Str · Proj`).
4. **Outcome mix bar, zone-colored grade spread (using inferred color order), and top tags** below.

---

## Stage 3 · Subjective signals (future)

Once enough `0.2.0` sessions have `before` (`weak`/`ok`/`strong`) and `after`
(`easy`/`normal`/`hard`) ratings:

- Keep **objective** Difficulty/Load purely grade-and-outcome driven (never distort external
  load with RPE).
- Surface **divergence** between objective load and subjective feel (e.g. a `45% max` session
  rated `after: hard` flags accumulated fatigue or post-illness recovery; `85% max` rated
  `after: normal` signals readiness to push grades).

---

## Parameters reference

All predefined constants live in `src/core/stats.ts` (with display thresholds in
`src/ui/PeriodGraph.tsx` and `src/ui/SessionScreen.tsx`):

| Category    | Parameter             | Value                                                                                      | Role                                                              |
| ----------- | --------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Windows     | `BASELINE_DAYS`       | `84` days (12w)                                                                            | Active baseline, benchmark pool & curve fit window                |
| Windows     | `MEDIAN_WINDOW_DAYS`  | `56` days (8w)                                                                             | Median Volume/Load reference line (requires ≥ 3 sessions)         |
| Windows     | `AGING_GRACE_DAYS`    | `14` days                                                                                  | Post-visit match window `[lastVisit - 84d, lastVisit + 14d]`      |
| Windows     | `MAX_LINE_GAP_MS`     | `10` days                                                                                  | Breaks Intensity polyline on Home across long rest gaps           |
| Windows     | Compass context       | `±84` days, max `20`                                                                       | Faint recent-session dots on the 2D Session Compass               |
| Parsing     | Dominant family       | `≥ 50%` attempts                                                                           | Minimum parsed share before falling back to opaque color order    |
| Color order | Hardness weights      | `F=0, S=0.5, W=0.9, X=1.0`, `+0.35 / (n+1)`                                                | Smoothed empirical hardness $h(g)$                                |
| Color order | Pairwise hardness     | `1.2 · √min(n_A, n_B, 6)`                                                                  | Scales hardness votes against `±1` within-session order votes     |
| Benchmark   | Qualification         | `≥ 2` sessions, `≥ 3` fails, `≥ 1` send                                                    | Anchors scale directly to 12w `maxSent`                           |
| Curves      | Personal MAP gate     | `≥ 15` non-working, `≥ 5` fails                                                            | Minimum benchmark data per activity to fit `(a, b)`               |
| Curves      | MAP prior & clamp     | `τ = 0.5`, `b ≤ -0.2`, `≤ 25` iters                                                        | L2 shrinkage toward default curve; guarantees monotonicity        |
| Curves      | Boulder/Kilter prior  | `send (-2.0, -1.6)`, `flash (-3.4, -1.8)`                                                  | Default logistic outcome curves                                   |
| Curves      | Route prior           | `send (-1.1, -2.0)`, `flash (-2.9, -2.2)`                                                  | Default logistic outcome curves                                   |
| Calibration | `maxShift`            | `3.0` (boulder/kilter), `1.5` (route)                                                      | Search width above `max(maxSent, M_prior)`                        |
| Calibration | Regularization `λ`    | `0.15` (fails > 0), `1.0` (standalone), `4.0` (shared)                                     | Quadratic penalty toward $M_{\text{prior}}$                       |
| Calibration | Working & floor       | `0.25` weight, `0.001` prob floor                                                          | Weak fail evidence for `working`; prevents `-∞` log               |
| Effort      | `ACTIVITY_WEIGHTS`    | `boulder=1`, `kilter=1`, `route=3`                                                         | Boulder-equivalent Volume & Load weight (route hints `÷ 3`)       |
| Effort      | Outcome weights       | `send/flash/onsight=1.0`, `fail=0.8`, `working+tags=0.5`, `working=0.25`                   | Attempt Volume; untagged `working` also scales difficulty `×0.25` |
| Effort      | `MAX_GRADE_FACTOR`    | `1.5` (`g(Δ) = min(1.5, 2^Δ)`)                                                             | Exponential difficulty cap above max                              |
| Zones       | Attempt `Δ` cutoffs   | `≤ -1.75` Easy, `≤ -0.5` Cap, `≤ +0.25` Str, `> +0.25` Proj                                | Zone-stacked bars, grade badges, grade spread colors              |
| Zones       | Peak slice            | `max(1, ceil(0.25 · n))`                                                                   | Top-25% hardest attempts for Peak `% max`                         |
| Zones       | Home bands & modes    | `0–30%` / `30–65%` / `65–105%` / `105–150%`                                                | Top-track bands & dot mode colors                                 |
| Zones       | Projecting hollow dot | `send% < 20%` and `Peak ≥ 100%`                                                            | Hollow ring vs solid dot on Home & Compass                        |
| Compass     | `BLOCK_TARGETS`       | Deload `0–35% × 0–15`; Cap `25–70% × 20–38`; Str `70–108% × 14–28`; Proj `108–145% × 8–20` | Shaded boxes & live hint thresholds                               |
