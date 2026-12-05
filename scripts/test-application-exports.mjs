/** Verify the actual downloaded files from every résumé template and paper size. */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { blankResume } from "../src/data/blankResume.ts";
import { TEMPLATE_LIST } from "../src/templates/index.ts";
import { PAPER_SIZES } from "../src/utils/paperSize.ts";

const origin = process.env.SITE_URL || "http://127.0.0.1:4173";
const evidence = process.env.AIR_EVIDENCE_DIR || "/tmp/cloakresume-application-exports";
await mkdir(evidence, { recursive: true });
const directory = await mkdtemp(join(tmpdir(), "cloakresume-exports-"));
const email = "mei@example.org";
const site = "https://example.org/portfolio";
const resume = {
  ...blankResume,
  profile: {
    name: "李美玲",
    title: "Design engineer",
    summary: "I build accessible tools in 東京.",
  },
  contact: [
    { id: "mail", kind: "email", value: email },
    { id: "site", kind: "website", value: site },
  ],
  experience: [
    {
      id: "role",
      title: "Designer",
      company: "München Studio",
      start: "2022",
      end: "Present",
      location: "Berlin",
      bullets: ["Built accessible interfaces for 20 teams."],
    },
  ],
};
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
const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const results = [];
const errors = [];

async function download(page, client, selector) {
  const wait = new AbortController();
  const event = new Promise((resolve, reject) => {
    const onProgress = (event) => {
      if (event.state === "completed") resolve(event.guid);
      if (event.state === "canceled") reject(new Error("Download canceled"));
    };
    client.on("Browser.downloadProgress", onProgress);
    wait.signal.addEventListener("abort", () => client.off("Browser.downloadProgress", onProgress));
  });
  let timer;
  try {
    await page.locator(selector).click();
    const guid = await Promise.race([
      event,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Download timed out: " + selector)), 45000);
      }),
    ]);
    return join(directory, guid);
  } finally {
    clearTimeout(timer);
    wait.abort();
  }
}

async function inspect(path, size) {
  const task = getDocument({ data: new Uint8Array(await readFile(path)), useSystemFonts: false });
  try {
    const doc = await task.promise;
    const links = [];
    let text = "";
    for (let index = 1; index <= doc.numPages; index++) {
      const page = await doc.getPage(index);
      const viewport = page.getViewport({ scale: 1 });
      assert.ok(Math.abs(viewport.width - (size.widthMm * 72) / 25.4) < 1, "Wrong page width");
      assert.ok(Math.abs(viewport.height - (size.heightMm * 72) / 25.4) < 1, "Wrong page height");
      const content = await page.getTextContent();
      text += content.items.map((item) => item.str || "").join("");
      links.push(...(await page.getAnnotations()).map((item) => item.url));
    }
    const normalized = text.toLowerCase().replace(/\s/gu, "");
    for (const value of [resume.profile.name, email, "東京", "München Studio"]) {
      assert.ok(
        normalized.includes(value.toLowerCase().replace(/\s/gu, "")),
        "Missing extracted text: " + value,
      );
    }
    assert.ok(links.includes("mailto:" + email), "Missing email link");
    assert.ok(links.includes(site), "Missing website link");
    return { pages: doc.numPages, bytes: (await stat(path)).size };
  } finally {
    await task.destroy();
  }
}

try {
  for (const template of TEMPLATE_LIST) {
    for (const [paperSize, size] of Object.entries(PAPER_SIZES)) {
      const ctx = await browser.createBrowserContext();
      try {
        const page = await ctx.newPage();
        page.on("pageerror", (error) => errors.push(String(error)));
        const [width, height] = viewports[results.length % viewports.length];
        const theme = results.length % 2 ? "dark" : "light";
        await page.setViewport({ width, height, hasTouch: width < 1024 });
        await page.emulateMediaFeatures([
          { name: "prefers-color-scheme", value: theme },
          { name: "prefers-reduced-motion", value: "reduce" },
        ]);
        await page.evaluateOnNewDocument(
          (draft) => {
            localStorage.setItem("cloakresume:v1", JSON.stringify(draft));
          },
          { resume, templateId: template.id, paperSize, activeSection: "profile" },
        );
        const client = await browser.target().createCDPSession();
        await client.send("Browser.setDownloadBehavior", {
          browserContextId: ctx.id,
          behavior: "allowAndName",
          downloadPath: directory,
          eventsEnabled: true,
        });
        await page.goto(origin);
        await page.locator(".resume-continue button").click();
        await page.waitForSelector('.resume-root[data-template-ready="true"] .resume-page');
        const original = await inspect(await download(page, client, "[data-export-pdf]"), size);
        assert.equal(await page.$('[role="dialog"]'), null);
        await page
          .locator('button[aria-label="Application tools"],button[aria-label="More actions"]')
          .click();
        await page.locator(".resume-last-export > summary").click();
        const compact = await inspect(
          await download(page, client, "::-p-text(Download smaller PDF)"),
          size,
        );
        assert.equal(compact.pages, original.pages);
        assert.ok(
          compact.bytes < original.bytes,
          "Compact download should be smaller for this fixture",
        );
        const result = {
          template: template.id,
          paperSize,
          width,
          height,
          theme,
          original,
          compact,
        };
        results.push(result);
        console.log(template.id, paperSize, original.bytes, compact.bytes);
        await client.detach();
      } finally {
        await ctx.close();
      }
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await rm(directory, { recursive: true, force: true });
  await writeFile(
    join(evidence, "exports.json"),
    JSON.stringify({ results, errors }, null, 2) + "\n",
  );
}
