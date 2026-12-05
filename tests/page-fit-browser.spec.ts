/// <reference types="node" />
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer, {
  type Browser,
  type BrowserContext,
  type ElementHandle,
  type Page,
} from "puppeteer-core";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";
import { createServer, preview, type PreviewServer, type ViteDevServer } from "vite-plus";
import { blankResume } from "../src/data/blankResume.ts";
import { TEMPLATE_LIST } from "../src/templates/index.ts";
import type { ResumeData } from "../src/types.ts";

const chrome =
  process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const panel = "#page-fit-dialog";
const rendered = '.resume-root[data-template-ready="true"] .resume-page';
const paragraph =
  "Coordinated the delivery schedule, reviewed the research with the service team and documented changes for the next release. ";
const draft: ResumeData = {
  ...blankResume,
  profile: { name: "Fit Test", title: "Coordinator", summary: "Community events and reporting." },
  experience: [
    {
      id: "work",
      title: "Coordinator",
      company: "Workshop",
      location: "",
      start: "2020",
      end: "Present",
      bullets: [
        "Pinned community achievement.",
        "Built a SQL report.",
        ...Array.from({ length: 24 }, (_, i) => `Project ${i + 1}. ${paragraph.repeat(4)}`),
      ],
    },
  ],
};

describe.skipIf(!existsSync(chrome))("page-limit workflows", () => {
  let browser: Browser,
    page: Page,
    context: BrowserContext,
    server: ViteDevServer | undefined,
    production: PreviewServer | undefined,
    url: string,
    cacheDir: string | undefined;
  const errors: string[] = [];
  beforeAll(async () => {
    if (process.env.CLOAKRESUME_BROWSER_BUILD === "production") {
      production = await preview({ preview: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
      url = production.resolvedUrls!.local[0];
    } else {
      cacheDir = mkdtempSync(join(tmpdir(), "fit-browser-"));
      server = await createServer({
        server: { host: "127.0.0.1", port: 0 },
        cacheDir,
        logLevel: "error",
      });
      await server.listen();
      url = server.resolvedUrls!.local[0];
    }
    browser = await puppeteer.launch({ headless: true, executablePath: chrome });
  }, 30_000);
  beforeEach(async () => {
    context = await browser.createBrowserContext();
    page = await context.newPage();
    page.setDefaultTimeout(6_000);
    page.on("pageerror", (error) => errors.push(String(error)));
    await page.setBypassServiceWorker(true);
    await page.setViewport({ width: 1440, height: 900 });
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await page.goto(url);
  }, 30_000);
  afterEach(async () => {
    await context?.close();
  });
  afterAll(async () => {
    await browser?.close();
    await server?.close();
    if (cacheDir) rmSync(cacheDir, { recursive: true, force: true });
    if (production)
      await new Promise<void>((resolve, reject) =>
        production!.httpServer.close((e) => (e ? reject(e) : resolve())),
      );
    expect(errors).toEqual([]);
  });
  async function clickText(selector: string, label: string, tab = page) {
    const handle = await tab.waitForFunction(
      (query, value) =>
        Array.from(document.querySelectorAll<HTMLButtonElement>(query)).find(
          (el) => el.textContent?.trim() === value && !el.disabled,
        ),
      {},
      selector,
      label,
    );
    const button = handle.asElement() as ElementHandle<HTMLButtonElement> | null;
    if (!button) throw new Error("Missing button " + label);
    await button.click();
    await handle.dispose();
  }
  async function resumeEditing() {
    await page.reload({ waitUntil: "load" });
    await page
      .locator("button")
      .filter((el) => el.textContent?.trim().startsWith("Resume editing") ?? false)
      .click();
    await page.waitForSelector(rendered);
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    });
  }
  async function seed(templateId: string, paperSize: string, resume = draft) {
    await page.evaluate(
      (input) => {
        window.dispatchEvent(new Event("pagehide"));
        localStorage.setItem("cloakresume:v1", JSON.stringify(input));
      },
      {
        resume,
        templateId,
        paperSize,
        primary: "#047857",
        activeSection: "experience",
        jobDescription: "SQL",
      },
    );
    await resumeEditing();
  }
  async function openFit() {
    await page
      .locator('button[aria-label="Application tools"],button[aria-label="More actions"]')
      .click();
    await clickText('[role="dialog"] button', "Fit to a page limit");
    await page.waitForFunction(
      () =>
        document
          .querySelector("#page-fit-dialog [data-fit-count]")
          ?.textContent?.includes("With these cuts") &&
        !document
          .querySelector("#page-fit-dialog [data-fit-count]")
          ?.textContent?.includes("Measuring"),
    );
  }
  async function persist() {
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  }
  const viewports = [
    [320, 568],
    [390, 844],
    [844, 390],
    [768, 1024],
    [1024, 768],
    [1366, 768],
    [1440, 900],
    [1920, 1080],
  ];
  for (const [index, template] of TEMPLATE_LIST.entries())
    for (const paper of ["a4", "letter"]) {
      it(`uses real template pagination for ${template.name} / ${paper}`, async () => {
        const [width, height] = viewports[index % viewports.length];
        await page.setViewport({ width, height, hasTouch: width < 1024 });
        await page.emulateMediaFeatures([
          { name: "prefers-color-scheme", value: paper === "a4" ? "light" : "dark" },
          { name: "prefers-reduced-motion", value: "reduce" },
        ]);
        await seed(template.id, paper);
        const before = await page.$$eval(rendered, (els) => els.length);
        expect(before).toBeGreaterThan(1);
        await openFit();
        const geometry = await page.evaluate(() => {
          const panel = document.querySelector<HTMLElement>("#page-fit-dialog")!;
          const choices = Array.from(panel.querySelectorAll<HTMLElement>(".air-segment span"));
          const singleLine = choices.every(
            (span) => span.offsetHeight <= parseFloat(getComputedStyle(span).lineHeight) + 1,
          );
          return {
            singleLine,
            over: Math.max(
              document.documentElement.scrollWidth - innerWidth,
              panel.scrollWidth - panel.clientWidth,
            ),
          };
        });
        expect(geometry.singleLine).toBe(true);
        expect(geometry.over).toBeLessThanOrEqual(1);
        expect(await page.$eval("[data-fit-count] strong", (el) => el.textContent)).toBe(
          before + " pages",
        );
        await page
          .locator(panel + ' label:nth-of-type(2) input[aria-describedby="fit-bullet-0"]')
          .click();
        const target = paper === "a4" ? 1 : 2;
        await page.locator(panel + ` input[name="fit-page-limit"][value="${target}"]`).click();
        if (before > target) {
          await clickText(panel + " button", "Suggest cuts");
          await page.waitForFunction(() =>
            document.querySelector("[data-fit-message]")?.textContent?.includes("Suggested"),
          );
        }
        const after = await page.$eval("[data-fit-count] strong:last-of-type", (el) =>
          parseInt(el.textContent!),
        );
        expect(after).toBeLessThanOrEqual(target);
        expect(await page.$eval(".resume-fit-evidence summary", (el) => el.textContent)).toContain(
          "1 retained · 0 lost",
        );
        await clickText(panel + " button", "Apply to this draft");
        await page.waitForSelector(panel, { hidden: true });
        await page.waitForFunction(
          (s, n) => document.querySelectorAll(s).length === n,
          {},
          rendered,
          after,
        );
        const text = await page.$$eval(rendered, (els) =>
          els.map((e) => (e as HTMLElement).innerText).join(" "),
        );
        expect(text).toContain("Pinned community achievement.");
        expect(text).toContain("Built a SQL report.");
        await persist();
        const source = await page.evaluate(
          () => JSON.parse(localStorage.getItem("cloakresume:v1")!).resume,
        );
        expect(source.experience[0].bullets).toEqual(draft.experience[0].bullets);
        expect(source.pageFit.pinned).toHaveLength(1);
        expect(source.pageFit.limit).toBe(target);
      }, 25_000);
    }

  it("preserves newer page choices saved by another tab during an open review", async () => {
    await seed("ats-plain", "letter");
    await openFit();
    await page
      .locator(panel + ' label:nth-of-type(2) input[aria-describedby="fit-bullet-0"]')
      .click();
    const second = await context.newPage();
    second.setDefaultTimeout(6000);
    second.on("pageerror", (error) => errors.push(String(error)));
    await second.goto(url);
    await second.locator(".resume-continue button").click();
    await second
      .locator('button[aria-label="More actions"],button[aria-label="Application tools"]')
      .click();
    await clickText('[role="dialog"] button', "Fit to a page limit", second);
    await second
      .locator(panel + ' label:nth-of-type(1) input[aria-describedby="fit-bullet-1"]')
      .click();
    await clickText(panel + " button", "Apply to this draft", second);
    await page.bringToFront();
    await page.waitForSelector(panel + " [role=alert]");
    expect(
      await page.$eval(panel + " .air-button--primary", (b) => (b as HTMLButtonElement).disabled),
    ).toBe(true);
    await clickText(panel + " button", "Load saved page choices");
    expect(
      await page.$eval(
        panel + ' label:nth-of-type(1) input[aria-describedby="fit-bullet-1"]',
        (el) => (el as HTMLInputElement).checked,
      ),
    ).toBe(true);
    expect(
      await page.$eval(
        panel + ' label:nth-of-type(2) input[aria-describedby="fit-bullet-0"]',
        (el) => (el as HTMLInputElement).checked,
      ),
    ).toBe(false);
    await page
      .locator(panel + ' label:nth-of-type(2) input[aria-describedby="fit-bullet-0"]')
      .click();
    await clickText(panel + " button", "Apply to this draft");
    await page.waitForFunction(() => {
      const fit = JSON.parse(localStorage.getItem("cloakresume:v1")!).resume.pageFit;
      return fit?.pinned.length === 1 && fit.excluded.length === 1;
    });
  }, 25_000);

  it("exports visible bullets to PDF, retains editable JSON and includes a hidden bullet after editing", async () => {
    const role = {
      ...draft.experience[0],
      bullets: ["Pinned community achievement.", "Built a SQL report."],
    };
    await seed("ats-plain", "a4", { ...draft, experience: [role] });
    await openFit();
    await page
      .locator(panel + ' label:nth-of-type(2) input[aria-describedby="fit-bullet-0"]')
      .click();
    await page
      .locator(panel + ' label:nth-of-type(1) input[aria-describedby="fit-bullet-1"]')
      .click();
    await clickText(panel + " button", "Apply to this draft");
    await page.waitForSelector(panel, { hidden: true });
    const directory = mkdtempSync(join(tmpdir(), "fit-export-"));
    const client = await browser.target().createCDPSession();
    try {
      await client.send("Browser.setDownloadBehavior", {
        behavior: "allowAndName",
        browserContextId: context.id,
        downloadPath: directory,
        eventsEnabled: true,
      });
      async function download(selector: string) {
        const wait = new AbortController();
        const event = new Promise<string>((resolve, reject) => {
          const listener = (ev: { state: string; guid: string }) => {
            if (ev.state === "completed") resolve(ev.guid);
            else if (ev.state === "canceled") reject(new Error("Download canceled"));
          };
          client.on("Browser.downloadProgress", listener);
          wait.signal.addEventListener("abort", () =>
            client.off("Browser.downloadProgress", listener),
          );
        });
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await page.locator(selector).click();
          const guid = await Promise.race([
            event,
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => reject(new Error("Download timed out")), 30000);
            }),
          ]);
          return readFileSync(join(directory, guid));
        } finally {
          clearTimeout(timer);
          wait.abort();
        }
      }
      const pdf = await download("[data-export-pdf]");
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(await page.$('[role="dialog"]')).toBeNull();
      await page.locator('button[aria-label="Application tools"]').click();
      await page.locator(".resume-last-export > summary").click();
      expect(await page.$eval(".resume-pdf-report > p", (el) => el.textContent)).toContain(
        "1 page",
      );
      const extracted = await page.$$eval(".resume-pdf-report pre", (els) =>
        els
          .map((e) => e.textContent)
          .join(" ")
          .replace(/\s+/gu, " "),
      );
      expect(extracted).toContain("Pinned community achievement.");
      expect(extracted).not.toContain("Built a SQL report.");
      await page.locator('button[aria-label="Close actions"]').click();
      const json = await download('button[aria-label="Save resume data as JSON file"]');
      const saved = JSON.parse(json.toString());
      expect(saved.resume.experience[0].bullets).toEqual(role.bullets);
      expect(saved.resume.pageFit.pinned).toHaveLength(1);
      expect(saved.resume.pageFit.excluded).toHaveLength(1);
      await context.setPermission(url, {
        permission: { name: "clipboard-write" },
        state: "denied",
      });
      await page.locator('button[aria-label="Copy role 1"]').click();
      const applicationText = await page.waitForSelector(
        'textarea[aria-label="Application text for role 1"]',
        { visible: true },
      );
      const copied = await applicationText!.evaluate((field) => field.value);
      expect(copied).toContain("Pinned community achievement.");
      expect(copied).not.toContain("Built a SQL report.");
      const hiddenField = '[data-field-id="experience.0.bullets.1"]';
      await page.waitForSelector(hiddenField);
      expect(
        await page.$eval(hiddenField, (el) => el.closest(".resume-bullet-entry")?.textContent),
      ).toContain("Hidden from output");
      await page.locator(hiddenField).fill("Built a regional SQL report.");
      await page.waitForFunction(
        (s) =>
          Array.from(document.querySelectorAll(s)).some((el) =>
            el.textContent?.includes("Built a regional SQL report."),
          ),
        {},
        rendered,
      );
    } finally {
      await client.detach();
      rmSync(directory, { recursive: true, force: true });
    }
  }, 55_000);
  it("restores cuts, displays lost evidence, and explains an unreachable page limit on a phone", async () => {
    await page.setViewport({ width: 390, height: 844, hasTouch: true });
    await seed("ats-plain", "a4", {
      ...draft,
      profile: { ...draft.profile, summary: paragraph.repeat(90) },
    });
    await openFit();
    await clickText(panel + " button", "Suggest cuts");
    await page.waitForFunction(() =>
      document
        .querySelector("[data-fit-message]")
        ?.textContent?.includes("Removing every unpinned bullet still leaves"),
    );
    await page
      .locator(panel + ' input[aria-describedby="fit-bullet-1"]')
      .filter((input) => (input.parentElement?.textContent ?? "").includes("Hide"))
      .click();
    expect(await page.$eval(".resume-fit-evidence summary", (e) => e.textContent)).toContain(
      "1 lost",
    );
    await clickText(panel + " button", "Undo last change");
    expect(await page.$eval(".resume-fit-evidence summary", (e) => e.textContent)).toContain(
      "0 lost",
    );
    await page
      .locator(panel + ' input[aria-describedby="fit-bullet-1"]')
      .filter((input) => (input.parentElement?.textContent ?? "").includes("Hide"))
      .click();
    await clickText(panel + " button", "Apply to this draft");
    await page.waitForSelector(panel, { hidden: true });
    await persist();
    await resumeEditing();
    expect(
      await page.$$eval(rendered, (els) =>
        els.map((el) => (el as HTMLElement).innerText).join(" "),
      ),
    ).not.toContain("Built a SQL report.");
    await openFit();
    await clickText(panel + " button", "Restore all bullets");
    await clickText(panel + " button", "Apply to this draft");
    await page.waitForSelector(panel, { hidden: true });
    await page.waitForFunction(
      (s) =>
        Array.from(document.querySelectorAll(s)).some((p) =>
          p.textContent?.includes("Built a SQL report."),
        ),
      {},
      rendered,
    );
  }, 30_000);
});
