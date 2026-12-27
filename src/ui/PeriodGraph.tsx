import { computePeriodTimeline, PERIOD_RANGES, type PeriodRange } from '../core/stats';
import type { Session } from '../core/types';

interface Props {
  sessions: readonly Session[];
  range: PeriodRange;
  onRangeChange: (range: PeriodRange) => void;
  onSelectSession: (sessionId: string) => void;
}

const SVG_W = 340;
const SVG_H = 166;
const PAD_L = 30;
const PAD_R = 12;
const PLOT_W = SVG_W - PAD_L - PAD_R;

const INT_TOP = 18;
const INT_H = 54;
const INT_BOT = INT_TOP + INT_H;

const VOL_TOP = 94;
const VOL_H = 48;
const VOL_BOT = VOL_TOP + VOL_H;

const X_LABEL_Y = 160;

/**
 * Periodization graph card: aligned Intensity (`% hard`) line track and Volume bar track over
 * real calendar time, with `[4w][8w][all]` window selector and top `"what was hard"` tags.
 */
export function PeriodGraph({ sessions, range, onRangeChange, onSelectSession }: Props) {
  const timeline = computePeriodTimeline(sessions, range);
  const { points, maxVolume, ticks, hardTags } = timeline;

  const xPos = (frac: number) => PAD_L + frac * PLOT_W;
  const yInt = (pct: number) => INT_BOT - (pct / 100) * INT_H;
  const volHeight = (vol: number) => (maxVolume > 0 ? Math.max(3, (vol / maxVolume) * VOL_H) : 0);

  const linePoints = points
    .map((p) => `${xPos(p.x).toFixed(1)},${yInt(p.hardPct).toFixed(1)}`)
    .join(' ');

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
        {/* Top track: Intensity (% hard) */}
        <text x={PAD_L} y={11} class="svg-track-label">
          Intensity (% hard)
        </text>
        <line x1={PAD_L} y1={INT_TOP} x2={SVG_W - PAD_R} y2={INT_TOP} class="svg-grid" />
        <line
          x1={PAD_L}
          y1={INT_TOP + INT_H / 2}
          x2={SVG_W - PAD_R}
          y2={INT_TOP + INT_H / 2}
          class="svg-grid"
        />
        <line x1={PAD_L} y1={INT_BOT} x2={SVG_W - PAD_R} y2={INT_BOT} class="svg-axis" />
        <text x={PAD_L - 4} y={INT_TOP + 3} text-anchor="end" class="svg-axis-label">
          100
        </text>
        <text x={PAD_L - 4} y={INT_TOP + INT_H / 2 + 3} text-anchor="end" class="svg-axis-label">
          50
        </text>
        <text x={PAD_L - 4} y={INT_BOT + 3} text-anchor="end" class="svg-axis-label">
          0
        </text>

        {points.length >= 2 && <polyline points={linePoints} class="svg-intensity-line" />}
        {points.map((p) => (
          <circle
            key={`int-${p.sessionId}`}
            cx={xPos(p.x)}
            cy={yInt(p.hardPct)}
            r={4}
            class="svg-intensity-dot"
            onClick={() => onSelectSession(p.sessionId)}
          >
            <title>{`${p.dateLabel} · ${p.location}: ${p.hardPct}% hard (${p.tries} tries)`}</title>
          </circle>
        ))}

        {/* Bottom track: Volume */}
        <text x={PAD_L} y={VOL_TOP - 6} class="svg-track-label">
          Volume
        </text>
        <line x1={PAD_L} y1={VOL_TOP} x2={SVG_W - PAD_R} y2={VOL_TOP} class="svg-grid" />
        <line x1={PAD_L} y1={VOL_BOT} x2={SVG_W - PAD_R} y2={VOL_BOT} class="svg-axis" />
        {maxVolume > 0 && (
          <text x={PAD_L - 4} y={VOL_TOP + 3} text-anchor="end" class="svg-axis-label">
            {maxVolume}
          </text>
        )}
        <text x={PAD_L - 4} y={VOL_BOT + 3} text-anchor="end" class="svg-axis-label">
          0
        </text>

        {points.map((p) => {
          const h = volHeight(p.volume);
          const barW = 8;
          const cx = xPos(p.x);
          const bx = Math.max(PAD_L, Math.min(SVG_W - PAD_R - barW, cx - barW / 2));
          return (
            <rect
              key={`vol-${p.sessionId}`}
              x={bx}
              y={VOL_BOT - h}
              width={barW}
              height={h}
              rx={2}
              class="svg-volume-bar"
              onClick={() => onSelectSession(p.sessionId)}
            >
              <title>{`${p.dateLabel} · ${p.location}: vol ${p.volume} (${p.tries} tries)`}</title>
            </rect>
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

      {hardTags.length > 0 && (
        <div id="periodHardTags" class="period-hard-tags">
          <span class="period-hard-label">Hardest:</span>
          {hardTags.map(({ tag, count }) => (
            <span key={tag} class="hard-tag-summary">
              {tag} <span class="hard-tag-count">{count}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
