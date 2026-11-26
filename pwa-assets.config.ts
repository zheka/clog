import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  defaultAssetName,
  defineConfig,
  minimal2023Preset,
} from '@vite-pwa/assets-generator/config';

const source = 'public/icon.svg';

// Android only replaces an installed app's icon when the manifest changes, and redrawing
// icon.svg under the same file names leaves the manifest as it was. So every generated name
// carries a hash of icon.svg: a new drawing gives new URLs, and the phone picks it up.
const hash = createHash('sha256').update(readFileSync(source)).digest('hex').slice(0, 8);

// The app icons, generated from public/icon.svg on every build by vite-plugin-pwa (vite.config.ts).
export default defineConfig({
  preset: {
    ...minimal2023Preset,
    // The icon has its own dark background; keep it edge to edge.
    maskable: { ...minimal2023Preset.maskable, padding: 0 },
    apple: { ...minimal2023Preset.apple, padding: 0 },
    assetName: (type, size) => defaultAssetName(type, size).replace(/\.png$/, `-${hash}.png`),
  },
  images: [source],
});
