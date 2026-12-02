# Application drafts, review and submission

2 December 2026

## Workflows

- **Application copies.** The legacy local record remains the base résumé. Create a named copy under **Local drafts**, then edit or remove bullets and set its target posting. The copy starts with its own blank posting and retains the document language. Open either draft after reload. JSON saves and PDF downloads include the application name. Removing a copy requires confirmation.
- **Concurrent edits.** Independent field edits merge across tabs. When two tabs change the same content, the app keeps a separate named recovery copy. The save path also preserves edits on storage failure and offers JSON backup. Recovery covers malformed records and a draft changed in another tab during file import.
- **Requirement evidence.** The review displays the original requirement with its supporting passage. An applicant can select another passage, explicitly mark a gap or restore automatic matching. A linked passage that changes needs review. Structural checks are available for all document languages. English (US and UK) supports local writing checks.
- **PDF handoff.** The browser reads the generated file to check its name and contact details, show its size, and expose its extracted text. The original and smaller files use the same frozen document, paper geometry, searchable text and link targets. Blank drafts keep example names and headlines in field hints. Older drafts containing those examples get an export warning.
- **Application forms.** The copy button beside each role or education entry includes dates, location and clean text. If the browser denies clipboard access, the entry is available in a selectable text field.

## Verification

The production build passed all 403 tests in 10 files with zero skips. Formatting, lint, types, the pinned Knip dead-code check, the Air inventory and the portability checks passed. The dependency audit reported zero known vulnerabilities. [Production test results](evidence/application-workflows-2026-12-02/production-tests.log.gz)

Chrome rendered a populated résumé in every combination of 17 templates, A4 and Letter, eight viewport sizes, and light and dark themes. All 544 combinations preserved the expected paper dimensions and template, showed the applicant’s name on the first page and kept the app within the viewport. [Preview measurements](evidence/application-workflows-2026-12-02/template-viewports.json.gz)

A browser downloaded both PDF sizes for all 17 templates on A4 and US Letter. The test reopened all 68 files and checked page dimensions, page count, searchable Chinese and Latin text, and email and portfolio annotations. Each compact fixture was smaller than its original. In a separate run, the built-in sample went from 3,188,860 to 1,282,723 bytes and retained five pages and seven links. [Template measurements](evidence/application-workflows-2026-12-02/exports.json) · [Built-in sample](evidence/application-workflows-2026-12-02/sample.json)

To reproduce the PDF measurements, point the script at a running production preview.

```sh
SITE_URL=http://127.0.0.1:4173 vp node ./scripts/test-application-exports.mjs
```

The candidate's name, employer, mixed-direction text and joined emoji were also checked with macOS PDFKit, pypdf and PyMuPDF on targeted files. Testing uncovered two Firefox export faults involving cloned styles and numeric fonts. The corrected Classic Sidebar file was rasterized independently and compared with the Chrome export.

A separate run exercised six parts of the application in Chrome, Firefox and WebKit. Each engine recorded 204 observations across the 17 templates and both themes. The fixtures rotated through eight viewport sizes from 320×568 to 1920×1080, including a landscape phone and a portrait tablet. The checks opened the draft chooser, copied a role and a degree, selected or displayed the résumé language, opened requirement evidence, and read the exported PDF text. All 612 observations passed. [Browser measurements](evidence/application-workflows-2026-12-02/browser-layouts.json.gz) · [Phone screenshots](evidence/application-workflows-2026-12-02/phone-workflows.webp) · [Desktop screenshot](evidence/application-workflows-2026-12-02/desktop-review.webp)

The editor and review checks exercise breakpoint neighbours, enlarged text, keyboard and touch emulation, and forced colours. [Detailed observations](evidence/application-workflows-2026-12-02/editor-layouts.json.gz)

| Area                                        | Coverage                                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| Starting and restoring a résumé             | 335 layout states and 14 journeys                                               |
| Editor navigation, zoom and paper switching | 344 layout states and 10 journeys                                               |
| Editing sections                            | 1,666 content-section layouts                                                   |
| Repeated entries                            | 640 layouts including cancellation of removal                                   |
| Closing, reopening and reloading            | 16 Chrome and WebKit journeys                                                   |
| Résumé review                               | 960 layout observations plus 194 progress, error and accessibility observations |
| Export options                              | 192 observations across ready, busy and failed states                           |

The production suite covers the original stale-headline sequence, simultaneous saves, old JSON and local records, quota failures, import confirmation races, clipboard success and refusal, posting changes, and offline export. Run it against the production build.

```sh
vp run build
CLOAKRESUME_BROWSER_BUILD=production vp test run --no-file-parallelism
```

The viewport and input checks use desktop browser engines with simulated mobile viewports. Physical phone keyboards, native screen readers and third-party hiring systems require separate testing.
