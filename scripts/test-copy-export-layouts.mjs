// Exercise copy fallbacks in real editor headings and the shared Export dialog.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { blankResume } from "../src/data/blankResume.ts";

const engines = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const engine = process.env.AIR_BROWSER || "chromium";
const browser = await engines[engine].launch(
  engine === "chromium" && process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : {},
);
const output = join(process.env.AIR_EVIDENCE_DIR || "/tmp/cloakresume-copy-export", engine);
await mkdir(output, { recursive: true });
const draft = {
  ...blankResume,
  profile: { name: "Sam Rivera", title: "Researcher", summary: "Designs **public** services." },
  contact: [{ id: "c", kind: "email", value: "sam@example.org" }],
  experience: [
    {
      id: "e",
      title: "Analyst",
      company: "Lab",
      start: "2022",
      end: "Present",
      location: "",
      bullets: ["Led service research."],
    },
  ],
  education: [
    {
      id: "ed",
      degree: "MA",
      school: "City University",
      start: "",
      end: "2021",
      location: "",
      detail: "Service design",
    },
  ],
  projects: [
    {
      id: "p",
      name: "Atlas",
      description: "An *open* directory.",
      roles: ["Led research.", "Private planning."],
      stack: ["CSS", "TypeScript"],
    },
  ],
  skills: [{ id: "s", label: "Design", items: "Research, prototyping" }],
  certifications: [
    {
      id: "cert",
      name: "Transit design",
      issuer: "Institute",
      year: "2024",
      url: "https://example.org/check",
    },
  ],
};
const sections = [
  ["Profile", "Copy professional summary", "Designs public services."],
  ["Experience", "Copy role 1", "Analyst — Lab\n2022 – Present\n• Led service research."],
  ["Education", "Copy education entry 1", "MA — City University\n2021\nService design"],
  ["Projects", "Copy project 1", "Atlas\nAn open directory.\n• Led research.\nCSS, TypeScript"],
  ["Skills", "Copy skill list 1", "Research, prototyping"],
  [
    "Certifications",
    "Copy certification 1",
    "Transit design — Institute\n2024\nhttps://example.org/check",
  ],
];
const sizes = [
  [320, 568],
  [390, 844],
  [844, 390],
  [768, 1024],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
];
const layouts = [],
  downloads = [],
  errors = [];
try {
  for (const [width, height] of sizes)
    for (const theme of ["light", "dark"])
      for (const textSize of [16, 32]) {
        const compact = width < 1024;
        const context = await browser.newContext({
          viewport: { width, height },
          hasTouch: compact,
          colorScheme: theme,
          reducedMotion: "reduce",
          serviceWorkers: "block",
        });
        try {
          const page = await context.newPage();
          page.setDefaultTimeout(9000);
          page.on("pageerror", (e) => errors.push(e.message));
          await page.addInitScript(
            ({ draft }) => {
              // The PDF capture iframe shares this origin and must not reseed the edited draft.
              if (window !== window.top) return;
              localStorage.setItem(
                "cloakresume:v1",
                JSON.stringify({
                  resume: draft,
                  templateId: "ats-plain",
                  activeSection: "experience",
                }),
              );
              Object.defineProperty(navigator, "clipboard", {
                value: { writeText: () => Promise.reject(new Error("Clipboard unavailable")) },
              });
            },
            { draft },
          );
          await page.goto(process.env.SITE_URL || "http://127.0.0.1:4173");
          await page.getByRole("button", { name: /^Resume editing/ }).click();
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = size + "px";
          }, textSize);
          const trigger = page.getByRole("button", { name: "Export to PDF", exact: true });
          await trigger.click();
          await page.getByRole("button", { name: "Fit to a page limit", exact: true }).click();
          await page
            .locator(".resume-fit-bullet")
            .filter({ hasText: "Private planning." })
            .getByRole("checkbox", { name: /Hide/ })
            .check();
          await page.getByRole("button", { name: "Apply to this draft", exact: true }).click();
          for (const [section, label, expected] of sections) {
            if (compact) await page.locator(".resume-section-close").click();
            await page.locator(`.resume-section-link[aria-label="${section}"]`).click();
            const copy = page.getByRole("button", { name: label, exact: true });
            if (section !== "Profile") {
              if (section === "Projects")
                assert.equal(
                  await page.locator(".resume-bullet-entry .resume-drag-handle").count(),
                  2,
                );
              assert.equal(
                await page
                  .locator(".resume-entry > .resume-entry-heading .resume-drag-handle")
                  .count(),
                0,
              );
            }
            await copy.scrollIntoViewIfNeeded();
            const box = await copy.boundingBox();
            assert.ok(
              box &&
                box.width >= 44 &&
                box.height >= 44 &&
                box.x >= -1 &&
                box.x + box.width <= width + 1,
              label + " target",
            );
            assert.ok(
              await copy.evaluate((el) => !!el.closest(".resume-entry-actions,.cr-field-row")),
            );
            if (
              (width === 390 && theme === "dark" && textSize === 16 && section === "Experience") ||
              (width === 1440 && theme === "light" && textSize === 16 && section === "Experience")
            )
              await page.screenshot({ path: join(output, `copy-${width}.png`) });
            await copy.focus();
            await page.keyboard.press("Enter");
            const fallback = page.locator(".resume-copy-fallback textarea");
            await fallback.waitFor({ state: "visible" });
            assert.equal(
              await fallback.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
              expected,
            );
            const fits = await fallback.evaluate((el) => {
              const panel = el.closest(".resume-section-body").getBoundingClientRect(),
                field = el.getBoundingClientRect();
              return (
                field.width > 0 &&
                field.left >= panel.left - 1 &&
                field.right <= panel.right + 1 &&
                document.documentElement.scrollWidth <= innerWidth + 1
              );
            });
            assert.ok(fits, `${section} ${width} ${textSize}`);
            await page.keyboard.press("Escape");
            assert.ok(await copy.evaluate((el) => el === document.activeElement));
            layouts.push({
              width,
              height,
              theme,
              textSize,
              section,
              buttonWidth: box.width,
              buttonHeight: box.height,
            });
          }
          await trigger.click();
          await page
            .locator("[data-download-pdf]:enabled, .resume-pdf-error")
            .first()
            .waitFor({ timeout: 30000 });
          assert.deepEqual(
            await page.locator(".resume-pdf-error").allTextContents(),
            [],
            JSON.stringify({ width, theme, textSize }),
          );
          const [file] = await Promise.all([
            page.waitForEvent("download"),
            page.getByRole("button", { name: "Download PDF", exact: true }).click(),
          ]);
          assert.equal(await file.failure(), null);
          await page.getByRole("dialog").waitFor({ state: "hidden" });
          assert.ok(await trigger.evaluate((el) => el === document.activeElement));
          await trigger.click();
          const last = page.locator(".resume-last-export");
          await last.waitFor();
          assert.equal(await last.evaluate((el) => el.open), false);
          await last.locator(":scope > summary").click();
          assert.ok((await last.innerText()).includes(file.suggestedFilename()));
          const extracted = (await last.locator("pre").allTextContents()).join(" ");
          assert.ok(extracted.includes("Led research."));
          assert.ok(!extracted.includes("Private planning."));
          downloads.push({
            width,
            height,
            theme,
            textSize,
            filename: file.suggestedFilename(),
          });
        } finally {
          await context.close();
        }
      }
  assert.deepEqual(errors, []);
  assert.equal(layouts.length, sizes.length * 4 * sections.length);
  assert.equal(downloads.length, sizes.length * 4);
} finally {
  await writeFile(
    join(output, "layouts.json"),
    JSON.stringify({ browser: browser.version(), layouts, downloads, errors }),
  );
  await browser.close();
}
console.log(engine, layouts.length, "copy states and", downloads.length, "exports passed");
