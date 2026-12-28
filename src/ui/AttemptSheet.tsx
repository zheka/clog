import { config } from '../config';
import type { AttemptForm } from './attemptForm';
import { Chevron } from './Chevron';
import { TagsField } from './TagsField';
import { Icon } from './Icon';
import { OutcomeField } from './OutcomeField';
import { TextField } from './TextField';
import { TwoTapButton } from './TwoTapButton';

/**
 * The New/Edit Attempt sheet: compact Kind toggle in the header (`boulder`/`route`/`kilter`),
 * the activity's own fields from config.ts, optional multi-select tags, fixed 1-tap Outcome
 * chips, and two-tap Delete when editing.
 */
export function AttemptSheet({ form }: { form: AttemptForm }) {
  const editing = form.editingId.value !== null;
  const expanded = form.kindOpen.value;
  const activity = form.activity.value;
  const showFieldLabels = form.fieldNames.value.length > 1;
  return (
    <div
      id="attemptSheet"
      class={form.isOpen.value ? 'modal-overlay active' : 'modal-overlay'}
      onClick={(e) => {
        if (e.target === e.currentTarget) form.close();
      }}
    >
      <div class="modal-sheet fullscreen">
        <div class="modal-header">
          <div class="modal-header-left">
            <span id="attemptSheetTitle" class="modal-title">
              {editing ? 'Edit' : 'New'}
            </span>
            <button
              type="button"
              id="kindHeader"
              class={expanded ? 'kind-toggle' : 'kind-toggle collapsed'}
              aria-expanded={expanded}
              onClick={form.toggleKind}
            >
              <span id="kindSummaryText">{activity}</span>
              <Chevron />
            </button>
          </div>
          <button
            id="closeAttemptSheetBtn"
            class="close-btn"
            onClick={form.close}
            aria-label="Close"
          >
            <Icon name="close" />
          </button>
        </div>

        <form id="attemptForm" onSubmit={(e) => e.preventDefault()}>
          {/* Collapsible Kind picker (boulder / route / kilter) */}
          <div id="kindBody" class={expanded ? 'kind-picker-panel' : 'kind-picker-panel hidden'}>
            <div class="activity-picker" id="activityPicker">
              {config.activities.map((a) => (
                <button
                  key={a.name}
                  type="button"
                  class={a.name === activity ? 'activity-tab active' : 'activity-tab'}
                  data-activity={a.name}
                  onClick={() => form.switchActivity(a.name)}
                >
                  {a.name}
                </button>
              ))}
            </div>
          </div>

          {/* The selected activity's own fields (from config.ts) */}
          <div id="activityFields" class="activity-fields">
            {form.fieldNames.value.map((field) => (
              <div key={field} class="form-group">
                {showFieldLabels && <label for={`field-${field}`}>{field}</label>}
                <TextField
                  form={form}
                  field={field}
                  id={`field-${field}`}
                  chipsId={`chips-${field}`}
                />
              </div>
            ))}
          </div>

          {/* Optional multi-select tags */}
          <TagsField form={form} />

          {/* Fixed 1-tap Outcome chips */}
          <OutcomeField form={form} />

          {editing && (
            <div class="form-actions">
              <TwoTapButton
                id="deleteBtn"
                class="delete-btn visible"
                label="Delete"
                confirmLabel="Tap again to delete"
                onConfirm={form.deleteAttempt}
                resetKey={form.openCount.value}
              />
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
