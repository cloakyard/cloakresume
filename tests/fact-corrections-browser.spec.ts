import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer, { type Browser, type BrowserContext, type Page } from "puppeteer-core";
import { createServer, preview, type ViteDevServer, type PreviewServer } from "vite-plus";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { blankResume } from "../src/data/blankResume.ts";

const chrome =
  process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const evidence = process.env.FACT_EVIDENCE_DIR;
const samples: unknown[] = [];
const base = "cloakresume:v1";
const alpha = "cloakresume:application:alpha";
const beta = "cloakresume:application:beta";
const other = "cloakresume:application:tailored";
const original = "+1 202 555 0123";
const updated = "+1 202 555 0100";
const resume = {
  ...blankResume,
  profile: { ...blankResume.profile, name: "Taylor", summary: "Original summary" },
  contact: [{ id: "cell", kind: "phone", value: original }],
  experience: [
    {
      id: "role",
      title: "Engineer",
      company: "Example Org",
      location: "",
      start: "2019",
      end: "2024",
      bullets: ["Original bullet"],
    },
  ],
  certifications: [
    { id: "credential", name: "First aid", issuer: "Training Centre", year: "2022", url: "" },
  ],
};

describe.skipIf(!existsSync(chrome))(
  "selective fact corrections in a real browser",
  { timeout: 30_000 },
  () => {
    let browser: Browser, context: BrowserContext, page: Page, url: string;
    let dev: ViteDevServer | undefined,
      production: PreviewServer | undefined,
      cache: string | undefined;
    const errors: string[] = [];
    beforeAll(async () => {
      if (process.env.CLOAKRESUME_BROWSER_BUILD === "production") {
        production = await preview({ preview: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
        url = production.resolvedUrls!.local[0];
      } else {
        cache = mkdtempSync(join(tmpdir(), "cloakresume-facts-cache-"));
        dev = await createServer({
          cacheDir: cache,
          server: { host: "127.0.0.1", port: 0 },
          logLevel: "error",
        });
        await dev.listen();
        url = dev.resolvedUrls!.local[0];
      }
      browser = await puppeteer.launch({ executablePath: chrome, headless: true });
      if (evidence) await mkdir(evidence, { recursive: true });
    }, 30_000);
    beforeEach(async () => {
      errors.length = 0;
      context = await browser.createBrowserContext();
      page = await context.newPage();
      page.on("pageerror", (error) => errors.push(String(error)));
      await page.setBypassServiceWorker(true);
    });
    afterEach(async () => {
      await context.close();
      expect(errors).toEqual([]);
    });
    afterAll(async () => {
      if (evidence)
        await writeFile(
          join(evidence, "fact-corrections.json"),
          JSON.stringify({ browser: await browser.version(), samples }, null, 2),
        );
      await browser.close();
      await dev?.close();
      if (production)
        await new Promise<void>((resolve, reject) =>
          production!.httpServer.close((e) => (e ? reject(e) : resolve())),
        );
      if (cache) rmSync(cache, { recursive: true, force: true });
    });

    async function seed(width = 1440, height = 900, theme = "light") {
      await page.setViewport({ width, height, hasTouch: width < 1024 });
      await page.emulateMediaFeatures([
        { name: "prefers-color-scheme", value: theme },
        { name: "prefers-reduced-motion", value: "reduce" },
      ]);
      await page.goto(url);
      await page.evaluate(
        ({ resume, base, alpha, beta, other }) => {
          const content = {
            resume,
            activeSection: "contact",
            templateId: "ats-plain",
            jobDescription: "Base posting",
          };
          localStorage.setItem(base, JSON.stringify(content));
          for (const [key, name] of [
            [alpha, "Alpha role"],
            [beta, "Beta " + "remote ".repeat(10) + "role"],
            [other, "Tailored"],
          ]) {
            localStorage.setItem(
              key,
              JSON.stringify({
                ...content,
                applicationLabel: name,
                jobDescription: name + " posting",
                resume: {
                  ...resume,
                  profile: { ...resume.profile, summary: "Tailored summary" },
                  contact: [
                    {
                      ...resume.contact[0],
                      value: key === other ? "555-9999" : resume.contact[0].value,
                    },
                  ],
                },
              }),
            );
          }
        },
        { resume, base, alpha, beta, other },
      );
      await page.reload();
      await page.locator(".resume-continue button:first-child").click();
      await page.waitForSelector('[name="contact-cell-value"]');
    }

    async function edit(target: Page, selector: string, value: string) {
      await target.$eval(
        selector,
        (el, v) => {
          const input = el as HTMLInputElement;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, v);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        },
        value,
      );
    }

    async function library() {
      if (page.viewport()!.width < 1024)
        await page.locator('button[aria-label="More actions"]').click();
      await page.locator('button[aria-label="Local drafts"]').click();
      await page.locator("::-p-aria(Review fact corrections)").click();
      await page.waitForSelector(".resume-correction-copies");
    }

    async function apply() {
      await page.$eval(".resume-correction-copies", (el) =>
        el.parentElement!.querySelector<HTMLButtonElement>("button.air-button--primary")!.click(),
      );
      await page.waitForFunction(
        () =>
          /matching copies updated/.test(
            document.querySelector(".resume-correction-copies")?.parentElement?.innerText ?? "",
          ),
        { polling: 50 },
      );
    }

    async function select(key: string) {
      await page.locator(`input[name="correct-copy"][value="${key}"]`).click();
    }

    const layouts = [
      [320, 568],
      [390, 844],
      [768, 1024],
      [844, 390],
      [1024, 768],
      [1280, 800],
      [1440, 900],
      [1920, 1080],
    ];
    it.each(
      layouts.flatMap(([width, height]) =>
        ["light", "dark"].map((theme) => ({ width, height, theme })),
      ),
    )(
      "updates only the checked copy at $width×$height in $theme",
      async ({ width, height, theme }) => {
        await seed(width, height, theme);
        expect(await page.$(".resume-fact-review-link")).toBeNull();
        await page.focus('[name="contact-cell-value"]');
        await edit(page, '[name="contact-cell-value"]', updated);
        await page.waitForSelector(".resume-fact-review-link");
        expect(await page.evaluate(() => document.activeElement?.getAttribute("name"))).toBe(
          "contact-cell-value",
        );
        expect(
          await page.$eval(
            ".resume-fact-review-link",
            (el) => el.scrollWidth <= el.clientWidth + 1,
          ),
        ).toBe(true);
        if (theme === "light") {
          await page.locator(".resume-fact-review-link").click();
          await page.waitForSelector(".resume-correction-copies");
        } else await library();
        expect(
          await page.$$eval(".resume-correction-values dd", (nodes) =>
            nodes.map((n) => n.textContent),
          ),
        ).toEqual([original, updated]);
        expect(
          await page.$$eval('[name="correct-copy"]', (nodes) =>
            nodes.map((n) => (n as HTMLInputElement).checked),
          ),
        ).toEqual([false, false]);
        expect(await page.$(`[name="correct-copy"][value="${other}"]`)).toBeNull();
        const geometry = await page.$eval(".resume-options", (el) => {
          const r = el.getBoundingClientRect(),
            body = el.querySelector(".resume-options-body")!;
          return {
            width: r.width,
            height: r.height,
            inside:
              r.left >= -1 &&
              r.right <= innerWidth + 1 &&
              r.top >= -1 &&
              r.bottom <= innerHeight + 1,
            overflow: body.scrollWidth - body.clientWidth,
          };
        });
        expect(geometry.inside).toBe(true);
        expect(geometry.overflow).toBeLessThanOrEqual(1);
        samples.push({ viewportWidth: width, viewportHeight: height, theme, ...geometry });
        if (evidence && [320, 1440].includes(width))
          await page.screenshot({ path: join(evidence, `facts-${width}-${theme}.png`) });
        await select(alpha);
        await apply();
        const records = await page.evaluate(
          ({ alpha, beta, other }) =>
            [alpha, beta, other].map((key) => JSON.parse(localStorage.getItem(key)!)),
          { alpha, beta, other },
        );
        expect(records.map((d) => d.resume.contact[0].value)).toEqual([
          updated,
          original,
          "555-9999",
        ]);
        expect(records[0]).toMatchObject({
          applicationLabel: "Alpha role",
          jobDescription: "Alpha role posting",
          resume: { profile: { summary: "Tailored summary" } },
        });
      },
    );

    it("removes the inline prompt when the last eligible copy changes in another tab and skips library scans while typing", async () => {
      await seed(390, 844);
      await page.evaluate((beta) => localStorage.removeItem(beta), beta);
      await page.evaluate(() => {
        const original = Object.getOwnPropertyDescriptor(Storage.prototype, "key")!;
        Object.defineProperty(window, "factScans", { value: 0, writable: true });
        Storage.prototype.key = function (i) {
          if (i === 0)
            Reflect.set(window, "factScans", Number(Reflect.get(window, "factScans")) + 1);
          return original.value.call(this, i);
        };
      });
      await page.focus('[name="contact-cell-value"]');
      await page.keyboard.type("456789", { delay: 12 });
      await page.waitForSelector(".resume-fact-review-link");
      expect(await page.evaluate(() => Reflect.get(window, "factScans"))).toBe(1);
      const second = await context.newPage();
      await second.evaluateOnNewDocument(
        (k) => sessionStorage.setItem("cloakresume:current-draft", k),
        alpha,
      );
      await second.goto(url);
      await second.locator(".resume-continue button:first-child").click();
      await edit(second, '[name="contact-cell-value"]', "Independent copy value");
      await page.waitForFunction(() => !document.querySelector(".resume-fact-review-link"), {
        polling: 50,
      });
      expect(
        await second.evaluate(
          (k) => JSON.parse(localStorage.getItem(k)!).resume.contact[0].value,
          alpha,
        ),
      ).toBe("Independent copy value");
      await second.close();
    });

    it("honors a concurrent application edit and rechecks the base after review", async () => {
      await seed();
      await edit(page, '[name="contact-cell-value"]', updated);
      await library();
      const second = await context.newPage();
      await second.setViewport({ width: 1440, height: 900 });
      const initial = await second.evaluateOnNewDocument(
        (key) => sessionStorage.setItem("cloakresume:current-draft", key),
        alpha,
      );
      await second.goto(url);
      await second.locator(".resume-continue button:first-child").click();
      await edit(second, '[name="contact-cell-value"]', "Private direct line");
      // Select without foregrounding the base tab, so the other editor can still be dirty.
      await page.$eval(`input[value="${alpha}"]`, (el) => (el as HTMLInputElement).click());
      await apply();
      expect(await page.$eval(".resume-correction-copies", (el) => el.textContent)).toContain(
        "Changed since review",
      );
      expect(
        await second.evaluate(
          (key) => JSON.parse(localStorage.getItem(key)!).resume.contact[0].value,
          alpha,
        ),
      ).toBe("Private direct line");
      await second.removeScriptToEvaluateOnNewDocument(initial.identifier);
      await second.evaluate(
        (key) => sessionStorage.setItem("cloakresume:current-draft", key),
        base,
      );
      await second.reload();
      await second.locator(".resume-continue button:first-child").click();
      await edit(second, '[name="contact-cell-value"]', "Newer source");
      await second.waitForFunction(
        (key) => JSON.parse(localStorage.getItem(key)!).resume.contact[0].value === "Newer source",
        { polling: 50 },
        base,
      );
      await page.$eval(`input[value="${beta}"]`, (el) => (el as HTMLInputElement).click());
      await apply();
      expect(
        await second.evaluate(
          (key) => JSON.parse(localStorage.getItem(key)!).resume.contact[0].value,
          beta,
        ),
      ).toBe(original);
      await second.close();
    });

    it("loads employment and credential corrections after reload and retries a partially failed batch", async () => {
      await seed();
      await page.locator('nav button[aria-label="Experience"]').click();
      await page.locator('[name="experience-role-current"]').click();
      await page.locator('nav button[aria-label="Certifications"]').click();
      await edit(page, '[name="year"]', "2026");
      await page.waitForFunction(
        (key) => JSON.parse(localStorage.getItem(key)!).previousFacts?.length === 2,
        {},
        base,
      );
      await page.reload();
      await page.locator(".resume-continue button:first-child").click();
      await library();
      expect(
        await page.$$eval('select[name="changed-fact"] option', (els) =>
          els.map((el) => el.textContent),
        ),
      ).toEqual(
        expect.arrayContaining([
          expect.stringContaining("End date"),
          expect.stringContaining("First aid · Year"),
        ]),
      );
      const option = await page.$eval(
        'select[name="changed-fact"]',
        (el) =>
          [...(el as HTMLSelectElement).options].find((o) => o.textContent.includes("Year"))!.value,
      );
      await page.select('select[name="changed-fact"]', option);
      await page.evaluate((key) => {
        const descriptor = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")!;
        Storage.prototype.setItem = function (k, v) {
          if (k === key) throw new DOMException("Quota", "QuotaExceededError");
          descriptor.value.call(this, k, v);
        };
        window.addEventListener(
          "restore-quota",
          () => Object.defineProperty(Storage.prototype, "setItem", descriptor),
          { once: true },
        );
      }, beta);
      await select(alpha);
      await select(beta);
      await apply();
      expect(await page.$eval(".resume-correction-copies", (el) => el.textContent)).toContain(
        "Couldn’t save",
      );
      const first = await page.evaluate((k) => localStorage.getItem(k), alpha);
      expect(JSON.parse(first!).resume.certifications[0].year).toBe("2026");
      await page.evaluate(() => window.dispatchEvent(new Event("restore-quota")));
      await select(beta);
      await apply();
      await page.waitForFunction(
        (k) => JSON.parse(localStorage.getItem(k)!).resume.certifications[0].year === "2026",
        {},
        beta,
      );
      expect(await page.evaluate((k) => localStorage.getItem(k), alpha)).toBe(first);
      expect(
        await page.evaluate(
          (k) => JSON.parse(localStorage.getItem(k)!).resume.experience[0].end,
          beta,
        ),
      ).toBe("2024");
    });
  },
);
