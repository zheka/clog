import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { config, findActivity, outcomeCategory } from '../config';
import { getField } from '../core/attempt';
import { AFTER_LABELS, BEFORE_LABELS, formatDay, formatTime } from '../core/sessions';
import { buildGradeBaseline, computeSessionStats, formatDuration } from '../core/stats';
import { suggestLocations } from '../core/suggestions';
import { cleanText } from '../core/text';
import { RATINGS, type Attempt, type Rating, type Session } from '../core/types';
import type { Store } from '../store';
import { Chevron } from './Chevron';
import { ChipRow } from './ChipRow';
import { DoneInput } from './DoneInput';
import { reported } from './dom';
import { OutcomeMixBar } from './OutcomeMixBar';
import { TwoTapButton } from './TwoTapButton';

interface Props {
  store: Store;
  /** `null` when starting a new session on a fresh install (draft awaiting a location). */
  sessionId: string | null;
  /** Initial ISO timestamp for an unsaved draft session. */
  draftStartedAt: string;
  /** Starts expanded for a new session or when location is empty. */
  startExpanded: boolean;
  onDraftCreated: (id: string) => void;
  onLocationEmptyChange: (empty: boolean) => void;
  onEditAttempt: (sessionId: string, attemptId: string) => void;
  onDeleted: () => void;
}

/**
 * Screen 2 (Session): collapsible session details (location, before, after, delete), live
 * session stats, and recent attempts (tap a card to edit).
 */
export function SessionScreen({
  store,
  sessionId,
  draftStartedAt,
  startExpanded,
  onDraftCreated,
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
  const [expanded, setExpanded] = useState(startExpanded || !cleanText(session?.location ?? ''));
  const locationInputRef = useRef<HTMLInputElement>(null);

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
    setExpanded(startExpanded || !cleanText(storedLocation));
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
  const before = session ? session.before : draftBefore;
  const after = session ? session.after : draftAfter;
  const attempts = session?.attempts ?? [];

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
      setExpanded(true);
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

  function toggleExpanded() {
    setExpanded((prev) => !prev || locationEmpty);
  }

  const query = typedLocation ? locationText : '';
  const locationChips = suggestLocations(sessions, query, config.maxChips);
  const baseline = useMemo(() => buildGradeBaseline(sessions), [sessions]);
  const stats = useMemo(
    () => (session ? computeSessionStats(session, baseline) : null),
    [session, baseline],
  );
  const isMixed = (stats?.activities.length ?? 0) > 1;

  const summaryParts = [cleanText(locationText) || 'New session', formatDay(startedAt)];
  if (before !== undefined && after !== undefined) {
    summaryParts.push(`${BEFORE_LABELS[before]} → ${AFTER_LABELS[after]}`);
  } else if (before !== undefined) {
    summaryParts.push(BEFORE_LABELS[before]);
  } else if (after !== undefined) {
    summaryParts.push(`→ ${AFTER_LABELS[after]}`);
  }

  return (
    <div id="sessionScreen" class="session-screen">
      {/* Section 1: Collapsible Session details */}
      <section id="sessionDetails" class="session-section">
        <div
          id="sessionDetailsHeader"
          class={expanded ? 'context-accordion-header' : 'context-accordion-header collapsed'}
          aria-expanded={expanded}
          onClick={toggleExpanded}
        >
          <span id="sessionDetailsSummary" class="context-summary">
            {summaryParts.join(' · ')}
          </span>
          <Chevron />
        </div>
        <div
          id="sessionDetailsBody"
          class={expanded ? 'context-collapsible-body' : 'context-collapsible-body hidden'}
        >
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

          <div class="form-group">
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

          <div class="form-group">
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
            <div class="stats-headline">
              <div class="stat-metric">
                <span class="stat-value">{stats.load}</span>
                <span class="stat-label">
                  load · {stats.tries} {stats.tries === 1 ? 'try' : 'tries'}
                </span>
              </div>
              <div class="stat-metric">
                <span class="stat-value">{stats.difficultyPct}%</span>
                <span class="stat-label">of max</span>
              </div>
              <div class="stat-metric">
                <span class="stat-value">{formatDuration(stats.durationMinutes)}</span>
                <span class="stat-label">duration</span>
              </div>
            </div>

            <OutcomeMixBar mix={stats.mix} />

            {stats.gradeSpread.length > 0 && (
              <div id="gradeSpread" class="grade-spread">
                {stats.gradeSpread.map(({ activity, grades }) => (
                  <div key={activity} class="grade-spread-row">
                    <span class="grade-spread-activity">{activity}</span>
                    <span class="grade-spread-values">
                      {grades.map((g) => `${g.grade} (${g.sent}/${g.tries})`).join(' · ')}
                    </span>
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
