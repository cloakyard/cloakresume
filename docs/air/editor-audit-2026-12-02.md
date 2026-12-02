# CloakResume editor audit

2 December 2026 · Air 1.8.5

Date, logo, colour and writing-hint pickers share viewport positioning. Scrolling inside an open picker now leaves its anchor alone. Scrolls on the editor and changes to the visual viewport still update placement, with one measurement per animation frame. In a 1440 px production browser probe, a burst of 40 internal scroll events went from 40 trigger measurements to zero. For 40 resize events the count went from 40 to one. The measured picker origin stayed at x = 92, y = 184.5625.

| Surface                                      | Verification                                                                                                                                                                                                                           |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public entry, recovery and writing workspace | 335 landing/entry layouts and 14 journeys. The content-section suite checked 1,666 empty and populated layouts across all 13 sections, both themes and enlarged text.                                                                  |
| ATS and writing review                       | 960 responsive review layouts including four tabs, empty/short/populated cases and coarse/fine inputs. The template library passed 386 layouts, and Options passed 192 ready, busy and failure layouts.                                |
| Logo and photo controls                      | 320 layout cases including search, no results, selection, focus, scrolling and contrast checks.                                                                                                                                        |
| Motion                                       | Chromium and WebKit sampled the review dialog at four widths in both appearances and both motion modes. The ordinary 240 ms opacity/transform transition matches the CloakIMG chooser. Reduce Motion settles both dialogs immediately. |
| Documents and builds                         | All 376 production tests passed, including the template/layout matrix on A4 and Letter, exports, editing and recovery. Format, lint, types, social metadata, Air provenance/portability and Knip passed.                               |

Use the [section](../../scripts/test-air-sections.mjs), [review](../../scripts/test-air-review.mjs), [library](../../scripts/test-air-library.mjs), [Options](../../scripts/test-air-options.mjs) and [picker](../../scripts/test-air-logo-photo.mjs) suites against a production preview to reproduce the layout checks. Run the production browser test command in the [README](../../README.md) to verify the full template and editor suite. Source review found consumers for all 200 checked product-prefixed CSS classes.

The package registry and action releases were checked on the audit date. Updates included html2canvas-pro, Lucide, Sharp, Puppeteer, pnpm, type packages, maintained overrides and the setup-node action. The full installed graph passed the dependency audit with zero advisories. The latest Vite+ release retains its two deprecated Yuku parser packages.

Phone and tablet measurements used emulated input and viewports. Physical touch devices, screen-reader journeys, hardware input methods and browser-managed installation prompts were outside these runs.
