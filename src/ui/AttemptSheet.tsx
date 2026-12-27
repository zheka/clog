import { config } from '../config';
import type { AttemptForm } from './attemptForm';
import { Chevron } from './Chevron';
import { HardTagsField } from './HardTagsField';
import { Icon } from './Icon';
import { OutcomeField } from './OutcomeField';
import { TextField } from './TextField';
import { TwoTapButton } from './TwoTapButton';

/**
 * The New/Edit Attempt sheet: collapsed Kind bar (`boulder`/`route`/`kilter`), the activity's
 * own fields from config.ts, optional multi-select "What was hard" tags, fixed 1-tap Outcome
 * chips, and two-tap Delete when editing.
 */
export function AttemptSheet({ form }: { form: AttemptForm }) {
  const editing = form.editingId.value !== null;
  const expanded = form.kindOpen.value;
  const activity = form.activity.value;
  return (
    <div
      id="attemptSheet"
      class={form.isOpen.value ? 'modal-overlay active' : 'modal-overlay'}
      onClick={(e) => {
        if (e.target === e.currentTarget) form.close();
      }}
    >
      <div class="modal-sheet">
        <div class="modal-header">
          <span id="attemptSheetTitle" class="modal-title">
            {editing ? 'Edit Attempt' : 'New Attempt'}
          </span>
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
          {/* Collapsible Kind bar (boulder / route / kilter) */}
          <div class="form-group">
            <label>Kind</label>
            <div
              id="kindHeader"
              class={expanded ? 'context-accordion-header' : 'context-accordion-header collapsed'}
              aria-expanded={expanded}
              onClick={form.toggleKind}
            >
              <span id="kindSummaryText" class="context-summary">
                {activity}
              </span>
              <Chevron />
            </div>
            <div
              id="kindBody"
              class={expanded ? 'context-collapsible-body' : 'context-collapsible-body hidden'}
            >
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
          </div>

          {/* The selected activity's own fields (from config.ts) */}
          <div id="activityFields" class="activity-fields">
            {form.fieldNames.value.map((field) => (
              <div key={field} class="form-group">
                <label for={`field-${field}`}>{field}</label>
                <TextField
                  form={form}
                  field={field}
                  id={`field-${field}`}
                  chipsId={`chips-${field}`}
                />
              </div>
            ))}
          </div>

          {/* Optional multi-select "What was hard" tags */}
          <HardTagsField form={form} />

          {/* Fixed 1-tap Outcome chips */}
          <OutcomeField form={form} />

          <div class="form-actions">
            <TwoTapButton
              id="deleteBtn"
              class="delete-btn"
              style={{ display: editing ? 'block' : 'none' }}
              label="Delete"
              confirmLabel="Tap again to delete"
              onConfirm={form.deleteAttempt}
              resetKey={form.openCount.value}
            />
          </div>
        </form>
      </div>
    </div>
  );
}
