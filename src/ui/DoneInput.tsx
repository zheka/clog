import type { RefObject } from 'preact';

interface Props {
  id: string;
  class?: string;
  placeholder: string;
  value: string;
  'aria-label'?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  onInput: (text: string) => void;
}

/** A text input whose keyboard action key is "Done": it closes the keyboard, saves nothing. */
export function DoneInput(props: Props) {
  return (
    <input
      ref={props.inputRef}
      type="text"
      enterKeyHint="done"
      id={props.id}
      class={props.class}
      placeholder={props.placeholder}
      aria-label={props['aria-label']}
      autocomplete="off"
      value={props.value}
      onInput={(e) => props.onInput(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    />
  );
}
