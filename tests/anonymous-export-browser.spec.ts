import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, PDFString } from "pdf-lib";
import puppeteer, { type Browser, type BrowserContext, type Page } from "puppeteer-core";
import { createServer, type ViteDevServer } from "vite-plus";
import { afterAll, beforeAll, beforeEach, afterEach, describe, it, expect } from "vite-plus/test";
import { blankResume } from "../src/data/blankResume.ts";
import type { inspectExportedPdf } from "../src/utils/pdfInspection.ts";

describe("anonymous privacy verification", { timeout: 30_000 }, () => {
  let server: ViteDevServer, browser: Browser, ctx: BrowserContext, page: Page, cacheDir: string;
  const draft = {
    ...blankResume,
    profile: { name: "Mira Zhen", title: "Analyst", summary: "Designed a public interface." },
  };
  beforeAll(async () => {
    cacheDir = await mkdtemp(join(tmpdir(), "cloak-private-vite-"));
    server = await createServer({
      cacheDir,
      server: { host: "127.0.0.1", port: 0 },
      logLevel: "error",
    });
    await server.listen();
    browser = await puppeteer.launch({
      executablePath:
        process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      headless: true,
    });
  });
  beforeEach(async () => {
    ctx = await browser.createBrowserContext();
    page = await ctx.newPage();
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    await page.evaluateOnNewDocument((data) => {
      if (!localStorage.getItem("cloakresume:v1"))
        localStorage.setItem(
          "cloakresume:v1",
          JSON.stringify({ resume: data, templateId: "ats-plain" }),
        );
    }, draft);
    await page.goto(server.resolvedUrls!.local[0], { waitUntil: "networkidle0" });
  });
  afterEach(async () => {
    await ctx.close();
  });
  afterAll(async () => {
    await browser.close();
    await server.close();
    await rm(cacheDir, { recursive: true, force: true });
  });

  it("rejects text, metadata, attachments and hidden or encoded links in the finished bytes", async () => {
    await page.evaluate(
      "import('/src/utils/pdfInspection.ts').then(module => {window.inspectAuditPdf=module.inspectExportedPdf;})",
    );
    const failures = [];
    for (const kind of ["clean", "text", "name in link", "metadata", "attachment"]) {
      const doc = await PDFDocument.create({ updateMetadata: false });
      const sheet = doc.addPage();
      sheet.drawText(kind === "text" ? "Prepared by Mira Zhen" : "Public résumé");
      if (kind === "metadata") doc.setAuthor("Unrelated alias");
      if (kind === "attachment") await doc.attach(new Uint8Array([1, 2]), "notes.txt");
      if (kind === "name in link") {
        const annotation = doc.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [10, 10, 20, 20],
          A: {
            S: "URI",
            URI: PDFString.of("https://credentials.example/ab%256d%2569%2572%2561zhenZ"),
          },
        });
        sheet.node.addAnnot(doc.context.register(annotation));
      }
      const error = await page.evaluate(
        async (data) => {
          const inspect = (window as unknown as { inspectAuditPdf: typeof inspectExportedPdf })
            .inspectAuditPdf;
          try {
            await inspect(
              new Uint8Array(data),
              { name: "", title: "", contact: [] },
              { hidePortrait: true, identifiers: [{ value: "mirazhen", category: "name" }] },
            );
            return null;
          } catch (e) {
            return String(e);
          }
        },
        Array.from(await doc.save()),
      );
      if (error) failures.push(kind);
    }
    expect(failures).toEqual(["text", "name in link", "metadata", "attachment"]);
  });
  async function openProof() {
    await page.locator(".resume-continue button").click();
    await page.locator("[data-export-pdf]").click();
    await page.locator("::-p-aria(Anonymous export)").click();
    await page.waitForSelector(
      ".resume-anonymous-proof .resume-root[data-template-ready=true] .resume-page",
    );
  }
  it("carries the chosen output settings into anonymous export before the first download", async () => {
    await page.locator(".resume-continue button").click();
    await page.locator("[data-export-pdf]").click();
    await page.locator('[aria-label="Grayscale"]').click();
    await page.locator('[aria-label="Compress PDF"]').click();
    await page.select(".resume-pdf-settings select", "strong");
    await page.locator("::-p-aria(Anonymous export)").click();
    await page.waitForSelector(".resume-anonymous");
    expect(
      await page.$eval(".resume-anonymous-proof", (e) => e.hasAttribute("data-grayscale")),
    ).toBe(true);
    expect(await page.$eval(".resume-anonymous select", (e) => e.value)).toBe("strong");
    expect(await page.$$(".resume-anonymous-download button")).toHaveLength(1);
    await page.locator('[aria-label="Grayscale"]').click();
    expect(await page.$(".resume-anonymous-proof[data-grayscale]")).toBeNull();
  });
  it("blocks the download if the preview acquires a photo or if the independent reader is unavailable", async () => {
    await openProof();
    const client = await browser.target().createCDPSession();
    let downloads = 0;
    await client.send("Browser.setDownloadBehavior", {
      behavior: "deny",
      browserContextId: ctx.id,
      eventsEnabled: true,
    });
    client.on("Browser.downloadWillBegin", () => downloads++);
    try {
      await page.$eval(".resume-anonymous-proof .resume-page", (surface) => {
        const image = document.createElement("img");
        image.alt = "Unexpected";
        image.id = "unexpected-portrait";
        surface.appendChild(image);
      });
      await page.locator("::-p-text(Download anonymous PDF)").click();
      await page.waitForFunction(() =>
        document
          .querySelector(".resume-anonymous [role=alert]")
          ?.textContent?.includes("still contains an image"),
      );
      expect(downloads).toBe(0);
      await page.$eval("#unexpected-portrait", (el) => el.remove());
      await page.setRequestInterception(true);
      page.on("request", (r) => {
        if (r.url().includes("pdf.worker")) void r.abort();
        else void r.continue();
      });
      await page.locator("::-p-text(Download anonymous PDF)").click();
      await page.waitForFunction(() =>
        document
          .querySelector(".resume-anonymous [role=alert]")
          ?.textContent?.includes("could not be verified"),
      );
      expect(downloads).toBe(0);
      await page.keyboard.press("Escape");
      await page.waitForSelector(".resume-anonymous", { hidden: true });
      expect(await page.$eval(".resume-root .resume-page", (node) => node.textContent)).toContain(
        "Mira Zhen",
      );
    } finally {
      await client.detach();
    }
  });
});
