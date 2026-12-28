import {
  BLOCK_TARGETS,
  type CompassPoint,
  type IntensityZone,
  type SessionStats,
} from '../core/stats';

export interface RecentCompassPoint {
  sessionId: string;
  peakDifficultyPct: number;
  volume: number;
}

interface Props {
  stats: SessionStats;
  trail: readonly CompassPoint[];
  recentSessions: readonly RecentCompassPoint[];
  gradeGuide?: Record<IntensityZone, string> | null;
  isActive: boolean;
}

const SVG_W = 340;
const SVG_H = 148;
const PAD_L = 30;
const PAD_R = 12;
const PAD_T = 14;
const PAD_B = 26;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;
const PLOT_BOT = PAD_T + PLOT_H;

/**
 * 2D Live Session Compass (`Peak Intensity % max` × `Volume`) showing the four training-block
 * target boxes (with calibrated gym grade ranges inline), faint recent-session dots for context,
 * the current session's progression trail, and its live/final position marker.
 */
export function SessionCompass({ stats, trail, recentSessions, gradeGuide, isActive }: Props) {
  let maxPeak = Math.max(150, stats.peakDifficultyPct);
  let maxVol = Math.max(40, stats.volume);
  for (const r of recentSessions) {
    if (r.peakDifficultyPct > maxPeak) maxPeak = r.peakDifficultyPct;
    if (r.volume > maxVol) maxVol = r.volume;
  }

  const xCeil = Math.max(150, Math.ceil(maxPeak / 25) * 25);
  const yCeil = Math.max(40, Math.ceil(maxVol / 10) * 10);

  const xPos = (peak: number) => PAD_L + (Math.min(xCeil, Math.max(0, peak)) / xCeil) * PLOT_W;
  const yPos = (vol: number) => PLOT_BOT - (Math.min(yCeil, Math.max(0, vol)) / yCeil) * PLOT_H;

  const nowX = xPos(stats.peakDifficultyPct);
  const nowY = yPos(stats.volume);
  const yMid = Math.round(yCeil / 2);
  const xTicks = [50, 100, xCeil];

  return (
    <svg
      id="sessionCompassSvg"
      class="compass-svg"
      viewBox={`0 0 ${SVG_W} ${SVG_H}`}
      role="img"
      aria-label={`Session compass: ${stats.peakDifficultyPct}% peak intensity, ${stats.volume} volume`}
    >
      {/* Axis labels */}
      <text x={PAD_L} y={10} class="svg-track-label">
        Vol
      </text>
      <text x={PAD_L + PLOT_W / 2} y={SVG_H - 3} text-anchor="middle" class="svg-track-label">
        Peak % max
      </text>

      {/* Grid lines */}
      <line x1={PAD_L} y1={yPos(yMid)} x2={SVG_W - PAD_R} y2={yPos(yMid)} class="svg-grid" />
      <line x1={xPos(50)} y1={PAD_T} x2={xPos(50)} y2={PLOT_BOT} class="svg-grid" />
      <line x1={xPos(100)} y1={PAD_T} x2={xPos(100)} y2={PLOT_BOT} class="svg-ref-line" />

      {/* Four shaded block target boxes */}
      {BLOCK_TARGETS.map((box) => {
        const x1 = xPos(box.peakMin);
        const x2 = xPos(Math.min(box.peakMax, xCeil));
        const yTop = yPos(Math.min(box.volMax, yCeil));
        const yBot = yPos(box.volMin);
        const w = Math.max(0, x2 - x1);
        const h = Math.max(0, yBot - yTop);
        const grade = gradeGuide?.[box.zone];
        const stackGrade = Boolean(grade) && h >= 22;
        return (
          <g key={box.zone} class={`compass-box-group zone-${box.zone}`}>
            <rect
              x={x1}
              y={yTop}
              width={w}
              height={h}
              rx={3}
              class={`compass-box zone-${box.zone}`}
            />
            <text x={x1 + 4} y={yTop + 9} class={`compass-box-label zone-${box.zone}`}>
              {grade && !stackGrade ? `${box.label} ${grade}` : box.label}
            </text>
            {grade && stackGrade && (
              <text x={x1 + 4} y={yTop + 18.5} class={`compass-box-grade zone-${box.zone}`}>
                {grade}
              </text>
            )}
          </g>
        );
      })}

      {/* Axes */}
      <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={PLOT_BOT} class="svg-axis" />
      <line x1={PAD_L} y1={PLOT_BOT} x2={SVG_W - PAD_R} y2={PLOT_BOT} class="svg-axis" />

      {/* Y ticks (origin 0 shared with X axis) */}
      <text x={PAD_L - 4} y={PAD_T + 3} text-anchor="end" class="svg-axis-label">
        {yCeil}
      </text>
      <text x={PAD_L - 4} y={yPos(yMid) + 3} text-anchor="end" class="svg-axis-label">
        {yMid}
      </text>
      <text x={PAD_L - 4} y={PLOT_BOT + 3} text-anchor="end" class="svg-axis-label">
        0
      </text>

      {/* X ticks */}
      {xTicks.map((tick, idx) => (
        <text
          key={tick}
          x={xPos(tick)}
          y={PLOT_BOT + 11}
          text-anchor={idx === xTicks.length - 1 ? 'end' : 'middle'}
          class="svg-axis-label"
        >
          {tick}
        </text>
      ))}

      {/* Faint recent-session context dots */}
      {recentSessions.map((r) => (
        <circle
          key={r.sessionId}
          cx={xPos(r.peakDifficultyPct)}
          cy={yPos(r.volume)}
          r={2.5}
          class="compass-context-dot"
        />
      ))}

      {/* Dashed progression trail through this session */}
      {trail.length >= 2 && (
        <polyline
          points={trail
            .map((pt) => `${xPos(pt.peakDifficultyPct).toFixed(1)},${yPos(pt.volume).toFixed(1)}`)
            .join(' ')}
          class="compass-trail"
        />
      )}
      {trail.slice(0, -1).map((pt) => (
        <circle
          key={`cp-${pt.attemptCount}`}
          cx={xPos(pt.peakDifficultyPct)}
          cy={yPos(pt.volume)}
          r={2}
          class="compass-trail-dot"
        />
      ))}

      {/* Current-session marker */}
      {isActive && (
        <circle cx={nowX} cy={nowY} r={7.5} class={`compass-now-halo mode-${stats.mode}`} />
      )}
      <circle
        cx={nowX}
        cy={nowY}
        r={4.5}
        class={`compass-now-dot mode-${stats.mode}${stats.isProjecting ? ' projecting' : ''}`}
      />
    </svg>
  );
}
