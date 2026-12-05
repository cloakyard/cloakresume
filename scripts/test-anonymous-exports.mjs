/** Read original and compact anonymous files from every layout and paper through Chrome's download manager. */
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer-core";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { blankResume } from "../src/data/blankResume.ts";
import { TEMPLATE_LIST } from "../src/templates/index.ts";
import { PAPER_SIZES } from "../src/utils/paperSize.ts";

const origin = process.env.SITE_URL || "http://127.0.0.1:4173";
const evidence =
  process.env.ANONYMOUS_EVIDENCE || join(tmpdir(), "cloakresume-anonymous-exports.json");
const resume = {
  ...blankResume,
  profile: {
    name: "Mira Zhen",
    title: "Civil engineer",
    summary: "**Mira** Zhen developed accessible tools for Northstar Works in Meadowvale.",
    logoIconName: "Camera",
    photoUrl:
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGP4zfGYJMQwqmFUw/DVAAB2qOYQXMvdmwAAAABJRU5ErkJggg==",
  },
  contact: [
    { kind: "email", value: "mira@example.org", id: "private-1" },
    { kind: "website", value: "https://portfolio.example/mirazhen", id: "private-2" },
    { kind: "location", value: "Meadowvale", id: "private-3" },
    { kind: "website", value: "https://guild.test/work", id: "permitted" },
  ],
  experience: [
    {
      id: "private-role",
      company: "Northstar Works",
      title: "Engineer",
      location: "Meadowvale",
      start: "2020",
      end: "Present",
      bullets: [
        "Designed accessible tools for Meridian University.",
        "Owned the orbital telescope prototype.",
      ],
    },
  ],
  education: [
    {
      id: "private-school",
      school: "Meridian University",
      degree: "Engineering",
      start: "2015",
      end: "2019",
      location: "Meadowvale",
      detail: "Honours",
    },
  ],
  certifications: [
    {
      id: "credential",
      issuer: "Guild",
      name: "Design certificate",
      year: "2020",
      url: "https://credentials.example/person/full%4DiraZhenID",
    },
  ],
  extras: [{ id: "extra", label: "Project", value: "Cobalt Canary" }],
};
const sparse = {
  ...blankResume,
  profile: { name: "", title: "Civil engineer", summary: "Designed accessible tools." },
};
const blocked = [
  "mira",
  "zhen",
  "example.org",
  "northstar",
  "meadowvale",
  "meridian university",
  "cobalt canary",
];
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
const directory = await mkdtemp(join(tmpdir(), "cloakresume-anonymous-"));
const results = [];
const errors = [];

async function inspect(bytes, expectedSize, fixture) {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false });
  try {
    const doc = await task.promise;
    let text = "";
    const links = [];
    let hasPhoto = false;
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const { width, height } = page.getViewport({ scale: 1 });
      assert.ok(
        Math.abs(width - (expectedSize.widthMm * 72) / 25.4) < 0.02 &&
          Math.abs(height - (expectedSize.heightMm * 72) / 25.4) < 0.02,
      );
      text += (await page.getTextContent()).items.map((item) => item.str ?? "").join(" ") + "\n";
      for (const link of await page.getAnnotations()) links.push(link.unsafeUrl || link.url);
      // The branded fixture's portrait is solid magenta. Inspect the final
      // raster as well as the independent text/annotation check on the file.
      const viewport = page.getViewport({ scale: 0.5 });
      const { canvas, context } = doc.canvasFactory.create(
        Math.ceil(viewport.width),
        Math.ceil(viewport.height),
      );
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let offset = 0; offset < pixels.length; offset += 4) {
        if (
          Math.abs(pixels[offset] - 251) < 5 &&
          Math.abs(pixels[offset + 1] - 8) < 5 &&
          Math.abs(pixels[offset + 2] - 227) < 5
        )
          hasPhoto = true;
      }
      canvas.width = canvas.height = 0;
    }
    assert.match(text, /Civil engineer/i);
    for (const marker of blocked) assert.ok(!text.toLowerCase().includes(marker), marker);
    assert.equal(hasPhoto, fixture === "selected");
    assert.deepEqual(links, fixture === "selected" ? ["https://guild.test/work"] : []);
    const { info, metadata } = await doc.getMetadata();
    assert.ok(
      !metadata && !info.Author && !info.Creator && !info.Producer && !info.Title && !info.Subject,
    );
    assert.ok(!(await doc.getAttachments())?.size);
    return { bytes: bytes.length, pages: doc.numPages, links: links.length, hasPhoto };
  } finally {
    await task.destroy();
  }
}
async function run(browser, template, paper, fixture, index) {
  const ctx = await browser.createBrowserContext();
  try {
    const page = await ctx.newPage();
    page.on("pageerror", (error) => errors.push(String(error)));
    const [width, height] = viewports[index % viewports.length];
    const theme = index % 2 ? "dark" : "light";
    await page.setViewport({ width, height, hasTouch: width < 1024 });
    await page.emulateMediaFeatures([
      { name: "prefers-color-scheme", value: theme },
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);
    await page.evaluateOnNewDocument(
      (draft) => {
        if (!localStorage.getItem("cloakresume:v1"))
          localStorage.setItem("cloakresume:v1", JSON.stringify(draft));
      },
      {
        resume: fixture === "sparse" ? sparse : resume,
        paperSize: paper,
        templateId: template,
        applicationLabel: "Mira Zhen at Northstar",
      },
    );
    const client = await browser.target().createCDPSession();
    await client.send("Browser.setDownloadBehavior", {
      behavior: "allowAndName",
      browserContextId: ctx.id,
      downloadPath: directory,
      eventsEnabled: true,
    });
    const download = async (selector, expectedName) => {
      let guid, timer;
      const onBegin = (event) => {
        guid = event.guid;
        assert.equal(event.suggestedFilename, expectedName);
      };
      let done, fail;
      const completed = new Promise((resolve, reject) => {
        done = resolve;
        fail = reject;
      });
      const onProgress = (event) => {
        if (event.guid !== guid) return;
        if (event.state === "completed") done(event.guid);
        if (event.state === "canceled") fail(new Error("Download canceled"));
      };
      client.on("Browser.downloadWillBegin", onBegin);
      client.on("Browser.downloadProgress", onProgress);
      try {
        await page.locator(selector).click();
        const result = await Promise.race([
          completed,
          page
            .waitForSelector(".resume-anonymous [role=alert]", { timeout: 20000 })
            .then(async (el) => {
              throw new Error(await el.evaluate((node) => node.textContent));
            }),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("Download timed out")), 21000);
          }),
        ]);
        return inspect(await readFile(join(directory, result)), PAPER_SIZES[paper], fixture);
      } finally {
        clearTimeout(timer);
        client.off("Browser.downloadWillBegin", onBegin);
        client.off("Browser.downloadProgress", onProgress);
      }
    };
    await page.goto(origin);
    if (index === 0) {
      await page.waitForFunction(
        async () => !!(await navigator.serviceWorker.getRegistration())?.active,
      );
      await page.reload({ waitUntil: "networkidle0" });
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await page.setOfflineMode(true);
    }
    await page.locator(".resume-continue button").click();
    await page.locator("[data-export-pdf]").click();
    await page.locator("::-p-aria(Anonymous export)").click();
    if (fixture !== "sparse") {
      await page.locator("::-p-text(Employer names)").click();
      await page.locator(".resume-anonymous-settings textarea").fill("Cobalt Canary");
    }
    if (fixture === "selected") {
      await page.locator("::-p-text(Photo and header logo)").click();
      await page.locator("::-p-text(Email, phone and personal links)").click();
    }
    await page.waitForSelector(
      ".resume-anonymous-proof .resume-root[data-template-ready=true] .resume-page",
    );
    const preview = await page.$eval(".resume-anonymous-proof .resume-page", (el) => ({
      text: el.innerText,
      images: el.querySelectorAll("img,image").length,
    }));
    assert.equal(preview.images, fixture === "selected" ? 1 : 0);
    for (const marker of blocked) assert.ok(!preview.text.toLowerCase().includes(marker), marker);
    const button = "::-p-text(Download anonymous PDF)";
    const compression = page.locator('[role="switch"][aria-label="Compress PDF"]');
    let original, compact;
    if (index === 0) {
      // An offline user can request a small file as their first download.
      await compression.click();
      await page.select(".resume-anonymous select", "strong");
      compact = await download(button, "anonymous-resume-compact.pdf");
      await compression.click();
      original = await download(button, "anonymous-resume.pdf");
    } else {
      original = await download(button, "anonymous-resume.pdf");
      await compression.click();
      compact = await download(button, "anonymous-resume-compact.pdf");
    }
    assert.equal(compact.pages, original.pages);
    const result = {
      template,
      paper,
      fixture,
      width,
      height,
      theme,
      offline: index === 0,
      original,
      compact,
    };
    results.push(result);
    console.log(template, paper, fixture, original.bytes, compact.bytes);
    await client.detach();
  } finally {
    await ctx.close();
  }
}

const tasks = TEMPLATE_LIST.flatMap((template) =>
  Object.keys(PAPER_SIZES).flatMap((paper) =>
    ["branded", "sparse"].map((fixture) => ({ template: template.id, paper, fixture })),
  ),
);
tasks.push({ template: "classic-sidebar", paper: "a4", fixture: "selected" });
let next = 0;
try {
  // Each worker receives its own browser-wide download event stream.
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      const browser = await puppeteer.launch({
        executablePath:
          process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        headless: true,
      });
      try {
        while (next < tasks.length) {
          const index = next++;
          const { template, paper, fixture } = tasks[index];
          await run(browser, template, paper, fixture, index);
        }
      } finally {
        await browser.close();
      }
    }),
  );
  assert.deepEqual(errors, []);
} finally {
  await writeFile(evidence, JSON.stringify({ results, errors }, null, 2) + "\n");
  await rm(directory, { recursive: true, force: true });
}
