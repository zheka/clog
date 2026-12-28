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

| Format         | Examples                           | Family    | Step rule                                 |
| -------------- | ---------------------------------- | --------- | ----------------------------------------- |
| V-scale        | `v5`, `V4+`, `v4/v5`               | `v`       | `1.0` per V-grade (`±` = `±0.3`)          |
| French         | `6a`, `6b+`, `6b/6c`               | `french`  | `0.5` per sub-grade (`6a` → `6b` = `1.0`) |
| YDS            | `5.11a`, `5.10+`                   | `yds`     | `0.25` per letter (`a/b/c/d`)             |
| UIAA / numeric | `6-`, `7`, `7/7+`, `7+/8-`         | `numeric` | `1/3` per `±`, midpoint for `/`           |
| Numbered color | `7 - grey`, `6: brown`, `5 (blue)` | `numeric` | Leading number parsed as `numeric`        |
| Opaque / color | `yellow`, `brown`, `grey`, `comp`  | `null`    | Ordered via pairwise inference (below)    |

**Scale grouping:**

- `kilter` shares one global scale across all locations.
- All other activities (`boulder`, `route`) have one scale per `(activity, location)`.
- **Standard systems vs. gym-local circuits:** `v`, `french`, `yds`, and UIAA (a `numeric`
  scale where at least one grade uses `+`, `-`, or `/`) are recognized as standard cross-gym
  systems that may share a calibration prior within the same activity. Plain integers (`1..8`)
  and opaque color labels stay strictly gym-local.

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
  ≥ 5 fails across its benchmark scales), `(a, b)` are fitted via MAP logistic regression
  (Newton-Raphson / IRLS with L2 prior weight `0.5` toward the default prior).

### 5. Calibrating uncalibrated scales (`M_L`)

For every non-benchmark scale $L$ (e.g. a 1-visit travel gym, a first visit to a new local gym,
or a route gym with only onsights so far), we estimate the single scalar $M_L \ge \text{maxSent}_L$
(what grade on $L$'s scale equals $\Delta = 0$) by maximizing the regularized log-likelihood:

$$\mathcal{J}(M) = \sum_{i \in L} \ell(\text{outcome}_i \mid v_i - M) - \lambda (M - M_{\text{prior}})^2$$

over $M \in [\text{maxSent}_L,\; \text{maxSent}_L + \text{maxShift}]$, where:

- `flash` / `onsight`: $\log p_f$
- `send`: $\log \max(0.001,\; p_s - p_f)$
- `fail`: $\log \max(0.001,\; 1 - p_s)$
- `working`: $0.25 \cdot \log \max(0.001,\; 1 - p_s)$ _(weak evidence of limit work, not cruising)_
- `maxShift`: `3.0` for boulders/kilter, `1.5` for routes.
- **Prior center $M\_{\text{prior}}$:**
  - If $L$ uses a standard system (`v`, `french`, `yds`, UIAA), compute a shared standard-system
    anchor from calibrated benchmarks in that system (or pooled non-benchmark attempts if none
    are calibrated yet) and set $M_{\text{prior}} = \max(\text{maxSent}_L, M_{\text{shared}})$.
  - Otherwise (gym-local integers or colors), $M_{\text{prior}} = \text{maxSent}_L$.
- **Regularization $\lambda$:** light when the gym has failures (`0.15`, letting observed
  send/fail rates locate $M_L$ accurately); stronger when `fails === 0` (`1.0` standalone, `4.0`
  with a shared standard-system prior) so all-flash / all-onsight visits stay cleanly bounded.

### 6. Aging old unvisited gyms as you progress

If an uncalibrated scale $L$ has **no attempts in the last 12 weeks** (e.g. a trip gym from
months ago), its outcomes reflect your ability _at the time of the trip_. To keep historical
sessions anchored to your **current** ability as you improve, we add the average positive
progression of same-activity benchmark scales that existed both around $L$'s last visit and in
the current 12-week window:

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
- **Peak intensity:** mean effective difficulty of the top 25% hardest attempts in the session
  (using `0.25 · g` for untagged `working`, full `g` for sends, fails, and tagged `working`),
  so mixed sessions with warmups still show whether you touched limit grades.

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
   - Faint muted background dots show your recent sessions for personal reference context.
   - A dashed **session trail** (e.g., checkpoints through the session) leads to a highlighted
     **current-session marker** (`NOW` on active sessions; final position on past sessions).
3. **4-row Block Hints (`To finish as…`, shown on active sessions):**
   - Each row pairs the block name with **this gym's calibrated grade range** derived directly
     from $M_L$ (formatted in the gym's own scale—plain integers, UIAA, V-scale, French, YDS,
     or inferred color names—so no mental conversion is needed), plus a dynamic action hint
     scaled to the session's active activity (`tries` for boulder/kilter, `routes` divided by
     `3` for route):
     - **Deload** (e.g. `≤ 5`): `In zone ✓` / `Stop soon (+N easy)` / `Passed (already touched harder grades)`
     - **Capacity** (e.g. `6`): `In zone ✓` / `+N–M tries on 6 (keep high send%)` / `High intensity — Strength/Project track`
     - **Strength** (e.g. `7`): `In zone ✓` / `+N–M tries on 7` (highlighted when currently on track)
     - **Project** (e.g. `8+`): `In zone ✓` / `Switch to 8+ now (+N–M tries while fresh)` / `High volume — save for fresh day`
   - On **completed / past sessions**, the live `"To finish as…"` instructions collapse into a
     compact zone-volume breakdown (`Easy · Capacity · Strength · Project`) and mode summary.
4. **Outcome mix bar, zone-colored grade spread, and top tags** below.

---

## Stage 3 · Subjective signals (future)

Once enough `0.2.0` sessions have `before` (`weak`/`ok`/`strong`) and `after`
(`easy`/`normal`/`hard`) ratings:

- Keep **objective** Difficulty/Load purely grade-and-outcome driven (never distort external
  load with RPE).
- Surface **divergence** between objective load and subjective feel (e.g. a `45% max` session
  rated `after: hard` flags accumulated fatigue or post-illness recovery; `85% max` rated
  `after: normal` signals readiness to push grades).
