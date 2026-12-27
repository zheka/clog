import { outcomeCategory } from '../config';
import type { AttemptForm } from './attemptForm';
import { ChipRow } from './ChipRow';

/**
 * Fixed 1-tap Outcome chips per activity (`flash`, `send`, `fail`, `working`; plus `onsight`
 * for `route`). Tapping an outcome chip saves the attempt immediately.
 */
export function OutcomeField({ form }: { form: AttemptForm }) {
  const outcomes = form.availableOutcomes.value;
  const blocked = form.blocked.value;
  return (
    <div class="form-group">
      <label>Outcome</label>
      <ChipRow
        id="outcomeChips"
        class={blocked ? 'outcome-row blocked' : 'outcome-row'}
        aria-disabled={blocked}
        items={outcomes}
      >
        {outcomes.map((o) => (
          <span
            key={o}
            class={`chip ${outcomeCategory(o)}${o === form.currentOutcome.value ? ' current' : ''}`}
            onClick={() => form.logAttempt(o)}
          >
            {o}
          </span>
        ))}
      </ChipRow>
    </div>
  );
}
