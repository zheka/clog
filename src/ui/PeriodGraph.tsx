import {
  computePeriodTimeline,
  PERIOD_RANGES,
  type GradeBaseline,
  type PeriodRange,
  type TimelinePoint,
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
const SVG_H = 166;
const PAD_L = 32;
const PAD_R = 12;
const PLOT_W = SVG_W - PAD_L - PAD_R;

const DIFF_TOP = 18;
const DIFF_H = 54;
const DIFF_BOT = DIFF_TOP + DIFF_H;

const LOAD_TOP = 94;
const LOAD_H = 48;
const LOAD_BOT = LOAD_TOP + LOAD_H;

const X_LABEL_Y = 160;
/** Break the connecting line across rest/illness gaps longer than 10 days. */
const MAX_LINE_GAP_MS = 10 * 24 * 60 * 60 * 1000;

const BAR_WIDTH: Record<PeriodRange, number> = {
  '4w': 10,
  '8w': 7,
  all: 5,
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

/**
 * Periodization graph card: aligned Difficulty (`% max`) line track and Load bar track over
 * real calendar time, with `[4w][8w][all]` window selector, recent Load baseline, and top tags.
 */
export function PeriodGraph({ sessions, baseline, range, onRangeChange, onSelectSession }: Props) {
  const timeline = computePeriodTimeline(sessions, range, new Date(), undefined, baseline);
  const { points, maxLoad, maxDifficultyPct, recentMedianLoad, ticks, tags } = timeline;

  const xPos = (frac: number) => PAD_L + frac * PLOT_W;
  const yDiff = (pct: number) => DIFF_BOT - (pct / maxDifficultyPct) * DIFF_H;
  const loadHeight = (load: number) => (maxLoad > 0 ? Math.max(3, (load / maxLoad) * LOAD_H) : 0);
  const barW = BAR_WIDTH[range];

  const segments = lineSegments(points);
  const yMaxRef = yDiff(100);
  const yBaseline =
    recentMedianLoad !== null && maxLoad > 0
      ? LOAD_BOT - (recentMedianLoad / maxLoad) * LOAD_H
      : null;

  return (
    <section id="periodGraphCard" class="period-card">
      <div class="period-card-header">
        <span class="period-card-title">Load &amp; Difficulty</span>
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
        aria-label={`Difficulty and load over ${range}`}
      >
        {/* Top track: Difficulty (% of current recent max) */}
        <text x={PAD_L} y={11} class="svg-track-label">
          Difficulty (% max)
        </text>
        <line x1={PAD_L} y1={DIFF_TOP} x2={SVG_W - PAD_R} y2={DIFF_TOP} class="svg-grid" />
        {maxDifficultyPct > 100 && (
          <line x1={PAD_L} y1={yMaxRef} x2={SVG_W - PAD_R} y2={yMaxRef} class="svg-ref-line" />
        )}
        <line x1={PAD_L} y1={yDiff(50)} x2={SVG_W - PAD_R} y2={yDiff(50)} class="svg-grid" />
        <line x1={PAD_L} y1={DIFF_BOT} x2={SVG_W - PAD_R} y2={DIFF_BOT} class="svg-axis" />
        <text x={PAD_L - 4} y={DIFF_TOP + 3} text-anchor="end" class="svg-axis-label">
          {maxDifficultyPct}
        </text>
        <text x={PAD_L - 4} y={yDiff(50) + 3} text-anchor="end" class="svg-axis-label">
          50
        </text>
        <text x={PAD_L - 4} y={DIFF_BOT + 3} text-anchor="end" class="svg-axis-label">
          0
        </text>

        {segments.map((seg, i) => (
          <polyline
            key={`seg-${i}`}
            points={seg
              .map((p) => `${xPos(p.x).toFixed(1)},${yDiff(p.difficultyPct).toFixed(1)}`)
              .join(' ')}
            class="svg-difficulty-line"
          />
        ))}
        {points.map((p) => {
          const afterCls = p.after !== undefined ? ` after-${p.after}` : '';
          return (
            <circle
              key={`diff-${p.sessionId}`}
              cx={xPos(p.x)}
              cy={yDiff(p.difficultyPct)}
              r={4}
              class={`svg-difficulty-dot${afterCls}`}
              onClick={() => onSelectSession(p.sessionId)}
            >
              <title>{`${p.dateLabel} · ${p.location}: ${p.difficultyPct}% max, load ${p.load} (${p.tries} tries)`}</title>
            </circle>
          );
        })}

        {/* Bottom track: Load (grade-weighted output) */}
        <text x={PAD_L} y={LOAD_TOP - 6} class="svg-track-label">
          Load
        </text>
        <line x1={PAD_L} y1={LOAD_TOP} x2={SVG_W - PAD_R} y2={LOAD_TOP} class="svg-grid" />
        <line x1={PAD_L} y1={LOAD_BOT} x2={SVG_W - PAD_R} y2={LOAD_BOT} class="svg-axis" />
        {yBaseline !== null && (
          <line x1={PAD_L} y1={yBaseline} x2={SVG_W - PAD_R} y2={yBaseline} class="svg-ref-line" />
        )}
        {maxLoad > 0 && (
          <text x={PAD_L - 4} y={LOAD_TOP + 3} text-anchor="end" class="svg-axis-label">
            {maxLoad.toFixed(maxLoad >= 10 ? 0 : 1)}
          </text>
        )}
        <text x={PAD_L - 4} y={LOAD_BOT + 3} text-anchor="end" class="svg-axis-label">
          0
        </text>

        {points.map((p) => {
          const h = loadHeight(p.load);
          const cx = xPos(p.x);
          const bx = Math.max(PAD_L, Math.min(SVG_W - PAD_R - barW, cx - barW / 2));
          return (
            <rect
              key={`load-${p.sessionId}`}
              x={bx}
              y={LOAD_BOT - h}
              width={barW}
              height={h}
              rx={2}
              class="svg-load-bar"
              onClick={() => onSelectSession(p.sessionId)}
            >
              <title>{`${p.dateLabel} · ${p.location}: load ${p.load}, ${p.difficultyPct}% max (${p.tries} tries)`}</title>
            </rect>
          );
        })}

        {points.length === 0 && (
          <text
            x={PAD_L + PLOT_W / 2}
            y={(DIFF_BOT + LOAD_TOP) / 2}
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
