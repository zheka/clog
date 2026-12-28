import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { scrollFades, type ScrollFades } from './dom';

interface Props {
  id: string;
  class: string;
  /** What the row shows; when it changes, the row scrolls back to the start. */
  items: string[];
  'aria-disabled'?: boolean;
  'aria-label'?: string;
  children: ComponentChildren;
}

/**
 * A chip row: one line that scrolls sideways, with edge fades where there is more. When its
 * items change it scrolls back to the start, so the best matches are visible.
 */
export function ChipRow(props: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [fades, setFades] = useState<ScrollFades>({ left: false, right: false });
  const itemsKey = props.items.join('\n');
  const updateFades = (row: HTMLElement) => {
    const next = scrollFades(row);
    setFades((prev) => (prev.left === next.left && prev.right === next.right ? prev : next));
  };
  useLayoutEffect(() => {
    const row = ref.current!;
    row.scrollLeft = 0;
    updateFades(row);
  }, [itemsKey]);
  useLayoutEffect(() => {
    const row = ref.current;
    if (!row || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => updateFades(row));
    ro.observe(row);
    return () => ro.disconnect();
  }, []);
  const fadeClass = `${fades.left ? ' scroll-fade-left' : ''}${fades.right ? ' scroll-fade-right' : ''}`;
  return (
    <div
      ref={ref}
      id={props.id}
      class={props.class + fadeClass}
      aria-disabled={props['aria-disabled']}
      aria-label={props['aria-label']}
      onScroll={(e) => updateFades(e.currentTarget)}
    >
      {props.children}
    </div>
  );
}
