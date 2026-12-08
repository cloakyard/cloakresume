# Brand and install assets

CloakResume’s previews follow [Cloakyard Air](../DESIGN.md). PWA and README images
capture actual production editor and document preview states. The 1200×630 social card uses
[artwork/social.json](../artwork/social.json), the shared Air template, the canonical
mark and the static landing résumé. It shares the family’s typography and spacing;
see [the portable workflow](air/social-previews.md).

## Sources and consumers

| Asset                                           |      Size | Consumer                                |
| ----------------------------------------------- | --------: | --------------------------------------- |
| `public/composer/cloakresume-{light,dark}.webp` |   512×512 | Web header, tabs and social card        |
| `public/cloakresume-mark.svg`                   |   160×160 | Legacy vector and launcher reference    |
| `public/icons/cloakresume-app-icon.svg`         | 1024×1024 | Full-bleed launcher source              |
| `public/icons/og-image.png`                     |  1200×630 | Open Graph and X/Twitter metadata       |
| `public/screenshots/preview-narrow-light.png`   |  780×1688 | Narrow PWA screenshot, light            |
| `public/screenshots/preview-narrow-dark.png`    |  780×1688 | Narrow PWA screenshot, dark             |
| `public/screenshots/editor-wide-light.png`      |  1440×900 | Wide PWA and README fallback            |
| `public/screenshots/editor-wide-dark.png`       |  1440×900 | Wide PWA and dark README picture source |
| `public/icons/pwa-64x64.png`                    |     64×64 | Small PWA launcher                      |
| `public/icons/pwa-192x192.png`                  |   192×192 | Standard PWA launcher                   |
| `public/icons/pwa-512x512.png`                  |   512×512 | High-resolution PWA launcher            |
| `public/icons/maskable-icon-512x512.png`        |   512×512 | Maskable launcher                       |
| `public/icons/apple-touch-icon.png`             |   180×180 | iOS launcher                            |
| `public/icons/safari-pinned-tab.svg`            |       SVG | Monochrome Safari pinned tab            |

The Air mark depicts a paper résumé inside an upright frosted file. A small green portrait and two name lines sit on the exposed paper. Two work-history entries show through the diagonal pocket. The pocket uses an emerald edge and a satin face. The paper keeps its warm tint in both appearances. Header pictures select `public/cloakresume-mark-light.svg` or `public/cloakresume-mark-dark.svg` with the system appearance. Browser tabs use the circular drawing in `public/icons/favicon.svg` and the 48px fallback in `public/icons/favicon.ico`.

The editable `public/icons/cloakresume-square.svg` supplies the square artwork. Install generation extends its neutral field to the platform mask and fits the complete sheet inside the central 80% safe circle. Launcher PNGs remain RGB. `logo.svg` is a compatibility copy of the full-bleed launcher master.

## Header alignment

The light and dark sources share a single 36 × 36 px picture in the header. The home link aligns the picture with the wordmark. When the phone editor hides the wordmark, it centers the picture inside the 44 × 44 px link.

On 1 December 2026, a comparison with the pre-refresh build at `b1ccf9c` verified the mark, wordmark, home link and header bounds on the landing, privacy, recovery and editor screens. All 176 combinations matched across eleven sizes, light and dark, in Chromium and WebKit. At 390 px wide, the mark starts 16 px from the left in both the public header and the editor. The editor-shell browser check exercises the mark’s dimensions and alignment as sections, preview modes and paper settings change. [Header comparison](air/evidence/header-mark-2026-12-01.png)

The corresponding page widths also matched. At viewport widths of 390, 768 and 1440 px the public content measured 358, 720 and 1200 px respectively. The editor used the full viewport at each size. At 1440 px, its navigation rail, form panel and preview measured 72, 420 and 948 px. At 390 px the form and preview each measured 390 px. The fitted A4 page measured approximately 349 px in both the split editor and full-preview modes.

## Reproduce the captures

```bash
vp run build
vp run generate-screenshots
vp run generate-og
vp run build
```

The final build copies the new files into `dist`. Screenshots start an owned
production preview at port 4180 and close it afterwards. To use an existing
production preview, set `SCREENSHOT_URL=http://127.0.0.1:4180/`. A dev server is
rejected. Set `CHROME_PATH` to a Chrome/Chromium executable outside the standard
macOS installation. `PREVIEW_OUTPUT_DIR` writes generated files to another public
asset root for screenshot comparisons. The OG renderer starts its own temporary
loopback server for the production landing; `AIR_SOCIAL_OUTPUT` writes a comparison
card. It rejects external requests and uses a static reduced-motion pose.

Each screenshot uses a fresh browser context, reduced motion and system light or
dark appearance. Phone captures show the sample in the editor’s Preview view at 390×844 CSS pixels and 2× resolution with coarse input. Desktop captures show the editor fields beside the preview at 1440×900 and 1× resolution. Both views activate **Load sample** and wait for its paginated template, decoded images and local fonts. A capture-only random seed and fixed 21 October 2026 date keep the
built-in synthetic sample reproducible. Registration is disabled only in these
isolated capture contexts so an offline-ready notice cannot obscure the UI.
The capture browser uses software rasterization and waits for repeated identical pixel frames after font/layout readiness so
fresh dark-theme glyphs are painted before the preview is saved.
No personal profile, saved user draft, markup replacement or hidden controls are
used. Browser/resource failures stop generation.

The PWA manifest describes all four screenshots by content and appearance; it
cannot select images by theme. README’s picture element selects the dark editor
image when requested, with a light fallback. Install theme/background use Air’s
light page `#fafbfc`; HTML declares `#fafbfc` / `#101216` system-theme chrome.
The green header belongs to the app identity. Résumé exports use the document colour selected in the editor.
Social and store images stay outside the offline application-shell precache.

## Installed app updates

The manifest explicitly identifies the app by its existing launch path, including a configured base path. The worker, manifest, launch documents and install screenshots use HTTP revalidation. Opening a visible app checks for a new worker on return to the foreground and every ten minutes, with a one-minute cooldown. Each tab chooses when to update. CloakResume flushes the current draft before activation and again before reloading. A file operation or failed save keeps the draft open. If the requested worker stalls, the notice offers a retry after 15 seconds.

## Verification

The 2 December PWA audit regenerated all four install images from the built editor. Three cold capture runs produced identical PNGs. Chrome exercised 13 worker journeys, including offline launch, failed installation, late activation, another tab approving an update, retry and last-keystroke preservation. The responsive notice matrix checked six states at sixteen viewport sizes, both appearances and two text sizes.

The December Air icon update was checked on the production landing, editor, privacy and recovery views at 390×844, 820×1180, 1280×800 and 1440×900 in both appearances. Each rendered 36px mark contained its exact header and Air field colors. A live system appearance change in WebKit selected the matching image without a reload.

Inspect all five generated images at native and card scale. Check text, mark,
real controls, document rendering and image edges. Confirm dimensions and labels
in the built manifest, canonical social URL/alt text, correct README theme source,
image decode success and absence from the precache. Repeat generation into a
scratch directory and compare pixel hashes. Inspect actual production landing and
editor in desktop/laptop/tablet/phone light/dark states; generated assets alone
do not certify the full application or physical devices.

Run the required checks and complete production browser/template suite before a
bounded commit. The November index-card update passed the production suite (375 tests), including checks for equal tab geometry and maskable launcher clearance. The [October preview capture record](air/evidence/preview-assets-2026-10-21.json) documents the original capture setup.

To regenerate the launcher assets, use `vp run generate-icons`. The July
2026 launcher inspection confirmed full-glyph clearance under circle,
rounded-square, squircle and teardrop masks; it is historical icon evidence, not
acceptance of the retired Workbench screenshots. Old `iPhone.png` / `iPad.png`
captures and their generation assumptions are retired.
