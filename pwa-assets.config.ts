import { defineConfig, minimal2023Preset } from "@vite-pwa/assets-generator/config";

// The launcher master includes the clearance needed for OS masks.
const noPadding = {
  padding: 0,
  resizeOptions: { fit: "cover" as const, background: "transparent" },
};

export default defineConfig({
  preset: {
    ...minimal2023Preset,
    // Preserve smooth gradients and translucent résumé lines at Android launcher
    // scale. Indexed PNG quantisation produces visible stippling on these details.
    png: {
      compressionLevel: 9,
      adaptiveFiltering: true,
      palette: false,
      force: true,
    },
    transparent: { ...minimal2023Preset.transparent, favicons: [], ...noPadding },
    maskable: { ...minimal2023Preset.maskable, ...noPadding },
    apple: { ...minimal2023Preset.apple, ...noPadding },
  },
  images: ["public/icons/cloakresume-app-icon.svg"],
});
