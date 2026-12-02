# Page limits, anonymous export, screening answers and fact corrections

2 December 2026

## Using the tools

- **Fit to a page limit** measures the selected template at its current paper size. Set a one- or two-page target, pin essential bullets and review proposed cuts. The dialog shows the actual page count and which job requirements lose evidence. Applying the change updates the preview, PDF, copied roles and résumé review. The editor and portable JSON retain the source bullets. Editing a hidden bullet’s wording makes the revised text visible again.
- **Anonymous export** lets the applicant choose identifiers to remove and enter additional phrases. It renders a separate preview. The export checks the generated PDF’s text, link destinations and metadata before offering a neutrally named download. The compact download goes through the same checks. Applicants can review their free-form content for indirect identifying details.
- **Screening answers** stores applicant-written responses and optional word or character limits in this browser. An answer from another application opens as the starting point for a new version. The bank preserves the original, warns about unsaved edits and offers selectable text if clipboard access fails. Résumé JSON and PDF exports exclude the bank.
- **Review corrections in application copies** appears in the editor after a base contact detail, employment date or credential changes and an existing copy still has the prior value. The applicant chooses which copies to update. Each write rechecks the base and target under a lock. Other fields and individually tailored values are preserved. The same review is available under **Local drafts**.

On desktop, open **Application tools** for the first three workflows. On smaller screens, open **More actions**.

## Audit findings

The layout audit exposed two narrow-screen issues. The anonymous preview had two columns that exceeded a landscape phone’s width at enlarged text sizes. The screening-answer selector expanded beyond the sheet in WebKit. Both now fit the available space.

Download tests caught a generic portfolio path being mistaken for a social username. A positive-control export now retains the chosen portrait and public link. The negative cases check text, metadata, attachments, embedded and encoded names in URLs, international domain names, unexpected images and a failed verification worker.

The persistence and clipboard checks also cover conflicting page-fit edits in two tabs, partially failed multi-copy corrections, reopening screening answers after saving them against an empty résumé, and keeping hidden bullets out of copied roles.

## Layout and file verification

The production build passed all 480 tests in 16 files with zero skips. Formatting, lint, type checking, the pinned Knip dead-code audit, the Air inventory and the portability checks passed. The dependency audit reported zero known vulnerabilities. [Production test results](evidence/application-tools-2026-12-02/production-tests.log.gz)

| Check                                 | Production result                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fitted résumé preview                 | 544 combinations of 17 templates, two paper sizes, eight viewport sizes and both themes. Each case checked paper dimensions, the applicant’s name, a retained bullet, the absence of a hidden bullet and app-level horizontal overflow. [Measurements](evidence/application-tools-2026-12-02/fitted-templates.json.gz)                                                          |
| Application tool dialogs              | 128 layout checks per browser in Chrome, Firefox and WebKit. Each browser exercised four workflows across eight viewport sizes, both themes and 16px and 32px root text. [Measurements](evidence/application-tools-2026-12-02/tool-layouts.json.gz)                                                                                                                             |
| Anonymous PDFs                        | 138 downloaded files. The branded and sparse fixtures covered every template on A4 and Letter in both file sizes. Another pair checked deliberate retention of a photo and a public link. After the service worker installed, the app produced both anonymous downloads on its first offline export. [File checks](evidence/application-tools-2026-12-02/pdf-downloads.json.gz) |
| Standard PDFs                         | 68 downloaded files reopened and checked across all templates, both paper sizes and both file sizes. [File checks](evidence/application-tools-2026-12-02/pdf-downloads.json.gz)                                                                                                                                                                                                 |
| Keyboard and fact-correction controls | Eight viewport sizes in light and dark themes. Checks include focus return, target selection, job evidence, touch target size and correction geometry. [Measurements](evidence/application-tools-2026-12-02/keyboard-and-corrections.json.gz)                                                                                                                                   |

The desktop anonymous preview now uses the full available row. The phone dialogs scroll vertically and keep their actions reachable. [Desktop preview](evidence/application-tools-2026-12-02/desktop-anonymous.webp) · [Phone workflows](evidence/application-tools-2026-12-02/phone-workflows.webp)

A fresh standalone Chrome installation also exercised the tools for the first time with the network disabled. After an offline reload, the saved screening answer and its word limit reopened, the fitted résumé retained the pinned bullet, and only the selected application copy had the new phone number. The test recorded zero forwarded network requests and zero page errors. [Offline verification](evidence/application-tools-2026-12-02/offline.json)

The existing editor audits passed 335 entry layouts and 14 entry journeys, 344 editor layouts and 10 navigation journeys, 1,666 section layouts, 640 repeated-entry layouts, 192 export-option states, 960 résumé-review layouts, 194 review progress and error states, and 16 close-and-reopen journeys. The review audit now rechecks the panel height if new writing suggestions arrive while it scrolls to the final row. [Editor measurements](evidence/application-tools-2026-12-02/editor-regressions.json.gz)

The home and privacy pages passed 208 link layout and state checks and 72 keyboard checks. [Public link measurements](evidence/application-tools-2026-12-02/editor-regressions.json.gz)

The viewport checks ran in desktop browser engines with simulated touch and screen sizes. Physical phones, native screen readers and employer application portals remain outside this verification.

## Reproducing the checks

Build the app, then run the production regression suite.

```sh
vp run build
CLOAKRESUME_BROWSER_BUILD=production vp test run --no-file-parallelism
```

Start a production preview with `vp run preview`. These commands default to port 4173. Set `SITE_URL` to use a different preview and `CHROME_PATH` to select the installed Chrome executable.

```sh
vp node scripts/test-fitted-viewports.mjs
vp node scripts/test-anonymous-exports.mjs
vp node scripts/test-application-exports.mjs
AIR_BROWSER=chromium vp node scripts/test-application-tool-layouts.mjs
AIR_BROWSER=firefox vp node scripts/test-application-tool-layouts.mjs
AIR_BROWSER=webkit vp node scripts/test-application-tool-layouts.mjs
```

The tool-layout script uses Playwright. Set `PLAYWRIGHT_MODULE` to its installed module path when it is provided outside the project.
