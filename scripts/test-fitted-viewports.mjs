/** Verify a real page-limit edit in every template, paper size, viewport and theme. */
import assert from "node:assert/strict";
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { TEMPLATE_LIST } from "../src/templates/index.ts";
import { PAPER_SIZES } from "../src/utils/paperSize.ts";
import { templateLayoutFixtures } from "../tests/fixtures/template-layouts.ts";

const origin = process.env.SITE_URL || "http://127.0.0.1:4173";
const directory = process.env.AIR_EVIDENCE_DIR || "/tmp/cloakresume-fit-geometry";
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
const themes = ["light", "dark"];
const resume = templateLayoutFixtures[0].resume;
const cut = resume.experience[0].bullets[1];
const retained = "serving customers across three regions";
const records = [],
  errors = [];
const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const settle = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

async function checkTemplate(template) {
  const context = await browser.createBrowserContext(),
    page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (error) => errors.push({ template: template.id, error: String(error) }));
  try {
    await page.goto(origin);
    for (const [paperSize, paper] of Object.entries(PAPER_SIZES)) {
      await page.setViewport({ width: 1440, height: 900 });
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await page.evaluate(
        (payload) => {
          window.dispatchEvent(new Event("pagehide"));
          localStorage.setItem("cloakresume:v1", JSON.stringify(payload));
        },
        { resume, templateId: template.id, paperSize, activeSection: "profile" },
      );
      await page.reload();
      await page.locator(".resume-continue button").click();
      await page.waitForSelector(".resume-root[data-template-ready=true] .resume-page");
      assert.equal(
        await page.$eval('[aria-label^="Template:"]', (b) => b.getAttribute("aria-label")),
        "Template: " + template.name,
      );
      await page.click('[aria-label="Application tools"]');
      await page.click('[aria-label="Fit to a page limit"]');
      await page.waitForSelector('input[aria-describedby="fit-bullet-1"]');
      assert.equal(await page.$eval("#fit-bullet-1", (el) => el.textContent), cut);
      await page.click('input[aria-describedby="fit-bullet-1"]');
      await page.locator("#page-fit-dialog button.air-button--primary:not(:disabled)").click();
      await page.waitForSelector("#page-fit-dialog", { hidden: true });
      await page.waitForFunction(
        ({ cut, retained }) => {
          const text = [...document.querySelectorAll(".resume-root .resume-page")]
            .map((e) => e.textContent)
            .join(" ");
          return !text.includes(cut) && text.includes(retained);
        },
        {},
        { cut, retained },
      );
      for (const [width, height] of sizes) {
        await page.setViewport({ width, height });
        await page.evaluate(settle);
        const previewButton = await page.$('button[aria-label="Show preview"]');
        if (previewButton && (await previewButton.isVisible())) await previewButton.click();
        for (const theme of themes) {
          await page.emulateMediaFeatures([
            { name: "prefers-color-scheme", value: theme },
            { name: "prefers-reduced-motion", value: "reduce" },
          ]);
          await page.evaluate(async () => {
            await document.fonts.ready;
            const scroll = document.querySelector(".cr-preview-scroll");
            if (scroll) scroll.scrollTop = 0;
          });
          await page.evaluate(settle);
          const data = await page.evaluate(
            ({ name, cut, retained }) => {
              const root = document.querySelector(".resume-root[data-template-ready=true]"),
                pages = [...root.querySelectorAll(".resume-page")];
              const bounds = pages[0].getBoundingClientRect(),
                bodyWidth = document.body.scrollWidth;
              const text = pages.map((el) => el.textContent).join(" ");
              const geometry = pages.map((el) => {
                const style = getComputedStyle(el);
                const rect = el.getBoundingClientRect();
                return {
                  width: parseFloat(style.width),
                  height: parseFloat(style.height),
                  paper: el.dataset.paperSize,
                  top: rect.top,
                  bottom: rect.bottom,
                };
              });
              return {
                bodyWidth,
                rootWidth: document.documentElement.scrollWidth,
                visible:
                  bounds.right > 0 &&
                  bounds.bottom > 0 &&
                  bounds.left < innerWidth &&
                  bounds.top < innerHeight,
                hasName: pages[0].textContent.includes(name),
                hasCut: text.includes(cut),
                hasRetained: text.includes(retained),
                geometry,
              };
            },
            { name: resume.profile.name, cut, retained },
          );
          const state = { template: template.id, paperSize, width, height, theme, ...data };
          assert.ok(
            data.visible && data.hasName && !data.hasCut && data.hasRetained,
            JSON.stringify(state),
          );
          assert.ok(
            data.bodyWidth <= width + 1 && data.rootWidth <= width + 1,
            JSON.stringify(state),
          );
          for (const [i, box] of data.geometry.entries()) {
            assert.equal(box.paper, paperSize);
            assert.ok(
              Math.abs(box.width - (paper.widthMm * 96) / 25.4) < 1 &&
                Math.abs(box.height - (paper.heightMm * 96) / 25.4) < 1,
              JSON.stringify(state),
            );
            if (i) assert.ok(box.top >= data.geometry[i - 1].bottom - 1, JSON.stringify(state));
          }
          records.push(state);
        }
      }
    }
  } finally {
    await context.close();
  }
}

try {
  const pending = [...TEMPLATE_LIST];
  async function worker() {
    let template;
    while ((template = pending.shift())) await checkTemplate(template);
  }
  const outcomes = await Promise.allSettled(Array.from({ length: 3 }, worker));
  for (const outcome of outcomes) if (outcome.status === "rejected") throw outcome.reason;
  assert.deepEqual(errors, []);
  const expected =
    TEMPLATE_LIST.length * Object.keys(PAPER_SIZES).length * sizes.length * themes.length;
  assert.equal(
    new Set(records.map((r) => [r.template, r.paperSize, r.width, r.height, r.theme].join("/")))
      .size,
    expected,
  );
  assert.equal(records.length, expected);
  console.log(records.length, "fitted template layouts passed");
} finally {
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, "fitted-viewports.json"),
    JSON.stringify({ browser: await browser.version(), records, errors }) + "\n",
  );
  await browser.close();
}
