/** Built landing artwork: geometry, finite arrival, lifecycle and static profiles. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import puppeteer from "puppeteer-core";
import sharp from "sharp";
const url = process.env.SITE_URL || "http://127.0.0.1:8184/";
const out = process.env.AIR_EVIDENCE_DIR || "/tmp/resume-storyline-2026-10-26";
await mkdir(out, { recursive: true });
const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const evidence = { layouts: [], arrivals: [], lifecycle: [], errors: [] };
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function state(page, expected) {
  await page.waitForFunction(
    (value) => document.querySelector(".resume-story")?.dataset.artState === value,
    {},
    expected,
  );
}
try {
  const p = await browser.newPage();
  p.on("pageerror", (e) => evidence.errors.push(String(e)));
  await p.evaluateOnNewDocument(() =>
    Object.defineProperty(navigator, "serviceWorker", { value: undefined }),
  );
  await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await p.goto(url, { waitUntil: "networkidle0" });
  for (const [width, height] of [
    [320, 568],
    [375, 812],
    [390, 844],
    [430, 932],
    [639, 800],
    [640, 800],
    [641, 800],
    [768, 1024],
    [959, 768],
    [960, 768],
    [961, 768],
    [1024, 768],
    [1280, 720],
    [1366, 768],
    [1440, 900],
    [1920, 1080],
    [844, 390],
  ]) {
    await p.setViewport({ width, height, hasTouch: width <= 1024 });
    for (const theme of ["light", "dark"]) {
      await p.emulateMediaFeatures([
        { name: "prefers-color-scheme", value: theme },
        { name: "prefers-reduced-motion", value: "reduce" },
      ]);
      for (const text of [16, 32]) {
        const result = await p.evaluate(async (size) => {
          document.documentElement.style.fontSize = `${size}px`;
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          );
          const root = document.querySelector(".resume-story"),
            stage = root.querySelector(".resume-story-stage"),
            paper = stage.querySelector("svg").getBoundingClientRect();
          const roles = [...stage.querySelectorAll("[data-career-year]")];
          const visible = roles.filter((role) => role.getBoundingClientRect().width > 0);
          const leaf = visible[0]?.getBoundingClientRect();
          return {
            overflow: document.documentElement.scrollWidth > innerWidth + 1,
            contained: Boolean(
              leaf &&
              leaf.left >= paper.left &&
              leaf.right <= paper.right + 1 &&
              leaf.top >= paper.top &&
              leaf.bottom <= paper.bottom + 1,
            ),
            years: roles.map((r) => r.dataset.careerYear),
            selected: visible.map((r) => r.dataset.careerYear),
            state: root.dataset.artState,
            running: root.getAnimations({ subtree: true }).length,
            decorative: stage.getAttribute("aria-hidden"),

            replayHidden: root.querySelector(".air-artwork-replay").hidden,
            input: !document.querySelector("input[name=resume-file]").disabled,
          };
        }, text);
        assert.deepEqual(
          result,
          {
            overflow: false,
            contained: true,
            years: ["2024", "2021", "2018"],
            selected: ["2024"],
            state: "reduced",
            running: 0,
            decorative: "true",

            replayHidden: true,
            input: true,
          },
          JSON.stringify({ width, height, theme, text, result }),
        );
        if (width === 1440 && text === 16) {
          const pane = await p.$(".resume-story-stage svg");
          const { data, info } = await sharp(await pane.screenshot())
            .removeAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
          let pigment = 0;
          let paper = 0;
          for (let i = 0; i < data.length; i += info.channels) {
            const [r, g, b] = data.subarray(i, i + 3);
            if (g > r + 15 && g > b + 6) pigment++;
            if (r > 190 && r > b + 7 && g > 185) paper++;
          }
          assert.ok(
            Math.min(pigment, paper) > info.width * info.height * 0.01,
            `Green edge and paper in ${theme}`,
          );
        }
        evidence.layouts.push({ width, height, theme, text, ...result });
        if (text === 16 && [390, 1280, 1440].includes(width))
          await p.screenshot({ path: `${out}/home-${width}-${theme}.png`, fullPage: true });
      }
    }
  }
  // SVG use clones can lose the active role while the unobscured sheet still renders.
  // Sample the three painted milestones through the glass in the built page.
  await p.setViewport({ width: 1440, height: 900 });
  await p.evaluate(() => document.documentElement.style.removeProperty("font-size"));
  for (const theme of ["light", "dark"]) {
    await p.emulateMediaFeatures([
      { name: "prefers-color-scheme", value: theme },
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);
    for (const year of ["2021", "2018", "2024"]) {
      await p.click(".resume-story-caption button");
      assert.equal(await p.$eval(".resume-story", (el) => el.dataset.year), year);
      const layer = await p.$(`[data-career-year="${year}"]`);
      assert.equal(await layer.evaluate((el) => getComputedStyle(el).display), "inline");
      const stage = await p.$(".resume-story-stage");
      const { data, info } = await sharp(await stage.screenshot())
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const dots = await layer.evaluate((el) => {
        const frame = el.closest(".resume-story-stage").getBoundingClientRect();
        return [...el.querySelectorAll("circle[cy='178']")].map((dot) => {
          const center = new DOMPoint(dot.cx.baseVal.value, dot.cy.baseVal.value).matrixTransform(
            dot.getScreenCTM(),
          );
          return {
            x: (center.x - frame.x) / frame.width,
            y: (center.y - frame.y) / frame.height,
            selected: dot.classList.contains("career-tone-4"),
          };
        });
      });
      assert.equal(dots.length, 3);
      const samples = dots.map(({ x, y, selected }) => {
        const index =
          (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels;
        const [r, g, b] = data.subarray(index, index + 3);
        return { selected, brightness: (r + g + b) / 3 };
      });
      const active = samples.find((dot) => dot.selected).brightness;
      assert.ok(
        samples.filter((dot) => !dot.selected).every((dot) => dot.brightness - active > 10),
        `${theme}: the selected ${year} milestone must show through the frosted sleeve`,
      );
    }
  }
  for (const study of await p.$$(".resume-paper-study")) {
    const before = await study.$eval("img", (img) => img.src);
    await (await study.$("button")).click();
    const after = await study.$eval("img", async (img) => {
      await img.decode();
      return img.src;
    });
    assert.notEqual(before, after);
  }
  await p.close();
  for (const mode of ["normal", "unsupported", "constrained", "save-data", "forced"]) {
    const ctx = await browser.createBrowserContext(),
      page = await ctx.newPage();
    page.on("pageerror", (e) => evidence.errors.push(String(e)));
    await page.setViewport({ width: 1440, height: 1000 });
    await page.evaluateOnNewDocument((mode) => {
      Object.defineProperty(navigator, "serviceWorker", { value: undefined });
      Object.defineProperty(navigator, "hardwareConcurrency", { value: 8 });
      Object.defineProperty(navigator, "deviceMemory", { value: mode === "constrained" ? 4 : 8 });
      if (mode === "save-data")
        Object.defineProperty(navigator, "connection", { value: { saveData: true } });
      if (mode === "unsupported") Element.prototype.animate = undefined;
    }, mode);
    if (mode === "forced")
      await page.emulateMediaFeatures([{ name: "forced-colors", value: "active" }]);
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".resume-story");
    if (mode === "normal") {
      await state(page, "playing");
      await page.screenshot({ path: `${out}/story-arrival.png` });
      assert.equal(
        await page.$$eval(
          ".resume-story .air-artwork-replay",
          (buttons) => buttons.length === 1 && buttons[0].className === "air-artwork-replay",
        ),
        true,
      );
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")));
      await state(page, "hidden");
      await page.$eval(".resume-story", (e) =>
        Promise.all(e.getAnimations({ subtree: true }).map((a) => a.ready)),
      );
      const times = () =>
        page.$eval(".resume-story", (e) =>
          e.getAnimations({ subtree: true }).map((a) => a.currentTime),
        );
      const before = await times();
      await pause(180);
      assert.deepEqual(await times(), before);
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow")));
      await state(page, "playing");
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await state(page, "offscreen");
      await page.evaluate(() => scrollTo(0, 0));
      await state(page, "complete");
      assert.equal(
        await page.$eval(".resume-story", (e) => e.getAnimations({ subtree: true }).length),
        0,
      );
      await page.click(".resume-story-caption button");
      assert.equal(
        await page.$eval(".resume-story", (e) => e.dataset.year),
        "2021",
        "The replay hit area must leave career-file controls available",
      );
      const copySpread = (fraction) =>
        page.$eval(
          ".resume-copy-study",
          async (study, at) => {
            scrollTo({
              top: scrollY + study.getBoundingClientRect().top - innerHeight * at,
              behavior: "instant",
            });
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
            const [pdf, json] = [...study.querySelectorAll("[data-export-copy]")].map((copy) =>
              copy.getBoundingClientRect(),
            );
            return json.right - pdf.left;
          },
          fraction,
        );
      if (
        await page.evaluate(() =>
          CSS.supports("(animation-timeline: view()) and (animation-range: entry)"),
        )
      ) {
        const original = await copySpread(0.94);
        const midpoint = await copySpread(0.7);
        const separate = await copySpread(0.34);
        assert.ok(original < midpoint && midpoint < separate);
        assert.equal(await copySpread(0.7), midpoint);
        await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
      }
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide")));
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow")));
      await state(page, "complete");
      await page.reload({ waitUntil: "domcontentloaded" });
      await state(page, "playing");
      await page.setViewport({ width: 390, height: 844 });
      await state(page, "complete");
      await page.reload({ waitUntil: "domcontentloaded" });
      await state(page, "playing");
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
      await state(page, "reduced");
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
      await state(page, "complete");
      await page.reload({ waitUntil: "domcontentloaded" });
      await state(page, "playing");
      await page.evaluate(() => {
        window.storyEffects = document
          .querySelector(".resume-story")
          .getAnimations({ subtree: true });
        [...document.querySelectorAll("button")]
          .find((n) => n.textContent.trim() === "Start blank")
          .click();
      });
      await page.waitForFunction(() => !document.querySelector(".resume-story"));
      assert.equal(
        await page.evaluate(() => window.storyEffects.every((a) => a.playState === "idle")),
        true,
      );
      evidence.lifecycle.push(
        "artwork replay target; hidden time frozen; offscreen; finite completion without restart; resize settle; live reduced motion; editor cleanup",
      );
    } else {
      await state(page, mode);
      assert.equal(
        await page.$eval(".resume-copy-study", (e) => e.getAnimations({ subtree: true }).length),
        0,
      );
      assert.equal(
        await page.$eval(
          ".resume-story",
          (e) =>
            e.getAnimations({ subtree: true }).length === 0 &&
            e.querySelector(".air-artwork-replay").hidden,
        ),
        true,
      );
      evidence.lifecycle.push(`${mode}: static`);
    }
    await ctx.close();
  }
  // Inspect the actual animated arrival too, including enlarged text. Captions
  // must stay clear of each other and of the moving path at its initial pose.
  for (const width of [320, 390, 768, 1440])
    for (const text of [16, 32]) {
      const ctx = await browser.createBrowserContext(),
        page = await ctx.newPage();
      await page.setViewport({ width, height: 1000 });
      await page.evaluateOnNewDocument((size) => {
        Object.defineProperty(navigator, "serviceWorker", { value: undefined });
        Object.defineProperty(navigator, "hardwareConcurrency", { value: 8 });
        Object.defineProperty(navigator, "deviceMemory", { value: 8 });
        addEventListener(
          "DOMContentLoaded",
          () => (document.documentElement.style.fontSize = `${size}px`),
        );
      }, text);
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.waitForSelector(".resume-story");
      await page.$eval(".resume-story", (e) => e.scrollIntoView({ block: "center" }));
      const result = await page.evaluate(async () => {
        const root = document.querySelector(".resume-story");
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        root.getAnimations({ subtree: true }).forEach((a) => {
          a.pause();
          a.currentTime = 0;
        });
        await new Promise(requestAnimationFrame);
        const leaf = root.querySelector(".career-inserts").getBoundingClientRect();
        const caption = root.querySelector(".resume-story-caption").getBoundingClientRect();
        const action = document.querySelector(".resume-hero-actions").getBoundingClientRect();
        const intersects = (a, b) =>
          a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        return {
          effects: root.getAnimations({ subtree: true }).length,
          inBounds: leaf.width > 0 && leaf.left >= 0 && leaf.right <= innerWidth,
          overlaps: intersects(leaf, caption),
          crosses: intersects(leaf, action),
        };
      });
      assert.ok(result.effects > 0, "Inspect moving artwork, not its fallback");
      assert.ok(
        result.inBounds && !result.overlaps && !result.crosses,
        JSON.stringify({ width, text, result }),
      );
      evidence.arrivals.push({ width, text, ...result });
      if (text === 16) await page.screenshot({ path: `${out}/arrival-${width}.png` });
      await ctx.close();
    }
  assert.deepEqual(evidence.errors, []);
} finally {
  await browser.close();
  await writeFile(`${out}/checks.json`, JSON.stringify(evidence, null, 2) + "\n");
}
console.log(
  `PASS ${evidence.layouts.length} layouts; storyline lifecycle and four static profiles. Evidence: ${out}`,
);
