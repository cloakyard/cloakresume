/** Exercise the application tools at every supported viewport class. Set SITE_URL to a production preview. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { blankResume } from "../src/data/blankResume.ts";
import { TEMPLATE_LIST } from "../src/templates/index.ts";
import { resumeFacts } from "../src/utils/facts.ts";

const browsers = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const engine = process.env.AIR_BROWSER || "chromium";
const origin = process.env.SITE_URL || "http://127.0.0.1:4173";
const directory = join(
  process.env.AIR_EVIDENCE_DIR || "/tmp/cloakresume-application-tools",
  engine,
);
await mkdir(directory, { recursive: true });
const sizes = [
  [320, 568],
  [390, 844],
  [667, 375],
  [844, 390],
  [768, 1024],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
];
const resume = {
  ...blankResume,
  profile: { name: "Mina Calder", title: "Researcher", summary: "Designs public services." },
  experience: [
    {
      id: "role",
      title: "Researcher",
      company: "Community Lab",
      start: "2020",
      end: "Present",
      location: "Oxford",
      bullets: ["Led UX interviews.", "Mapped public-service journeys."],
    },
  ],
  contact: [{ id: "phone", kind: "phone", value: "555-0101" }],
};
const previous = { ...resume, contact: [{ ...resume.contact[0], value: "555-0100" }] };
const old = [...resumeFacts(previous).values()][0];
const browser = await browsers[engine].launch(
  engine === "chromium" && process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : {},
);
const results = [],
  errors = [];
try {
  for (const [index, [width, height]] of sizes.entries())
    for (const theme of ["light", "dark"])
      for (const textSize of [16, 32]) {
        const compact = width < 1024;
        const context = await browser.newContext({
          viewport: { width, height },
          hasTouch: compact,
          colorScheme: theme,
          reducedMotion: "reduce",
        });
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        page.on("pageerror", (e) =>
          errors.push({ width, height, theme, textSize, message: e.message }),
        );
        try {
          const template =
            TEMPLATE_LIST[
              (index * 2 + (theme === "dark" ? 1 : 0) + (textSize === 32 ? 1 : 0)) %
                TEMPLATE_LIST.length
            ].id;
          await page.addInitScript(
            ({ resume, previous, old, template, theme }) => {
              const draft = {
                resume,
                activeSection: "profile",
                templateId: template,
                paperSize: theme === "dark" ? "letter" : "a4",
                jobDescription: "UX interviews",
              };
              localStorage.setItem(
                "cloakresume:v1",
                JSON.stringify({ ...draft, previousFacts: [old] }),
              );
              localStorage.setItem(
                "cloakresume:application:audit",
                JSON.stringify({
                  ...draft,
                  resume: previous,
                  applicationLabel: "Municipal design fellowship",
                }),
              );
            },
            { resume, previous, old, template, theme },
          );
          await page.goto(origin);
          await page.getByRole("button", { name: /^Resume editing/ }).click();
          await page
            .locator('.resume-root[data-template-ready="true"] .resume-page')
            .first()
            .waitFor();
          await page.evaluate((size) => {
            document.documentElement.style.fontSize = size + "px";
          }, textSize);
          const button = (name) => page.getByRole("button", { name, exact: true });
          const activate = async (element) => {
            if (compact) await element.tap();
            else {
              await element.focus();
              await element.press("Enter");
            }
          };
          const openExport = () => activate(button("Export to PDF"));
          const dialog = page.getByRole("dialog").last();
          const measure = async (surface) => {
            await dialog.waitFor();
            const geometry = await dialog.evaluate((el) => {
              const r = el.getBoundingClientRect(),
                body = el.querySelector(".resume-options-body");
              const outside = [...el.querySelectorAll("button,input,select,textarea,summary")]
                .filter(
                  (x) =>
                    x.getClientRects().length && !x.closest("[inert], .resume-anonymous-proof"),
                )
                .filter((x) => {
                  const b = x.getBoundingClientRect();
                  return b.left < r.left - 2 || b.right > r.right + 2;
                })
                .map((x) => x.getAttribute("aria-label") || x.textContent?.trim() || x.tagName);
              return {
                left: r.left,
                right: r.right,
                top: r.top,
                bottom: r.bottom,
                bodyWidth: body.clientWidth,
                scrollWidth: body.scrollWidth,
                outside,
              };
            });
            assert.ok(
              geometry.left >= -1 &&
                geometry.top >= -1 &&
                geometry.right <= width + 1 &&
                geometry.bottom <= height + 1,
              JSON.stringify({ surface, width, geometry }),
            );
            assert.ok(
              geometry.scrollWidth <= geometry.bodyWidth + 2,
              JSON.stringify({ surface, width, textSize, geometry }),
            );
            assert.deepEqual(
              geometry.outside,
              [],
              JSON.stringify({ surface, width, textSize, geometry }),
            );
            results.push({ surface, width, height, template, theme, textSize, ...geometry });
            if (
              textSize === 16 &&
              ((width === 320 && theme === "dark") || (width === 1440 && theme === "light"))
            ) {
              await dialog.locator(".resume-options-body").evaluate((el) => {
                el.scrollTop = 0;
              });
              await page.screenshot({ path: join(directory, `${width}-${theme}-${surface}.png`) });
            }
          };
          await openExport();
          await measure("export");
          await activate(button("Fit to a page limit"));
          await page.waitForFunction(() =>
            /\d+ page/.test(document.querySelector("[data-fit-count]")?.textContent || ""),
          );
          await dialog.getByRole("checkbox", { name: "Pin bullet 1", exact: true }).check();
          const actionsStayVisible = await dialog.evaluate((el) => {
            const body = el.querySelector(".resume-options-body");
            body.scrollTop = body.scrollHeight;
            const buttons = [...el.querySelectorAll(".resume-options-footer button")];
            return (
              body.clientHeight > 24 &&
              buttons.map((b) => b.textContent.trim()).join(",") === "Cancel,Apply" &&
              buttons.every((b) => {
                const rect = b.getBoundingClientRect();
                return (
                  rect.top >= body.getBoundingClientRect().bottom - 2 &&
                  rect.bottom <= innerHeight + 1
                );
              })
            );
          });
          assert.ok(actionsStayVisible, JSON.stringify({ width, height, textSize, theme }));
          await measure("page-fit");
          await activate(button("Close page limit"));
          await openExport();
          await activate(button("Anonymous export"));
          await page
            .locator(".resume-anonymous-proof .resume-root[data-template-ready=true] .resume-page")
            .first()
            .waitFor();
          const preview = await page
            .locator(".resume-anonymous-proof .resume-page")
            .first()
            .innerText();
          assert.ok(
            !preview.toLowerCase().includes(resume.profile.name.toLowerCase()) &&
              /researcher/i.test(preview),
            preview,
          );
          assert.ok(
            await page.locator(".resume-anonymous").evaluate((panel) => {
              const proof = panel.querySelector(".resume-anonymous-proof").getBoundingClientRect();
              const settings = panel
                .querySelector(".resume-anonymous-settings")
                .getBoundingClientRect();
              const split = matchMedia("(min-width: 48rem) and (min-height: 32rem)").matches;
              return split ? proof.right <= settings.left + 1 : proof.top >= settings.bottom - 1;
            }),
            "Anonymous settings and preview should follow the viewport layout",
          );
          await measure("anonymous");
          await activate(button("Close anonymous export"));
          if (compact) await activate(button("More actions"));
          await activate(button("Local drafts"));
          await activate(button("Review fact corrections"));
          await dialog.getByText("555-0100", { exact: true }).waitFor();
          await dialog.getByRole("checkbox", { name: /Municipal design fellowship/ }).check();
          await measure("corrections");
          await activate(button("Close fact corrections"));
        } finally {
          await context.close();
        }
      }
  assert.equal(results.length, sizes.length * 2 * 2 * 4);
  assert.deepEqual(errors, []);
} finally {
  await writeFile(
    join(directory, "layouts.json"),
    JSON.stringify({ browser: browser.version(), results, errors }, null, 2) + "\n",
  );
  await browser.close();
}
console.log(engine, results.length, "tool layouts passed");
