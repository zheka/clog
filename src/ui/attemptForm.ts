import { batch, computed, effect, signal } from '@preact/signals';
import { config, findActivity } from '../config';
import { getField } from '../core/attempt';
import { cleanText, normalizeName } from '../core/text';
import type { Attempt } from '../core/types';
import type { Result, Store } from '../store';
import { reported } from './dom';

export type AttemptForm = ReturnType<typeof createAttemptForm>;

/**
 * The attempt form's state and actions, without any markup (see AttemptSheet.tsx for that).
 * State is signals; what depends on it (missing fields, faded chips) is computed from them.
 */
export function createAttemptForm(store: Store) {
  // --- state -------------------------------------------------------------------

  const isOpen = signal(false);
  /** Bumped on every open, so per-open things (the armed delete button) reset. */
  const openCount = signal(0);
  const sessionId = signal<string | null>(null);
  const editingId = signal<string | null>(null);
  const activity = signal(config.activities[0].name);
  /** The selected activity's own fields, as typed (cleaned only when saving). */
  const values = signal<Record<string, string>>({});
  /** Fields the user typed in since they were set: only typed text filters the chips. */
  const typed = signal<Record<string, boolean>>({});
  /** Kind picker bar: starts collapsed to the most recent attempt's kind. */
  const kindOpen = signal(false);
  /** Selected normalised attempt tags; always starts empty on a new attempt. */
  const tags = signal<string[]>([]);
  const tagText = signal('');
  /** Highlighted among the outcome chips: the previous attempt's, or the edited attempt's. */
  const currentOutcome = signal<string | null>(null);

  const activityConfig = computed(() => findActivity(activity.value));
  const fieldNames = computed(() => activityConfig.value?.fields ?? []);
  const availableOutcomes = computed(() => activityConfig.value?.outcomes ?? []);
  /** Required activity fields that are still empty. */
  const missing = computed(() => fieldNames.value.filter((f) => !cleanText(values.value[f] ?? '')));
  /** Saving needs every field: until then the outcome chips are faded and inactive. */
  const blocked = computed(() => missing.value.length > 0);
  const sessionLocation = computed(() => {
    const sid = sessionId.value;
    if (!sid) return '';
    return store.state.value.sessions.find((s) => s.id === sid)?.location ?? '';
  });

  // --- helpers -----------------------------------------------------------------

  const sessions = () => store.state.value.sessions;

  /**
   * Finds the previous attempt for prefilling:
   * - without `ofActivity`: last attempt in this session, else at this location, else overall;
   * - with `ofActivity`: last attempt of that activity at this location (incl. this session),
   *   else of that activity anywhere.
   */
  function findPreviousAttempt(targetSessionId: string, ofActivity?: string): Attempt | null {
    const all = sessions();
    const target = all.find((s) => s.id === targetSessionId);
    const loc = target?.location ?? '';
    const matches = (a: Attempt) => !ofActivity || a.activity === ofActivity;

    if (target) {
      for (let i = target.attempts.length - 1; i >= 0; i--) {
        if (matches(target.attempts[i])) return target.attempts[i];
      }
    }
    if (loc) {
      for (let si = all.length - 1; si >= 0; si--) {
        if (all[si].id === targetSessionId || all[si].location !== loc) continue;
        const list = all[si].attempts;
        for (let i = list.length - 1; i >= 0; i--) {
          if (matches(list[i])) return list[i];
        }
      }
    }
    for (let si = all.length - 1; si >= 0; si--) {
      if (all[si].id === targetSessionId) continue;
      const list = all[si].attempts;
      for (let i = list.length - 1; i >= 0; i--) {
        if (matches(list[i])) return list[i];
      }
    }
    return null;
  }

  /** Fills the current activity's fields from an attempt or existing values map. */
  function fillFromAttempt(from: Attempt | null) {
    const next: Record<string, string> = {};
    for (const f of fieldNames.value) next[f] = from ? getField(from, f) : '';
    values.value = next;
    typed.value = {};
  }

  function fillFromValues(from: Record<string, string>) {
    const next: Record<string, string> = {};
    for (const f of fieldNames.value) next[f] = from[f] ?? '';
    values.value = next;
    typed.value = {};
  }

  function show() {
    tagText.value = '';
    openCount.value++;
    isOpen.value = true;
  }

  function close() {
    isOpen.value = false;
    editingId.value = null;
  }

  /**
   * After a change to the saved data: closes the sheet if it worked. If it didn't, says why in a
   * popup and keeps the sheet open with what was entered (storage failed), or closes it when
   * there is nothing left to save to (deleted in another window; saved data became unreadable).
   */
  function closeAfter(result: Result, what: string) {
    reported(result, what);
    if (result.ok || result.reason !== 'storage') close();
  }

  // Close the sheet when saved data becomes unusable or when its session disappears (e.g.
  // deleted or replaced by a backup import in another window).
  effect(() => {
    if (store.status.value.kind !== 'ready') {
      close();
      return;
    }
    const sessions = store.state.value.sessions;
    const sid = sessionId.peek();
    if (isOpen.peek() && sid !== null && !sessions.some((s) => s.id === sid)) {
      close();
    }
  });

  // --- actions -----------------------------------------------------------------

  /** New attempt in `targetSessionId`, prefilled from the previous attempt. */
  function openNew(targetSessionId: string) {
    batch(() => {
      sessionId.value = targetSessionId;
      editingId.value = null;
      const prev = findPreviousAttempt(targetSessionId);
      activity.value =
        prev && findActivity(prev.activity) ? prev.activity : config.activities[0].name;
      fillFromAttempt(prev);
      tags.value = [];
      currentOutcome.value = prev?.outcome ?? null;
      kindOpen.value = false;
      show();
    });
  }

  function openEdit(targetSessionId: string, attemptId: string) {
    const sess = sessions().find((s) => s.id === targetSessionId);
    const attempt = sess?.attempts.find((a) => a.id === attemptId);
    if (!attempt) return;
    batch(() => {
      sessionId.value = targetSessionId;
      editingId.value = attempt.id;
      activity.value = attempt.activity;
      fillFromAttempt(attempt);
      tags.value = attempt.tags ? [...attempt.tags] : [];
      currentOutcome.value = attempt.outcome;
      kindOpen.value = false;
      show();
    });
  }

  /**
   * Switching activity: a new attempt loads that activity's previous fields (same location first,
   * then any location); when editing, or with no previous attempt, overlapping fields are kept.
   */
  function switchActivity(name: string) {
    batch(() => {
      const kept = values.value;
      activity.value = name;
      const sid = sessionId.value;
      const previous = !editingId.value && sid ? findPreviousAttempt(sid, name) : null;
      if (previous) fillFromAttempt(previous);
      else fillFromValues(kept);
      if (!editingId.value) currentOutcome.value = previous?.outcome ?? null;
    });
  }

  function setField(field: string, value: string, byTyping: boolean) {
    values.value = { ...values.value, [field]: value };
    typed.value = { ...typed.value, [field]: byTyping };
  }

  function toggleKind() {
    kindOpen.value = !kindOpen.value;
  }

  function toggleTag(tag: string) {
    const norm = normalizeName(tag);
    if (!norm) return;
    const current = tags.value;
    if (current.includes(norm)) {
      tags.value = current.filter((t) => t !== norm);
    } else {
      tags.value = [...current, norm];
      tagText.value = '';
    }
  }

  function addTag(raw: string) {
    const norm = normalizeName(raw);
    if (!norm) return;
    if (!tags.value.includes(norm)) {
      tags.value = [...tags.value, norm];
    }
    tagText.value = '';
  }

  function logAttempt(outcome: string) {
    if (blocked.value) return;
    const sid = sessionId.value;
    if (!sid) return;
    const fields = Object.fromEntries(
      fieldNames.value.map((f) => [f, cleanText(values.value[f] ?? '')]),
    );
    const input = {
      activity: activity.value,
      outcome,
      fields,
      tags: tags.value,
    };
    const eid = editingId.value;
    closeAfter(
      eid ? store.updateAttempt(sid, eid, input) : store.addAttempt(sid, input),
      "Couldn't save the attempt",
    );
  }

  function deleteAttempt() {
    const sid = sessionId.value;
    const eid = editingId.value;
    if (!sid || !eid) return;
    closeAfter(store.deleteAttempt(sid, eid), "Couldn't delete the attempt");
  }

  return {
    // state
    isOpen,
    openCount,
    sessionId,
    editingId,
    activity,
    values,
    typed,
    kindOpen,
    tags,
    tagText,
    currentOutcome,
    fieldNames,
    availableOutcomes,
    missing,
    blocked,
    sessionLocation,
    sessions,
    // actions
    openNew,
    openEdit,
    close,
    switchActivity,
    setField,
    toggleKind,
    toggleTag,
    addTag,
    logAttempt,
    deleteAttempt,
  };
}
