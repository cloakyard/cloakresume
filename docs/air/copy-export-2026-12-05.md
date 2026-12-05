# Direct PDF download and entry copying

5 December 2026

**Export PDF** starts a download and keeps focus on the button. A temporary checkmark and an announced status confirm that the download started. Afterward, **Last PDF download** in **Application tools** or **More actions** lets the applicant inspect the file or download a smaller PDF. Editing the résumé clears those details. The original and smaller files are still checked locally, and an export error still explains how to recover.

A copy icon sits in the heading for each role, education entry, project, skill list and certification. The professional summary has its own copy icon next to its formatting controls. Copied text preserves paragraph breaks, removes inline formatting from rich text and omits bullets hidden from the fitted résumé. An unavailable clipboard opens a selectable field. **Done** or **Escape** returns focus to the same icon.

A single entry now shows only the actions that apply to it. Adding a second entry reveals the drag handle and keyboard move buttons. [Phone screenshot](evidence/copy-export-2026-12-05/phone.webp) · [Desktop screenshot](evidence/copy-export-2026-12-05/desktop.webp)

## Verification

The production build passed all 486 tests in 16 files, with zero skips. Formatting, lint, type checking, the Air contract and portability checks, and the pinned Knip audit passed. The package audit reported zero known vulnerabilities. [Production test results](evidence/copy-export-2026-12-05/production-tests.log.gz)

Chrome, Firefox and WebKit each exercised all six copy controls at eight viewport sizes between 320×568 and 1920×1080, in light and dark themes, with standard and doubled root text. All 576 combinations returned the expected plain text when the clipboard was unavailable, and Escape restored focus to the icon. Chrome and WebKit also checked the 44px targets and the omission of a hidden project bullet. [Workflow measurements](evidence/copy-export-2026-12-05/workflow-layouts.json.gz)

Across those same browser layouts, 96 exports kept focus on the initiating control. The download details stayed collapsed until selected. The compact Actions sheet was also tested while already open. Chrome separately downloaded and reopened both PDF sizes for all 17 templates on A4 and Letter. All 68 files passed page, text and link checks. The separate anonymous workflow also passed checks on 138 downloaded files, including an offline export. [PDF measurements](evidence/copy-export-2026-12-05/pdfs.json.gz)

The existing section, repeated-entry and export-options audits passed 1,666, 640 and 192 layout checks respectively, including enlarged text and keyboard and touch controls. [Editor measurements](evidence/copy-export-2026-12-05/editor-layouts.json.gz)

The layout checks used desktop browser engines with simulated mobile viewports. Physical phones and spoken screen-reader output were outside this run.

## Reproduction

Build the app with `vp run build` and serve it with `vp run preview`. Point `SITE_URL` at that preview. The targeted layout script uses a Playwright installation supplied through `PLAYWRIGHT_MODULE`. Set `AIR_BROWSER` to the desired browser and `CHROME_PATH` when using installed Chrome.

```sh
vp node scripts/test-copy-export-layouts.mjs
vp node scripts/test-application-exports.mjs
vp node scripts/test-anonymous-exports.mjs
vp node scripts/test-air-sections.mjs
vp node scripts/test-air-repeated-entries.mjs
vp node scripts/test-air-options.mjs
CLOAKRESUME_BROWSER_BUILD=production vp test run --no-file-parallelism
```
