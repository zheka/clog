import { useState } from 'preact/hooks';
import { AFTER_LABELS, formatDay } from '../core/sessions';
import { computeSessionStats, formatDuration, type PeriodRange } from '../core/stats';
import type { Session } from '../core/types';
import { OutcomeMixBar } from './OutcomeMixBar';
import { PeriodGraph } from './PeriodGraph';

interface Props {
  sessions: readonly Session[];
  onOpenSession: (sessionId: string) => void;
}

/**
 * Screen 1 (Home): periodization graph (`4w` / `8w` / `all`) at the top and a flat newest-first
 * list of recent sessions below.
 */
export function HomeScreen({ sessions, onOpenSession }: Props) {
  const [range, setRange] = useState<PeriodRange>('4w');

  if (sessions.length === 0) {
    return (
      <div id="homeScreen" class="home-screen">
        <div class="empty-state">
          No sessions logged yet.
          <br />
          Tap + to start a session!
        </div>
      </div>
    );
  }

  const newestFirst = [...sessions].reverse();

  return (
    <div id="homeScreen" class="home-screen">
      <PeriodGraph
        sessions={sessions}
        range={range}
        onRangeChange={setRange}
        onSelectSession={onOpenSession}
      />

      <section id="sessionList" class="session-list" aria-label="Recent sessions">
        {newestFirst.map((session) => (
          <SessionRow key={session.id} session={session} onOpen={() => onOpenSession(session.id)} />
        ))}
      </section>
    </div>
  );
}

function SessionRow({ session, onOpen }: { session: Session; onOpen: () => void }) {
  const stats = computeSessionStats(session);
  const duration = formatDuration(stats.durationMinutes);
  const metaParts: string[] = [];
  if (stats.activities.length > 0) metaParts.push(stats.activities.join(' + '));
  if (duration !== '—') metaParts.push(duration);
  metaParts.push(`${stats.tries} ${stats.tries === 1 ? 'try' : 'tries'}`);
  if (stats.tries > 0) metaParts.push(`${stats.hardPct}% hard`);

  const unfinished = session.after === undefined;

  return (
    <button
      type="button"
      class={unfinished ? 'session-row unfinished' : 'session-row'}
      data-session-id={session.id}
      onClick={onOpen}
    >
      <div class="session-row-top">
        <div class="session-row-title">
          <span class="session-row-date">{formatDay(session.startedAt)}</span>
          <span class="session-row-location">{session.location}</span>
        </div>
        {session.after !== undefined && (
          <span class={`after-badge after-${session.after}`}>{AFTER_LABELS[session.after]}</span>
        )}
      </div>
      <div class="session-row-meta">{metaParts.join(' · ')}</div>
      <OutcomeMixBar mix={stats.mix} compact />
    </button>
  );
}
