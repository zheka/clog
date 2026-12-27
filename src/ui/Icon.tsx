/**
 * Line icons drawn as SVG, not text glyphs (+, ×, ←), which sit and size differently in each
 * phone's system font (Roboto on Android, SF on iPhone).
 */
const PATHS = {
  menu: 'M3 6h18M3 12h18M3 18h18',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M19 12H5M12 19l-7-7 7-7',
};

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
