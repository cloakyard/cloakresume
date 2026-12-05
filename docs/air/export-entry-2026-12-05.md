# One Export button

The editor toolbar opens the same PDF dialog at every size. Desktop shows an Export label. Compact layouts keep the download icon beside the view switch. Opening Export prepares a preview. Download PDF saves the selected file and returns focus to the toolbar.

The dialog offers grayscale, three compression levels, page fitting and anonymous export. Page fitting and anonymous export open after the first dialog finishes closing. Last PDF download appears after a download and shows the previous file’s text and size. Changing the résumé clears that report.

The compact Actions sheet contains editing commands. The desktop overflow and the separate PDF dropdown were removed. The screening answer editor, storage helpers and related copy were retired. The app leaves existing browser records untouched.

## Verification

- The editor browser regressions cover the single toolbar entry, modal focus, unavailable previews, failed rendering and retry. The export matrix checks left-side and compact previews, grayscale, compression, zoom, cancellation and actual PDF downloads.
- The layout checks exercise phones in portrait and landscape, tablets, laptops and desktops, with light and dark appearance and enlarged text. The copy workflow checks the exported text after applying a page limit.
- The template export checks inspect text, links, size and paper geometry across all 17 templates on A4 and US Letter. Anonymous export checks inspect the resulting files independently.

The responsive PDF checks passed 44 combinations each in Chromium, WebKit and Firefox, from 320px to 1920px. The editor shell passed 344 layout checks. Page fitting passed 544 template-layout checks. Original and smaller downloads passed for all 34 template/paper combinations, and 69 anonymous-export cases produced 138 checked PDFs. Chromium and WebKit also passed 192 copy states and 32 exports each after applying a page limit. These checks used browser automation and viewport emulation.

All 485 tests passed against the production build. The four install screenshots and the social card reproduced byte-for-byte on a second capture.
