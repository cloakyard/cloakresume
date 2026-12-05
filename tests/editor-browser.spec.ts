/// <reference types="node" />

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer, { type Browser, type BrowserContext, type Page } from "puppeteer-core";
import { createServer, preview, type PreviewServer, type ViteDevServer } from "vite-plus";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { blankResume } from "../src/data/blankResume.ts";
import { TEMPLATE_CATEGORIES, TEMPLATE_LIST } from "../src/templates/index.ts";

// Use the same local Chrome override as the project's screenshot scripts.
const chromePath =
  process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const paragraph = "I designed systems that process data and help teams improve their work. ".repeat(
  140,
);
const resume = {
  ...blankResume,
  profile: { ...blankResume.profile, summary: paragraph },
  experience: [
    {
      id: "first",
      title: "Engineer",
      company: "Company",
      location: "",
      start: "2020",
      end: "Sep 2025",
      bullets: [paragraph],
    },
    {
      id: "second",
      title: "Consultant",
      company: "Company",
      location: "",
      start: "2025",
      end: " present ",
      bullets: [],
    },
  ],
  projects: [
    { id: "project", name: "Project", description: paragraph, roles: [paragraph], stack: [] },
  ],
  custom: [{ id: "custom", header: "Volunteering", bullets: [paragraph] }],
};

describe.skipIf(!existsSync(chromePath))(
  "editor browser regressions (requires Chrome or CHROME_PATH)",
  { timeout: 15_000 },
  () => {
    let server: ViteDevServer | undefined;
    let previewServer: PreviewServer | undefined;
    let browser: Browser;
    let context: BrowserContext;
    let page: Page;
    let url: string;
    let cacheDir: string | undefined;
    const browserErrors: string[] = [];

    beforeAll(async () => {
      if (process.env.CLOAKRESUME_BROWSER_BUILD === "production") {
        previewServer = await preview({
          preview: { host: "127.0.0.1", port: 0 },
          logLevel: "error",
        });
        url = previewServer.resolvedUrls!.local[0];
      } else {
        cacheDir = mkdtempSync(join(tmpdir(), "cloakresume-editor-vite-cache-"));
        server = await createServer({
          cacheDir,
          server: { host: "127.0.0.1", port: 0 },
          logLevel: "error",
        });
        await server.listen();
        url = server.resolvedUrls!.local[0];
      }
      browser = await puppeteer.launch({ executablePath: chromePath, headless: true });
    }, 30_000);

    beforeEach(async () => {
      browserErrors.length = 0;
      context = await browser.createBrowserContext();
      page = await context.newPage();
      // Fault-injection requests must reach this page's interception handler.
      await page.setBypassServiceWorker(true);
      page.on("pageerror", (error) =>
        browserErrors.push(error instanceof Error ? error.message : String(error)),
      );
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    });
    afterEach(async () => {
      await context?.close();
      expect(browserErrors).toEqual([]);
    });

    afterAll(async () => {
      await browser?.close();
      await server?.close();
      if (cacheDir) rmSync(cacheDir, { recursive: true, force: true });
      if (previewServer)
        await new Promise<void>((resolve, reject) =>
          previewServer!.httpServer.close((error) => (error ? reject(error) : resolve())),
        );
    });

    async function openSection(section: string) {
      await page.goto(url, { waitUntil: "networkidle0" });
      await page.evaluate(
        ({ resume, section }) => {
          localStorage.setItem(
            "cloakresume:v1",
            JSON.stringify({
              resume,
              activeSection: section,
              templateId: "ats-plain",
              primary: "#047857",
              paperSize: "a4",
            }),
          );
        },
        { resume, section },
      );
      await resumeEditing();
    }

    async function resumeEditing() {
      await page.reload({ waitUntil: "networkidle0" });
      await page.evaluate(() => {
        const button = [...document.querySelectorAll("button")].find((el) =>
          el.textContent?.trim().startsWith("Resume editing"),
        );
        button?.click();
      });
      await page.waitForSelector(
        '.cr-editor-panel input:not([type="file"]), .cr-editor-panel textarea',
        { visible: true },
      );
      await page.evaluate(async () => {
        await document.fonts.ready;
        // Auto-growing fields measure a mirror after fonts finish loading. Wait
        // for that scheduled resize before choosing a caret/scroll baseline.
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
        );
      });
    }

    async function openAnswers(width: number) {
      await page.click(
        width < 1024 ? '[aria-label="More actions"]' : '[aria-label="Application tools"]',
      );
      await page.click('[aria-label="Screening answers"]');
      await page.waitForSelector('textarea[name="screening-question"]', { visible: true });
    }

    it.each([390, 1440])(
      "saves, reuses and copies application-specific screening answers at %spx",
      async (width) => {
        await openDraft(undefined, {}, width, width < 1024);
        await openAnswers(width);
        await page.locator('[name="screening-question"]').fill("How did you resolve a conflict?");
        await page.locator('[name="your-answer"]').fill("We listened first.");
        await page.locator('[name="answer-limit"]').fill("2");
        expect(await page.$eval("[data-answer-count]", (el) => el.textContent)).toContain(
          "1 over the limit",
        );
        await clickText("Save answer", ".resume-options");
        await page.waitForFunction(() =>
          document
            .querySelector(".resume-options form")
            ?.textContent?.includes("Answer saved for Base résumé."),
        );
        await page.select('[name="answer-unit"]', "characters");
        await page.locator('[name="your-answer"]').fill("é👩‍🔬");
        expect(await page.$eval("[data-answer-count]", (el) => el.textContent)).toContain(
          "2 of 2 characters",
        );
        await page.keyboard.press("Escape");
        await page.waitForFunction(() =>
          document.querySelector(".resume-overlay")?.textContent?.includes("Discard answer edits?"),
        );
        await clickText("Keep editing", ".resume-overlay");
        await clickText("Save changes", ".resume-options");
        await page.waitForFunction(() =>
          document.querySelector(".resume-options form")?.textContent?.includes("Changes saved."),
        );
        await page.keyboard.press("Escape");
        await page.waitForSelector(".resume-options", { hidden: true });
        await page.evaluate(() => {
          const key = "cloakresume:application:bank-test";
          const base = JSON.parse(localStorage.getItem("cloakresume:v1")!);
          localStorage.setItem(key, JSON.stringify({ ...base, applicationLabel: "North Studio" }));
          sessionStorage.setItem("cloakresume:current-draft", key);
        });
        await resumeEditing();
        await openAnswers(width);
        await page.waitForFunction(
          () =>
            (document.querySelector<HTMLSelectElement>('[name="saved-answer"]')?.options.length ??
              0) > 1,
        );
        const oldId = await page.$eval(
          '[name="saved-answer"]',
          (s) => (s as HTMLSelectElement).options[1].value,
        );
        await page.select('[name="saved-answer"]', oldId);
        expect(
          await page.$eval('[name="your-answer"]', (el) => (el as HTMLTextAreaElement).value),
        ).toBe("é👩‍🔬");
        await page.locator('[name="your-answer"]').fill("My North Studio example.");
        await clickText("Save answer", ".resume-options");
        await page.waitForFunction(() =>
          document
            .querySelector(".resume-options form")
            ?.textContent?.includes("Answer saved for North Studio."),
        );
        const saved = await page.evaluate(() =>
          Object.keys(localStorage)
            .filter((k) => k.startsWith("cloakresume:screening-answer:v1:"))
            .map((k) => JSON.parse(localStorage.getItem(k)!)),
        );
        expect(new Set(saved.map((item) => item.answer))).toEqual(
          new Set(["My North Studio example.", "é👩‍🔬"]),
        );
        expect(await page.evaluate(() => localStorage.getItem("cloakresume:v1"))).not.toContain(
          "resolve a conflict",
        );
        await page.evaluate(() =>
          Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: { writeText: () => Promise.reject(new Error("Denied")) },
          }),
        );
        await clickText("Copy answer", ".resume-options");
        await page.waitForSelector('[aria-label="Answer to copy manually"]');
        expect(
          await page.$eval(
            '[aria-label="Answer to copy manually"]',
            (el) => (el as HTMLTextAreaElement).value,
          ),
        ).toBe("My North Studio example.");
        await clickText("Remove answer", ".resume-options");
        await page.waitForSelector(".resume-overlay [role=dialog]");
        await clickText("Remove answer", ".resume-overlay");
        await page.waitForFunction(
          () => document.querySelector('[name="saved-answer"]')?.children.length === 2,
        );
        expect(
          await page.evaluate(
            () =>
              Object.keys(localStorage).filter((k) =>
                k.startsWith("cloakresume:screening-answer:v1:"),
              ).length,
          ),
        ).toBe(1);
      },
    );

    it("reopens a saved screening answer from a blank résumé after reload", async () => {
      await openDraft();
      await page.evaluate(() => {
        window.dispatchEvent(new Event("pagehide"));
        localStorage.clear();
      });
      await page.reload();
      await page
        .locator("button")
        .filter((button) => button.textContent?.trim() === "Start blank")
        .click();
      await openAnswers(1440);
      await page.locator('[name="screening-question"]').fill("Availability?");
      await page.locator('[name="your-answer"]').fill("Next month.");
      await clickText("Save answer", ".resume-options");
      await page.waitForFunction(() =>
        document
          .querySelector(".resume-options form")
          ?.textContent?.includes("Answer saved for Base résumé."),
      );
      await resumeEditing();
      await openAnswers(1440);
      await page.waitForFunction(
        () =>
          (document.querySelector<HTMLSelectElement>('[name="saved-answer"]')?.options.length ??
            0) > 1,
      );
      const id = await page.$eval(
        '[name="saved-answer"]',
        (el) => (el as HTMLSelectElement).options[1].value,
      );
      await page.select('[name="saved-answer"]', id);
      expect(
        await page.$eval('[name="your-answer"]', (el) => (el as HTMLTextAreaElement).value),
      ).toBe("Next month.");
    });

    it("keeps a screening answer during quota failure and preserves two conflicting revisions", async () => {
      await openDraft();
      await openAnswers(1440);
      await page.locator('[name="screening-question"]').fill("Which project?");
      await page.locator('[name="your-answer"]').fill("An accessibility audit.");
      await page.evaluate(() => {
        const write = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")!
          .value as Storage["setItem"];
        Storage.prototype.setItem = function (k, v) {
          if (k.startsWith("cloakresume:screening-answer:v1:")) {
            Storage.prototype.setItem = write;
            throw new DOMException("Storage full", "QuotaExceededError");
          }
          return write.call(this, k, v);
        };
      });
      await clickText("Save answer", ".resume-options");
      await page.waitForSelector('.resume-options [role="alert"]');
      expect(
        await page.$eval('[name="your-answer"]', (el) => (el as HTMLTextAreaElement).value),
      ).toBe("An accessibility audit.");
      await clickText("Save answer", ".resume-options");
      await page.waitForFunction(() =>
        document
          .querySelector(".resume-options form")
          ?.textContent?.includes("Answer saved for Base résumé."),
      );
      const other = await context.newPage();
      await other.goto(url);
      await other.evaluate(() => {
        const key = Object.keys(localStorage).find((k) =>
          k.startsWith("cloakresume:screening-answer:v1:"),
        )!;
        const original = JSON.parse(localStorage.getItem(key)!);
        localStorage.setItem(
          key,
          JSON.stringify({ ...original, revision: "external", answer: "An external revision." }),
        );
      });
      await other.close();
      await page.locator('[name="your-answer"]').fill("A local revision.");
      await clickText("Save changes", ".resume-options");
      await page.waitForFunction(() =>
        document
          .querySelector(".resume-options [role=alert]")
          ?.textContent?.includes("changed in another tab"),
      );
      await clickText("Save as new version", ".resume-options");
      await page.waitForFunction(
        () => document.querySelector('[name="saved-answer"]')?.children.length === 3,
      );
      expect(
        await page.evaluate(() =>
          Object.keys(localStorage)
            .filter((k) => k.startsWith("cloakresume:screening-answer:v1:"))
            .map((k) => String(JSON.parse(localStorage.getItem(k)!).answer))
            .sort((a, b) => a.localeCompare(b)),
        ),
      ).toEqual(["A local revision.", "An external revision."]);
    });

    it("keeps the focused writing field and section controls inside a shortened visual viewport", async () => {
      await page.setViewport({ width: 390, height: 844, hasTouch: true });
      await openSection("profile");
      const bounds = await page.evaluate(() => {
        const viewport = window.visualViewport!;
        const field = document.querySelector<HTMLInputElement>(
          '[aria-label="Full name"], input[name="profile-name"]',
        )!;
        field.focus();
        Object.defineProperties(viewport, {
          height: { configurable: true, value: 410 },
          offsetTop: { configurable: true, value: 16 },
        });
        viewport.dispatchEvent(new Event("resize"));
        const shell = document.querySelector(".resume-editor")!.getBoundingClientRect();
        const close = document.querySelector(".resume-section-close")!.getBoundingClientRect();
        const input = field.getBoundingClientRect();
        return {
          height: shell.height,
          top: shell.top,
          fieldVisible: input.top >= close.bottom && input.bottom <= shell.bottom + 1,
          focused: field === document.activeElement,
        };
      });
      expect(bounds).toEqual({ height: 410, top: 16, fieldVisible: true, focused: true });
    });

    for (const width of [1440, 390]) {
      it(`can tab into the document and scroll its pages at ${width}px`, async () => {
        await page.setViewport({ width, height: 844 });
        await openSection("profile");
        const pages = '[role="group"][aria-label="Résumé pages"][tabindex="0"]';
        await page.waitForSelector(`${pages} [data-template-ready="true"]`);
        if (width < 1024) {
          await page.focus('button[aria-label="More actions"]');
          await page.keyboard.press("Tab");
        } else {
          await page.focus('button[aria-label="Zoom out"]');
          await page.keyboard.down("Shift");
          await page.keyboard.press("Tab");
          await page.keyboard.up("Shift");
        }
        expect(await page.$eval(pages, (el) => el.matches(":focus-visible"))).toBe(true);
        await page.keyboard.press("PageDown");
        await page.waitForFunction(
          (selector) => document.querySelector(selector)!.scrollTop > 0,
          {},
          pages,
        );
      });

      it.each([
        ["profile", "profile.summary"],
        ["experience", "experience.0.bullets.0"],
        ["projects", "projects.0.description"],
        ["projects", "projects.0.roles.0"],
        ["custom", "custom.0.bullets.0"],
      ])(
        `keeps focus, caret, and scroll when editing %s / %s at ${width}px`,
        async (section, fieldId) => {
          await page.setViewport({ width, height: 1000 });
          await openSection(section);
          const selector = `textarea[data-field-id="${fieldId}"]`;
          await page.waitForFunction(
            (selector) => (document.querySelector(selector) as HTMLElement).offsetHeight > 1000,
            {},
            selector,
          );
          const before = await page.$eval(selector, async (element) => {
            const field = element as HTMLTextAreaElement;
            field.focus({ preventScroll: true });
            const position = Math.floor(field.value.length / 2);
            field.setSelectionRange(position, position);
            const scroller = field.closest<HTMLElement>(".air-scroll")!;
            scroller.scrollTop +=
              field.getBoundingClientRect().top -
              scroller.getBoundingClientRect().top +
              field.offsetHeight / 2 -
              scroller.clientHeight / 2;
            await new Promise<void>((done) =>
              requestAnimationFrame(() => requestAnimationFrame(() => done())),
            );
            return { scroll: scroller.scrollTop, position: field.selectionStart };
          });
          await page.keyboard.type("x");
          const after = await page.$eval(selector, async (element) => {
            const field = element as HTMLTextAreaElement;
            await new Promise<void>((done) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => requestAnimationFrame(() => done())),
              ),
            );
            return {
              scroll: field.closest(".air-scroll")!.scrollTop,
              position: field.selectionStart,
              focused: document.activeElement === field,
            };
          });
          expect(after.focused).toBe(true);
          expect(after.position).toBe(before.position + 1);
          expect(Math.abs(after.scroll - before.scroll)).toBeLessThanOrEqual(1);
        },
        15_000,
      );
    }

    it("disables the end picker for a current job, restores the date, and persists Present", async () => {
      await page.setViewport({ width: 1440, height: 1000 });
      await openSection("experience");
      const checkbox = 'input[name="experience-first-current"]';
      const state = () =>
        page.evaluate(() => ({
          checked: [
            ...document.querySelectorAll<HTMLInputElement>(
              '.cr-editor-panel input[type="checkbox"]',
            ),
          ].map((el) => el.checked),
          dates: [
            ...document.querySelectorAll<HTMLButtonElement>(
              '.cr-editor-panel button[aria-haspopup="dialog"]',
            ),
          ].map((el) => ({ disabled: el.disabled, text: el.textContent?.trim() })),
          clearEndCount: document.querySelectorAll(
            '.cr-editor-panel button[aria-label="Clear end"]',
          ).length,
        }));
      expect((await state()).checked).toEqual([false, true]);
      expect((await state()).dates[3].disabled).toBe(true);
      await page.click(checkbox);
      expect((await state()).checked).toEqual([true, true]);
      expect((await state()).dates[1]).toEqual({ disabled: true, text: "Present" });
      expect((await state()).clearEndCount).toBe(0);
      await page.click(checkbox);
      expect((await state()).dates[1]).toEqual({ disabled: false, text: "Sep 2025" });
      await page.click(checkbox);
      await page.waitForFunction(
        () =>
          JSON.parse(localStorage.getItem("cloakresume:v1")!).resume.experience[0].end ===
          "Present",
      );
      await resumeEditing();
      expect((await state()).checked).toEqual([true, true]);
      expect((await state()).dates[1].disabled).toBe(true);
    });

    async function openDraft(
      draft: unknown = {
        ...blankResume,
        profile: { ...blankResume.profile, summary: "Draft for audit" },
      },
      options = {},
      width = 1440,
      hasTouch = false,
    ) {
      await page.setViewport({ width, height: 1000, hasTouch });
      await page.goto(url, { waitUntil: "networkidle0" });
      await page.evaluate(
        ({ draft, options }) => {
          localStorage.setItem(
            "cloakresume:v1",
            JSON.stringify({
              resume: draft,
              activeSection: "profile",
              templateId: "ats-plain",
              ...options,
            }),
          );
        },
        { draft, options },
      );
      await resumeEditing();
    }

    async function fillTitle(value: string) {
      await page.$eval('textarea[name="profile-headline"]', (element) => {
        (element as HTMLTextAreaElement).focus();
        (element as HTMLTextAreaElement).select();
      });
      await page.keyboard.sendCharacter(value);
    }

    it("keeps the template loading message legible on its white paper in dark mode", async () => {
      await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "dark" }]);
      await page.goto(url);
      await page.setRequestInterception(true);
      let held: import("puppeteer-core").HTTPRequest | undefined;
      const intercept = (request: import("puppeteer-core").HTTPRequest) => {
        if (/\/ClassicSidebar[-.]/.test(request.url())) held = request;
        else void request.continue();
      };
      page.on("request", intercept);
      try {
        await page.locator(".resume-hero-actions button").click();
        await page.waitForSelector(".resume-template-loading", { visible: true });
        const colors = await page.$eval(".resume-template-loading", (message) => ({
          ink: getComputedStyle(message).color,
          paper: getComputedStyle(message.parentElement!).backgroundColor,
        }));
        expect(colors).toEqual({ ink: "rgb(32, 35, 41)", paper: "rgb(255, 255, 255)" });
      } finally {
        page.off("request", intercept);
        await held?.continue();
        await page.setRequestInterception(false);
      }
      await page.waitForSelector('.resume-root[data-template-ready="true"]');
    });

    it("restores a document language chosen before entering résumé text", async () => {
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(url);
      await page.locator(".resume-hero-actions button").click();
      await page.locator('button[aria-label="Target JD"]').click();
      await page.select('select[name="document-language"]', "Spanish");
      await page.reload();
      await page.locator(".resume-continue .air-button--primary").click();
      await page.waitForSelector('select[name="document-language"]');
      expect(
        await page.$eval(
          'select[name="document-language"]',
          (field) => (field as HTMLSelectElement).value,
        ),
      ).toBe("Spanish");
    });

    it("copies one role as clean application text and keeps keyboard focus", async () => {
      await openDraft(
        {
          ...blankResume,
          experience: [
            {
              id: "one",
              title: "Engineer",
              company: "North Studio",
              location: "Pune",
              start: "2022",
              end: "Present",
              bullets: ["**Built** accessible tools.", "  ", "Mentored\nnew hires."],
            },
            { id: "two", title: "", company: "", location: "", start: "", end: "", bullets: [] },
          ],
        },
        { activeSection: "experience" },
      );
      await context.setPermission(
        url,
        { permission: { name: "clipboard-read" }, state: "granted" },
        { permission: { name: "clipboard-write" }, state: "granted" },
      );
      await page.focus('button[aria-label="Copy role 1"]');
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () =>
          document.querySelector(".resume-entry-actions [role=status]")?.textContent === "Copied",
      );
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
        "Engineer — North Studio\nPune\n2022 – Present\n• Built accessible tools.\n• Mentored\nnew hires.",
      );
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Copy role 1",
      );
      expect(
        await page.$eval(
          'button[aria-label="Copy role 2"]',
          (el) => (el as HTMLButtonElement).disabled,
        ),
      ).toBe(true);
    });

    it.each([
      ["profile", "Copy professional summary", "Building useful tools."],
      ["skills", "Copy skill list 1", "UX, research"],
      ["projects", "Copy project 1", "Atlas\nSearch tool\n• Led design\nTypeScript, CSS"],
      [
        "certifications",
        "Copy certification 1",
        "Design — Institute\n2025\nhttps://example.org/id",
      ],
    ])(
      "copies paste-ready %s text using its header icon",
      async (activeSection, label, expected) => {
        await openDraft(
          {
            ...blankResume,
            profile: { name: "Applicant", title: "", summary: "Building **useful** tools." },
            skills: [{ id: "s", label: "Specialties", items: "UX, research" }],
            projects: [
              {
                id: "p",
                name: "Atlas",
                description: "Search *tool*",
                roles: ["Led **design**"],
                stack: ["TypeScript", "CSS"],
              },
            ],
            certifications: [
              {
                id: "c",
                name: "Design",
                issuer: "Institute",
                year: "2025",
                url: "https://example.org/id",
              },
            ],
          },
          { activeSection },
        );
        await context.setPermission(url, {
          permission: { name: "clipboard-read" },
          state: "granted",
        });
        await context.setPermission(url, {
          permission: { name: "clipboard-write" },
          state: "granted",
        });
        const selector = `button[aria-label="${label}"]`;
        const header = await page.$eval(selector, (button) => ({
          inline: !!button.closest(".resume-entry-heading, .cr-field-row"),
          text: button.textContent,
          size: Math.min(
            button.getBoundingClientRect().width,
            button.getBoundingClientRect().height,
          ),
        }));
        expect(header.inline).toBe(true);
        expect(header.text).toBe("");
        expect(header.size).toBeGreaterThanOrEqual(44);
        await page.focus(selector);
        await page.keyboard.press("Enter");
        await page.waitForFunction(() =>
          [...document.querySelectorAll('[role="status"]')].some(
            (el) => el.textContent === "Copied",
          ),
        );
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(expected);
      },
    );

    it("shows reorder controls only while there is more than one role", async () => {
      await openDraft(
        {
          ...blankResume,
          experience: [
            {
              id: "r1",
              title: "Analyst",
              company: "Lab",
              start: "",
              end: "",
              location: "",
              bullets: [],
            },
          ],
        },
        { activeSection: "experience" },
      );
      const grip = 'button[aria-label="Drag to reorder role 1"]';
      expect(await page.$(grip)).toBeNull();
      await page.locator("::-p-text(Add role)").click();
      await page.waitForSelector(grip);
      await page.locator('button[aria-label="Remove role 2"]').click();
      await page.locator('button[aria-label="Confirm removal of role 2"]').click();
      await page.waitForSelector(grip, { hidden: true });
      expect(await page.$('button[aria-label="Move down role 1"]')).toBeNull();
      expect(await page.$('button[aria-label="Copy role 1"]')).not.toBeNull();
    });

    it("offers selectable education text when clipboard access is denied on a phone", async () => {
      await openDraft(
        {
          ...blankResume,
          education: [
            {
              id: "ed",
              degree: "BSc",
              school: "यूनिवर्सिटी",
              location: "",
              start: "",
              end: "2024",
              detail: "First class",
            },
          ],
        },
        { activeSection: "education" },
        390,
        true,
      );
      await page.evaluate(() =>
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: () => Promise.reject(new DOMException("Unavailable", "NotAllowedError")),
          },
        }),
      );
      await page.tap('button[aria-label="Copy education entry 1"]');
      const selector = 'textarea[aria-label="Application text for education entry 1"]';
      await page.waitForSelector(selector, { visible: true });
      expect(
        await page.$eval(selector, (el) => {
          const field = el as HTMLTextAreaElement;
          return field.value.slice(field.selectionStart, field.selectionEnd);
        }),
      ).toBe("BSc — यूनिवर्सिटी\n2024\nFirst class");
      await page.keyboard.press("Escape");
      expect(await page.$(selector)).toBeNull();
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Copy education entry 1",
      );
    });

    it.each([
      "classic-impact",
      "ledger",
      "horizon",
      "aurora",
      "bauhaus",
      "prism",
      "classic-sidebar",
      "monograph",
    ])("paints PDF stat symbols with the preview's font metrics in %s", async (templateId) => {
      const stats = ["25+", "120%", "6×", "−10%", "$25k", "€5k", "±3", "1/2"];
      await openDraft(
        {
          ...blankResume,
          profile: { name: "PDF Symbols", title: "Engineer", summary: "Summary." },
          quickStats: stats.map((value, i) => ({ id: `stat-${i}`, value, label: `Metric ${i}` })),
        },
        { templateId, paperSize: "a4" },
      );
      await page.waitForSelector('.resume-root[data-template-ready="true"] .resume-page');
      const metrics = await page.evaluate(async (stats) => {
        // Compare the PDF with the loaded template face, including its numeric variants.
        await document.fonts.ready;
        const expected: Record<string, number> = {};
        const elements = [...document.querySelectorAll<HTMLElement>(".resume-page *")].filter(
          (element) => !element.children.length && stats.includes(element.textContent ?? ""),
        );
        for (const element of elements) {
          const computed = getComputedStyle(element);
          const ruler = document.createElement("span");
          Object.assign(ruler.style, {
            position: "fixed",
            whiteSpace: "pre",
            fontFamily: computed.fontFamily,
            fontSize: computed.fontSize,
            fontWeight: computed.fontWeight,
            fontStyle: computed.fontStyle,
            fontVariantNumeric: computed.fontVariantNumeric,
            fontFeatureSettings: computed.fontFeatureSettings,
            letterSpacing: "0px",
          });
          document.body.appendChild(ruler);
          // html2canvas may paint a digit run or individual glyphs depending on
          // letter spacing. Check both, including the plus/percent boundaries.
          const value = element.textContent!;
          const glyphs = [...new Intl.Segmenter().segment(value)].map((part) => part.segment);
          const fragments = new Set([value, ...glyphs, ...(value.match(/\d+/g) ?? [])]);
          for (const fragment of fragments) {
            ruler.textContent = fragment;
            expected[`${fragment}:${computed.fontWeight}:${computed.fontSize}`] =
              ruler.getBoundingClientRect().width;
          }
          ruler.remove();
        }
        const draws: { key: string; width: number }[] = [];
        // Retain the method for instrumentation; every call below binds its canvas.
        // oxlint-disable-next-line typescript/unbound-method
        const original = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (text, x, y, maxWidth) {
          const font = document.createElement("span").style;
          font.font = this.font;
          const weight =
            font.fontWeight === "normal"
              ? "400"
              : font.fontWeight === "bold"
                ? "700"
                : font.fontWeight;
          const key = `${text}:${weight}:${font.fontSize}`;
          if (key in expected) draws.push({ key, width: this.measureText(text).width });
          if (maxWidth === undefined) original.call(this, text, x, y);
          else original.call(this, text, x, y, maxWidth);
        };
        Object.assign(window, { pdfSymbolDraws: draws });
        return { expected, count: elements.length };
      }, stats);
      expect(metrics.count).toBe(stats.length);
      const directory = mkdtempSync(join(tmpdir(), "cloak-pdf-symbols-"));
      try {
        const session = await page.createCDPSession();
        await session.send("Browser.setDownloadBehavior", {
          behavior: "allowAndName",
          browserContextId: context.id,
          downloadPath: directory,
          eventsEnabled: true,
        });
        const downloaded = new Promise<string>((resolve) => {
          session.on("Browser.downloadProgress", (event) => {
            if (event.state === "completed") resolve(event.guid);
          });
        });
        await page.click('button[aria-label="Export to PDF"]');
        const filename = await downloaded;
        expect(readFileSync(join(directory, filename)).subarray(0, 5).toString()).toBe("%PDF-");
        const draws = await page.evaluate(
          () =>
            (window as unknown as { pdfSymbolDraws: { key: string; width: number }[] })
              .pdfSymbolDraws,
        );
        expect(draws.length).toBeGreaterThan(0);
        for (const draw of draws)
          expect(Math.abs(draw.width - metrics.expected[draw.key]), draw.key).toBeLessThan(0.05);
        for (const symbol of ["+", "%", "×"])
          expect(
            draws.some((draw) => draw.key.split(":")[0].includes(symbol)),
            symbol,
          ).toBe(true);
        // The export-only faces must never leak into the live document.
        expect(
          await page.$eval(".resume-root", (root) => root.innerHTML.includes("CloakPdfFont")),
        ).toBe(false);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });

    for (const paperSize of ["a4", "letter"]) {
      it.each([
        {
          name: "descriptive labels",
          columns: 2,
          stats: [
            ["1500+", "HC transformation"],
            ["7%", "CSAT enhancement"],
            ["20%", "Productivity enhancement"],
            ["30%", "Training duration optimized"],
          ],
        },
        {
          name: "long values",
          columns: 2,
          stats: [
            ["1,500,000+", "Customers"],
            ["99.999%", "Availability"],
            ["$250,000", "Savings"],
            ["30%", "Growth"],
          ],
        },
        {
          name: "wide characters in short values",
          columns: 2,
          stats: [
            ["GLOBAL", "Reach"],
            ["WINNER", "Award"],
            ["500MW+", "Power"],
            ["100000", "Customers"],
          ],
        },
        {
          name: "compact metrics",
          columns: 4,
          stats: [
            ["25+", "Projects"],
            ["12+", "Years"],
            ["6×", "Awards"],
            ["4", "Talks"],
          ],
        },
      ])("fits Classic Impact stats with $name on " + paperSize, async ({ stats, columns }) => {
        await openDraft(
          {
            ...blankResume,
            profile: {
              name: "Operations Leader",
              title: "Contact Centre Transformation",
              summary: "Summary.",
            },
            quickStats: stats.map(([value, label], i) => ({ id: `stat-${i}`, value, label })),
          },
          { templateId: "classic-impact", paperSize },
        );
        await page.waitForSelector('.resume-root[data-template-ready="true"] .ci-stat');
        await page.emulateMediaType("print");
        const rows = await page.$$eval(".resume-page .ci-stats-row", (elements) =>
          elements.map((element) =>
            [...element.querySelectorAll<HTMLElement>(".ci-stat")].map((card) => {
              const cardBox = card.getBoundingClientRect();
              return [...card.querySelectorAll<HTMLElement>(".ci-stat-value, .ci-stat-label")].map(
                (text) => {
                  const range = document.createRange();
                  range.selectNodeContents(text);
                  const lines = [...range.getClientRects()];
                  return {
                    text: text.textContent,
                    lines: lines.length,
                    inside: lines.every(
                      (line) =>
                        line.left >= cardBox.left + 5 &&
                        line.right <= cardBox.right - 5 &&
                        line.top >= cardBox.top &&
                        line.bottom <= cardBox.bottom - 5,
                    ),
                  };
                },
              );
            }),
          ),
        );
        expect(rows).toHaveLength(stats.length / columns);
        expect(rows.map((row) => row.length)).toEqual(Array(stats.length / columns).fill(columns));
        expect(rows.flat().map((card) => card.map((text) => text.text))).toEqual(stats);
        for (const text of rows.flat(2)) {
          expect(text.inside, text.text ?? "stat text").toBe(true);
          expect(text.lines, text.text ?? "stat text").toBe(1);
        }
      });
    }

    for (const template of TEMPLATE_LIST)
      for (const paperSize of ["a4", "letter"]) {
        it(`preserves four title lines and flags wrapped overflow in ${template.name} / ${paperSize}`, async () => {
          const title = "Staff Engineer\nPlatform\n& Tooling\nLeadership";
          await openDraft(
            {
              ...blankResume,
              profile: {
                name: "Amara Schmidt",
                title,
                summary: "<u>Underlined summary with **bold**, *italic*, and `code`</u>.",
              },
              contact: [{ id: "email", kind: "email", value: "amara@example.com" }],
            },
            { templateId: template.id, paperSize },
          );
          await page.waitForSelector(
            '.resume-root[data-template-ready="true"] .resume-page .resume-profile-title',
          );
          await page.waitForSelector(".resume-page u");
          expect(
            await page.$eval(
              ".resume-page u",
              (element) => getComputedStyle(element).textDecorationLine,
            ),
          ).toBe("underline");
          expect(
            await page.$$eval(".resume-page u *", (elements) =>
              elements.every(
                (element) => getComputedStyle(element).textDecorationLine === "underline",
              ),
            ),
          ).toBe(true);
          const selector = 'textarea[name="profile-headline"]';
          expect(
            await page.$eval(selector, (element) => ({
              rows: (element as HTMLTextAreaElement).rows,
              resize: getComputedStyle(element).resize,
              invalid: element.getAttribute("aria-invalid"),
            })),
          ).toEqual({ rows: 4, resize: "none", invalid: null });
          const renderedTitle = () =>
            page.$eval(".resume-page .resume-profile-title", (element) => {
              const title = element as HTMLElement;
              const style = getComputedStyle(title);
              const bounds = title.getBoundingClientRect();
              const parent = title.parentElement!.getBoundingClientRect();
              return {
                text: title.textContent,
                lines: title.clientHeight / parseFloat(style.lineHeight),
                whiteSpace: style.whiteSpace,
                overflow: style.overflowY,
                clipped: title.scrollHeight > title.clientHeight + 1,
                outside: bounds.left < parent.left - 1 || bounds.right > parent.right + 1,
              };
            });
          const valid = await renderedTitle();
          expect(valid.text).toBe(title);
          expect(valid.lines).toBeCloseTo(4, 1);
          expect(valid.whiteSpace).toBe("pre-line");
          expect(valid.clipped).toBe(false);
          expect(valid.outside).toBe(false);

          // Covers automatic wrapping and pasted text without word boundaries.
          for (const overflow of [
            "Platform engineering and leadership ".repeat(30),
            "PlatformArchitecture".repeat(60),
          ]) {
            await fillTitle(overflow);
            await page.waitForSelector(`${selector}[aria-invalid="true"]`);
            const invalid = await renderedTitle();
            expect(invalid.lines).toBeLessThanOrEqual(4.05);
            expect(invalid.clipped).toBe(true);
            expect(invalid.outside).toBe(false);
            expect((await savedResume()).profile.title).toBe(overflow);
          }
          await page.emulateMediaType("print");
          const printed = await renderedTitle();
          expect(printed.lines).toBeLessThanOrEqual(4.05);
          expect(printed.overflow).toBe("hidden");
          await page.emulateMediaType("screen");
          await fillTitle(title);
          await page.waitForFunction(
            (selector) => !document.querySelector(selector)?.hasAttribute("aria-invalid"),
            {},
            selector,
          );
          expect((await savedResume()).profile.title).toBe(title);
        }, 20_000);
      }

    it("retires the removed active writing field without resurrecting its bullet", async () => {
      await openDraft(
        {
          ...blankResume,
          custom: [{ id: "scope", header: "Writing", bullets: ["Keep this", "Remove this"] }],
        },
        { activeSection: "custom" },
      );
      await page.$eval('[data-field-id="custom.0.bullets.1"]', (el) => {
        (el as HTMLTextAreaElement).focus();
        (el as HTMLTextAreaElement).select();
      });
      const toolbar = '.cr-editor-panel [role="toolbar"]';
      expect(
        await page.$$eval(`${toolbar} button`, (els) =>
          els.every((el) => !(el as HTMLButtonElement).disabled),
        ),
      ).toBe(true);
      const remove = await page.$$('.resume-bullet-list button[aria-label^="Remove "]');
      await remove[1].click();
      await page.click('.cr-editor-panel button[aria-label^="Confirm removal of "]');
      await page.waitForFunction(
        () =>
          document.activeElement === document.querySelector('[data-field-id="custom.0.bullets.0"]'),
      );
      expect(
        await page.$$eval(`${toolbar} button`, (els) =>
          els.every((el) => !(el as HTMLButtonElement).disabled),
        ),
      ).toBe(true);
      expect((await savedResume()).custom[0].bullets).toEqual(["Keep this"]);
      await page.$eval('[data-field-id="custom.0.bullets.0"]', (el) => {
        (el as HTMLTextAreaElement).focus();
        (el as HTMLTextAreaElement).select();
      });
      await page.locator(`${toolbar} button[aria-label="Bold (⌘B)"]`).click();
      await page.waitForFunction(
        () =>
          (document.querySelector('[data-field-id="custom.0.bullets.0"]') as HTMLTextAreaElement)
            .value === "**Keep this**",
      );
      expect((await savedResume()).custom[0].bullets).toEqual(["**Keep this**"]);
    });

    it.each(["light", "dark"])(
      "keeps Air fields readable with one focus contour on a touch tablet in %s",
      async (theme) => {
        await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: theme }]);
        await openDraft(
          {
            ...blankResume,
            profile: { name: "Amara Schmidt", title: "Engineer", summary: "Local work" },
          },
          {},
          768,
          true,
        );
        expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
        const fields = await page.$$(".cr-editor-panel .resume-writing-field");
        expect(fields.length).toBe(3);
        for (const field of fields) {
          const measured = await field.evaluate((el) => {
            (el as HTMLElement).focus();
            const css = getComputedStyle(el),
              box = el.getBoundingClientRect();
            return {
              height: box.height,
              fontSize: parseFloat(css.fontSize),
              fontFamily: css.fontFamily,
              outline: css.outlineWidth,
              offset: css.outlineOffset,
              border: css.borderColor,
              shadow: css.boxShadow,
            };
          });
          expect(measured.height).toBeGreaterThanOrEqual(44);
          expect(measured.fontSize).toBeGreaterThanOrEqual(16);
          expect(measured.fontFamily).not.toMatch(/mono|Geist/);
          expect(measured.outline).toBe("2px");
          expect(measured.offset).toBe("0px");
          expect(measured.border).toBe("rgba(0, 0, 0, 0)");
          expect(measured.shadow).toBe("none");
        }
        expect(await page.$$eval(".cr-editor-panel .invisible", (els) => els.length)).toBe(0);
        expect(
          await page.$$eval(".resume-format-toolbar button", (els) =>
            els.every(
              (el) =>
                el.getBoundingClientRect().height >= 44 && el.getBoundingClientRect().width >= 44,
            ),
          ),
        ).toBe(true);
      },
    );

    it.each([1440, 320])(
      "toggles underline using the toolbar and keyboard at %ipx",
      async (width) => {
        await openDraft(
          {
            ...blankResume,
            profile: {
              name: "Amara Schmidt",
              title: "Engineer",
              summary: "Important work\nSecond line",
            },
          },
          { templateId: "classic-impact" },
          width,
        );
        const selector = 'textarea[aria-label="Professional summary"]';
        await page.$eval(selector, (element) => {
          (element as HTMLTextAreaElement).scrollIntoView({ block: "center" });
          (element as HTMLTextAreaElement).focus();
          (element as HTMLTextAreaElement).select();
        });
        const underline = '.cr-editor-panel button[aria-label="Underline (⌘U)"]';
        await page.locator(underline).click();
        await page.waitForFunction(
          (selector) => {
            const field = document.querySelector(selector) as HTMLTextAreaElement;
            return (
              document.activeElement === field &&
              field.value === "<u>Important work</u>\n<u>Second line</u>"
            );
          },
          {},
          selector,
        );
        await page.waitForSelector(`${underline}[aria-pressed="true"]`);
        expect(await page.$eval(underline, (element) => element.getAttribute("aria-pressed"))).toBe(
          "true",
        );
        expect(
          await page.$$eval(".resume-page u", (elements) =>
            elements.map((element) => element.textContent),
          ),
        ).toEqual(["Important work", "Second line"]);
        const bounds = await page.$eval('[role="toolbar"]', (element) => {
          const box = element.getBoundingClientRect();
          return { left: box.left, right: box.right, viewport: window.innerWidth };
        });
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThanOrEqual(bounds.viewport);
        await page.keyboard.down("Control");
        await page.keyboard.press("u");
        await page.keyboard.up("Control");
        await page.waitForFunction(
          (selector) => {
            const field = document.querySelector(selector) as HTMLTextAreaElement;
            return (
              field.value === "Important work\nSecond line" &&
              field.selectionStart === 0 &&
              field.selectionEnd === field.value.length
            );
          },
          {},
          selector,
        );
        expect((await savedResume()).profile.summary).toBe("Important work\nSecond line");
        await page.keyboard.down("Meta");
        await page.keyboard.press("u");
        await page.keyboard.up("Meta");
        expect((await savedResume()).profile.summary).toBe(
          "<u>Important work</u>\n<u>Second line</u>",
        );
        await resumeEditing();
        expect((await savedResume()).profile.summary).toBe(
          "<u>Important work</u>\n<u>Second line</u>",
        );
      },
    );

    it.each(["profile", "experience", "projects", "custom"])(
      "keeps formatting and bullet actions inside the %s editor at 320px",
      async (activeSection) => {
        await openDraft(resume, { activeSection }, 320);
        const rows = await page.$$eval(".cr-editor-panel .cr-field-row", (elements) =>
          elements
            .filter((element) => element.querySelector('[role="toolbar"]'))
            .map((element) => {
              const row = element.getBoundingClientRect();
              return {
                left: row.left,
                right: row.right,
                actions: [...element.querySelectorAll("button")].map((button) => {
                  const box = button.getBoundingClientRect();
                  return { left: box.left, right: box.right, width: box.width };
                }),
              };
            }),
        );
        expect(rows.length).toBeGreaterThan(0);
        for (const row of rows) {
          expect(row.actions.length).toBeGreaterThanOrEqual(4);
          for (const action of row.actions) {
            expect(action.left).toBeGreaterThanOrEqual(row.left - 1);
            expect(action.right).toBeLessThanOrEqual(row.right + 1);
            expect(action.width).toBeGreaterThanOrEqual(44);
          }
        }
      },
    );

    it("downloads without opening a window and shows actual PDF checks only on request", async () => {
      const name = "Original Candidate";
      await openDraft({
        ...blankResume,
        profile: { name, title: "Analyst", summary: "Works in 東京." },
        contact: [{ id: "m", kind: "email", value: "candidate@example.org" }],
      });
      // Simulate a template regression after it has laid out. The draft and
      // expected identity stay intact; the report must inspect the file bytes.
      await page.waitForSelector(".resume-root[data-template-ready] .resume-page .ats-name");
      await page.$eval(".resume-page .ats-name", (heading) => {
        heading.textContent = "Different Person";
      });
      await page.click('[aria-label="Export to PDF"]');
      await page.waitForFunction(() =>
        [...document.querySelectorAll('[role="status"]')].some(
          (el) => el.textContent === "PDF download started.",
        ),
      );
      expect(await page.$('[role="dialog"]')).toBeNull();
      expect(await page.evaluate(() => document.activeElement?.matches("[data-export-pdf]"))).toBe(
        true,
      );
      await page.click('button[aria-label="Application tools"]');
      expect(
        await page.$eval(".resume-last-export", (node) => (node as HTMLDetailsElement).open),
      ).toBe(false);
      await page.click(".resume-last-export > summary");
      await page.waitForSelector(".resume-pdf-report", { visible: true });
      expect(
        await page.$$eval(".resume-pdf-report dd", (nodes) =>
          nodes.map((node) => node.textContent),
        ),
      ).toEqual([`Could not find “${name}”`, "candidate@example.org"]);
      await page.click(".resume-pdf-report summary");
      expect(await page.$eval(".resume-pdf-report pre", (node) => node.textContent)).toContain(
        "Different Person",
      );
      await page.click('[aria-label="Close actions"]');
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Application tools",
      );
      await page.type('input[name="profile-name"]', " edited");
      await page.click('button[aria-label="Application tools"]');
      expect(await page.$(".resume-last-export")).toBeNull();
    });

    it("keeps extra title lines editable and blocks a truncated PDF", async () => {
      await openDraft(
        {
          ...blankResume,
          profile: { name: "Amara Schmidt", title: "Engineer", summary: "Summary." },
        },
        { templateId: "classic-impact" },
      );
      const title = "One\nTwo\nThree\nFour\nFive";
      await fillTitle(title);
      await page.waitForSelector('textarea[name="profile-headline"][aria-invalid="true"]');
      expect(await page.$eval(".cr-editor-panel", (element) => element.textContent)).toContain(
        "Use at most 4 lines",
      );
      expect((await savedResume()).profile.title).toBe(title);
      await page.click('button[aria-label="Export to PDF"]');
      await page.waitForFunction(() =>
        document
          .querySelector('[role="alertdialog"]')
          ?.textContent?.includes("Your title exceeds 4 lines"),
      );
      expect(
        await page.$eval(
          'button[aria-label="Export to PDF"]',
          (element) => (element as HTMLButtonElement).disabled,
        ),
      ).toBe(false);
    });

    it("preserves manual title breaks and Professional language proficiency after reloading on mobile", async () => {
      await openDraft(
        {
          ...blankResume,
          profile: { name: "Amara Schmidt", title: "Engineer", summary: "Summary." },
          languages: [{ id: "english", name: "English", level: "Native · Professional" }],
        },
        { templateId: "classic-impact" },
        390,
      );
      const title = "Staff Engineer\nPlatform & Tooling";
      await fillTitle(title);
      await page.setViewport({ width: 1440, height: 1000 });
      await page.locator('nav button[aria-label="Languages"]').click();
      const select = '.cr-editor-panel select[name="proficiency"]';
      await page.waitForSelector(select);
      expect(await page.$eval(select, (element) => (element as HTMLSelectElement).value)).toBe(
        "Native · Professional",
      );
      await page.select(select, "Professional");
      expect((await savedResume()).languages[0].level).toBe("Professional");
      await page.click('nav button[aria-label="Profile"]');
      await page.setViewport({ width: 390, height: 844, hasTouch: true });
      await resumeEditing();
      expect(
        await page.$eval(
          'textarea[name="profile-headline"]',
          (element) => (element as HTMLTextAreaElement).value,
        ),
      ).toBe(title);
      expect((await savedResume()).languages[0].level).toBe("Professional");
      const proof = '.resume-root[data-template-ready="true"] .resume-page[data-paper-size]';
      await page.waitForSelector(proof, { visible: true });
      expect(await page.$eval(proof, (element) => element.textContent)).toContain("Professional");
    });

    async function clickText(label: string, scope = "") {
      await page.waitForFunction(
        ({ label, scope }) =>
          [...document.querySelectorAll<HTMLButtonElement>(`${scope} button`)].some(
            (element) => element.textContent?.trim() === label,
          ),
        {},
        { label, scope },
      );
      await page.evaluate(
        ({ label, scope }) => {
          const button = [...document.querySelectorAll<HTMLButtonElement>(`${scope} button`)].find(
            (element) => element.textContent?.trim() === label,
          );
          if (!button) throw new Error(`Button not found: ${label}`);
          button.click();
        },
        { label, scope },
      );
    }

    async function openSecondEditor() {
      page.setDefaultTimeout(4000);
      const second = await context.newPage();
      second.setDefaultTimeout(4000);
      await second.setViewport({ width: 1440, height: 900 });
      await second.goto(url);
      await second.locator(".resume-continue button:first-child").click();
      await second.waitForSelector(".cr-editor-panel");
      return second;
    }

    async function enterField(target: Page, selector: string, value: string) {
      await target.$eval(
        selector,
        (node, text) => {
          const el = node as HTMLInputElement | HTMLTextAreaElement;
          const proto =
            el.tagName === "INPUT" ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, text);
          el.dispatchEvent(new Event("input", { bubbles: true }));
        },
        value,
      );
    }

    it("merges a stale tab name with the newer headline and keeps idle tabs read-only", async () => {
      await openDraft();
      const original = await page.evaluate(() => localStorage.getItem("cloakresume:v1"));
      const second = await openSecondEditor();
      expect(await second.evaluate(() => localStorage.getItem("cloakresume:v1"))).toBe(original);
      await enterField(page, '[name="profile-headline"]', "First tab headline");
      await page.waitForFunction(
        () =>
          JSON.parse(localStorage.getItem("cloakresume:v1")!).resume.profile.title ===
          "First tab headline",
        { polling: 50 },
      );
      await enterField(second, '[name="profile-name"]', "Second tab name");
      await second.waitForFunction(
        () =>
          JSON.parse(localStorage.getItem("cloakresume:v1")!).resume.profile.name ===
          "Second tab name",
        { polling: 50 },
      );
      await second.reload();
      await second.locator(".resume-continue button:first-child").click();
      expect(
        await second.$eval(
          '[name="profile-headline"]',
          (field) => (field as HTMLTextAreaElement).value,
        ),
      ).toBe("First tab headline");
      expect(
        await second.$eval('[name="profile-name"]', (field) => (field as HTMLInputElement).value),
      ).toBe("Second tab name");
      expect(
        await second.evaluate(() =>
          Object.keys(localStorage).filter((k) => k.startsWith("cloakresume:application:")),
        ),
      ).toEqual([]);
    });

    it("serializes simultaneous writes and preserves both sides of a conflicting edit", async () => {
      await openDraft();
      const second = await openSecondEditor();
      await Promise.all([
        enterField(page, '[name="profile-name"]', "Shared name"),
        enterField(second, '[name="profile-headline"]', "Shared title"),
      ]);
      await page.waitForFunction(
        () => {
          const record = JSON.parse(localStorage.getItem("cloakresume:v1")!);
          return (
            record.resume.profile.name === "Shared name" &&
            record.resume.profile.title === "Shared title"
          );
        },
        { polling: 50 },
      );
      await Promise.all([
        enterField(page, '[name="profile-headline"]', "Version A"),
        enterField(second, '[name="profile-headline"]', "Version B"),
      ]);
      await page.waitForFunction(
        () => Object.keys(localStorage).some((k) => k.startsWith("cloakresume:application:")),
        { polling: 50 },
      );
      const versions = await page.evaluate(() =>
        Object.entries(localStorage)
          .filter(([k]) => k === "cloakresume:v1" || k.startsWith("cloakresume:application:"))
          .map(([, v]) => String(JSON.parse(v).resume.profile.title))
          .sort((a, b) => a.localeCompare(b)),
      );
      expect(versions).toEqual(["Version A", "Version B"]);
    });

    it("saves repeated edits in a lockless browser and restores the original record", async () => {
      await page.evaluateOnNewDocument(() => {
        Object.defineProperty(navigator, "locks", { value: undefined });
        Object.defineProperty(crypto, "randomUUID", { value: undefined });
      });
      await openDraft();
      await fillTitle("One");
      await page.waitForFunction(
        () => JSON.parse(localStorage.getItem("cloakresume:v1")!).resume.profile.title === "One",
      );
      await fillTitle("Two");
      await page.waitForFunction(
        () => JSON.parse(localStorage.getItem("cloakresume:v1")!).resume.profile.title === "Two",
      );
      await resumeEditing();
      expect(
        await page.$eval(
          '[name="profile-headline"]',
          (field) => (field as HTMLTextAreaElement).value,
        ),
      ).toBe("Two");
      expect(
        await page.evaluate(() =>
          Object.keys(localStorage).filter((k) => k.startsWith("cloakresume:application:")),
        ),
      ).toEqual([]);
    });

    it("keeps application copies independent, clears posting-specific review, and removes a copy across tabs", async () => {
      await openDraft(
        {
          ...resume,
          review: {
            language: "es",
            jobDescription: "Previous posting",
            decisions: [{ requirement: "python", gap: true }],
          },
        },
        { jobDescription: "Previous posting" },
      );
      await page.click('button[aria-label="Local drafts"]');
      await page.waitForSelector('[name="application-name"]', { visible: true });
      await page.type('[name="application-name"]', "Contoso Engineer");
      await clickText("Create application copy", '[role="dialog"]');
      await page.waitForSelector(".resume-draft-context");
      const key = await page.evaluate(() =>
        Object.keys(localStorage).find((k) => k.startsWith("cloakresume:application:"))!,
      );
      const copy = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!), key);
      expect(copy).toMatchObject({
        applicationLabel: "Contoso Engineer",
        jobDescription: "",
        resume: { review: { language: "es" } },
      });
      expect(copy.resume.review.decisions).toBeUndefined();
      expect(copy.resume.review.jobDescription).toBeUndefined();
      const secondary = await openSecondEditor();
      await page.bringToFront();
      await fillTitle("Only this application");
      await page.waitForFunction(
        (k) =>
          JSON.parse(localStorage.getItem(k)!).resume.profile.title === "Only this application",
        { polling: 50 },
        key,
      );
      expect((await savedResume()).profile.title).not.toBe("Only this application");
      await page.click('nav button[aria-label="Experience"]');
      await page.click('button[aria-label="Remove role 1, bullet 1"]');
      await page.click('button[aria-label="Confirm removal of role 1, bullet 1"]');
      await page.waitForFunction(
        (k) => JSON.parse(localStorage.getItem(k)!).resume.experience[0].bullets.length === 0,
        { polling: 50 },
        key,
      );
      expect((await savedResume()).experience[0].bullets).toHaveLength(1);
      await page.click('button[aria-label="Local drafts"]');
      const removeCopy = page.locator(
        '[role="dialog"] button[aria-label="Remove Contoso Engineer"]',
      );
      await removeCopy.click();
      await clickText("Cancel", '[role="dialog"]');
      expect(await page.evaluate((k) => !!localStorage.getItem(k), key)).toBe(true);
      await removeCopy.click();
      await clickText("Remove copy", '[role="dialog"]');
      await secondary.waitForFunction(
        () => document.body.textContent?.includes("The application copy was removed."),
        { polling: 50 },
      );
      await secondary.reload();
      expect(await secondary.evaluate((k) => localStorage.getItem(k), key)).toBeNull();
      expect(
        await secondary.evaluate(
          () => JSON.parse(localStorage.getItem("cloakresume:v1")!).jobDescription,
        ),
      ).toBe("Previous posting");
    });

    it("preserves a new revision from another tab while a file replacement is pending", async () => {
      await openDraft();
      const second = await openSecondEditor();
      await second.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>('input[name="resume-file"]')!;
        const files = new DataTransfer();
        files.items.add(
          new File(
            [
              JSON.stringify({
                kind: "cloakresume.v1",
                templateId: "ats-plain",
                resume: { profile: { name: "Imported candidate" } },
              }),
            ],
            "saved.json",
            { type: "application/json" },
          ),
        );
        input.files = files.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await second.waitForSelector('[role="dialog"]');
      await enterField(page, '[name="profile-headline"]', "Work during import");
      await page.waitForFunction(
        () =>
          JSON.parse(localStorage.getItem("cloakresume:v1")!).resume.profile.title ===
          "Work during import",
        { polling: 50 },
      );
      await second.locator('[role="dialog"] .air-button--danger').click();
      await second.waitForFunction(
        () => Object.keys(localStorage).some((k) => k.startsWith("cloakresume:application:")),
        { polling: 50 },
      );
      expect(
        await second.evaluate(
          () => JSON.parse(localStorage.getItem("cloakresume:v1")!).resume.profile.title,
        ),
      ).toBe("Work during import");
      expect(
        await second.evaluate(() => {
          const k = Object.keys(localStorage).find((key) =>
            key.startsWith("cloakresume:application:"),
          )!;
          return JSON.parse(localStorage.getItem(k)!).resume.profile.name;
        }),
      ).toBe("Imported candidate");
    });

    it("keeps the base and the requested name when an application copy exceeds storage quota", async () => {
      await openDraft();
      await page.click('[aria-label="Local drafts"]');
      await page.type('[name="application-name"]', "Target role");
      await page.evaluate(() => {
        const original = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")!
          .value as typeof Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key.startsWith("cloakresume:application:"))
            throw new DOMException("Storage is full", "QuotaExceededError");
          original.call(this, key, value);
        };
      });
      await clickText("Create application copy", '[role="dialog"]');
      await page.waitForSelector('[role="alert"]');
      expect(
        await page.$eval('[name="application-name"]', (field) => (field as HTMLInputElement).value),
      ).toBe("Target role");
      expect(
        await page.evaluate(() =>
          Object.keys(localStorage).some((key) => key.startsWith("cloakresume:application:")),
        ),
      ).toBe(false);
      expect((await savedResume()).profile.summary).toBe("Draft for audit");
    });

    it("recovers fresh edits when the base record is malformed without changing other local drafts", async () => {
      await page.goto(url);
      const broken = '{"resume":{"profile":{"name":"Partial data';
      const other = JSON.stringify({
        resume,
        applicationLabel: "Other role",
        templateId: "ats-plain",
      });
      await page.evaluate(
        ({ broken, other }) => {
          localStorage.setItem("cloakresume:v1", broken);
          localStorage.setItem("cloakresume:application:other", other);
        },
        { broken, other },
      );
      await page.reload();
      await page.locator(".resume-hero-actions button").click();
      await fillTitle("Fresh work");
      await page.waitForFunction(() =>
        document
          .querySelector('[role="alertdialog"]')
          ?.textContent?.includes("previous local record could not be read"),
      );
      expect(await page.evaluate(() => localStorage.getItem("cloakresume:v1"))).toBe(broken);
      expect(await page.evaluate(() => localStorage.getItem("cloakresume:application:other"))).toBe(
        other,
      );
      await clickText("Dismiss", '[role="alertdialog"]');
      await resumeEditing();
      expect(
        await page.$eval(
          '[name="profile-headline"]',
          (field) => (field as HTMLTextAreaElement).value,
        ),
      ).toBe("Fresh work");
    });

    it("keeps an open application's edits when its saved value has an invalid shape", async () => {
      await openDraft();
      const base = await page.evaluate(() => localStorage.getItem("cloakresume:v1"));
      await page.click('[aria-label="Local drafts"]');
      await page.type('[name="application-name"]', "Existing application");
      await clickText("Create application copy", '[role="dialog"]');
      await page.waitForSelector(".resume-draft-context");
      const key = await page.evaluate(() => {
        const current = sessionStorage.getItem("cloakresume:current-draft")!;
        localStorage.setItem(current, '{"resume":[]}');
        return current;
      });
      await fillTitle("New local edit");
      await page.waitForFunction(() =>
        document
          .querySelector('[role="alertdialog"]')
          ?.textContent?.includes("previous local record could not be read"),
      );
      const records = await page.evaluate((original) => {
        const recovered = sessionStorage.getItem("cloakresume:current-draft")!;
        return {
          base: localStorage.getItem("cloakresume:v1"),
          broken: localStorage.getItem(original),
          recovered: JSON.parse(localStorage.getItem(recovered)!),
        };
      }, key);
      expect(records.base).toBe(base);
      expect(records.broken).toBe('{"resume":[]}');
      expect(records.recovered).toMatchObject({
        applicationLabel: "Existing application (recovered copy)",
        resume: { profile: { title: "New local edit", summary: "Draft for audit" } },
      });
    });

    async function savedResume() {
      return page.evaluate(() => {
        window.dispatchEvent(new Event("pagehide"));
        return JSON.parse(localStorage.getItem("cloakresume:v1")!).resume;
      });
    }

    it.each([
      [
        "Contact",
        "contact",
        "Add contact",
        "Add contact",
        "value",
        "example.com",
        "other.example.com",
        "",
      ],
      [
        "Experience",
        "experience",
        "Add a role",
        "Add role",
        "title",
        "Engineer",
        "Architect",
        "role",
      ],
      [
        "Skills",
        "skills",
        "Add a group",
        "Add group",
        "label",
        "Engineering",
        "Leadership",
        "group",
      ],
      [
        "Projects",
        "projects",
        "Add a project",
        "Add project",
        "name",
        "Atlas",
        "Beacon",
        "project",
      ],
      [
        "Education",
        "education",
        "Add an entry",
        "Add entry",
        "degree",
        "Bachelor",
        "Master",
        "entry",
      ],
      [
        "Certifications",
        "certifications",
        "Add a certification",
        "Add certification",
        "name",
        "Certification A",
        "Certification B",
        "certification",
      ],
      ["Awards", "awards", "Add an award", "Add award", "title", "Award A", "Award B", "award"],
      [
        "Languages",
        "languages",
        "Add a language",
        "Add language",
        "name",
        "English",
        "Hindi",
        "language",
      ],
      ["Quick stats", "quickStats", "Add a stat", "Add stat", "value", "12+", "50+", "stat"],
      [
        "Custom",
        "custom",
        "Add a section",
        "Add section",
        "header",
        "Volunteering",
        "Publications",
        "section",
      ],
    ])(
      "adds, edits, reorders, and confirms deletion in %s",
      async (label, key, initialAdd, nextAdd, field, first, second) => {
        await openDraft();
        await page.click(`nav[aria-label="Resume sections"] button[aria-label="${label}"]`);
        await clickText(initialAdd, ".cr-editor-panel");
        const inputs = '.cr-editor-panel input:not([type="checkbox"]):not([type="file"])';
        await page.type(inputs, first);
        await clickText(nextAdd, ".cr-editor-panel");
        const rowSelector = ".cr-editor-panel .cr-drag-item";
        await page.evaluate((rowSelector) => {
          const rows = [...document.querySelectorAll<HTMLElement>(rowSelector)].filter(
            (row) => !row.parentElement?.closest(".cr-drag-item"),
          );
          rows[1].querySelector<HTMLInputElement>('input:not([type="checkbox"])')!.focus();
        }, rowSelector);
        await page.keyboard.type(second);
        const before = await savedResume();
        expect(before[key].map((row: Record<string, string>) => row[field])).toEqual([
          first,
          second,
        ]);
        await page.click('.cr-editor-panel button[aria-label^="Move down "]');
        expect((await savedResume())[key].map((row: Record<string, string>) => row[field])).toEqual(
          [second, first],
        );
        const remove = await page.$eval('.cr-editor-panel button[aria-label^="Remove "]', (el) =>
          el.getAttribute("aria-label")!,
        );
        const confirm = remove.replace(/^Remove /, "Confirm removal of ");
        await page.click(`.cr-editor-panel button[aria-label="${remove}"]`);
        expect((await savedResume())[key]).toHaveLength(2);
        await page.click(`.cr-editor-panel button[aria-label="${confirm}"]`);
        expect((await savedResume())[key].map((row: Record<string, string>) => row[field])).toEqual(
          [first],
        );
      },
    );

    it("keeps outer entry focus at a move boundary and announces the new position", async () => {
      await openDraft(
        {
          ...blankResume,
          custom: [
            { id: "a", header: "First", bullets: ["One"] },
            { id: "b", header: "Second", bullets: ["Two"] },
          ],
        },
        { activeSection: "custom" },
      );
      await page.focus('button[aria-label="Move down section 1"]');
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Move down section 2",
      );
      expect(
        await page.$eval('button[aria-label="Move down section 2"]', (el) =>
          el.getAttribute("aria-disabled"),
        ),
      ).toBe("true");
      expect((await savedResume()).custom.map((item: { id: string }) => item.id)).toEqual([
        "b",
        "a",
      ]);
      expect(
        await page.$eval(
          '.resume-section-body > .resume-entry-list > [role="status"]',
          (el) => el.textContent,
        ),
      ).toBe("section 1 moved to position 2 of 2.");
      await page.keyboard.press("Enter");
      expect((await savedResume()).custom.map((item: { id: string }) => item.id)).toEqual([
        "b",
        "a",
      ]);
      await page.focus('button[aria-label="Move up section 2"]');
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Move up section 1",
      );
      expect((await savedResume()).custom.map((item: { id: string }) => item.id)).toEqual([
        "a",
        "b",
      ]);
    });

    it("focuses entry actions when pointer activation has no browser focus default", async () => {
      await openDraft(
        { ...blankResume, custom: [{ id: "a", header: "Writing", bullets: ["First", "Second"] }] },
        { activeSection: "custom" },
      );
      // Safari can dispatch a button click after blurring the field to BODY.
      await page.$eval('button[aria-label="Move down section 1, bullet 1"]', (el) => {
        (document.activeElement as HTMLElement)?.blur();
        (el as HTMLButtonElement).click();
      });
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute("aria-label") === "Move down section 1, bullet 2",
      );
      await page.$eval('button[aria-label="Remove section 1, bullet 2"]', (el) => {
        (document.activeElement as HTMLElement)?.blur();
        (el as HTMLButtonElement).click();
      });
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute("aria-label") ===
          "Confirm removal of section 1, bullet 2",
      );
      await page.keyboard.press("Escape");
      expect((await savedResume()).custom[0].bullets).toEqual(["Second", "First"]);
      expect(await page.$(".resume-remove-confirm")).toBeNull();
    });

    it("keeps duplicate bullets and their selected field identity through a move", async () => {
      await openDraft(
        { ...blankResume, custom: [{ id: "a", header: "Writing", bullets: ["Repeat", "Repeat"] }] },
        { activeSection: "custom" },
      );
      const field = await page.$('[data-field-id="custom.0.bullets.0"]');
      await field!.evaluate((el) => {
        (el as HTMLTextAreaElement).focus();
        (el as HTMLTextAreaElement).setSelectionRange(1, 4);
      });
      await page.focus('button[aria-label="Move down section 1, bullet 1"]');
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () =>
          document.activeElement?.getAttribute("aria-label") === "Move down section 1, bullet 2",
      );
      expect(
        await field!.evaluate((el) => ({
          connected: el.isConnected,
          id: el.getAttribute("data-field-id"),
          start: (el as HTMLTextAreaElement).selectionStart,
          end: (el as HTMLTextAreaElement).selectionEnd,
        })),
      ).toEqual({ connected: true, id: "custom.0.bullets.1", start: 1, end: 4 });
      await page.locator('button[aria-label="Bold (⌘B)"]').click();
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("data-field-id") === "custom.0.bullets.1",
      );
      expect((await savedResume()).custom[0].bullets).toEqual(["Repeat", "R**epe**at"]);
      await resumeEditing();
      expect((await savedResume()).custom[0].bullets).toEqual(["Repeat", "R**epe**at"]);
    });

    it("keeps pending removal on the moved bullet and focuses the surviving field", async () => {
      await openDraft(
        { ...blankResume, custom: [{ id: "a", header: "Writing", bullets: ["First", "Second"] }] },
        { activeSection: "custom" },
      );
      await page.click('button[aria-label="Remove section 1, bullet 1"]');
      await page.click('button[aria-label="Move down section 1, bullet 1"]');
      await page.click('button[aria-label="Confirm removal of section 1, bullet 2"]');
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("data-field-id") === "custom.0.bullets.0",
      );
      expect((await savedResume()).custom[0].bullets).toEqual(["Second"]);
    });

    it("cancels removal and recovers focus after the last bullet and entry", async () => {
      await openDraft(
        {
          ...blankResume,
          custom: [{ id: "a", header: "Writing", bullets: ["Keep until confirmed"] }],
        },
        { activeSection: "custom" },
      );
      const remove = 'button[aria-label="Remove section 1, bullet 1"]';
      await page.click(remove);
      await page.keyboard.press("Escape");
      await page.waitForSelector(remove);
      expect((await savedResume()).custom[0].bullets).toEqual(["Keep until confirmed"]);
      await page.click(remove);
      await page.click('button[aria-label="Confirm removal of section 1, bullet 1"]');
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Add bullet to section 1",
      );
      expect((await savedResume()).custom[0].bullets).toEqual([]);
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("data-field-id") === "custom.0.bullets.0",
      );
      await page.keyboard.type("New bullet");
      expect((await savedResume()).custom[0].bullets).toEqual(["New bullet"]);
      await page.click('button[aria-label="Remove section 1"]');
      await page.click('button[aria-label="Confirm removal of section 1"]');
      await page.waitForFunction(
        () => document.activeElement?.textContent?.trim() === "Add a section",
      );
      expect((await savedResume()).custom).toEqual([]);
    });

    it("contains live announcements inside the scrolling writing pane", async () => {
      await page.evaluateOnNewDocument(() => {
        document.addEventListener("DOMContentLoaded", () => {
          document.documentElement.style.fontSize = "32px";
        });
      });
      await openDraft(
        {
          ...blankResume,
          custom: [
            {
              id: "a",
              header: "Writing",
              bullets: Array(8).fill("Long writing entry. ".repeat(10)),
            },
          ],
        },
        { activeSection: "custom" },
        320,
        true,
      );
      await page.setViewport({ width: 320, height: 568, hasTouch: true });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
          ),
      );
      await page.$eval(".resume-add-bullet", (el) => (el as HTMLButtonElement).click());
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("data-field-id") === "custom.0.bullets.8",
      );
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
      expect(
        await page.evaluate(() => {
          const panel = document.querySelector<HTMLElement>(".cr-editor-panel")!;
          const field = document.activeElement!.getBoundingClientRect(),
            box = panel.getBoundingClientRect();
          return {
            parentScroll: panel.scrollTop,
            windowScroll: scrollY,
            fieldVisible: field.top >= box.top - 1 && field.bottom <= box.bottom + 1,
            parentContains: panel.scrollHeight === panel.clientHeight,
          };
        }),
      ).toEqual({ parentScroll: 0, windowScroll: 0, fieldVisible: true, parentContains: true });
    });

    it("leaves external text drops to the editable field", async () => {
      await openDraft(resume, { activeSection: "custom" });
      expect(
        await page.$eval('[data-field-id="custom.0.bullets.0"]', (el) => {
          const transfer = new DataTransfer();
          transfer.setData("text/plain", "Dropped text");
          const event = new DragEvent("drop", {
            bubbles: true,
            cancelable: true,
            dataTransfer: transfer,
          });
          el.dispatchEvent(event);
          return event.defaultPrevented;
        }),
      ).toBe(false);
      expect((await savedResume()).custom[0].bullets).toEqual(resume.custom[0].bullets);
    });

    it("drags a nested experience bullet without moving its parent role", async () => {
      await openDraft({
        ...blankResume,
        profile: { ...blankResume.profile, summary: "Drag audit" },
        experience: [
          {
            id: "first",
            title: "First role",
            company: "",
            location: "",
            start: "",
            end: "",
            bullets: ["First bullet", "Second bullet"],
          },
          {
            id: "second",
            title: "Second role",
            company: "",
            location: "",
            start: "",
            end: "",
            bullets: [],
          },
        ],
      });
      await page.click('nav button[aria-label="Experience"]');
      await page.evaluate(() => {
        const field = document.querySelector('[data-field-id="experience.0.bullets.0"]')!;
        const handle = field.closest(".cr-drag-item")!.querySelector('button[draggable="true"]')!;
        handle.dispatchEvent(
          new DragEvent("dragstart", { bubbles: true, dataTransfer: new DataTransfer() }),
        );
      });
      await page.waitForSelector('.cr-editor-panel [data-dragging="true"]');
      await page.evaluate(() => {
        const row = document
          .querySelector('[data-field-id="experience.0.bullets.1"]')!
          .closest(".cr-drag-item")!;
        row.dispatchEvent(
          new DragEvent("drop", {
            bubbles: true,
            cancelable: true,
            dataTransfer: new DataTransfer(),
          }),
        );
      });
      const draft = await savedResume();
      expect(draft.experience.map((role: { id: string }) => role.id)).toEqual(["first", "second"]);
      expect(draft.experience[0].bullets).toEqual(["Second bullet", "First bullet"]);
    });

    it("adds extras without requiring an unrelated quick stat", async () => {
      await openDraft();
      await page.click('nav button[aria-label="Quick stats"]');
      await clickText("Add extra", ".cr-editor-panel");
      await page.type('.cr-editor-panel input[name="label"]', "Availability");
      await page.type('.cr-editor-panel input[name="value"]', "Immediately");
      const draft = await savedResume();
      expect(draft.quickStats).toEqual([]);
      expect(draft.extras).toEqual([
        { id: expect.any(String), label: "Availability", value: "Immediately" },
      ]);
    });

    it.each(["awards", "certifications"])(
      "preserves imported year strings when editing and reloading %s",
      async (section) => {
        const award = {
          id: "award",
          title: "Recognition",
          year: "2020–2026 (ongoing)",
          detail: "Original detail",
        };
        const certification = {
          id: "cert",
          name: "Qualification",
          issuer: "Independent institute",
          year: "Renewed October 2026",
          url: "https://example.com/verify",
        };
        await openDraft(
          { ...blankResume, awards: [award], certifications: [certification] },
          { activeSection: section },
          768,
          true,
        );
        await page.evaluate(() => {
          document.documentElement.style.fontSize = "32px";
        });
        const selector = '.cr-editor-panel input[name="year"]';
        const original = section === "awards" ? award.year : certification.year;
        expect(await page.$eval(selector, (el) => (el as HTMLInputElement).value)).toBe(original);
        await page.$eval(selector, (el) => {
          (el as HTMLInputElement).focus();
          (el as HTMLInputElement).select();
        });
        await page.keyboard.type("2026 / annual renewal");
        expect((await savedResume())[section][0].year).toBe("2026 / annual renewal");
        await resumeEditing();
        expect(await page.$eval(selector, (el) => (el as HTMLInputElement).value)).toBe(
          "2026 / annual renewal",
        );
        expect((await savedResume())[section][0]).toEqual({
          ...(section === "awards" ? award : certification),
          year: "2026 / annual renewal",
        });
      },
    );

    it("keeps stats and extras independent through edits, moves, cancellation and reload", async () => {
      const quickStats = [
        { id: "q1", value: "15+", label: "years of experience" },
        { id: "q2", value: "Over one hundred", label: "systems shipped" },
      ];
      const extras = [
        { id: "x1", label: "Work authorization", value: "No sponsorship required" },
        { id: "x2", label: "Availability", value: "After six weeks" },
      ];
      await openDraft({ ...blankResume, quickStats, extras }, { activeSection: "stats" });
      const groups = await page.$$(".resume-content-group");
      const value = await groups[1].$('input[name="value"]');
      await value!.focus();
      await page.keyboard.press("End");
      await page.keyboard.type(" · permanent");
      await groups[1].$('button[aria-label^="Move down "]').then((el) => el!.click());
      await groups[1].$('button[aria-label^="Remove "]').then((el) => el!.click());
      await page.keyboard.press("Escape");
      expect((await savedResume()).quickStats).toEqual(quickStats);
      expect((await savedResume()).extras).toEqual([
        extras[1],
        { ...extras[0], value: extras[0].value + " · permanent" },
      ]);
      await resumeEditing();
      expect((await savedResume()).quickStats).toEqual(quickStats);
      expect((await savedResume()).extras.map((item: { id: string }) => item.id)).toEqual([
        "x2",
        "x1",
      ]);
    });

    it.each([1440, 1024])(
      "analyzes the saved Target JD and returns to editing at %spx",
      async (width) => {
        const jd = "TypeScript Kubernetes leadership. Local requirements with **literal markers**.";
        await openDraft(
          undefined,
          { activeSection: "jd", jobDescription: jd },
          width,
          width === 1024,
        );
        const selector = 'textarea[name="target-job-description"]';
        await page.$eval(selector, (el) => {
          const field = el as HTMLTextAreaElement;
          field.focus();
          field.setSelectionRange(field.value.length, field.value.length);
        });
        await page.keyboard.type(" Additional requirement.");
        const analyze = ".cr-editor-panel .air-button--primary";
        await page.focus(analyze);
        await page.keyboard.press("Enter");
        await page.waitForSelector('[role="dialog"][aria-labelledby]');
        await page.waitForSelector('[role="tab"][id$="tab-keywords"]');
        await page.locator('[role="tab"][id$="tab-keywords"]').click();
        await page.waitForSelector('[role="tabpanel"][id$="panel-keywords"]');
        await page.click('button[aria-label="Close ATS review"]');
        await page.waitForSelector('[role="dialog"]', { hidden: true });
        expect(await page.$eval(analyze, (el) => el === document.activeElement)).toBe(true);
        expect(await page.$eval(selector, (el) => (el as HTMLTextAreaElement).value)).toBe(
          jd + " Additional requirement.",
        );
        await savedResume();
        expect(
          await page.evaluate(
            () => JSON.parse(localStorage.getItem("cloakresume:v1")!).jobDescription,
          ),
        ).toBe(jd + " Additional requirement.");
        await resumeEditing();
        expect(await page.$eval(selector, (el) => (el as HTMLTextAreaElement).value)).toBe(
          jd + " Additional requirement.",
        );
        expect(await page.$(".cr-editor-panel .resume-hint-trigger")).toBeNull();
      },
    );

    it("preserves comma entry, custom labels, and both interests and tools on reload", async () => {
      await openDraft();
      await page.click('nav button[aria-label="Interests & tools"]');
      const fields = await page.$$(".cr-editor-panel input");
      await fields[0].type("Outside work");
      await fields[1].type("Writing, , Running, Reading,");
      await fields[2].type("Daily toolkit");
      await fields[3].type("Git, Figma, Linux");
      expect(await fields[1].evaluate((element) => (element as HTMLInputElement).value)).toBe(
        "Writing, , Running, Reading,",
      );
      expect(await savedResume()).toMatchObject({
        interestsLabel: "Outside work",
        interests: ["Writing", "Running", "Reading"],
        toolsLabel: "Daily toolkit",
        tools: ["Git", "Figma", "Linux"],
      });
      await page.click('nav button[aria-label="Profile"]');
      await resumeEditing();
      expect(await savedResume()).toMatchObject({
        interests: ["Writing", "Running", "Reading"],
        tools: ["Git", "Figma", "Linux"],
      });
    });

    it("keeps a newly focused editor field focused after dismissing a confirmation", async () => {
      await openDraft();
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
      const selector = 'input[name="profile-name"]';
      const original = await page.$eval(selector, (element) => (element as HTMLInputElement).value);
      await page.locator('button[aria-label="Start a new blank resume"]').click();
      await page.waitForSelector('[role="dialog"]', { visible: true });
      await clickText("Cancel", '[role="dialog"]');
      await page.waitForSelector(".resume-overlay", { hidden: true });
      await page.click(selector);
      await page.keyboard.press("End");
      const addition = " — typing after dismissal keeps every character";
      await page.keyboard.type(addition, { delay: 8 });
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      expect(await page.$eval(selector, (element) => document.activeElement === element)).toBe(
        true,
      );
      expect(await page.$eval(selector, (element) => (element as HTMLInputElement).value)).toBe(
        original + addition,
      );
      expect((await savedResume()).profile.name).toBe(original + addition);
    });

    it("keeps draft replacement open on backdrop press and cancels safely with Escape", async () => {
      await openDraft();
      const original = await savedResume();
      await page.click('button[aria-label="Start a new blank resume"]');
      await clickText("Continue", '[role="dialog"]');
      await page.waitForSelector(".resume-site");
      await clickText("Start blank");
      await page.waitForSelector('[role="dialog"]');
      expect(await page.$eval('[role="dialog"]', (dialog) => dialog.textContent)).toContain(
        "Replace this draft?",
      );
      await page.click(".resume-overlay", { offset: { x: 2, y: 2 } });
      expect(await page.$('[role="dialog"]')).not.toBeNull();
      await page.keyboard.press("Escape");
      await page.waitForSelector('[role="dialog"]', { hidden: true });
      expect(await savedResume()).toEqual(original);
    });

    async function openTemplateLibrary(width = 1440) {
      if (width < 1024) {
        await page.click('button[aria-label="More actions"]');
        await clickText("Template", '[role="dialog"]');
      } else {
        await page.click('button[aria-label^="Template:"]');
      }
      await page.waitForSelector(".resume-library", { visible: true });
    }

    it.each([1440, 390])(
      "searches the real template library and saves a filtered selection at %ipx",
      async (width) => {
        const draft = {
          ...blankResume,
          profile: { ...blankResume.profile, summary: "Library content stays intact" },
        };
        await openDraft(draft, { primary: "#123456", paperSize: "letter" }, width, width === 390);
        await openTemplateLibrary(width);
        await page.waitForFunction(() =>
          [...document.querySelectorAll(".resume-template-preview")].every((el) =>
            el.textContent?.includes("Library content stays intact"),
          ),
        );
        expect(await page.$$(".resume-template-choice")).toHaveLength(17);
        expect(
          await page.$$eval(".resume-library-category h3", (els) =>
            els.map((el) => el.textContent),
          ),
        ).toEqual(TEMPLATE_CATEGORIES.map((c) => c.label));
        expect(
          await page.$$eval(".resume-template-preview", (els) =>
            els.every(
              (el) => el.hasAttribute("inert") && el.getAttribute("aria-hidden") === "true",
            ),
          ),
        ).toBe(true);
        const search = '[name="template-search"]';
        for (const query of ["classic", "Scholarly", "PhDs", "  MODERN  ", "Prism"]) {
          await page.$eval(search, (el) => (el as HTMLInputElement).select());
          await page.keyboard.type(query);
          const q = query.trim().toLowerCase();
          const expected = TEMPLATE_CATEGORIES.flatMap((c) =>
            TEMPLATE_LIST.filter(
              (t) =>
                t.category === c.id &&
                [t.name, t.description, t.level, c.label].some((v) => v.toLowerCase().includes(q)),
            ).map((t) => t.name),
          );
          await page.waitForFunction(
            (count) => document.querySelectorAll(".resume-template-choice").length === count,
            {},
            expected.length,
          );
          expect(
            await page.$$eval(".resume-template-name h4", (els) => els.map((el) => el.textContent)),
          ).toEqual(expected);
        }
        await page.locator('.resume-template-choice[aria-label^="Prism template."]').click();
        await page.waitForSelector(".resume-library", { hidden: true });
        expect(await savedResume()).toEqual(draft);
        expect(
          await page.evaluate(() => {
            const saved = JSON.parse(localStorage.getItem("cloakresume:v1")!);
            return {
              templateId: saved.templateId,
              primary: saved.primary,
              paperSize: saved.paperSize,
            };
          }),
        ).toEqual({ templateId: "prism", primary: "#123456", paperSize: "letter" });
        expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
          width < 1024 ? "More actions" : "Template: Prism",
        );
        await resumeEditing();
        await openTemplateLibrary(width);
        expect(
          await page.$eval('.resume-template-choice[aria-pressed="true"]', (el) =>
            el.getAttribute("aria-label"),
          ),
        ).toMatch(/^Prism template/);
      },
    );

    it("keeps template search composition stable and clears results with focus and modal containment", async () => {
      await openDraft();
      await openTemplateLibrary();
      expect(await page.$eval("#app", (el) => el.hasAttribute("inert"))).toBe(true);
      await page.focus('[name="template-search"]');
      await page.$eval('[name="template-search"]', (el) =>
        el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })),
      );
      await page.keyboard.type("no-matching-template");
      expect(await page.$$(".resume-template-choice")).toHaveLength(17);
      await page.$eval('[name="template-search"]', (el) =>
        el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })),
      );
      await page.waitForFunction(
        () => document.querySelectorAll(".resume-template-choice").length === 0,
      );
      expect(await page.$eval('.resume-library [role="status"]', (el) => el.textContent)).toContain(
        "No templates match",
      );
      await page.click('[aria-label="Clear search"]');
      expect(
        await page.$eval(
          '[name="template-search"]',
          (el) => document.activeElement === el && (el as HTMLInputElement).value === "",
        ),
      ).toBe(true);
      expect(await page.$$(".resume-template-choice")).toHaveLength(17);
      await page.focus('[aria-label="Close template library"]');
      await page.keyboard.down("Shift");
      await page.keyboard.press("Tab");
      await page.keyboard.up("Shift");
      expect(
        await page.$eval(".resume-template-choice:last-child", () =>
          document.activeElement?.getAttribute("aria-label"),
        ),
      ).toMatch(/^Academic CV/);
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Close template library",
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(".resume-library", { hidden: true });
      expect(await page.$eval("#app", (el) => el.hasAttribute("inert"))).toBe(false);
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toMatch(
        /^Template:/,
      );
    });

    it.each([
      [
        "name",
        { profile: { ...blankResume.profile, name: "Library identity" } },
        "Library identity",
      ],
      [
        "headline",
        { profile: { ...blankResume.profile, title: "Library headline" } },
        "Library headline",
      ],
      [
        "stats",
        { quickStats: [{ id: "s", value: "42", label: "Library metrics" }] },
        "Library metrics",
      ],
      [
        "extras",
        { extras: [{ id: "e", label: "Library extra", value: "Retained value" }] },
        "Library extra",
      ],
      [
        "custom",
        { custom: [{ id: "c", header: "Library section", bullets: ["Retained custom content"] }] },
        "Retained custom content",
      ],
      ["interests", { interests: ["Library interest"] }, "Library interest"],
      ["tools", { tools: ["Library tool"] }, "Library tool"],
    ] as const)(
      "previews a %s-only draft instead of substituting sample content",
      async (_name, content, expected) => {
        await openDraft({ ...blankResume, ...content });
        await openTemplateLibrary();
        await page.waitForFunction(
          (text) =>
            [...document.querySelectorAll(".resume-template-preview")].some((el) =>
              el.textContent?.includes(text),
            ),
          {},
          expected,
        );
        expect(
          await page.$eval(".resume-library-description", (el) => el.textContent),
        ).not.toContain("Sample content");
        expect(await savedResume()).toEqual({ ...blankResume, ...content });
      },
    );

    it("shows sample layouts for a fresh draft without writing the sample into it", async () => {
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(url, { waitUntil: "networkidle0" });
      await clickText("Start blank");
      await page.waitForSelector('button[aria-label^="Template:"]');
      await openTemplateLibrary();
      expect(await page.$eval(".resume-library-description", (el) => el.textContent)).toContain(
        "Sample content",
      );
      await page.waitForFunction(() =>
        [...document.querySelectorAll(".resume-template-preview")].every(
          (el) => (el.textContent?.length ?? 0) > 200,
        ),
      );
      await page.locator('.resume-template-choice[aria-label^="Prism template."]').click();
      expect(await savedResume()).toEqual(blankResume);
    });

    it.each([
      [1440, 390],
      [390, 1440],
    ])(
      "keeps template search through %i to %ipx reflow and returns to visible chrome",
      async (from, to) => {
        await openDraft(undefined, {}, from, from === 390);
        await openTemplateLibrary(from);
        await page.type('[name="template-search"]', "Prism");
        await page.setViewport({ width: to, height: 900, hasTouch: from === 390 });
        await page.waitForSelector(
          to < 1024 ? '[aria-label="More actions"]' : '[aria-label^="Template:"]',
        );
        expect(
          await page.$eval('[name="template-search"]', (el) => (el as HTMLInputElement).value),
        ).toBe("Prism");
        expect(await page.$$(".resume-template-choice")).toHaveLength(1);
        await page.keyboard.press("Escape");
        await page.waitForSelector(".resume-library", { hidden: true });
        expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
          to < 1024 ? "More actions" : "Template: ATS Plain",
        );
      },
    );

    it("cancels a library handle drag and dismisses with the compact swipe alternative", async () => {
      await openDraft(undefined, {}, 390, true);
      await openTemplateLibrary(390);
      const handle = ".resume-library .resume-sheet-handle";
      await page.$eval(handle, (el) => {
        const target = el as HTMLElement;
        const capture = target.setPointerCapture.bind(target);
        target.setPointerCapture = () => {};
        const event = (type: string, y: number) =>
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              pointerId: 1,
              isPrimary: true,
              button: 0,
              clientY: y,
            }),
          );
        event("pointerdown", 50);
        event("pointermove", 100);
        event("pointercancel", 100);
        target.setPointerCapture = capture;
      });
      await page.waitForFunction(
        () => (document.querySelector(".resume-library") as HTMLElement).style.transform === "",
      );
      expect(await page.$(".resume-library")).not.toBeNull();
      const box = (await (await page.$(handle))!.boundingBox())!;
      const cdp = await page.createCDPSession();
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 + 140 }],
      });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForSelector(".resume-library", { hidden: true });
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "More actions",
      );
    });

    it("returns library focus to visible chrome when a compact handoff loses its opener", async () => {
      await openDraft();
      await page.evaluate(() => {
        (document.activeElement as HTMLElement).blur();
        window.dispatchEvent(new Event("cr:open-template-picker"));
      });
      await page.waitForSelector(".resume-library");
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Close template library",
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector(".resume-library", { hidden: true });
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Template: ATS Plain",
      );
    });

    it("keeps the template picker open when dismissing a nested save-failure notice", async () => {
      await openDraft();
      await page.evaluate(() => {
        const original = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")!;
        window.addEventListener(
          "restore-storage",
          () => {
            Object.defineProperty(Storage.prototype, "setItem", original);
          },
          { once: true },
        );
        Storage.prototype.setItem = () => {
          throw new DOMException("Quota full", "QuotaExceededError");
        };
      });
      try {
        await page.type('input[name="profile-name"]', " edit");
        await page.click('button[aria-label^="Template:"]');
        await page.waitForSelector('[role="alertdialog"]', { visible: true });
        await page.keyboard.press("Escape");
        await page.waitForSelector('[role="alertdialog"]', { hidden: true });
        expect(await page.$('[aria-label="Search templates"]')).not.toBeNull();
        await page.keyboard.press("Tab");
        expect(
          await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')),
        ).toBe(true);
        await page.keyboard.press("Escape");
        await page.waitForSelector('[aria-label="Search templates"]', { hidden: true });
        expect(
          await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
        ).toMatch(/^Template:/);
      } finally {
        await page.evaluate(() => {
          window.dispatchEvent(new Event("restore-storage"));
          window.dispatchEvent(new Event("pagehide"));
        });
      }
    });

    it("preserves every contact kind, value, validation and browser field semantics", async () => {
      await openDraft({
        ...blankResume,
        contact: [{ id: "contact", kind: "website", value: "example.com" }],
      });
      await page.click('nav button[aria-label="Contact"]');
      const cases = [
        ["email", "person@example.com", "email", "email"],
        ["phone", "+1 (555) 123-4567", "tel", "tel"],
        ["location", "Bengaluru, India", "text", "address-level2"],
        ...["website", "linkedin", "github", "medium", "twitter", "other"].map((kind) => [
          kind,
          `https://${kind}.example.com/profile?q=one`,
          "text",
          "url",
        ]),
      ];
      for (const [kind, value, type, autoComplete] of cases) {
        await page.select('select[aria-label="Contact kind"]', kind);
        const selector = `input[aria-label="${kind} contact value"]`;
        await page.$eval(selector, (el) => (el as HTMLInputElement).select());
        await page.keyboard.type(value);
        expect(
          await page.$eval(selector, (el) => ({
            value: (el as HTMLInputElement).value,
            type: (el as HTMLInputElement).type,
            autoComplete: (el as HTMLInputElement).autocomplete,
            spellcheck: (el as HTMLInputElement).spellcheck,
            invalid: el.getAttribute("aria-invalid"),
            label: (el as HTMLInputElement).labels?.[0].textContent,
          })),
        ).toEqual({
          value,
          type,
          autoComplete,
          spellcheck: kind === "location",
          invalid: null,
          label: "Value",
        });
        await page.$eval(selector, (el) => (el as HTMLInputElement).select());
        await page.keyboard.type("malformed");
        expect(await page.$eval(selector, (el) => el.getAttribute("aria-invalid"))).toBe(
          kind === "location" ? null : "true",
        );
        await page.$eval(selector, (el) => (el as HTMLInputElement).select());
        await page.keyboard.press("Backspace");
        expect(await page.$eval(selector, (el) => el.getAttribute("aria-invalid"))).toBeNull();
        await page.keyboard.type(value);
      }
      expect((await savedResume()).contact).toEqual([
        { id: "contact", kind: "other", value: "https://other.example.com/profile?q=one" },
      ]);
    });

    it("keeps contact reorder and remove controls inside the entry at 320px", async () => {
      await openDraft({
        ...blankResume,
        profile: { ...blankResume.profile, summary: "Contact layout" },
        contact: [{ id: "a", kind: "linkedin", value: "linkedin.com/in/example" }],
      });
      await page.click('nav button[aria-label="Contact"]');
      await page.setViewport({ width: 320, height: 900 });
      await page.waitForSelector('.cr-editor-panel button[aria-label^="Remove "]', {
        visible: true,
      });
      const clipped = await page.evaluate(() => {
        const row = document
          .querySelector(".cr-editor-panel .cr-drag-item")!
          .getBoundingClientRect();
        return [
          ...document.querySelectorAll<HTMLElement>(
            ".cr-editor-panel .cr-drag-item button, .cr-editor-panel .cr-drag-item select",
          ),
        ]
          .filter((element) => element.getClientRects().length > 0)
          .filter((element) => {
            const rect = element.getBoundingClientRect();
            return rect.left < row.left || rect.right > row.right;
          })
          .map((element) => element.getAttribute("aria-label"));
      });
      expect(clipped).toEqual([]);
      await page.locator('.cr-editor-panel button[aria-label^="Remove "]').click();
      await page.locator('.cr-editor-panel button[aria-label^="Confirm removal of "]').click();
      expect((await savedResume()).contact).toEqual([]);
    });

    it.each([
      [1920, "light"],
      [320, "light"],
      [1920, "dark"],
      [320, "dark"],
    ] as const)(
      "keeps Air writing and contact focus contours unclipped at %ipx in %s mode",
      async (width, theme) => {
        await page.emulateMediaFeatures([
          { name: "prefers-color-scheme", value: theme },
          { name: "prefers-reduced-motion", value: "reduce" },
        ]);
        await openDraft({
          ...blankResume,
          profile: { ...blankResume.profile, summary: "Focus audit" },
          contact: [{ id: "focus", kind: "email", value: "name@example.com" }],
        });
        await page.focus('input[name="profile-name"]');
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        const writingRing = await page.$eval('input[name="profile-name"]', (element) => {
          const style = getComputedStyle(element);
          return {
            focused: document.activeElement === element,
            width: style.outlineWidth,
            offset: style.outlineOffset,
            shadow: style.boxShadow,
            border: style.borderColor,
          };
        });
        expect(writingRing).toEqual({
          focused: true,
          width: "2px",
          offset: "0px",
          shadow: "none",
          border: "rgba(0, 0, 0, 0)",
        });
        const expectedRing = await page.evaluate(() => {
          const probe = document.createElement("span");
          probe.style.outline = "2px solid var(--air-accent)";
          document.body.append(probe);
          const outline = getComputedStyle(probe).outline;
          probe.remove();
          return { outline, offset: "0px", shadow: "none" };
        });
        await page.click('nav button[aria-label="Contact"]');
        await page.setViewport({ width, height: 1000 });
        // A responsive shell change remounts the panel. Wait for that committed
        // layout before taking element handles; detached nodes have empty styles.
        await page.waitForFunction(
          (compact) =>
            document.querySelector(".cr-editor-panel")?.classList.contains("relative") === compact,
          {},
          width < 1024,
        );
        for (const selector of [
          'select[aria-label="Contact kind"]',
          'input[aria-label="email contact value"]',
          '.cr-editor-panel button[aria-label^="Remove "]',
        ]) {
          await page.keyboard.press("Tab");
          await page.$eval(selector, (element) => {
            element.scrollIntoView({ block: "center" });
            (element as HTMLElement).focus({ preventScroll: true });
          });
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
              ),
          );
          const result = await page.$eval(selector, (element) => {
            const style = getComputedStyle(element);
            const rect = element.getBoundingClientRect();
            const extent = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
            const clipped: string[] = [];
            for (let parent = element.parentElement; parent; parent = parent.parentElement) {
              const bounds = parent.getBoundingClientRect();
              const parentStyle = getComputedStyle(parent);
              if (
                parentStyle.overflowX !== "visible" &&
                (rect.left - extent < bounds.left - 0.5 || rect.right + extent > bounds.right + 0.5)
              )
                clipped.push("horizontal");
              if (
                parentStyle.overflowY !== "visible" &&
                (rect.top - extent < bounds.top - 0.5 || rect.bottom + extent > bounds.bottom + 0.5)
              )
                clipped.push("vertical");
            }
            return {
              focused: document.activeElement === element,
              ring: {
                outline: style.outline,
                offset: style.outlineOffset,
                shadow: style.boxShadow,
              },
              clipped,
            };
          });
          const expected = selector.includes("button")
            ? await page.evaluate(() => {
                const probe = document.createElement("span");
                probe.style.outline = "2px solid var(--air-accent)";
                document.body.append(probe);
                const outline = getComputedStyle(probe).outline;
                probe.remove();
                return { outline, offset: "3px", shadow: "none" };
              })
            : expectedRing;
          expect(result.focused).toBe(true);
          expect(result.ring).toEqual(expected);
          expect(result.clipped).toEqual([]);
        }
        const input = 'input[aria-label="email contact value"]';
        await page.$eval(input, (element) => (element as HTMLInputElement).select());
        await page.type(input, "invalid");
        expect(await page.$eval(input, (element) => element.getAttribute("aria-invalid"))).toBe(
          "true",
        );
        expect(
          await page.$eval(input, (element) => {
            const description = element.getAttribute("aria-describedby");
            return description && document.getElementById(description)?.textContent;
          }),
        ).toBe("Enter a valid email address.");
        await page.focus('.cr-editor-panel button[aria-label^="Remove "]');
        await page.waitForFunction(
          (selector) => {
            const element = document.querySelector(selector)!;
            const token = document.createElement("span");
            token.style.color = "var(--air-danger)";
            document.body.append(token);
            const matches = getComputedStyle(element).borderColor === getComputedStyle(token).color;
            token.remove();
            return matches;
          },
          {},
          input,
        );
        await page.$eval(input, (element) => (element as HTMLInputElement).select());
        await page.type(input, "correct@example.com");
        expect(
          await page.$eval(input, (element) => element.getAttribute("aria-invalid")),
        ).toBeNull();
        expect((await savedResume()).contact[0].value).toBe("correct@example.com");
      },
    );

    it.each([1920, 320])(
      "keeps focus rings inside scrolling icon and year grids at %ipx",
      async (width) => {
        await openDraft({
          ...blankResume,
          profile: { ...blankResume.profile, summary: "Picker focus audit" },
          education: [
            {
              id: "focus",
              degree: "Degree",
              school: "School",
              location: "",
              detail: "",
              start: "2020",
              end: "2024",
            },
          ],
        });
        await page.setViewport({ width, height: 1000 });
        await page.locator('::-p-aria([name="Choose logo icon…"][role="button"])').click();
        await page.waitForSelector('[aria-label="Choose a logo icon"] .air-scroll button');
        async function checkEdges(selector: string, expectedExtent = 4) {
          await page.evaluate(
            () =>
              new Promise<void>((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
              ),
          );
          const buttons = await page.$$(selector);
          for (const index of [0, buttons.length - 1]) {
            await page.keyboard.press("Tab");
            await buttons[index].evaluate((element) => {
              element.scrollIntoView({ block: "center" });
              (element as HTMLElement).focus({ preventScroll: true });
            });
            const space = await buttons[index].evaluate((element) => {
              const style = getComputedStyle(element);
              const extent = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
              const rect = element.getBoundingClientRect();
              const grid = element.closest(".air-scroll")!.getBoundingClientRect();
              return {
                extent,
                gaps: [
                  rect.left - grid.left,
                  grid.right - rect.right,
                  rect.top - grid.top,
                  grid.bottom - rect.bottom,
                ],
              };
            });
            expect(space.extent).toBe(expectedExtent);
            for (const gap of space.gaps)
              expect(gap, JSON.stringify({ selector, index, space })).toBeGreaterThanOrEqual(
                space.extent - 0.5,
              );
          }
        }
        await checkEdges('[aria-label="Choose a logo icon"] .air-scroll button', 5);
        await page.keyboard.press("Escape");
        await page.setViewport({ width: 1920, height: 1000 });
        // Resizing updates the responsive React layout on the next render.
        await page.locator('nav button[aria-label="Education"]').click();
        await page.setViewport({ width, height: 1000 });
        await page.locator('.cr-editor-panel button[aria-haspopup="dialog"]').click();
        await page.locator('button[aria-label="Select year"]').click();
        await checkEdges('[role="dialog"] .air-scroll button', 5);
      },
    );

    it("selects and clears a logo and an education month/year", async () => {
      await openDraft();
      await page.locator('::-p-aria([name="Choose logo icon…"][role="button"])').click();
      await page.type('input[aria-label="Search logo icons"]', "Code");
      const icon = await page.$('[role="dialog"][aria-label="Choose a logo icon"] button');
      const name = await icon!.evaluate((element) => element.getAttribute("aria-label"));
      await icon!.click();
      expect((await savedResume()).profile.logoIconName).toBe(name);
      await page.click('button[aria-label="Clear logo"]');
      expect((await savedResume()).profile.logoIconName).toBeUndefined();
      await page.click('nav button[aria-label="Education"]');
      await clickText("Add an entry", ".cr-editor-panel");
      await page.click('.cr-editor-panel button[aria-haspopup="dialog"]');
      await page.click('button[aria-label="Select year"]');
      await clickText("2020", '[role="dialog"]');
      await clickText("Mar", '[role="dialog"]');
      expect((await savedResume()).education[0].start).toBe("Mar 2020");
      await page.click('button[aria-label="Clear start"]');
      expect((await savedResume()).education[0].start).toBe("");
    });

    it("preserves unknown logo values and restores focus across empty search, Escape and clear", async () => {
      const imported = "Imported custom icon";
      await openDraft({
        ...blankResume,
        profile: { ...blankResume.profile, summary: "Logo audit", logoIconName: imported },
      });
      await page.focus(".resume-logo-trigger");
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("name") === "logo-icon-search",
      );
      await page.type('[name="logo-icon-search"]', "NoSuchIcon".repeat(20));
      expect(await page.$eval(".resume-logo-empty", (e) => e.textContent)).toContain(
        "No icons match",
      );
      expect((await savedResume()).profile.logoIconName).toBe(imported);
      await page.keyboard.press("Escape");
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-logo-trigger"),
      );
      expect(await page.$(".resume-logo-picker")).toBeNull();
      await page.click('[aria-label="Clear logo"]');
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-logo-trigger"),
      );
      expect((await savedResume()).profile.logoIconName).toBeUndefined();
      await page.keyboard.press("Enter");
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("name") === "logo-icon-search",
      );
      await page.keyboard.press("Tab");
      expect(await page.$(".resume-logo-picker")).toBeNull();
      expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
    });

    it("opens the logo surface on touch without focusing search, and saves skill icons", async () => {
      await openDraft(
        {
          ...blankResume,
          profile: { ...blankResume.profile, summary: "Touch logo" },
          skills: [{ id: "skill", label: "Tools", items: "TypeScript" }],
        },
        { activeSection: "skills" },
        390,
        true,
      );
      const trigger = await page.$(".resume-logo-trigger");
      await trigger!.tap();
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-logo-picker"),
      );
      expect(
        await page.$eval('[name="logo-icon-search"]', (e) => document.activeElement === e),
      ).toBe(false);
      await page.type('[name="logo-icon-search"]', "Code");
      const icon = await page.$(".resume-logo-grid button");
      const name = await icon!.evaluate((e) => e.getAttribute("aria-label"));
      await icon!.tap();
      await page.waitForFunction(
        (value) =>
          document.querySelector(".resume-logo-trigger")?.getAttribute("aria-label") ===
          `Logo icon: ${value}`,
        {},
        name,
      );
      expect((await savedResume()).skills[0].iconName).toBe(name);
      await page.click('[aria-label="Clear logo"]');
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-logo-trigger"),
      );
      expect((await savedResume()).skills[0].iconName).toBeUndefined();
    });

    it("preserves photo bytes on cancel and invalid replacement, and returns focus after removal", async () => {
      await openDraft();
      const photo = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 8;
        const ctx = canvas.getContext("2d")!;
        ctx.fillStyle = "#285ad7";
        ctx.fillRect(0, 0, 8, 8);
        const url = canvas.toDataURL("image/png");
        const transfer = new DataTransfer();
        transfer.items.add(
          new File(
            [Uint8Array.from(atob(url.split(",")[1]), (c) => c.charCodeAt(0))],
            "portrait.png",
            { type: "image/png" },
          ),
        );
        const input = document.querySelector<HTMLInputElement>('[name="profile-photo"]')!;
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        return url;
      });
      await page.waitForSelector(".resume-photo img");
      expect((await savedResume()).profile.photoUrl).toBe(photo);
      await page.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>('[name="profile-photo"]')!;
        input.dispatchEvent(new Event("cancel", { bubbles: true }));
        const transfer = new DataTransfer();
        transfer.items.add(new File(["wrong type"], "portrait.gif", { type: "image/gif" }));
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.waitForSelector('.resume-photo [role="alert"]');
      expect((await savedResume()).profile.photoUrl).toBe(photo);
      await clickText("Remove photo", ".resume-photo");
      expect((await savedResume()).profile.photoUrl).toBeUndefined();
      expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe(
        "Add photo",
      );
      expect(await page.$('.resume-photo [role="alert"]')).toBeNull();
    });

    it("preserves imported partial dates until selection and returns focus through year, clear and Present", async () => {
      await openDraft({
        ...blankResume,
        profile: { ...blankResume.profile, summary: "Partial dates" },
        education: [
          {
            id: "dates",
            degree: "Degree",
            school: "School",
            location: "",
            detail: "",
            start: "Spring 1930",
            end: "March, 2024",
          },
        ],
      });
      await page.click('nav button[aria-label="Education"]');
      const trigger = ".resume-date-trigger";
      await page.focus(trigger);
      await page.keyboard.press("Enter");
      await page.waitForSelector(".resume-date-picker");
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-date-picker"),
      );
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Previous year",
      );
      await page.keyboard.press("Escape");
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-date-trigger"),
      );
      expect((await savedResume()).education[0].start).toBe("Spring 1930");
      await page.keyboard.press("Enter");
      await page.locator('button[aria-label="Select year"]').click();
      await clickText("2020", ".resume-year-grid");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Select year",
      );
      expect((await savedResume()).education[0].start).toBe("Spring 1930");
      await clickText("Year only", ".resume-date-picker");
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-date-trigger"),
      );
      expect((await savedResume()).education[0].start).toBe("2020");
      await page.click('button[aria-label="Clear start"]');
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-date-trigger"),
      );
      expect((await savedResume()).education[0].start).toBe("");
      await page.$$eval(trigger, (els) => (els[1] as HTMLButtonElement).click());
      await page.waitForSelector(".resume-date-picker");
      expect(
        await page.$eval('.resume-date-grid button[aria-pressed="true"]', (e) => e.textContent),
      ).toBe("Mar");
      await clickText("Done", ".resume-date-picker");
      expect((await savedResume()).education[0].end).toBe("March, 2024");
      await page.$$eval(trigger, (els) => (els[1] as HTMLButtonElement).click());
      await clickText("Present", ".resume-date-picker");
      expect((await savedResume()).education[0].end).toBe("Present");
      await page.waitForFunction(
        () => document.activeElement === document.querySelectorAll(".resume-date-trigger")[1],
      );
    });

    it("dismisses the year grid before its date popup, leaves by Tab and keeps closing controls inert", async () => {
      await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "no-preference" }]);
      await page.setViewport({ width: 1440, height: 1000 });
      await openSection("experience");
      const trigger = ".resume-date-trigger";
      await page.click(trigger);
      await page.locator('button[aria-label="Select year"]').click();
      await page.waitForFunction(() => document.activeElement?.closest(".resume-year-grid"));
      await page.keyboard.press("Escape");
      expect(await page.$(".resume-year-grid")).toBeNull();
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Select year",
      );
      await page.keyboard.press("Escape");
      expect(await page.$eval(".resume-date-picker", (e) => (e as HTMLElement).inert)).toBe(true);
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-date-trigger"),
      );
      await page.keyboard.press("Enter");
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-date-picker"),
      );
      await page.keyboard.down("Shift");
      await page.keyboard.press("Tab");
      await page.keyboard.up("Shift");
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-date-trigger"),
      );
      await page.keyboard.press("Enter");
      await page.waitForFunction(() =>
        document.activeElement?.classList.contains("resume-date-picker"),
      );
      await page.$eval(".resume-date-actions button:last-child", (e) =>
        (e as HTMLButtonElement).focus(),
      );
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Clear start",
      );
      expect((await savedResume()).experience[0].start).toBe("2020");
    });

    async function openColour(width = 1440) {
      if (width < 1024) {
        await page.click('button[aria-label="More actions"]');
        await clickText("Primary colour", '[role="dialog"]');
      } else await page.click('button[aria-label="Primary colour"]');
      await page.waitForSelector(".resume-colour-picker", { visible: true });
      await page.waitForFunction(() =>
        document.querySelector(".resume-colour-picker")?.contains(document.activeElement),
      );
    }

    const colourHex = () =>
      page.$eval('[name="resume-primary-hex"]', (el) => (el as HTMLInputElement).value);
    async function enterColour(value: string) {
      await page.$eval('[name="resume-primary-hex"]', (el) => (el as HTMLInputElement).select());
      await page.keyboard.sendCharacter(value);
    }

    it.each([1440, 390])(
      "preserves the exact primary colour when opening, dismissing and restoring at %ipx",
      async (width) => {
        await openDraft(undefined, { primary: "#123456" }, width, width < 1024);
        await page.waitForSelector('.resume-root[data-template-ready="true"]');
        const before = await page.$eval(".resume-root", (el) => el.innerHTML);
        await openColour(width);
        expect(await colourHex()).toBe("#123456");
        expect(await page.$eval(".resume-root", (el) => el.innerHTML)).toBe(before);
        if (width < 1024) {
          expect(await page.$eval("#app", (el) => (el as HTMLElement).inert)).toBe(true);
          expect(
            await page.evaluate(() =>
              document.activeElement?.classList.contains("resume-colour-picker"),
            ),
          ).toBe(true);
          await page.focus(".resume-colour-fine summary");
          await page.keyboard.press("Tab");
          expect(
            await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
          ).toBe("Close primary colour");
          await page.keyboard.down("Shift");
          await page.keyboard.press("Tab");
          await page.keyboard.up("Shift");
          expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("SUMMARY");
        } else
          expect(await page.evaluate(() => document.activeElement?.getAttribute("name"))).toBe(
            "resume-primary-brightness",
          );
        await page.keyboard.press("Escape");
        await page.waitForSelector(".resume-colour-picker", { hidden: true });
        expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
          width < 1024 ? "More actions" : "Primary colour",
        );
        expect(await page.$eval("#app", (el) => (el as HTMLElement).inert)).toBe(false);
        await resumeEditing();
        await openColour(width);
        expect(await colourHex()).toBe("#123456");
        if (width < 1024) {
          await page.mouse.click(2, 2);
          await page.waitForSelector(".resume-colour-picker", { hidden: true });
          expect(
            await page.evaluate(() => document.activeElement?.getAttribute("aria-label")),
          ).toBe("More actions");
        }
      },
    );

    it("keeps hue and saturation through black, and hue through grey, with native precision keys", async () => {
      await openDraft(undefined, { primary: "#2563EB" });
      await openColour();
      await page.click(".resume-colour-fine summary");
      const range = (name: string) =>
        page.$eval(`[name="resume-primary-${name}"]`, (el) => (el as HTMLInputElement).value);
      const hue = await range("hue"),
        saturation = await range("saturation");
      await page.focus('[name="resume-primary-brightness"]');
      await page.keyboard.press("Home");
      expect(await colourHex()).toBe("#000000");
      expect(await range("hue")).toBe(hue);
      expect(await range("saturation")).toBe(saturation);
      await page.keyboard.press("End");
      expect(await colourHex()).not.toBe("#ffffff");
      await page.focus('[name="resume-primary-saturation"]');
      await page.keyboard.press("Home");
      expect(await colourHex()).toBe("#ffffff");
      expect(await range("hue")).toBe(hue);
      await page.keyboard.press("End");
      expect(await colourHex()).not.toBe("#ffffff");
      await enterColour("#000000");
      expect(await range("hue")).toBe(hue);
      expect(await range("saturation")).toBe("100");
      await page.focus('[name="resume-primary-brightness"]');
      await page.keyboard.press("End");
      expect(await colourHex()).not.toBe("#ffffff");
    });

    it("retains invalid hex drafts and the last output, and preserves all ten preset shortcuts", async () => {
      await openDraft(undefined, { primary: "#123456" });
      await openColour();
      await enterColour("#not-a-colour");
      expect(
        await page.$eval('[name="resume-primary-hex"]', (el) => el.getAttribute("aria-invalid")),
      ).toBeNull();
      await page.keyboard.press("Tab");
      expect(await colourHex()).toBe("#not-a-colour");
      expect(
        await page.$eval('[name="resume-primary-hex"]', (el) => el.getAttribute("aria-invalid")),
      ).toBe("true");
      const saved = await page.evaluate(() => {
        window.dispatchEvent(new Event("pagehide"));
        return JSON.parse(localStorage.getItem("cloakresume:v1")!).primary;
      });
      expect(saved).toBe("#123456");
      await enterColour("#aBc");
      expect(await colourHex()).toBe("#aBc");
      await enterColour("#Ab12Cd");
      expect(await colourHex()).toBe("#Ab12Cd");
      expect(
        await page.$eval('[name="resume-primary-hex"]', (el) => el.getAttribute("aria-invalid")),
      ).toBeNull();
      for (const [name, value] of [
        ["Emerald", "#047857"],
        ["Ocean", "#2563EB"],
        ["Violet", "#7C3AED"],
        ["Rose", "#E11D48"],
        ["Amber", "#D97706"],
        ["Slate", "#334155"],
        ["Teal", "#0D9488"],
        ["Indigo", "#4F46E5"],
        ["Crimson", "#B91C1C"],
        ["Graphite", "#111827"],
      ]) {
        await page.click(`button[aria-label="Set primary colour to ${name}"]`);
        expect(await colourHex()).toBe(value);
      }
    });

    it("owns one wheel pointer, restores cancelled drags exactly, and keeps brightness on selection", async () => {
      await openDraft(undefined, { primary: "#123456" });
      await openColour();
      const box = await (await page.$(".air-colour-wheel"))!.boundingBox();
      const x = box!.x + box!.width / 2,
        y = box!.y + 1;
      await page.mouse.move(x, y);
      await page.mouse.down();
      const selected = await colourHex();
      expect(selected).not.toBe("#123456");
      expect(
        await page.$eval(
          '[name="resume-primary-brightness"]',
          (el) => (el as HTMLInputElement).value,
        ),
      ).toBe("34");
      await page.$eval(".air-colour-wheel", (el) =>
        el.dispatchEvent(
          new PointerEvent("pointermove", { bubbles: true, pointerId: 9, clientX: 0, clientY: 0 }),
        ),
      );
      expect(await colourHex()).toBe(selected);
      await page.$eval(".air-colour-wheel", (el) =>
        el.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: 1 })),
      );
      expect(await colourHex()).toBe("#123456");
      await page.mouse.up();
      await page.mouse.down();
      await page.mouse.move(x + 1, y + 1);
      await page.$eval(".air-colour-wheel", (el) => el.releasePointerCapture(1));
      await page.mouse.move(x + 3, y + 3);
      expect(await colourHex()).toBe("#123456");
      await page.mouse.up();
      await page.$eval(".air-colour-wheel", (el) =>
        el.dispatchEvent(
          new PointerEvent("pointerdown", {
            bubbles: true,
            pointerId: 9,
            isPrimary: false,
            button: 0,
          }),
        ),
      );
      expect(await colourHex()).toBe("#123456");
      await enterColour("#000000");
      await page.mouse.click(x, y);
      expect(
        await page.$eval(
          '[name="resume-primary-brightness"]',
          (el) => (el as HTMLInputElement).value,
        ),
      ).toBe("100");
      await page.click(".resume-colour-fine summary");
      expect(
        await page.$eval('[name="resume-primary-hue"]', (el) => (el as HTMLInputElement).value),
      ).toBe("0");
      await page.focus(".air-colour-wheel");
      await page.keyboard.down("Shift");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.up("Shift");
      expect(
        await page.$eval('[name="resume-primary-hue"]', (el) => (el as HTMLInputElement).value),
      ).toBe("10");
      await page.keyboard.press("End");
      expect(
        await page.$eval('[name="resume-primary-hue"]', (el) => (el as HTMLInputElement).value),
      ).toBe("359");
      expect(await page.$eval(".air-colour-wheel", (el) => el.getAttribute("role"))).toBe("group");
    });

    it("preserves mobile colour swipe dismissal and cancellation without changing the colour", async () => {
      await openDraft(undefined, { primary: "#123456" }, 390, true);
      await openColour(390);
      const session = await page.createCDPSession();
      const rect = await (await page.$(".resume-colour-drag"))!.boundingBox();
      const x = rect!.x + rect!.width / 2,
        y = rect!.y + rect!.height / 2;
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: y + 80 }],
      });
      await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      await page.waitForFunction(
        () =>
          getComputedStyle(document.querySelector(".resume-colour-picker")!).transform === "none",
      );
      expect(await colourHex()).toBe("#123456");
      await session.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      await session.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x, y: y + 140 }],
      });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForSelector(".resume-colour-picker", { hidden: true });
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "More actions",
      );
      await openColour(390);
      expect(await colourHex()).toBe("#123456");
    });

    it("leaves the desktop colour popup by Tab and dismisses it on a compact breakpoint", async () => {
      await openDraft();
      await openColour();
      await page.focus(".resume-colour-fine summary");
      await page.keyboard.press("Tab");
      await page.waitForSelector(".resume-colour-picker", { hidden: true });
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("A4");
      await openColour();
      await page.setViewport({ width: 390, height: 844 });
      await page.waitForSelector(".resume-colour-picker", { hidden: true });
      await openColour(390);
      await page.keyboard.press("Escape");
      expect(await page.$eval("#app", (el) => (el as HTMLElement).inert)).toBe(false);
    });

    it.each(["Template", "Primary colour", "Scan résumé", "New résumé"])(
      "Options hands off %s immediately and restores the compact opener",
      async (action) => {
        await openDraft(undefined, {}, 390, true);
        await page.click('[aria-label="More actions"]');
        await clickText(action, ".resume-options");
        await page.waitForSelector(".resume-options", { hidden: true });
        await page.waitForSelector('[role="dialog"]');
        await page.waitForFunction(() => document.activeElement?.closest('[role="dialog"]'));
        expect(await page.$eval("#app", (e) => (e as HTMLElement).inert)).toBe(true);
        await page.keyboard.press("Escape");
        await page.waitForSelector('[role="dialog"]', { hidden: true });
        expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
          "More actions",
        );
        expect(await page.$eval("#app", (e) => (e as HTMLElement).inert)).toBe(false);
        expect((await savedResume()).profile.summary).toBe("Draft for audit");
      },
    );

    it("Options preserves paper state through resizing and restores a visible desktop action", async () => {
      await openDraft(undefined, {}, 390, true);
      await page.click('[aria-label="More actions"]');
      await clickText("Letter", ".resume-options");
      await page.setViewport({ width: 1440, height: 900, hasTouch: true });
      await page.waitForSelector('button[aria-label="Export to PDF"]');
      expect(await page.$(".resume-options")).not.toBeNull();
      expect(
        await page.$eval(".resume-options [data-paper-size-control]", (e) => e.textContent),
      ).toContain("Letter");
      await page.keyboard.press("Escape");
      await page.waitForSelector(".resume-options", { hidden: true });
      expect(
        await page.evaluate(() => document.activeElement?.hasAttribute("data-export-pdf")),
      ).toBe(true);
      const saved = await page.evaluate(() => {
        window.dispatchEvent(new Event("pagehide"));
        return JSON.parse(localStorage.getItem("cloakresume:v1")!);
      });
      expect(saved.paperSize).toBe("letter");
    });

    it("Options keeps a not-ready export notice nested and returns to its export action", async () => {
      await openDraft(undefined, {}, 390, true);
      await page.click('[aria-label="More actions"]');
      await page.$eval(".resume-root", (e) => {
        (e as HTMLElement).dataset.templateReady = "false";
      });
      await page.click(".resume-options [data-export-pdf]");
      await page.waitForSelector('[role="alertdialog"]');
      expect(await page.$eval('[role="alertdialog"]', (e) => e.textContent)).toContain(
        "Document is still preparing",
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector('[role="alertdialog"]', { hidden: true });
      expect(
        await page.evaluate(() =>
          document.activeElement?.matches(".resume-options [data-export-pdf]"),
        ),
      ).toBe(true);
      expect(await page.$eval("#app", (e) => (e as HTMLElement).inert)).toBe(true);
      await page.keyboard.press("Escape");
      await page.waitForSelector(".resume-options", { hidden: true });
      expect(await page.$eval("#app", (e) => (e as HTMLElement).inert)).toBe(false);
    });

    it.each([390, 1920])(
      "Options/export at %ipx reserves busy geometry, guards duplicates and retries a real render failure",
      async (width) => {
        await openDraft(undefined, {}, width, width === 390);
        await page.waitForSelector('.resume-root[data-template-ready="true"]');
        if (width === 390) await page.click('[aria-label="More actions"]');
        const action =
          width === 390
            ? ".resume-options button[data-export-pdf]"
            : ".resume-editor-header button[data-export-pdf]";
        const size = () =>
          page.$eval(action, (e) => {
            const r = e.getBoundingClientRect();
            return [r.width, r.height];
          });
        const before = await size();
        await page.evaluate(() => {
          let release!: () => void;
          Object.defineProperty(document.fonts, "ready", {
            configurable: true,
            value: new Promise<void>((r) => {
              release = r;
            }),
          });
          Object.assign(window, {
            releasePdfFonts: () => {
              Reflect.deleteProperty(document.fonts, "ready");
              release();
            },
          });
          // A real canvas serialization failure must clean up its clone and allow retry.
          // Restored on its prototype; never invoked without a canvas receiver.
          // oxlint-disable-next-line typescript/unbound-method
          const original = HTMLCanvasElement.prototype.toDataURL;
          HTMLCanvasElement.prototype.toDataURL = function () {
            HTMLCanvasElement.prototype.toDataURL = original;
            throw new Error("Canvas could not be encoded");
          };
          let clones = 0;
          const observer = new MutationObserver((records) => {
            for (const r of records)
              for (const n of r.addedNodes)
                if (n instanceof HTMLElement && n.style.left === "-99999px") clones++;
          });
          observer.observe(document.body, { childList: true });
          Object.assign(window, { pdfCloneCount: () => clones });
        });
        await page.click(action);
        await page.waitForSelector(`${action}[aria-busy="true"]`);
        expect(await size()).toEqual(before);
        expect(
          await page.evaluate(() => document.activeElement?.hasAttribute("data-export-pdf")),
        ).toBe(true);
        await page.$eval(action, (e) => {
          (e as HTMLButtonElement).click();
          (e as HTMLButtonElement).click();
        });
        await page.keyboard.press("Enter");
        await page.evaluate(() =>
          (window as unknown as { releasePdfFonts: () => void }).releasePdfFonts(),
        );
        await page.waitForSelector('[role="alertdialog"]');
        expect(await page.$eval('[role="alertdialog"]', (e) => e.textContent)).toContain(
          "Canvas could not be encoded",
        );
        expect(
          await page.evaluate(() =>
            (window as unknown as { pdfCloneCount: () => number }).pdfCloneCount(),
          ),
        ).toBe(1);
        expect(await page.$('body > [aria-hidden="true"][style*="-99999px"]')).toBeNull();
        await page.keyboard.press("Escape");
        await page.waitForSelector('[role="alertdialog"]', { hidden: true });
        expect(
          await page.evaluate(() => document.activeElement?.hasAttribute("data-export-pdf")),
        ).toBe(true);
        const directory = mkdtempSync(join(tmpdir(), "cloakresume-export-retry-"));
        try {
          const cdp = await page.createCDPSession();
          await cdp.send("Browser.setDownloadBehavior", {
            behavior: "allowAndName",
            browserContextId: context.id,
            downloadPath: directory,
            eventsEnabled: true,
          });
          const done = new Promise<string>((resolve) =>
            cdp.on("Browser.downloadProgress", (e) => {
              if (e.state === "completed") resolve(e.guid);
            }),
          );
          await page.click(action);
          const guid = await done;
          expect(readFileSync(join(directory, guid)).subarray(0, 5).toString()).toBe("%PDF-");
          await page.waitForFunction(() =>
            [...document.querySelectorAll('[role="status"]')].some(
              (e) => e.textContent === "PDF download started.",
            ),
          );
          expect(await size()).toEqual(before);
          expect(
            await page.evaluate(() =>
              (window as unknown as { pdfCloneCount: () => number }).pdfCloneCount(),
            ),
          ).toBe(2);
        } finally {
          rmSync(directory, { recursive: true, force: true });
        }
      },
    );

    it("Options native file cancellation, invalid data, replacement cancellation and same-file retry preserve the draft", async () => {
      await openDraft(undefined, {}, 390, true);
      const directory = mkdtempSync(join(tmpdir(), "cloakresume-options-file-"));
      const good = join(directory, "saved.json"),
        bad = join(directory, "broken.json");
      writeFileSync(
        good,
        JSON.stringify({
          kind: "cloakresume.v1",
          templateId: "classic-sidebar",
          primary: "#123456",
          paperSize: "letter",
          jobDescription: "Imported requirements",
          resume: { profile: { name: "Imported Person", summary: "Imported summary" } },
        }),
      );
      writeFileSync(bad, "invalid");
      const choose = async (path?: string) => {
        const waiting = page.waitForFileChooser();
        await page.click('.resume-options [aria-label="Load from file"]');
        const picker = await waiting;
        if (path) await picker.accept([path]);
        else await picker.cancel();
      };
      try {
        await page.click('[aria-label="More actions"]');
        await choose();
        expect(await page.$(".resume-options")).not.toBeNull();
        expect((await savedResume()).profile.summary).toBe("Draft for audit");
        await choose(bad);
        await page.waitForSelector('[role="alertdialog"]');
        await page.keyboard.press("Escape");
        await page.waitForSelector('[role="alertdialog"]', { hidden: true });
        expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
          "More actions",
        );
        await page.click('[aria-label="More actions"]');
        await choose(good);
        await page.waitForSelector('[role="dialog"]');
        await clickText("Cancel", '[role="dialog"]');
        expect((await savedResume()).profile.summary).toBe("Draft for audit");
        await page.click('[aria-label="More actions"]');
        await choose(good);
        await clickText("Replace draft", '[role="dialog"]');
        await page.waitForFunction(
          () =>
            document.querySelector<HTMLInputElement>('input[name="profile-name"]')?.value ===
            "Imported Person",
        );
        expect((await savedResume()).profile.summary).toBe("Imported summary");
        expect(
          await page.$eval('input[name="resume-file"]', (e) => (e as HTMLInputElement).value),
        ).toBe("");
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });

    it("Options traps keyboard focus, scrolls every command into view and supports swipe cancellation/dismissal", async () => {
      await openDraft(undefined, {}, 390, true);
      await page.setViewport({ width: 390, height: 568, hasTouch: true });
      await page.click('[aria-label="More actions"]');
      await page.waitForFunction(
        () => document.activeElement?.getAttribute("aria-label") === "Close actions",
      );
      await page.keyboard.down("Shift");
      await page.keyboard.press("Tab");
      await page.keyboard.up("Shift");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Load from file",
      );
      const visible = await page.evaluate(() => {
        const e = document.activeElement!,
          a = e.getBoundingClientRect(),
          b = document.querySelector(".resume-options-body")!.getBoundingClientRect();
        return a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
      });
      expect(visible).toBe(true);
      const ringFits = await page.evaluate(() => {
        const e = document.activeElement!,
          r = e.getBoundingClientRect(),
          s = getComputedStyle(e);
        const b = document.querySelector(".resume-options-body")!,
          br = b.getBoundingClientRect();
        const outset = parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth);
        return r.left - outset >= br.left && r.right + outset <= br.left + b.clientWidth;
      });
      expect(ringFits).toBe(true);
      for (const theme of ["light", "dark"]) {
        await page.emulateMediaFeatures([
          { name: "prefers-color-scheme", value: theme },
          { name: "prefers-reduced-motion", value: "reduce" },
        ]);
        const focus = await page.evaluate(() => {
          const probe = document.createElement("span");
          probe.style.color = "var(--air-accent)";
          document.body.append(probe);
          const expected = getComputedStyle(probe).color,
            actual = getComputedStyle(document.activeElement!).outlineColor;
          probe.remove();
          return { expected, actual };
        });
        expect(focus.actual).toBe(focus.expected);
      }
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Close actions",
      );
      const handle = ".resume-options .resume-sheet-handle";
      const cancelBox = (await (await page.$(handle))!.boundingBox())!;
      const cancelCdp = await page.createCDPSession();
      await cancelCdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [
          { x: cancelBox.x + cancelBox.width / 2, y: cancelBox.y + cancelBox.height / 2 },
        ],
      });
      await cancelCdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
      expect(await page.$(".resume-options")).not.toBeNull();
      const box = (await (await page.$(handle))!.boundingBox())!,
        cdp = await page.createCDPSession();
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 + 140 }],
      });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForSelector(".resume-options", { hidden: true });
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "More actions",
      );
    });

    it("Options recovers from a JSON save failure without discarding the draft", async () => {
      await openDraft(undefined, {}, 390, true);
      await page.click('[aria-label="More actions"]');
      await page.evaluate(() => {
        URL.createObjectURL = () => {
          throw new Error("Downloads unavailable");
        };
      });
      await clickText("Save to file", ".resume-options");
      await page.waitForSelector('[role="alertdialog"]');
      expect(await page.$eval('[role="alertdialog"]', (e) => e.textContent)).toContain(
        "Downloads unavailable",
      );
      await page.keyboard.press("Escape");
      await page.waitForSelector('[role="alertdialog"]', { hidden: true });
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "More actions",
      );
      expect((await savedResume()).profile.summary).toBe("Draft for audit");
    });

    it("cancels New without clearing work and imports a saved document with all settings", async () => {
      await openDraft();
      await page.click('button[aria-label="Start a new blank resume"]');
      await clickText("Cancel", '[role="dialog"]');
      expect((await savedResume()).profile.summary).toBe("Draft for audit");
      await page.evaluate(() => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File(
            [
              JSON.stringify({
                kind: "cloakresume.v1",
                templateId: "classic-sidebar",
                paperSize: "letter",
                primary: "#112233",
                jobDescription: "Imported requirements",
                resume: {
                  profile: { name: "Imported Person", summary: "Imported summary" },
                  quickStats: [{ id: "stat", value: "42", label: "Projects" }],
                },
              }),
            ],
            "import.json",
            { type: "application/json" },
          ),
        );
        const input = document.querySelector<HTMLInputElement>('input[name="resume-file"]')!;
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.waitForSelector('[role="dialog"]', { visible: true });
      expect((await savedResume()).profile.summary).toBe("Draft for audit");
      await clickText("Replace draft", '[role="dialog"]');
      await page.waitForFunction(
        () =>
          document.querySelector<HTMLInputElement>('input[name="profile-name"]')?.value ===
          "Imported Person",
      );
      const saved = await page.evaluate(() => {
        window.dispatchEvent(new Event("pagehide"));
        return JSON.parse(localStorage.getItem("cloakresume:v1")!);
      });
      expect(saved).toMatchObject({
        templateId: "classic-sidebar",
        paperSize: "letter",
        primary: "#112233",
        jobDescription: "Imported requirements",
        activeSection: "profile",
        resume: { quickStats: [{ id: "stat", value: "42", label: "Projects" }] },
      });
      await page.evaluate(() => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(["invalid"], "broken.json", { type: "application/json" }));
        const input = document.querySelector<HTMLInputElement>('input[name="resume-file"]')!;
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.waitForSelector('[role="alertdialog"]', { visible: true });
      expect((await savedResume()).profile.name).toBe("Imported Person");
    });

    it("downloads a JSON save with the document and selected settings", async () => {
      await openDraft(undefined, {
        templateId: "classic-sidebar",
        paperSize: "letter",
        primary: "#123456",
        jobDescription: "Saved job requirements",
      });
      const downloadPath = mkdtempSync(join(tmpdir(), "cloakresume-save-test-"));
      const client = await browser.target().createCDPSession();
      await client.send("Browser.setDownloadBehavior", {
        behavior: "allowAndName",
        browserContextId: context.id,
        downloadPath,
        eventsEnabled: true,
      });
      try {
        const completed = new Promise<string>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error("Save download did not complete")),
            10_000,
          );
          client.on("Browser.downloadProgress", (event) => {
            if (event.state === "completed") {
              clearTimeout(timer);
              resolve(event.guid);
            } else if (event.state === "canceled") {
              clearTimeout(timer);
              reject(new Error("Save download canceled"));
            }
          });
        });
        await page.click('button[aria-label="Save resume data as JSON file"]');
        const guid = await completed;
        const saved = JSON.parse(readFileSync(join(downloadPath, guid), "utf8"));
        expect(saved).toMatchObject({
          kind: "cloakresume.v1",
          templateId: "classic-sidebar",
          paperSize: "letter",
          primary: "#123456",
          jobDescription: "Saved job requirements",
          resume: { profile: { summary: "Draft for audit" } },
        });
        expect(Number.isFinite(Date.parse(saved.savedAt))).toBe(true);
      } finally {
        await client.send("Browser.setDownloadBehavior", {
          behavior: "default",
          browserContextId: context.id,
        });
        await client.detach();
        rmSync(downloadPath, { recursive: true, force: true });
      }
    }, 15_000);

    it.each([320, 390, 768, 1024, 1280, 1440])(
      "links and marks requirement evidence with keyboard and touch layouts at %spx",
      async (width) => {
        page.setDefaultTimeout(5000);
        const reportRequests: string[] = [];
        page.on("request", (req) => {
          if (req.url().includes("harper_wasm")) reportRequests.push(req.url());
        });
        await openDraft(
          {
            ...blankResume,
            profile: {
              ...blankResume.profile,
              summary: "Started a pantry initiative that fed 200 local families.",
            },
          },
          { activeSection: "jd", jobDescription: "Food distribution\nJava" },
          width,
          width <= 1024,
        );
        await page.select('select[name="document-language"]', "Spanish");
        const openRequirements = async () => {
          await page.locator(".cr-editor-panel .air-button--primary").click();
          await page.locator('[role="tab"][id$="tab-keywords"]').click();
        };
        await openRequirements();
        const evidenceButton = 'button[aria-label="Review evidence for Food distribution"]';
        await page.waitForSelector(evidenceButton, { visible: true });
        await page.focus(evidenceButton);
        await page.keyboard.press("Enter");
        await page.keyboard.press("Tab");
        expect(
          await page.$eval(
            'select[name="requirement-evidence"]',
            (el) => el === document.activeElement,
          ),
        ).toBe(true);
        await page.select('select[name="requirement-evidence"]', "0");
        await page.waitForFunction(() =>
          document
            .querySelector(".resume-review-requirements")
            ?.textContent?.includes("Linked by you"),
        );
        await page.locator('button[aria-label="Review evidence for Java"]').click();
        await page.select('select[name="requirement-evidence"]', "gap");
        for (const theme of ["light", "dark"]) {
          await page.emulateMediaFeatures([
            { name: "prefers-color-scheme", value: theme },
            { name: "prefers-reduced-motion", value: "reduce" },
          ]);
          expect(
            await page.$eval(".resume-review-body", (el) => el.scrollWidth <= el.clientWidth + 1),
          ).toBe(true);
        }
        expect(reportRequests).toHaveLength(0);
        await page.locator('button[aria-label="Close ATS review"]').click();
        expect((await savedResume()).review).toMatchObject({
          language: "es",
          decisions: [{ requirement: "food distribution" }, { requirement: "java" }],
        });
        await resumeEditing();
        await openRequirements();
        expect(await page.$eval(".resume-review-requirements", (el) => el.textContent)).toContain(
          "Marked as a gap",
        );
        expect(await page.$eval(".resume-review-requirements", (el) => el.textContent)).toContain(
          "Started a pantry initiative",
        );
      },
    );

    it("checks UK and US spelling with the chosen dialect and clears stale writing results", async () => {
      const summary =
        "I improved the colour contrast of our organisation's website to make navigation easier for people who rely on clear labels and strong visual cues.";
      await openDraft(
        { ...blankResume, profile: { ...blankResume.profile, summary } },
        { activeSection: "jd" },
      );
      await page.locator(".cr-editor-panel .air-button--primary").click();
      await page.waitForSelector(".resume-review time");
      await page.locator('[role="tab"][id$="tab-insights"]').click();
      const findings = ".resume-review-findings";
      expect(await page.$eval(findings, (el) => el.textContent)).toContain("colour");
      await page.select('.resume-review select[name="document-language"]', "English (UK)");
      await page.waitForSelector(".resume-review time");
      expect(await page.$(findings)).toBeNull();
      await page.select('.resume-review select[name="document-language"]', "Spanish");
      expect(await page.$(".resume-review time")).toBeNull();
      expect(await page.$('[aria-label="Re-scan"]')).toBeNull();
      expect(await page.$eval(".resume-review-scores", (el) => el.textContent)).toContain(
        "English only",
      );
    }, 30_000);

    it("returns from mobile preview to the job description editor through ATS keywords", async () => {
      await openDraft();
      await page.setViewport({ width: 390, height: 900 });
      await page.locator('button[aria-label="Show preview"]').click();
      await page.locator('button[aria-label="More actions"]').click();
      await clickText("Scan résumé", '[role="dialog"]');
      await page.waitForSelector('[role="tab"][id$="tab-keywords"]', { visible: true });
      await page.setViewport({ width: 320, height: 900 });
      await page.locator('[role="tab"][id$="tab-parse"]').click();
      await page.waitForSelector('[role="tabpanel"][id$="panel-parse"] h3', { visible: true });
      const captionClipped = await page.$eval('[role="tabpanel"][id$="panel-parse"]', (panel) => {
        const bounds = panel.getBoundingClientRect();
        const heading = panel.querySelector("section > div")!;
        const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
        const clipped: string[] = [];
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (!node.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          if (
            [...range.getClientRects()].some(
              (rect) => rect.left < bounds.left - 1 || rect.right > bounds.right + 1,
            )
          )
            clipped.push(node.textContent);
        }
        return clipped;
      });
      expect(captionClipped).toEqual([]);
      await page.locator('[role="tab"][id$="tab-keywords"]').click();
      await clickText("Open JD editor", '[role="dialog"]');
      await page.waitForSelector('textarea[name="target-job-description"]', { visible: true });
      expect(await page.$('button[aria-label="Show preview"]')).not.toBeNull();
      expect(await page.$('button[aria-label="Show editor"]')).toBeNull();
      await page.type(
        'textarea[name="target-job-description"]',
        "Kubernetes TypeScript leadership",
      );
      expect(
        await page.$eval('textarea[name="target-job-description"]', (element) => ({
          value: (element as HTMLTextAreaElement).value,
          focused: document.activeElement === element,
        })),
      ).toEqual({ value: "Kubernetes TypeScript leadership", focused: true });
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      expect(
        await page.evaluate(
          () => JSON.parse(localStorage.getItem("cloakresume:v1")!).jobDescription,
        ),
      ).toBe("Kubernetes TypeScript leadership");
    }, 20_000);

    it("recovers malformed stored settings and nested resume rows", async () => {
      await openDraft(
        {
          profile: { summary: "Recovered", name: null },
          experience: [null, { bullets: 42 }],
          projects: [null, {}],
        },
        { templateId: "constructor", activeSection: "removed-section", primary: "invalid" },
      );
      expect(
        await page.$eval(
          'textarea[aria-label="Professional summary"]',
          (element) => (element as HTMLTextAreaElement).value,
        ),
      ).toBe("Recovered");
      await page.waitForSelector('.resume-root[data-template-ready="true"] .resume-page');
      expect(await page.$eval(".resume-page", (element) => element.textContent)).toContain(
        "Recovered",
      );
    });

    it("flushes the last keystroke when reloading before the autosave delay", async () => {
      await openDraft();
      await page.type('input[name="profile-name"]', " immediate edit");
      const expected = await page.$eval(
        'input[name="profile-name"]',
        (element) => (element as HTMLInputElement).value,
      );
      await resumeEditing();
      expect(
        await page.$eval(
          'input[name="profile-name"]',
          (element) => (element as HTMLInputElement).value,
        ),
      ).toBe(expected);
    });

    it("keeps every character during rapid typing without a render update loop", async () => {
      await openDraft();
      const text =
        "I designed systems that process data and help teams improve their work. ".repeat(5);
      const selector = 'textarea[aria-label="Professional summary"]';
      await page.$eval(selector, (element) => {
        const field = element as HTMLTextAreaElement;
        field.focus();
        field.select();
      });
      await page.keyboard.type(text);
      expect(await page.$eval(selector, (element) => (element as HTMLTextAreaElement).value)).toBe(
        text,
      );
    });

    it("shows a useful error when local storage cannot save the draft", async () => {
      await openDraft();
      await page.evaluate(() => {
        const original = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")!;
        window.addEventListener(
          "restore-storage",
          () => {
            Object.defineProperty(Storage.prototype, "setItem", original);
          },
          { once: true },
        );
        Storage.prototype.setItem = () => {
          throw new DOMException("Quota full", "QuotaExceededError");
        };
      });
      try {
        await page.type('input[name="profile-name"]', " still editable");
        await page.waitForFunction(() =>
          document.querySelector('[role="alertdialog"]')?.textContent?.includes("Draft not saved"),
        );
        expect(
          await page.$eval('[role="alertdialog"]', (element) => element.textContent),
        ).toContain("download a JSON copy");
      } finally {
        await page.evaluate(() => {
          window.dispatchEvent(new Event("restore-storage"));
          window.dispatchEvent(new Event("pagehide"));
        });
      }
    });

    it("rejects oversized and invalid photo files without changing the existing draft", async () => {
      await openDraft();
      await page.evaluate(() => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([new Uint8Array(2 * 1024 * 1024 + 1)], "huge.png", { type: "image/png" }),
        );
        const input = document.querySelector<HTMLInputElement>('input[name="profile-photo"]')!;
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.waitForFunction(() =>
        document.querySelector('[role="alert"]')?.textContent?.includes("exceeds 2 MB"),
      );
      await page.evaluate(() => {
        const transfer = new DataTransfer();
        transfer.items.add(new File(["Not an image"], "broken.png", { type: "image/png" }));
        const input = document.querySelector<HTMLInputElement>('input[name="profile-photo"]')!;
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.waitForFunction(() =>
        document.querySelector('[role="alert"]')?.textContent?.includes("could not be opened"),
      );
      expect(await page.$('.cr-editor-panel img[alt$="portrait"]')).toBeNull();
    });

    it("keeps newer profile edits when a photo finishes loading", async () => {
      await openDraft();
      await page.evaluate(() => {
        const Reader = window.FileReader;
        window.FileReader = class extends Reader {
          override readAsDataURL(file: Blob) {
            window.addEventListener("finish-photo-read", () => super.readAsDataURL(file), {
              once: true,
            });
          }
        };
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const bytes = Uint8Array.from(atob(canvas.toDataURL("image/png").split(",")[1]), (char) =>
          char.charCodeAt(0),
        );
        const transfer = new DataTransfer();
        transfer.items.add(new File([bytes], "photo.png", { type: "image/png" }));
        const input = document.querySelector<HTMLInputElement>('input[name="profile-photo"]')!;
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await page.type('input[name="profile-name"]', " Edited during upload");
      const expected = await page.$eval(
        'input[name="profile-name"]',
        (element) => (element as HTMLInputElement).value,
      );
      await page.evaluate(() => window.dispatchEvent(new Event("finish-photo-read")));
      await page.waitForSelector('.cr-editor-panel img[alt$="portrait"]');
      expect(
        await page.$eval(
          'input[name="profile-name"]',
          (element) => (element as HTMLInputElement).value,
        ),
      ).toBe(expected);
      await resumeEditing();
      expect(
        await page.$eval(
          'input[name="profile-name"]',
          (element) => (element as HTMLInputElement).value,
        ),
      ).toBe(expected);
      expect(await page.$('.cr-editor-panel img[alt$="portrait"]')).not.toBeNull();
    });

    it("offers to resume a draft containing only a job description", async () => {
      await openDraft(blankResume, {
        jobDescription: "We need an engineer to build reliable systems.",
      });
      expect(await page.$(".cr-editor-panel")).not.toBeNull();
    });

    async function scanWritingHints() {
      await page.click('button[aria-label="Scan résumé for ATS and writing issues"]');
      await page.waitForSelector(".cr-editor-panel .resume-hint-trigger");
      await page.click('button[aria-label="Close ATS review"]');
      await page.waitForSelector('button[aria-label="Close ATS review"]', { hidden: true });
    }

    const hintText =
      "I designed **teh** reliable system and helped teh team build useful tools. We work on quality software and support our customers every day.";
    for (const [section, fieldId] of [
      ["profile", "profile.summary"],
      ["experience", "experience.0.bullets.0"],
      ["projects", "projects.0.description"],
      ["projects", "projects.0.roles.0"],
      ["awards", "awards.0.detail"],
      ["custom", "custom.0.bullets.0"],
    ]) {
      it(`applies writing hints in ${fieldId} without changing rich text or later occurrences`, async () => {
        await openDraft(
          {
            ...blankResume,
            profile: { ...blankResume.profile, summary: hintText },
            experience: [
              {
                id: "role",
                title: "Engineer",
                company: "Team",
                location: "",
                start: "2020",
                end: "Present",
                bullets: [hintText],
              },
            ],
            projects: [
              {
                id: "project",
                name: "Project",
                description: hintText,
                roles: [hintText],
                stack: [],
              },
            ],
            awards: [{ id: "award", title: "Award", year: "2020", detail: hintText }],
            custom: [{ id: "custom", header: "Volunteering", bullets: [hintText] }],
          },
          { activeSection: section },
        );
        await scanWritingHints();
        const field = `[data-field-id="${fieldId}"]`;
        const trigger = `${field} + .resume-hint-trigger`;
        const before = await savedResume();
        await page.locator(trigger).click();
        await page.waitForSelector(".resume-hint-popover:focus");
        expect(await savedResume()).toEqual(before);
        await page.click('.resume-hint-actions button[aria-label="Replace “teh” with “the”"]');
        await page.waitForSelector(".resume-hint-popover", { hidden: true });
        expect(
          await page.$eval(field, (element) => ({
            value: (element as HTMLInputElement).value,
            focused: element === document.activeElement,
          })),
        ).toEqual({ value: hintText.replace("teh", "the"), focused: true });
        await page.waitForSelector(trigger);
        expect(await page.$(".resume-hint-popover")).toBeNull();
        await resumeEditing();
        expect(await page.$eval(field, (element) => (element as HTMLInputElement).value)).toBe(
          hintText.replace("teh", "the"),
        );
      });
    }

    it("keeps hint keyboard traversal, touch dismissal and disappearing-trigger focus predictable", async () => {
      await openDraft(
        {
          ...blankResume,
          profile: {
            ...blankResume.profile,
            summary: hintText.replace("helped teh", "helped the"),
          },
        },
        {},
        1440,
        true,
      );
      await scanWritingHints();
      const trigger = '[data-field-id="profile.summary"] + .resume-hint-trigger';
      await page.locator(trigger).click();
      await page.waitForSelector(".resume-hint-popover:focus");
      await page.keyboard.press("Tab");
      expect(
        await page.$eval(
          'button[aria-label="Close writing hints"]',
          (element) => element === document.activeElement,
        ),
      ).toBe(true);
      await page.keyboard.down("Shift");
      await page.keyboard.press("Tab");
      await page.keyboard.up("Shift");
      expect(await page.$(".resume-hint-popover")).toBeNull();
      expect(await page.$eval(trigger, (element) => element === document.activeElement)).toBe(true);
      await page.keyboard.press("Enter");
      await page.waitForSelector(".resume-hint-popover:focus");
      await page.keyboard.press("Escape");
      expect(await page.$(".resume-hint-popover")).toBeNull();
      expect(await page.$eval(trigger, (element) => element === document.activeElement)).toBe(true);
      await page.locator(trigger).click();
      await page.waitForSelector(".resume-hint-popover:focus");
      await page.$eval(".resume-hint-popover", (element) =>
        element
          .querySelectorAll<HTMLButtonElement>("button")
          .item(element.querySelectorAll("button").length - 1)
          .focus(),
      );
      await page.keyboard.press("Tab");
      expect(await page.$(".resume-hint-popover")).toBeNull();
      expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("BODY");
      await page.locator(trigger).click();
      await page.waitForSelector(".resume-hint-popover:focus");
      await page.$eval('[data-field-id="profile.summary"]', (element) => {
        element.dispatchEvent(
          new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }),
        );
        (element as HTMLTextAreaElement).focus();
      });
      expect(await page.$(".resume-hint-popover")).toBeNull();
      await page.locator(trigger).click();
      await page.waitForSelector(".resume-hint-popover:focus");
      expect(
        await page.$$eval(".resume-hint-popover button", (elements) =>
          elements.every((element) => element.getBoundingClientRect().height >= 44),
        ),
      ).toBe(true);
      await page.click('.resume-hint-actions button[aria-label="Replace “teh” with “the”"]');
      await page.waitForSelector(trigger, { hidden: true });
      expect(
        await page.$eval(
          '[data-field-id="profile.summary"]',
          (element) => element === document.activeElement,
        ),
      ).toBe(true);
      expect(await page.$(".resume-hint-popover")).toBeNull();
    });

    it("jumps from a writing review to the named field and leaves Target JD outside the hint scan", async () => {
      await openDraft(
        { ...blankResume, custom: [{ id: "custom", header: "Volunteering", bullets: [hintText] }] },
        { jobDescription: hintText },
      );
      await page.click('button[aria-label="Scan résumé for ATS and writing issues"]');
      await page.waitForSelector('[role="tab"][id$="tab-insights"]');
      await page.click('[role="tab"][id$="tab-insights"]');
      await page.waitForSelector('button[aria-label="Jump to Volunteering · bullet 1"]');
      await page.click('button[aria-label="Jump to Volunteering · bullet 1"]');
      await page.waitForSelector('[data-field-id="custom.0.bullets.0"]:focus');
      await page.locator('[data-field-id="custom.0.bullets.0"] + .resume-hint-trigger').click();
      await page.waitForSelector(".resume-hint-popover:focus");
      await page.click('button[aria-label="Close writing hints"]');
      expect(
        await page.$eval(
          '[data-field-id="custom.0.bullets.0"] + .resume-hint-trigger',
          (element) => element === document.activeElement,
        ),
      ).toBe(true);
      await page.click('.resume-section-link[aria-label="Target JD"]');
      await page.waitForSelector('textarea[name="target-job-description"]');
      expect(await page.$(".cr-editor-panel .resume-hint-trigger")).toBeNull();
      expect(
        await page.$eval(
          'textarea[name="target-job-description"]',
          (element) => (element as HTMLTextAreaElement).value,
        ),
      ).toBe(hintText);
    });

    it.each(["known", "unknown", "encoded"])(
      "reports honest %s engine progress and completion while surviving close/reopen",
      async (mode) => {
        await page.evaluateOnNewDocument((mode) => {
          const original = window.fetch;
          let requests = 0;
          window.fetch = async (...args) => {
            const response = await original(...args);
            const requestUrl = args[0] instanceof Request ? args[0].url : args[0].toString();
            if (!requestUrl.includes(".wasm")) return response;
            requests++;
            const bytes = new Uint8Array(await response.arrayBuffer());
            const split = Math.floor(bytes.length / 4);
            const headers = new Headers({ "content-type": "application/wasm" });
            if (mode !== "unknown") headers.set("content-length", String(bytes.length));
            if (mode === "encoded") headers.set("content-encoding", "gzip");
            const stream = new ReadableStream({
              start(controller) {
                controller.enqueue(bytes.slice(0, split));
                Object.assign(window, {
                  reviewEngineRequests: requests,
                  releaseReviewEngine: () => {
                    controller.enqueue(bytes.slice(split));
                    controller.close();
                  },
                });
              },
            });
            return new Response(stream, { headers });
          };
        }, mode);
        await openDraft({
          ...blankResume,
          profile: {
            ...blankResume.profile,
            summary:
              "I designed teh reliable system and helped teh team build useful tools. We work on quality software and support our customers every day.",
          },
        });
        const opener = 'button[aria-label="Scan résumé for ATS and writing issues"]';
        await page.click(opener);
        await page.waitForFunction(() => "releaseReviewEngine" in window);
        await page.waitForSelector('.resume-review-progress [role="progressbar"]');
        if (mode === "known")
          await page.waitForSelector(
            '.resume-review-progress [role="progressbar"][aria-valuenow="25"]',
          );
        else {
          expect(
            await page.$('.resume-review-progress [role="progressbar"][aria-valuenow]'),
          ).toBeNull();
          expect(await page.$('.resume-review-progress [role="progressbar"] > span')).toBeNull();
        }
        expect(await page.$(".resume-review time")).toBeNull();
        await page.click('button[aria-label="Scanning résumé"]');
        expect(
          await page.$('button[aria-label="Scanning résumé"][aria-disabled="true"]'),
        ).not.toBeNull();
        await page.keyboard.press("Escape");
        await page.waitForSelector(`${opener}:focus`);
        await page.click(opener);
        await page.waitForSelector('button[aria-label="Close ATS review"]:focus');
        const releasedAt = await page.evaluate(() => {
          const target = window as unknown as {
            releaseReviewEngine: () => void;
            reviewEngineRequests: number;
          };
          if (target.reviewEngineRequests !== 1) throw new Error("Duplicate engine request");
          const now = Date.now();
          target.releaseReviewEngine();
          return now;
        });
        await page.waitForSelector(".resume-review time", { timeout: 30_000 });
        expect(
          await page.$eval(".resume-review time", (el) => Date.parse(el.getAttribute("datetime")!)),
        ).toBeGreaterThanOrEqual(releasedAt);
        expect(await page.$('button[aria-label="Close ATS review"]:focus')).not.toBeNull();
        expect(await page.$eval('.resume-review [role="status"]', (el) => el.textContent)).toBe(
          "Review complete",
        );
        const size = await page.$eval('button[aria-label="Re-scan"]', (el) => ({
          w: el.getBoundingClientRect().width,
          h: el.getBoundingClientRect().height,
        }));
        await page.click('button[aria-label="Re-scan"]');
        await page.waitForSelector('button[aria-label="Re-scan"]:focus');
        expect(
          await page.$eval('button[aria-label="Re-scan"]', (el) => ({
            w: el.getBoundingClientRect().width,
            h: el.getBoundingClientRect().height,
          })),
        ).toEqual(size);
      },
      40_000,
    );

    it("restores review focus to current chrome before a media-query notification arrives", async () => {
      await page.evaluateOnNewDocument(() => {
        // Hold media-query notifications while the native matches value still
        // changes. A modal close render must read that current value directly.
        MediaQueryList.prototype.addEventListener = () => {};
      });
      await openDraft();
      await page.click('[aria-label="Scan résumé for ATS and writing issues"]');
      await page.waitForSelector('[aria-label="Close ATS review"]:focus');
      await page.setViewport({ width: 390, height: 844 });
      await page.keyboard.press("Escape");
      await page.waitForSelector('[aria-label="More actions"]:focus');
      expect(await page.$('[aria-label="Scan résumé for ATS and writing issues"]')).toBeNull();
      expect(await page.$eval("#app", (e) => (e as HTMLElement).inert)).toBe(false);
    });

    it("keeps review tab keyboard navigation and focus through compact reflow", async () => {
      await openDraft(
        { ...blankResume, profile: { ...blankResume.profile, summary: "Built TypeScript tools." } },
        { jobDescription: "TypeScript React Kubernetes" },
      );
      await page.click('button[aria-label="Scan résumé for ATS and writing issues"]');
      await page.waitForSelector('[role="tab"]', { timeout: 30_000 });
      await page.click('[role="tab"][id$="tab-overview"]');
      for (const [key, tab] of [
        ["ArrowRight", "keywords"],
        ["End", "parse"],
        ["ArrowRight", "overview"],
        ["ArrowLeft", "parse"],
        ["Home", "overview"],
        ["ArrowDown", "keywords"],
      ]) {
        await page.keyboard.press(key as import("puppeteer-core").KeyInput);
        await page.waitForSelector(`[role="tab"][id$="tab-${tab}"][aria-selected="true"]:focus`);
        expect(await page.$$('[role="tab"][tabindex="0"]')).toHaveLength(1);
      }
      await page.setViewport({ width: 390, height: 844 });
      expect(
        await page.$('[role="tab"][id$="tab-keywords"][aria-selected="true"]:focus'),
      ).not.toBeNull();
      expect(
        await page.$$eval('[role="tabpanel"]:not([hidden]) h4', (els) =>
          els.map((el) => el.textContent),
        ),
      ).toContain("TypeScript");
      await page.keyboard.press("End");
      await page.keyboard.press("Tab");
      expect(await page.$('[role="tabpanel"]:not([hidden]):focus')).not.toBeNull();
      expect(
        await page.$eval('[role="tabpanel"]:not([hidden]) pre', (el) => el.textContent),
      ).toContain("Built TypeScript tools.");
      await page.keyboard.press("Escape");
      await page.waitForSelector('[aria-label="More actions"]:focus');
      await page.click('[aria-label="More actions"]');
      await clickText("Scan résumé", '[role="dialog"]');
      await page.waitForSelector('[role="tab"][id$="tab-overview"][aria-selected="true"]');
      await page.keyboard.press("Escape");
      await page.waitForSelector('[aria-label="More actions"]:focus');
    }, 40_000);

    it("cancels a review handle drag and dismisses with the compact swipe alternative", async () => {
      await openDraft(undefined, {}, 390, true);
      await page.click('[aria-label="More actions"]');
      await clickText("Scan résumé", '[role="dialog"]');
      await page.waitForSelector(".resume-review");
      const handle = ".resume-review .resume-sheet-handle";
      await page.$eval(handle, (el) => {
        const target = el as HTMLElement;
        const capture = target.setPointerCapture.bind(target);
        target.setPointerCapture = () => {};
        const event = (type: string, y: number) =>
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              pointerId: 1,
              isPrimary: true,
              button: 0,
              clientY: y,
            }),
          );
        event("pointerdown", 50);
        event("pointermove", 100);
        event("pointercancel", 100);
        target.setPointerCapture = capture;
      });
      await page.waitForFunction(
        () => (document.querySelector(".resume-review") as HTMLElement).style.transform === "",
      );
      expect(await page.$(".resume-review")).not.toBeNull();
      const box = (await (await page.$(handle))!.boundingBox())!;
      const cdp = await page.createCDPSession();
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
      });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 + 140 }],
      });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForSelector(".resume-review", { hidden: true });
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "More actions",
      );
    });

    it("resumes the review after a nested save-failure notice closes", async () => {
      await openDraft();
      await page.evaluate(() => {
        const original = Object.getOwnPropertyDescriptor(Storage.prototype, "setItem")!;
        window.addEventListener(
          "restore-storage",
          () => Object.defineProperty(Storage.prototype, "setItem", original),
          { once: true },
        );
        Storage.prototype.setItem = () => {
          throw new DOMException("Quota full", "QuotaExceededError");
        };
      });
      try {
        await page.type('input[name="profile-name"]', " edit");
        await page.click('button[aria-label="Scan résumé for ATS and writing issues"]');
        await page.waitForSelector('[role="alertdialog"]', { visible: true });
        await page.keyboard.press("Escape");
        await page.waitForSelector('[role="alertdialog"]', { hidden: true });
        expect(await page.$(".resume-review")).not.toBeNull();
        await page.keyboard.press("Tab");
        expect(await page.evaluate(() => !!document.activeElement?.closest(".resume-review"))).toBe(
          true,
        );
        await page.keyboard.press("Escape");
        await page.waitForSelector(
          'button[aria-label="Scan résumé for ATS and writing issues"]:focus',
        );
      } finally {
        await page.evaluate(() => {
          window.dispatchEvent(new Event("restore-storage"));
          window.dispatchEvent(new Event("pagehide"));
        });
      }
    });

    it("keeps review dismissal and background isolation available during lazy loading", async () => {
      await openDraft();
      await page.setRequestInterception(true);
      let held: import("puppeteer-core").HTTPRequest | undefined;
      const intercept = (request: import("puppeteer-core").HTTPRequest) => {
        if (/AtsReviewContent[-.]/.test(request.url())) held = request;
        else void request.continue();
      };
      page.on("request", intercept);
      try {
        await page.click('button[aria-label="Scan résumé for ATS and writing issues"]');
        await page.waitForSelector('button[aria-label="Close ATS review"]:focus');
        expect(await page.$eval('[role="dialog"]', (el) => el.textContent)).toContain(
          "Loading the local review workspace",
        );
        expect(await page.$eval("#app", (el) => el.hasAttribute("inert"))).toBe(true);
        await page.keyboard.press("Tab");
        expect(await page.$('button[aria-label="Close ATS review"]:focus')).not.toBeNull();
        await page.keyboard.press("Escape");
        await page.waitForSelector(
          'button[aria-label="Scan résumé for ATS and writing issues"]:focus',
        );
        for (let attempts = 0; !held && attempts < 100; attempts++)
          await new Promise((resolve) => setTimeout(resolve, 20));
        expect(held).toBeDefined();
        await held!.continue();
        held = undefined;
        await page.waitForNetworkIdle();
        expect(await page.$('[role="dialog"]')).toBeNull();
        expect(await page.$eval("#app", (el) => el.hasAttribute("inert"))).toBe(false);
        await page.click('button[aria-label="Scan résumé for ATS and writing issues"]');
        await page.waitForSelector('[role="tab"]', { timeout: 30_000 });
      } finally {
        if (held) await held.continue();
        page.off("request", intercept);
        await page.setRequestInterception(false);
      }
    }, 40_000);

    it("scans edits made while the writing engine is still downloading", async () => {
      await openDraft();
      await page.setRequestInterception(true);
      let held: import("puppeteer-core").HTTPRequest | undefined;
      const intercept = (request: import("puppeteer-core").HTTPRequest) => {
        if (request.url().includes(".wasm")) held = request;
        else void request.continue();
      };
      page.on("request", intercept);
      try {
        await page.click('button[aria-label="Scan résumé for ATS and writing issues"]');
        await page.waitForSelector('button[aria-label="Close ATS review"]');
        await page.click('button[aria-label="Close ATS review"]');
        await page.waitForSelector('button[aria-label="Close ATS review"]', { hidden: true });
        const selector = 'textarea[aria-label="Professional summary"]';
        await page.$eval(selector, (element) => {
          (element as HTMLTextAreaElement).focus();
          (element as HTMLTextAreaElement).select();
        });
        await page.keyboard.type(
          "I designed teh reliable system and helped teh team build useful tools. We work on quality software and support our customers every day.",
        );
        // The handler receives the engine request asynchronously after the review opens.
        for (let attempts = 0; !held && attempts < 500; attempts++)
          await new Promise((resolve) => setTimeout(resolve, 20));
        expect(held).toBeDefined();
        expect(await page.$(".resume-hint-trigger")).toBeNull();
        await held!.continue();
        held = undefined;
        await page.waitForSelector('.cr-editor-panel button[aria-label*="writing hint"]', {
          timeout: 30_000,
        });
        expect(await page.$('[role="dialog"]')).toBeNull();
      } finally {
        if (held) await held.continue();
        page.off("request", intercept);
        await page.setRequestInterception(false);
      }
    }, 40_000);

    it("retries a failed writing-engine download instead of caching the failure", async () => {
      await openDraft({
        ...blankResume,
        profile: {
          ...blankResume.profile,
          summary:
            "I designed systems that process data and help teams improve their work. I also built reliable tools that make complex projects easier to deliver.",
        },
      });
      let failDownload = true;
      await page.setRequestInterception(true);
      const intercept = (request: import("puppeteer-core").HTTPRequest) => {
        void (failDownload && request.url().includes(".wasm")
          ? request.abort()
          : request.continue());
      };
      page.on("request", intercept);
      try {
        await page.click('button[aria-label="Scan résumé for ATS and writing issues"]');
        await page.waitForFunction(() =>
          document
            .querySelector('[role="alert"]')
            ?.textContent?.includes("Writing review could not finish"),
        );
        expect(
          await page.$eval('[role="dialog"] h3', (element) => element.textContent),
        ).not.toContain("on writing");
        expect(await page.$(".resume-hint-trigger")).toBeNull();
        failDownload = false;
        await page.click('button[aria-label="Re-scan"]');
        await page.waitForFunction(
          () => document.querySelector('[role="dialog"] h3')?.textContent?.includes("on writing"),
          { timeout: 30_000 },
        );
      } finally {
        page.off("request", intercept);
        await page.setRequestInterception(false);
      }
    }, 40_000);

    it.each(["classic-sidebar", "monograph", "compact-timeline"])(
      "keeps long education details and project lists inside %s pages",
      async (templateId) => {
        await openDraft(
          {
            ...blankResume,
            profile: {
              ...blankResume.profile,
              summary: "Printable project and education fixture.",
            },
            education: [
              {
                id: "education",
                degree: "Computer Science",
                school: "University",
                location: "",
                start: "2010",
                end: "2014",
                detail:
                  "Teaching assistant for operating systems, networks, and distributed computing. ".repeat(
                    8,
                  ),
              },
            ],
            projects: Array.from({ length: 8 }, (_, index) => ({
              id: `project-${index}`,
              name: `Project ${index}`,
              description:
                "Built tools that help teams deliver reliable systems and improve the quality of their daily work. ".repeat(
                  4,
                ),
              roles: ["Led the design and testing of the project with a team of four engineers."],
              stack: ["TypeScript"],
            })),
          },
          { templateId },
        );
        await page.waitForSelector('.resume-root[data-template-ready="true"] .resume-page');
        const clipped = await page.evaluate(async () => {
          await document.fonts.ready;
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          );
          const clipped: string[] = [];
          for (const sheet of document.querySelectorAll(".resume-root .resume-page")) {
            const bounds = sheet.getBoundingClientRect();
            const bottom = bounds.top + (bounds.width * 297) / 210;
            const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
              const node = walker.currentNode;
              if (!node.textContent?.trim() || node.parentElement?.closest("style,svg")) continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              if (
                [...range.getClientRects()].some(
                  (rect) =>
                    rect.width > 0 &&
                    (rect.bottom > bottom + 2 ||
                      rect.right > bounds.right + 2 ||
                      rect.left < bounds.left - 2),
                )
              )
                clipped.push(node.textContent);
            }
          }
          return clipped;
        });
        expect(clipped).toEqual([]);
        expect(
          await page.$$eval(".resume-root .resume-page", (pages) => pages.length),
        ).toBeGreaterThan(1);
      },
    );
  },
);
