import {
  computePeriodTimeline,
  INTENSITY_ZONES,
  PERIOD_RANGES,
  type GradeBaseline,
  type IntensityZone,
  type PeriodRange,
  type TimelinePoint,
  type ZoneVolume,
} from '../core/stats';
import type { Session } from '../core/types';

interface Props {
  sessions: readonly Session[];
  baseline?: GradeBaseline;
  range: PeriodRange;
  onRangeChange: (range: PeriodRange) => void;
  onSelectSession: (sessionId: string) => void;
}

const SVG_W = 340;
const SVG_H = 182;
const PAD_L = 32;
const PAD_R = 12;
const PLOT_W = SVG_W - PAD_L - PAD_R;

const INT_TOP = 18;
const INT_H = 66;
const INT_BOT = INT_TOP + INT_H;
const INT_CEIL = 150;

const VOL_TOP = 104;
const VOL_H = 54;
const VOL_BOT = VOL_TOP + VOL_H;

const X_LABEL_Y = 174;
/** Break the connecting line across rest/illness gaps longer than 10 days. */
const MAX_LINE_GAP_MS = 10 * 24 * 60 * 60 * 1000;

const BAR_WIDTH: Record<PeriodRange, number> = {
  '4w': 10,
  '8w': 7,
  all: 5,
};

const ZONE_BANDS: readonly { zone: IntensityZone; label: string; min: number; max: number }[] = [
  { zone: 'easy', label: 'Deload', min: 0, max: 30 },
  { zone: 'capacity', label: 'Capacity', min: 30, max: 65 },
  { zone: 'strength', label: 'Strength', min: 65, max: 105 },
  { zone: 'project', label: 'Project', min: 105, max: 150 },
];

const ZONE_LABELS: Record<IntensityZone, string> = {
  easy: 'Easy',
  capacity: 'Capacity',
  strength: 'Strength',
  project: 'Project',
};

/** Splits points into contiguous line segments broken by long gaps (> 10 days). */
function lineSegments(points: readonly TimelinePoint[]): TimelinePoint[][] {
  const segments: TimelinePoint[][] = [];
  let current: TimelinePoint[] = [];
  for (const p of points) {
    const prev = current[current.length - 1];
    if (prev && p.timestamp - prev.timestamp > MAX_LINE_GAP_MS) {
      if (current.length >= 2) segments.push(current);
      current = [p];
    } else {
      current.push(p);
    }
  }
  if (current.length >= 2) segments.push(current);
  return segments;
}

/** Rounds zone shares to integer percentages that sum cleanly to 100. */
function zonePercentages(zones: ZoneVolume): Record<IntensityZone, number> {
  const total = zones.easy + zones.capacity + zones.strength + zones.project;
  if (total <= 0) return { easy: 0, capacity: 0, strength: 0, project: 0 };
  const exact = INTENSITY_ZONES.map((z) => {
    const raw = (zones[z] / total) * 100;
    const floor = Math.floor(raw);
    return { z, floor, frac: raw - floor };
  });
  const rem = 100 - exact.reduce((sum, e) => sum + e.floor, 0);
  const byFrac = [...exact].sort((a, b) => b.frac - a.frac);
  const result = { easy: 0, capacity: 0, strength: 0, project: 0 };
  for (const e of exact) result[e.z] = e.floor;
  for (let i = 0; i < rem && i < byFrac.length; i++) result[byFrac[i].z]++;
  return result;
}

/**
 * Periodization graph card: uncoupled Intensity (`% max`, mean + peak over training zone bands)
 * and Zone-Stacked Volume (boulder-equivalent tries) over real calendar time, with `[4w][8w][all]`
 * selector, 8-week median Volume reference line, Window Volume Split, and top tags.
 */
export function PeriodGraph({ sessions, baseline, range, onRangeChange, onSelectSession }: Props) {
  const timeline = computePeriodTimeline(sessions, range, new Date(), undefined, baseline);
  const { points, maxVolume, maxDifficultyPct, recentMedianVolume, windowZones, ticks, tags } =
    timeline;

  const intCeil = Math.max(INT_CEIL, maxDifficultyPct);
  const xPos = (frac: number) => PAD_L + frac * PLOT_W;
  const yInt = (pct: number) => INT_BOT - (Math.min(intCeil, Math.max(0, pct)) / intCeil) * INT_H;
  const volHeight = (vol: number) => (maxVolume > 0 ? Math.max(3, (vol / maxVolume) * VOL_H) : 0);
  const barW = BAR_WIDTH[range];

  const segments = lineSegments(points);
  const yMaxRef = yInt(100);
  const yVolBaseline =
    recentMedianVolume !== null && maxVolume > 0
      ? VOL_BOT - (recentMedianVolume / maxVolume) * VOL_H
      : null;

  const windowTotal =
    windowZones.easy + windowZones.capacity + windowZones.strength + windowZones.project;
  const windowPcts = zonePercentages(windowZones);

  return (
    <section id="periodGraphCard" class="period-card">
      <div class="period-card-header">
        <span class="period-card-title">Intensity &amp; Volume</span>
        <div class="period-range-group" role="group" aria-label="Time window">
          {PERIOD_RANGES.map((r) => (
            <button
              key={r}
              type="button"
              class={r === range ? 'period-range-btn active' : 'period-range-btn'}
              data-range={r}
              aria-pressed={r === range}
              onClick={() => onRangeChange(r)}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      <svg
        id="periodGraphSvg"
        class="period-svg"
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        role="img"
        aria-label={`Intensity and volume over ${range}`}
      >
        {/* Top track: Intensity (% max) with training zone bands */}
        <text x={PAD_L} y={11} class="svg-track-label">
          Intensity (% max)
        </text>

        {ZONE_BANDS.map((band) => {
          const yTop = yInt(Math.min(band.max, intCeil));
          const yBot = yInt(band.min);
          const h = Math.max(0, yBot - yTop);
          return (
            <g key={`band-${band.zone}`}>
              <rect
                x={PAD_L}
                y={yTop}
                width={PLOT_W}
                height={h}
                class={`svg-zone-band zone-${band.zone}`}
              />
              <text
                x={SVG_W - PAD_R - 3}
                y={yTop + h / 2 + 2.5}
                text-anchor="end"
                class={`svg-band-label zone-${band.zone}`}
              >
                {band.label}
              </text>
            </g>
          );
        })}

        <line x1={PAD_L} y1={yMaxRef} x2={SVG_W - PAD_R} y2={yMaxRef} class="svg-ref-line" />
        <line x1={PAD_L} y1={INT_BOT} x2={SVG_W - PAD_R} y2={INT_BOT} class="svg-axis" />
        <text x={PAD_L - 4} y={INT_TOP + 3} text-anchor="end" class="svg-axis-label">
          {intCeil}
        </text>
        <text x={PAD_L - 4} y={yMaxRef + 3} text-anchor="end" class="svg-axis-label">
          100
        </text>
        <text x={PAD_L - 4} y={yInt(50) + 3} text-anchor="end" class="svg-axis-label">
          50
        </text>
        <text x={PAD_L - 4} y={INT_BOT + 3} text-anchor="end" class="svg-axis-label">
          0
        </text>

        {segments.map((seg, i) => (
          <polyline
            key={`seg-${i}`}
            points={seg
              .map((p) => `${xPos(p.x).toFixed(1)},${yInt(p.difficultyPct).toFixed(1)}`)
              .join(' ')}
            class="svg-intensity-line"
          />
        ))}

        {/* Vertical stems from session mean up to top-25% Peak intensity */}
        {points.map((p) => {
          const cx = xPos(p.x);
          const yMean = yInt(p.difficultyPct);
          const yPeak = yInt(p.peakDifficultyPct);
          const showStem = p.peakDifficultyPct > p.difficultyPct + 2;
          return (
            <g key={`int-${p.sessionId}`}>
              {showStem && (
                <>
                  <line
                    x1={cx}
                    y1={yMean}
                    x2={cx}
                    y2={yPeak}
                    class={`svg-peak-stem mode-${p.mode}`}
                  />
                  <line
                    x1={cx - 2.5}
                    y1={yPeak}
                    x2={cx + 2.5}
                    y2={yPeak}
                    class={`svg-peak-cap mode-${p.mode}`}
                  />
                </>
              )}
              <circle
                cx={cx}
                cy={yMean}
                r={3.8}
                class={`svg-intensity-dot mode-${p.mode}${p.isProjecting ? ' projecting' : ''}`}
                data-point-session={p.sessionId}
                onClick={() => onSelectSession(p.sessionId)}
              >
                <title>{`${p.dateLabel} · ${p.location}: ${p.difficultyPct}% mean, ${p.peakDifficultyPct}% peak, vol ${p.volume} (${p.tries} tries, ${p.sendPct}% send)`}</title>
              </circle>
            </g>
          );
        })}

        {/* Bottom track: Zone-Stacked Volume (boulder-equivalent tries) */}
        <text x={PAD_L} y={VOL_TOP - 6} class="svg-track-label">
          Volume (tries)
        </text>
        <line x1={PAD_L} y1={VOL_TOP} x2={SVG_W - PAD_R} y2={VOL_TOP} class="svg-grid" />
        <line x1={PAD_L} y1={VOL_BOT} x2={SVG_W - PAD_R} y2={VOL_BOT} class="svg-axis" />
        {yVolBaseline !== null && (
          <line
            x1={PAD_L}
            y1={yVolBaseline}
            x2={SVG_W - PAD_R}
            y2={yVolBaseline}
            class="svg-ref-line svg-median-line"
          />
        )}
        {maxVolume > 0 && (
          <text x={PAD_L - 4} y={VOL_TOP + 3} text-anchor="end" class="svg-axis-label">
            {maxVolume.toFixed(maxVolume >= 10 ? 0 : 1)}
          </text>
        )}
        <text x={PAD_L - 4} y={VOL_BOT + 3} text-anchor="end" class="svg-axis-label">
          0
        </text>

        {points.map((p) => {
          const totalH = volHeight(p.volume);
          const cx = xPos(p.x);
          const bx = Math.max(PAD_L, Math.min(SVG_W - PAD_R - barW, cx - barW / 2));
          const zoneSum = p.zones.easy + p.zones.capacity + p.zones.strength + p.zones.project;
          let curY = VOL_BOT;
          const activeZones = INTENSITY_ZONES.filter((z) => p.zones[z] > 0);
          return (
            <g
              key={`vol-${p.sessionId}`}
              class="svg-volume-bar"
              data-point-session={p.sessionId}
              onClick={() => onSelectSession(p.sessionId)}
            >
              <title>{`${p.dateLabel} · ${p.location}: vol ${p.volume} (Easy ${p.zones.easy} · Cap ${p.zones.capacity} · Str ${p.zones.strength} · Proj ${p.zones.project})`}</title>
              {zoneSum > 0 &&
                activeZones.map((z, idx) => {
                  const segH = (p.zones[z] / zoneSum) * totalH;
                  const y = curY - segH;
                  curY = y;
                  const isTop = idx === activeZones.length - 1;
                  return (
                    <rect
                      key={z}
                      x={bx}
                      y={y}
                      width={barW}
                      height={Math.max(1, segH)}
                      rx={isTop ? 1.5 : 0}
                      class={`svg-zone-seg zone-${z}`}
                    />
                  );
                })}
            </g>
          );
        })}

        {points.length === 0 && (
          <text
            x={PAD_L + PLOT_W / 2}
            y={(INT_BOT + VOL_TOP) / 2}
            text-anchor="middle"
            class="svg-empty-label"
          >
            {`No sessions in last ${range}`}
          </text>
        )}

        {/* Shared real calendar X-axis */}
        {ticks.map((tick, i) => {
          const anchor = i === 0 ? 'start' : i === ticks.length - 1 ? 'end' : 'middle';
          return (
            <text
              key={`tick-${i}`}
              x={xPos(tick.x)}
              y={X_LABEL_Y}
              text-anchor={anchor}
              class="svg-axis-label"
            >
              {tick.label}
            </text>
          );
        })}
      </svg>

      {windowTotal > 0 && (
        <div id="windowVolumeSplit" class="volume-split">
          <div class="volume-split-bar" role="img" aria-label="Window volume split by zone">
            {INTENSITY_ZONES.map((z) => {
              const val = windowZones[z];
              if (val <= 0) return null;
              return (
                <div
                  key={z}
                  class={`volume-split-seg zone-${z}`}
                  style={{ width: `${(val / windowTotal) * 100}%` }}
                />
              );
            })}
          </div>
          <div class="volume-split-legend">
            {INTENSITY_ZONES.map((z) => (
              <span key={z} class="volume-split-item">
                <span class={`zone-dot zone-${z}`} />
                {`${ZONE_LABELS[z]} ${windowPcts[z]}%`}
              </span>
            ))}
          </div>
        </div>
      )}

      {tags.length > 0 && (
        <div id="periodTags" class="period-tags">
          <span class="period-tags-label">Top tags:</span>
          {tags.map(({ tag, count }) => (
            <span key={tag} class="tag-summary">
              {tag} <span class="tag-count">{count}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
