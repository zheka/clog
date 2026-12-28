import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { config, findActivity, outcomeCategory } from '../config';
import { getField } from '../core/attempt';
import {
  AFTER_LABELS,
  BEFORE_LABELS,
  formatTime,
  fromLocalDateTimeInput,
  isSessionActive,
  toLocalDateTimeInput,
} from '../core/sessions';
import {
  buildGradeBaseline,
  computeCalibratedGradeGuide,
  computeSessionBlockHints,
  computeSessionStats,
  computeSessionTrail,
  formatDuration,
  scaleKey,
} from '../core/stats';
import { suggestLocations } from '../core/suggestions';
import { cleanText } from '../core/text';
import { RATINGS, type Attempt, type Rating, type Session } from '../core/types';
import type { Store } from '../store';
import { ChipRow } from './ChipRow';
import { DoneInput } from './DoneInput';
import { reported } from './dom';
import { OutcomeMixBar } from './OutcomeMixBar';
import { SessionCompass, type RecentCompassPoint } from './SessionCompass';
import { TwoTapButton } from './TwoTapButton';

interface Props {
  store: Store;
  /** `null` when starting a new session on a fresh install (draft awaiting a location). */
  sessionId: string | null;
  /** Initial ISO timestamp for an unsaved draft session. */
  draftStartedAt: string;
  /** Controlled by the sticky session header toggle. */
  expanded: boolean;
  onDraftCreated: (id: string) => void;
  onDraftStartedAtChange: (iso: string) => void;
  onLocationEmptyChange: (empty: boolean) => void;
  onEditAttempt: (sessionId: string, attemptId: string) => void;
  onDeleted: () => void;
}

/**
 * Screen 2 (Session): collapsible session details (toggled from the sticky header), live
 * session stats, and recent attempts (tap a card to edit).
 */
export function SessionScreen({
  store,
  sessionId,
  draftStartedAt,
  expanded,
  onDraftCreated,
  onDraftStartedAtChange,
  onLocationEmptyChange,
  onEditAttempt,
  onDeleted,
}: Props) {
  const sessions = store.state.value.sessions;
  const session: Session | undefined =
    sessionId !== null ? sessions.find((s) => s.id === sessionId) : undefined;

  // Draft ratings held locally until the first non-empty location creates the session.
  const [draftBefore, setDraftBefore] = useState<Rating | undefined>(undefined);
  const [draftAfter, setDraftAfter] = useState<Rating | undefined>(undefined);
  const [locationText, setLocationText] = useState(session?.location ?? '');
  const [typedLocation, setTypedLocation] = useState(false);
  const locationInputRef = useRef<HTMLInputElement>(null);
  const startedAtInputRef = useRef<HTMLInputElement>(null);

  // Sync local location input when switching to a different session or when another window edits it.
  const storedLocation = session?.location ?? '';
  const prevSessionIdRef = useRef<string | null>(sessionId);
  useLayoutEffect(() => {
    const prevId = prevSessionIdRef.current;
    prevSessionIdRef.current = sessionId;
    // Draft just became saved from what the user is typing: preserve raw text and typing state.
    if (prevId === null && sessionId !== null && cleanText(locationText) === storedLocation) {
      return;
    }
    setLocationText(storedLocation);
    setTypedLocation(false);
  }, [sessionId]);

  useLayoutEffect(() => {
    if (sessionId !== null && cleanText(locationText) !== storedLocation && !typedLocation) {
      setLocationText(storedLocation);
    }
  }, [storedLocation]);

  const locationEmpty = !cleanText(locationText);
  useLayoutEffect(() => {
    onLocationEmptyChange(locationEmpty);
  }, [locationEmpty]);

  // If this session was deleted (e.g. in another window), leave the screen cleanly.
  if (sessionId !== null && !session) return null;

  const startedAt = session?.startedAt ?? draftStartedAt;
  const startedAtInputValue = toLocalDateTimeInput(startedAt);
  const before = session ? session.before : draftBefore;
  const after = session ? session.after : draftAfter;
  const attempts = session?.attempts ?? [];

  function saveStartedAt(raw: string) {
    const iso = fromLocalDateTimeInput(raw);
    if (!iso) {
      if (startedAtInputRef.current) startedAtInputRef.current.value = startedAtInputValue;
      return;
    }
    if (sessionId === null) {
      onDraftStartedAtChange(iso);
      return;
    }
    if (iso === session?.startedAt) return;
    if (
      !reported(store.updateSession(sessionId, { startedAt: iso }), "Couldn't update the session")
    ) {
      if (startedAtInputRef.current) startedAtInputRef.current.value = startedAtInputValue;
    }
  }

  function revertLocation() {
    setLocationText(storedLocation);
    setTypedLocation(false);
    if (locationInputRef.current) locationInputRef.current.value = storedLocation;
  }

  function saveLocation(raw: string, byTyping: boolean) {
    const cleaned = cleanText(raw);
    if (!cleaned) {
      setLocationText(raw);
      setTypedLocation(byTyping);
      return;
    }
    if (sessionId === null) {
      const res = store.addSession({
        location: cleaned,
        startedAt: draftStartedAt,
        before: draftBefore,
        after: draftAfter,
      });
      if (!reported(res, "Couldn't create the session") || !res.ok) {
        revertLocation();
        return;
      }
      setLocationText(raw);
      setTypedLocation(byTyping);
      onDraftCreated(res.id);
    } else if (cleaned !== storedLocation) {
      const res = store.updateSession(sessionId, { location: cleaned });
      if (!reported(res, "Couldn't update the session")) {
        revertLocation();
        return;
      }
      setLocationText(raw);
      setTypedLocation(byTyping);
    } else {
      setLocationText(raw);
      setTypedLocation(byTyping);
    }
  }

  function toggleBefore(value: Rating) {
    const next = before === value ? null : value;
    if (sessionId === null) {
      setDraftBefore(next ?? undefined);
      return;
    }
    reported(store.updateSession(sessionId, { before: next }), "Couldn't update the session");
  }

  function toggleAfter(value: Rating) {
    const next = after === value ? null : value;
    if (sessionId === null) {
      setDraftAfter(next ?? undefined);
      return;
    }
    reported(store.updateSession(sessionId, { after: next }), "Couldn't update the session");
  }

  function deleteSession() {
    if (sessionId === null) {
      onDeleted();
      return;
    }
    if (reported(store.deleteSession(sessionId), "Couldn't delete the session")) {
      onDeleted();
    }
  }

  const query = typedLocation ? locationText : '';
  const locationChips = suggestLocations(sessions, query, config.maxChips);
  const baseline = useMemo(() => buildGradeBaseline(sessions), [sessions]);
  const stats = useMemo(
    () => (session ? computeSessionStats(session, baseline) : null),
    [session, baseline],
  );
  const trail = useMemo(
    () => (session ? computeSessionTrail(session, baseline) : []),
    [session, baseline],
  );
  const recentContext = useMemo<RecentCompassPoint[]>(() => {
    if (!session) return [];
    const currentMs = Date.parse(session.startedAt);
    const windowMs = 84 * 24 * 60 * 60 * 1000;
    return sessions
      .filter(
        (s) =>
          s.id !== session.id &&
          s.attempts.length > 0 &&
          Math.abs(Date.parse(s.startedAt) - currentMs) <= windowMs,
      )
      .slice(-20)
      .map((s) => {
        const st = computeSessionStats(s, baseline);
        return {
          sessionId: s.id,
          peakDifficultyPct: st.peakDifficultyPct,
          volume: st.volume,
        };
      });
  }, [sessions, session, baseline]);

  const activeSession = session ? isSessionActive(session) : false;
  const primaryActivity = attempts.length > 0 ? attempts[attempts.length - 1].activity : null;
  const primaryScale =
    session && primaryActivity
      ? baseline.scales.get(scaleKey(primaryActivity, session.location))
      : undefined;
  const gradeGuide = primaryScale ? computeCalibratedGradeGuide(primaryScale) : null;
  const blockHints =
    activeSession && stats && gradeGuide && primaryActivity
      ? computeSessionBlockHints(stats, gradeGuide, primaryActivity)
      : null;
  const isMixed = (stats?.activities.length ?? 0) > 1;
  const duration = stats ? formatDuration(stats.durationMinutes) : '—';
  const hasOnsight = attempts.some((a) => a.outcome === 'onsight');
  const hasFlash = attempts.some((a) => a.outcome === 'flash');
  const flashLabel = hasOnsight && hasFlash ? 'onsight/flash' : hasOnsight ? 'onsight' : 'flash';

  return (
    <div id="sessionScreen" class={expanded ? 'session-screen details-open' : 'session-screen'}>
      {/* Section 1: Collapsible Session details (toggled from sticky header) */}
      <section
        id="sessionDetailsBody"
        class={expanded ? 'session-details-panel' : 'session-details-panel hidden'}
      >
        <div class="rating-row">
          <label for="sessionStartedAtInput">Start</label>
          <input
            ref={startedAtInputRef}
            id="sessionStartedAtInput"
            type="datetime-local"
            class="datetime-input"
            value={startedAtInputValue}
            onChange={(e) => saveStartedAt(e.currentTarget.value)}
          />
        </div>

        <div class="form-group">
          <label for="sessionLocationInput">Location</label>
          <DoneInput
            id="sessionLocationInput"
            class="required-input"
            placeholder="add location"
            value={locationText}
            inputRef={locationInputRef}
            onInput={(text) => saveLocation(text, true)}
          />
          <ChipRow id="sessionLocationChips" class="chips-container" items={locationChips}>
            {locationChips.map((loc) => (
              <span
                key={loc}
                class={loc === cleanText(locationText) ? 'chip-small current' : 'chip-small'}
                onClick={() => saveLocation(loc, false)}
              >
                {loc}
              </span>
            ))}
          </ChipRow>
        </div>

        <div class="rating-row">
          <label>Before</label>
          <div id="beforeRating" class="rating-picker" role="group" aria-label="Before session">
            {RATINGS.map((r) => (
              <button
                key={r}
                type="button"
                class={before === r ? `rating-btn active before-${r}` : 'rating-btn'}
                data-rating={String(r)}
                aria-pressed={before === r}
                onClick={() => toggleBefore(r)}
              >
                {BEFORE_LABELS[r]}
              </button>
            ))}
          </div>
        </div>

        <div class="rating-row">
          <label>After</label>
          <div id="afterRating" class="rating-picker" role="group" aria-label="After session">
            {RATINGS.map((r) => (
              <button
                key={r}
                type="button"
                class={after === r ? `rating-btn active after-${r}` : 'rating-btn'}
                data-rating={String(r)}
                aria-pressed={after === r}
                onClick={() => toggleAfter(r)}
              >
                {AFTER_LABELS[r]}
              </button>
            ))}
          </div>
        </div>

        <div class="form-actions">
          <TwoTapButton
            id="deleteSessionBtn"
            class="delete-btn visible"
            label="Delete session"
            confirmLabel="Tap again to delete"
            onConfirm={deleteSession}
            resetKey={sessionId ?? draftStartedAt}
          />
        </div>
      </section>

      {/* Section 2: Session stats */}
      <section id="sessionStats" class="session-stats-card">
        {!stats || stats.tries === 0 ? (
          <p class="empty-session-hint">
            {locationEmpty
              ? 'Add a location above, then tap + to log your first attempt.'
              : 'No attempts yet. Tap + to log your first attempt.'}
          </p>
        ) : (
          <>
            <div class="stats-strip">
              <span>
                <strong class="stat-num">{stats.tries}</strong>{' '}
                {stats.tries === 1 ? 'try' : 'tries'}
                {` (vol ${stats.volume})`}
              </span>
              <span class="stats-sep" aria-hidden="true">
                ·
              </span>
              <span>
                <strong class="stat-num">{stats.difficultyPct}%</strong>
                {` / ${stats.peakDifficultyPct}% peak`}
              </span>
              {duration !== '—' && (
                <>
                  <span class="stats-sep" aria-hidden="true">
                    ·
                  </span>
                  <strong class="stat-num">{duration}</strong>
                </>
              )}
            </div>

            <SessionCompass
              stats={stats}
              trail={trail}
              recentSessions={recentContext}
              gradeGuide={gradeGuide}
              isActive={activeSession}
            />

            {blockHints && (
              <div id="blockHints" class="block-hints">
                {blockHints.map((row) => (
                  <div
                    key={row.zone}
                    class={`block-hint-row status-${row.status} zone-${row.zone}`}
                    data-block={row.zone}
                  >
                    <span class="block-hint-name">
                      <span class={`zone-dot zone-${row.zone}`} />
                      {row.label}
                    </span>
                    <span class="block-hint-text">{row.hint}</span>
                  </div>
                ))}
              </div>
            )}

            <OutcomeMixBar mix={stats.mix} flashLabel={flashLabel} />

            {stats.gradeSpread.length > 0 && (
              <div id="gradeSpread" class="grade-spread">
                {stats.gradeSpread.map(({ activity, grades }) => (
                  <div key={activity} class="grade-spread-row">
                    {stats.gradeSpread.length > 1 && (
                      <span class="grade-spread-activity">{activity}</span>
                    )}
                    <div class="grade-spread-values">
                      {grades.map((g) => (
                        <span
                          key={g.grade}
                          class={g.zone ? `grade-spread-pill zone-${g.zone}` : 'grade-spread-pill'}
                        >
                          {`${g.grade} (${g.sent}/${g.tries})`}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {stats.tags.length > 0 && (
              <div id="sessionTags" class="session-tags">
                {stats.tags.map(({ tag, count }) => (
                  <span key={tag} class="tag-summary">
                    {tag} <span class="tag-count">{count}</span>
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {/* Section 3: Attempts (newest first; tap card to edit) */}
      {attempts.length > 0 && session && (
        <section id="sessionAttempts" class="attempts-list" aria-label="Attempts">
          {[...attempts].reverse().map((attempt) => (
            <AttemptCard
              key={attempt.id}
              attempt={attempt}
              showActivity={isMixed}
              onClick={() => onEditAttempt(session.id, attempt.id)}
            />
          ))}
        </section>
      )}
    </div>
  );
}

interface CardProps {
  attempt: Attempt;
  showActivity: boolean;
  onClick: () => void;
}

function AttemptCard({ attempt, showActivity, onClick }: CardProps) {
  const fields = (findActivity(attempt.activity)?.fields ?? []).filter((f) =>
    Boolean(getField(attempt, f)),
  );
  const tags = attempt.tags ?? [];
  return (
    <button type="button" class="attempt-card" data-attempt-id={attempt.id} onClick={onClick}>
      <div class="attempt-main-row">
        <div class="attempt-left">
          <span class="attempt-time">{formatTime(attempt.loggedAt)}</span>
          {showActivity && <span class="activity-badge">{attempt.activity}</span>}
          {fields.map((field) => (
            <span key={field} class="field-badge">
              {getField(attempt, field)}
            </span>
          ))}
        </div>
        <span class={`attempt-status-badge attempt-status-${outcomeCategory(attempt.outcome)}`}>
          {attempt.outcome}
        </span>
      </div>
      {tags.length > 0 && (
        <div class="attempt-tags">
          {tags.map((tag) => (
            <span key={tag} class="tag-badge">
              {tag}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}
