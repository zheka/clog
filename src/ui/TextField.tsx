import { config } from '../config';
import { suggestFieldValues } from '../core/suggestions';
import type { AttemptForm } from './attemptForm';
import { ChipRow } from './ChipRow';
import { DoneInput } from './DoneInput';

interface Props {
  form: AttemptForm;
  /** An activity field such as `grade` or `angle`. */
  field: string;
  id: string;
  chipsId: string;
}

/** A required activity text field with its chip row: recent values, matches first while typing. */
export function TextField({ form, field, id, chipsId }: Props) {
  const value = form.values.value[field] ?? '';
  // Only text the user typed filters the chips, not a prefilled value.
  const query = form.typed.value[field] ? value : '';
  const scope = {
    activity: form.activity.value,
    location: form.sessionLocation.value,
  };
  const suggestions = suggestFieldValues(
    form.sessions(),
    field,
    query,
    scope,
    form.editingId.value,
    config.maxChips,
  );
  return (
    <>
      <DoneInput
        id={id}
        class="required-input"
        // Red hint while empty: all activity fields are required.
        placeholder={`add ${field}`}
        aria-label={field}
        value={value}
        onInput={(text) => form.setField(field, text, true)}
      />
      <ChipRow id={chipsId} class="chips-container" items={suggestions}>
        {suggestions.map((v) => (
          <span
            key={v}
            class={v === value ? 'chip-small current' : 'chip-small'}
            onClick={() => form.setField(field, v, false)}
          >
            {v}
          </span>
        ))}
      </ChipRow>
    </>
  );
}
