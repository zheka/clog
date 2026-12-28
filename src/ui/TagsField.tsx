import { config } from '../config';
import { suggestTags, tagCandidates } from '../core/suggestions';
import { normalizeName } from '../core/text';
import type { AttemptForm } from './attemptForm';
import { ChipRow } from './ChipRow';
import { DoneInput } from './DoneInput';

/**
 * Optional multi-select attempt tags ("What was hard"). Selected tags appear above the search
 * input for one-tap removal; the row below shows unselected history candidates (no backfill
 * while typing) plus a `+ <name>` chip for any normalised tag not yet in history or selected.
 */
export function TagsField({ form }: { form: AttemptForm }) {
  const sessions = form.sessions();
  const activity = form.activity.value;
  const selected = form.tags.value;
  const rawQuery = form.tagText.value;
  const normalised = normalizeName(rawQuery);

  const chips = suggestTags(sessions, activity, normalised, selected, config.maxChips);
  const allHistory = tagCandidates(sessions, activity);
  const isNew =
    normalised !== '' && !selected.includes(normalised) && !allHistory.includes(normalised);

  return (
    <div class="form-group">
      {selected.length > 0 && (
        <div id="selectedTags" class="selected-tags">
          {selected.map((tag) => (
            <button
              key={tag}
              type="button"
              class="selected-tag-chip"
              data-tag={tag}
              aria-label={`Remove ${tag}`}
              onClick={() => form.toggleTag(tag)}
            >
              <span>{tag}</span>
              <span class="selected-tag-remove" aria-hidden="true">
                ×
              </span>
            </button>
          ))}
        </div>
      )}
      <DoneInput
        id="tagsInput"
        placeholder={chips.length > 0 ? 'add tag' : 'what was hard (optional)'}
        aria-label="What was hard"
        value={rawQuery}
        onInput={(text) => (form.tagText.value = text)}
      />
      <ChipRow id="tagChips" class="chips-container" items={chips}>
        {chips.map((tag) => (
          <span key={tag} class="chip-small" onClick={() => form.toggleTag(tag)}>
            {tag}
          </span>
        ))}
      </ChipRow>
      <ChipRow
        id="newTagChips"
        class="chips-container new-tag-row"
        items={isNew ? [normalised] : []}
      >
        {isNew && (
          <span
            class="chip-small new-tag-chip"
            data-new-tag={normalised}
            onClick={() => form.addTag(normalised)}
          >
            {`+ ${normalised}`}
          </span>
        )}
      </ChipRow>
    </div>
  );
}
