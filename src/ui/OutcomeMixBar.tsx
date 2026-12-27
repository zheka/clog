import type { OutcomeMix } from '../core/stats';

interface Props {
  mix: OutcomeMix;
  /** Compact thin bar (Home recent sessions) vs. bar with legend counts (Session stats). */
  compact?: boolean;
}

const SEGMENTS: { key: keyof Omit<OutcomeMix, 'total'>; label: string; cls: string }[] = [
  { key: 'flash', label: 'onsight/flash', cls: 'mix-flash' },
  { key: 'send', label: 'send', cls: 'mix-send' },
  { key: 'fail', label: 'fail', cls: 'mix-fail' },
  { key: 'working', label: 'working', cls: 'mix-working' },
];

/** Stacked outcome mix bar (`onsight/flash` | `send` | `fail` | `working`). */
export function OutcomeMixBar({ mix, compact = false }: Props) {
  if (mix.total === 0) return null;
  return (
    <div class={compact ? 'outcome-mix compact' : 'outcome-mix'}>
      <div class="outcome-mix-bar" role="img" aria-label="Outcome mix">
        {SEGMENTS.map(({ key, cls }) => {
          const count = mix[key];
          if (count === 0) return null;
          const pct = (count / mix.total) * 100;
          return <span key={key} class={`outcome-mix-seg ${cls}`} style={{ width: `${pct}%` }} />;
        })}
      </div>
      {!compact && (
        <div class="outcome-mix-legend">
          {SEGMENTS.map(({ key, label, cls }) => {
            const count = mix[key];
            if (count === 0) return null;
            return (
              <span key={key} class="outcome-mix-item">
                <span class={`outcome-mix-dot ${cls}`} />
                {label} {count}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
