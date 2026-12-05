// Run against the production preview with Playwright and Poppler available.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import { blankResume } from "../src/data/blankResume.ts";

const engines = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const engine = process.env.AIR_BROWSER || "chromium";
const out = join(process.env.AIR_EVIDENCE_DIR || "/tmp/cloakresume-pdf-options", engine);
await mkdir(out, { recursive: true });
const browser = await engines[engine].launch(
  engine === "chromium" && process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH }
    : {},
);
const results = { layouts: [], files: [] };
const errors = [];
const draft = {
  ...blankResume,
  profile: { name: "Mei García", title: "Design engineer", summary: "Designing services in 東京." },
  contact: [{ id: "e", kind: "email", value: "mei@example.org" }],
  experience: Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    title: "Design engineer",
    company: "München Studio " + i,
    start: "2020",
    end: "2025",
    location: "",
    bullets: [
      "Designed accessible public services with local residents.",
      "Delivered the research and documented the team's findings.",
    ],
  })),
};
const origin = process.env.SITE_URL || "http://127.0.0.1:4173";
const sizes = [
  [320, 568],
  [375, 812],
  [390, 844],
  [430, 932],
  [844, 390],
  [768, 1024],
  [1024, 768],
  [1280, 720],
  [1366, 768],
  [1440, 900],
  [1920, 1080],
];
async function openOptions(page) {
  const direct = page.locator(".resume-pdf-options-trigger");
  if (await direct.isVisible()) await direct.click();
  else {
    await page.getByRole("button", { name: /^(More actions|Application tools)$/ }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "PDF export options", exact: true })
      .click();
  }
  return page.getByRole("dialog").filter({ has: page.locator(".resume-pdf-options") });
}
async function session(width, height, theme, textSize, full, allowWorker = false) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: theme,
    hasTouch: width < 1024,
    reducedMotion: "reduce",
    serviceWorkers: allowWorker ? "allow" : "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(
    (fixture) => localStorage.setItem("cloakresume:v1", JSON.stringify(fixture)),
    {
      resume: full ? draft : { ...draft, experience: draft.experience.slice(0, 1) },
      templateId: "classic-sidebar",
      primary: "#185f97",
      paperSize: full ? "letter" : "a4",
    },
  );
  await page.goto(origin);
  if (allowWorker) {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.reload();
  }
  await page.getByRole("button", { name: /^Resume editing/ }).click();
  await page.locator(".resume-editor-preview .resume-root[data-template-ready=true]").waitFor();
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = size + "px";
  }, textSize);
  return { context, page };
}
async function layout(width, height, theme, textSize) {
  const { context, page } = await session(width, height, theme, textSize, false);
  try {
    const dialog = await openOptions(page);
    const split = (await dialog.locator(".resume-pdf-options").getAttribute("data-split")) !== null;
    await dialog.getByRole("switch", { name: "Compress PDF" }).check();
    await dialog.getByLabel("Compression level").selectOption("light");
    await dialog.getByRole("switch", { name: "Grayscale" }).check();
    if (!split) await dialog.getByRole("button", { name: "Show PDF preview" }).click();
    const canvas = dialog.getByRole("img", { name: /PDF page 1 of/ });
    await canvas.waitFor();
    const box = await canvas.boundingBox();
    assert.ok(
      box && box.width > 90 && box.height > 90 && box.x >= -1 && box.x + box.width <= width + 1,
      "Page outside viewport",
    );
    if (split) {
      const settings = await dialog.locator(".resume-pdf-settings").boundingBox();
      assert.ok(box.x + box.width <= settings.x + 1, "Preview is not on the left");
    }
    const zoom = dialog.getByRole("button", { name: "Enlarge PDF preview" });
    await zoom.click();
    const enlarged = dialog.getByRole("region", { name: "Enlarged PDF page" });
    await enlarged.locator("canvas[style*=width]").waitFor();
    assert.ok(
      await enlarged.evaluate(
        (el) => el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth,
      ),
    );
    await zoom.click();
    await canvas.waitFor();
    const scroll = await dialog
      .locator(".resume-options-body")
      .evaluate((el) => el.scrollWidth - el.clientWidth);
    if (scroll > 1) {
      const overflow = await dialog.locator(".resume-options-body").evaluate((el) => {
        const edge = el.getBoundingClientRect().right;
        return [...el.querySelectorAll("*")]
          .filter((child) => child.getBoundingClientRect().right > edge + 1)
          .map((child) => child.tagName + "." + child.className);
      });
      assert.fail(
        `Horizontal overflow at ${width}×${height}, ${theme}, ${textSize}px: ${scroll}px (${overflow.join(", ")})`,
      );
    }
    if (
      textSize === 16 &&
      ((width === 1440 && theme === "light") || (width === 390 && theme === "dark"))
    ) {
      await page.screenshot({ path: join(out, width + "-" + theme + ".png") });
    }
    if (!split) {
      await dialog.getByRole("button", { name: "Back to options" }).click();
      assert.equal(
        await page.evaluate(() => document.activeElement?.textContent),
        "Show PDF preview",
      );
    }
    await dialog.getByRole("button", { name: "Download PDF" }).scrollIntoViewIfNeeded();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(
      await page.evaluate(
        () => document.activeElement?.matches("button") && !document.querySelector("#app").inert,
      ),
    );
    results.layouts.push({ width, height, theme, textSize, split });
  } finally {
    await context.close();
  }
}
async function pixels(buffer) {
  const { data, info } = await sharp(buffer)
    .flatten({ background: "white" })
    .removeAlpha()
    .toColourspace("srgb")
    .resize({ width: 240 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  let colored = 0,
    ink = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (
      Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) >
      5
    )
      colored++;
    if (Math.min(data[i], data[i + 1], data[i + 2]) < 155) ink++;
  }
  return { colored, ink };
}
async function files() {
  const { context, page } = await session(1440, 900, "light", 16, true);
  try {
    const levels =
      engine === "chromium" ? [false, "light", "balanced", "strong"] : [false, "balanced"];
    for (const grayscale of [false, true]) {
      let originalSize;
      for (const level of levels) {
        const dialog = await openOptions(page);
        if (grayscale) await dialog.getByRole("switch", { name: "Grayscale" }).check();
        if (level) {
          await dialog.getByRole("switch", { name: "Compress PDF" }).check();
          await dialog.getByLabel("Compression level").selectOption(level);
        }
        const first = dialog.getByRole("img", { name: /PDF page 1 of/ });
        await first.waitFor();
        const proof = await pixels(
          Buffer.from(await first.evaluate((el) => el.toDataURL().split(",")[1]), "base64"),
        );
        const nextPage = dialog.getByRole("button", { name: "Next PDF page" });
        await nextPage.focus();
        await page.keyboard.press("Enter");
        await dialog.getByRole("img", { name: /PDF page 2 of/ }).waitFor();
        assert.ok(await nextPage.evaluate((el) => el === document.activeElement));
        if (await nextPage.isDisabled()) {
          await page.keyboard.press("Enter");
          assert.ok(await dialog.getByRole("img", { name: /PDF page 2 of/ }).isVisible());
        }
        const expectedName = await dialog.locator(".resume-pdf-caption").innerText();
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          dialog.getByRole("button", { name: "Download PDF" }).click(),
        ]);
        assert.equal(download.suggestedFilename().normalize("NFC"), expectedName.normalize("NFC"));
        await dialog.waitFor({ state: "hidden" });
        const stem = join(out, (grayscale ? "gray" : "color") + "-" + (level || "original"));
        await download.saveAs(stem + ".pdf");
        const bytes = await readFile(stem + ".pdf");
        if (level) assert.ok(bytes.length < originalSize, "Expected smaller file");
        else originalSize = bytes.length;
        const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false });
        try {
          const doc = await task.promise;
          assert.ok(doc.numPages > 1);
          let words = "";
          const links = [];
          for (let n = 1; n <= doc.numPages; n++) {
            const sheet = await doc.getPage(n);
            const vp = sheet.getViewport({ scale: 1 });
            assert.ok(Math.abs(vp.width - 612) < 0.2 && Math.abs(vp.height - 792) < 0.2);
            words += (await sheet.getTextContent()).items.map((item) => item.str || "").join("");
            links.push(...(await sheet.getAnnotations()).map((entry) => entry.url));
          }
          assert.ok(
            words.includes("García") &&
              words.includes("東京") &&
              words.replace(/\s/g, "").includes("MünchenStudio9"),
          );
          assert.ok(links.includes("mailto:mei@example.org"));
          execFileSync("pdftoppm", [
            "-f",
            "1",
            "-l",
            "1",
            "-singlefile",
            "-scale-to",
            "520",
            "-png",
            stem + ".pdf",
            stem,
          ]);
          const image = await pixels(await readFile(stem + ".png"));
          assert.ok(image.ink > 1000 && proof.ink > 1000);
          assert.ok(
            grayscale
              ? image.colored === 0 && proof.colored === 0
              : image.colored > 300 && proof.colored > 300,
          );
          results.files.push({
            grayscale,
            level: level || "original",
            bytes: bytes.length,
            pages: doc.numPages,
            proof,
            image,
          });
        } finally {
          await task.destroy();
        }
      }
    }
  } finally {
    await context.close();
  }
}
async function responsiveFocus() {
  const { context, page } = await session(390, 844, "dark", 16, false);
  try {
    await page.emulateMedia({ forcedColors: "active" });
    await page.getByRole("button", { name: "More actions" }).tap();
    const actions = page.getByRole("dialog");
    const buttons = await actions.getByRole("button").allTextContents();
    const exportIndex = buttons.findIndex((text) => text.includes("Export PDF"));
    assert.ok(exportIndex >= 0 && buttons[exportIndex + 1].includes("PDF export options"));
    const root = page.locator(".resume-editor-preview .resume-root").first();
    await root.evaluate((el) => {
      el.dataset.templateReady = "false";
    });
    await page.getByRole("button", { name: "PDF export options" }).tap();
    await page.getByRole("button", { name: "Show PDF preview" }).tap();
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Back to options");
    await page
      .getByRole("alert")
      .filter({ hasText: /Wait for the résumé preview/ })
      .waitFor();
    await root.evaluate((el) => {
      el.dataset.templateReady = "true";
    });
    await page.getByRole("button", { name: "Retry", exact: true }).tap();
    await page.getByRole("img", { name: /PDF page 1 of/ }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Back to options");
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator(".resume-pdf-options[data-split]").waitFor();
    assert.ok(
      await page
        .getByRole("switch", { name: "Grayscale" })
        .evaluate((el) => el === document.activeElement),
    );
    await page.keyboard.press("Space");
    assert.ok(await page.getByRole("switch", { name: "Grayscale" }).isChecked());
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    results.responsiveFocus =
      "Touch entry, forced colors, focus after rotation, keyboard toggle and dismissal passed";
  } finally {
    await context.close();
  }
}
async function recovery() {
  const { context, page } = await session(1440, 900, "light", 16, false, true);
  try {
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    let downloads = 0;
    page.on("download", () => downloads++);
    await page.evaluate(() => {
      const original = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "toDataURL");
      HTMLCanvasElement.prototype.toDataURL = function (...args) {
        if (this.width < 2000 || this.height < 2000)
          return Reflect.apply(original.value, this, args);
        Object.defineProperty(HTMLCanvasElement.prototype, "toDataURL", original);
        throw new Error("Canvas encoding failed");
      };
    });
    const dialog = await openOptions(page);
    await dialog.getByRole("alert").filter({ hasText: "Canvas encoding failed" }).waitFor();
    assert.ok(await dialog.getByRole("button", { name: "Download PDF" }).isDisabled());
    await dialog.getByRole("button", { name: "Retry", exact: true }).click();
    await dialog.getByRole("img", { name: /PDF page 1/ }).waitFor();
    await dialog.getByRole("switch", { name: "Grayscale" }).check();
    await dialog.getByRole("switch", { name: "Compress PDF" }).check();
    await dialog.getByRole("img", { name: /PDF page 1/ }).waitFor();
    await page.evaluate(() => {
      HTMLAnchorElement.prototype.click = function () {
        delete HTMLAnchorElement.prototype.click;
        throw new Error("Browser could not start the download");
      };
    });
    await dialog.getByRole("button", { name: "Download PDF" }).click();
    await dialog
      .getByRole("alert")
      .filter({ hasText: "browser could not start the download" })
      .waitFor();
    assert.equal(await page.locator("a[download]").count(), 0);
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      dialog.getByRole("button", { name: "Download PDF" }).click(),
    ]);
    assert.ok(file.suggestedFilename().endsWith("-grayscale-compact.pdf"));
    await dialog.waitFor({ state: "hidden" });
    await page.evaluate(() => {
      Object.defineProperty(document.fonts, "ready", {
        configurable: true,
        value: new Promise((resolve) => {
          window.finishFonts = resolve;
        }),
      });
    });
    await openOptions(page);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.evaluate(() => {
      window.finishFonts();
      delete document.fonts.ready;
    });
    assert.equal(downloads, 1);
    assert.equal(await page.locator("[data-pdf-capture]").count(), 0);
    results.recovery = "Retry, offline grayscale and compression, and cancellation passed";
  } finally {
    await context.close();
  }
}
try {
  for (const [width, height] of sizes)
    for (const theme of ["light", "dark"])
      for (const textSize of [16, 32]) {
        await layout(width, height, theme, textSize);
      }
  await files();
  if (engine === "chromium") {
    await responsiveFocus();
    await recovery();
  }
  assert.deepEqual(errors, []);
  await writeFile(join(out, "results.json"), JSON.stringify(results, null, 2));
  console.log(
    engine,
    results.layouts.length,
    "layouts and",
    results.files.length,
    "downloaded PDFs passed",
  );
} finally {
  await browser.close();
}
