# PDF export options

## CloakPDF audit

CloakPDF's ExportModal prepares a file for the chosen settings and uses that file for both the page preview and Download. Its wide dialog puts the proof on the left. In a compact viewport the user can open the proof separately and return to the controls. The preview supports page navigation and magnification. Compression offers three levels and checks whether the result saves bytes.

The CloakPDF export-dialog browser suite passed its six 64-case layout matrices and download checks. One limitation matters for résumés. CloakPDF's grayscale transform creates each output page from an image. In its two-page export fixture, the edited PDF had 116 extracted characters and one annotation. The grayscale file had zero of either. These measurements used the sibling checkout at commit `c41aa15`.

## CloakResume port

The toolbar opens the PDF preview and options at every width. Download PDF starts the download. The consolidated entry and its validation are recorded in [One Export button](export-entry-2026-12-05.md).

Grayscale converts the page artwork before encoding. Both full-detail and compressed pages then receive the résumé's searchable text and clickable links. Light, Balanced and Strong compression can be previewed before downloading. The preview reads the selected PDF bytes, shows its name and size, and can enlarge or move between pages. Changing the compression level reuses the captured résumé. If compression would increase the file size, the original is selected.

The Modern Web Guidance dialog review informed keyboard dismissal and focus restoration. Both apps use their pinned Air dialog and switch controls. The native checkbox with a switch role retains keyboard and assistive semantics across the supported browsers.

[Desktop options](evidence/pdf-export-options-2026-12-05/desktop.webp) · [Phone preview](evidence/pdf-export-options-2026-12-05/phone.webp) · [Verification results](evidence/pdf-export-options-2026-12-05/checks.json)

## Verification

The dialog passed 96 simulated layouts in Chrome, WebKit and Firefox, spanning eight viewport sizes, light and dark themes, and standard and doubled root text. Touch entry, keyboard dismissal, focus after rotation, offline export, and retries after rendering and download failures were exercised. Physical devices and spoken screen readers were outside this run.

In a two-page Letter résumé, Chrome produced 473 kB at full detail, 288 kB with Light compression, 160 kB with Balanced, and 73 kB with Strong. PDF.js recovered the accented and Japanese text and the email link in every variant. Poppler independently rendered the finished files for color measurement. The template checks also reopened 68 regular and smaller PDFs and 138 anonymous PDFs across 17 templates and both paper sizes.

All 486 regression tests passed. The toolbar matrix passed 192 states. Formatting, lint, type checking, the production build, the Air contract and portability checks, and Knip passed.

## UI consistency release audit

The subsequent [toolbar simplification](export-entry-2026-12-05.md) moved the export controls out of compact Actions. The PDF preview uses the editor's icon size, stroke weight and keyboard focus outline. Page controls have tooltips, and reaching the first or last page keeps the initiating control focused.

The preview shows a loading message while drawing a page. A preparation or rendering failure offers Retry inside the visible view, including on phones. A Firefox check at 430×932 with doubled text exposed an oversized canvas. Explicit grid tracks now keep the fitted page within the dialog while preserving the enlarged page's scroll area.

The release audit exercised 335 public-page layouts, 344 editor-shell layouts, 192 Actions menu states, and 132 PDF preview layouts across Chrome, Firefox and WebKit. The browser checks used all 11 Air viewport sizes for the PDF preview with both themes and both text sizes. [Release measurements](evidence/pdf-export-options-2026-12-05/ui-consistency.json)
