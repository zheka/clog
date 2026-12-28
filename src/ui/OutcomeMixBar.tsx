import type { OutcomeMix } from '../core/stats';

interface Props {
  mix: OutcomeMix;
  /** Compact thin bar (Home recent sessions) vs. text counts only (Session stats). */
  compact?: boolean;
  /** Label for the `flash` bucket (`flash`, `onsight`, or `onsight/flash`). */
  flashLabel?: string;
}

const SEGMENTS: { key: keyof Omit<OutcomeMix, 'total'>; label: string; cls: string }[] = [
  { key: 'flash', label: 'flash', cls: 'mix-flash' },
  { key: 'send', label: 'send', cls: 'mix-send' },
  { key: 'fail', label: 'fail', cls: 'mix-fail' },
  { key: 'working', label: 'working', cls: 'mix-working' },
];

/** Outcome mix: thin bar on Home rows (`compact`), or colored text counts on Session stats. */
export function OutcomeMixBar({ mix, compact = false, flashLabel = 'flash' }: Props) {
  if (mix.total === 0) return null;
  if (compact) {
    return (
      <div class="outcome-mix compact">
        <div class="outcome-mix-bar" role="img" aria-label="Outcome mix">
          {SEGMENTS.map(({ key, cls }) => {
            const count = mix[key];
            if (count === 0) return null;
            const pct = (count / mix.total) * 100;
            return <span key={key} class={`outcome-mix-seg ${cls}`} style={{ width: `${pct}%` }} />;
          })}
        </div>
      </div>
    );
  }
  return (
    <div class="outcome-mix-legend" aria-label="Outcome mix">
      {SEGMENTS.map(({ key, label, cls }) => {
        const count = mix[key];
        if (count === 0) return null;
        return (
          <span key={key} class="outcome-mix-item">
            <span class={`outcome-mix-dot ${cls}`} />
            {key === 'flash' ? flashLabel : label} {count}
          </span>
        );
      })}
    </div>
  );
}
