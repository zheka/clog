import { config } from '../config';
import { hardTagCandidates, suggestHardTags } from '../core/suggestions';
import { normalizeName } from '../core/text';
import type { AttemptForm } from './attemptForm';
import { ChipRow } from './ChipRow';
import { DoneInput } from './DoneInput';

/**
 * Optional multi-select "What was hard" tags. Selected tags stay visible at the front of the
 * row; typing filters candidates (no backfill) and offers a `+ <name>` chip for any normalised
 * tag not already in history or selected.
 */
export function HardTagsField({ form }: { form: AttemptForm }) {
  const sessions = form.sessions();
  const activity = form.activity.value;
  const selected = form.hardTags.value;
  const rawQuery = form.hardText.value;
  const normalised = normalizeName(rawQuery);

  const chips = suggestHardTags(sessions, activity, normalised, selected, config.maxChips);
  const allHistory = hardTagCandidates(sessions, activity);
  const isNew =
    normalised !== '' && !selected.includes(normalised) && !allHistory.includes(normalised);

  return (
    <div class="form-group">
      <label for="hardInput">What was hard</label>
      <DoneInput
        id="hardInput"
        placeholder="optional (e.g. crimp, tension)"
        value={rawQuery}
        onInput={(text) => (form.hardText.value = text)}
      />
      <ChipRow id="hardChips" class="chips-container" items={chips}>
        {chips.map((tag) => {
          const isSelected = selected.includes(tag);
          return (
            <span
              key={tag}
              class={isSelected ? 'chip-small current hard-selected' : 'chip-small'}
              data-selected={isSelected ? 'true' : undefined}
              onClick={() => form.toggleHardTag(tag)}
            >
              {tag}
            </span>
          );
        })}
      </ChipRow>
      <ChipRow
        id="newHardChips"
        class="chips-container new-hard-row"
        items={isNew ? [normalised] : []}
      >
        {isNew && (
          <span
            class="chip-small new-hard-chip"
            data-new-tag={normalised}
            onClick={() => form.addHardTag(normalised)}
          >
            {`+ ${normalised}`}
          </span>
        )}
      </ChipRow>
    </div>
  );
}
