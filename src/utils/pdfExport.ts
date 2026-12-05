/**
 * Client-side PDF export.
 *
 * The preview wraps the resume in a `.resume-root` container that itself
 * sits inside a `transform: scale(zoom)` wrapper used by the zoom dock.
 * We clone `.resume-root` into an off-screen host with no ancestor
 * transform, then for each `.resume-page` child we:
 *
 *   1. Rasterise it to a canvas via html2canvas-pro (which handles
 *      modern CSS colour spaces the baseline html2canvas chokes on) and
 *      add that canvas as the visible page image.
 *   2. Walk the clone's text nodes and write them back onto the page as
 *      INVISIBLE text (PDF text rendering mode 3). The raster stays
 *      pixel-perfect; the hidden text layer gives ATS parsers, screen
 *      readers, pdftotext, and select-all a real text stream in DOM
 *      (reading) order.
 *
 * So the export is raster for fidelity + vector text for accessibility.
 */

import { renderedTextLines } from "./pagination.ts";
import html2canvas from "html2canvas-pro";
import { PDFDocument, PDFHexString, type PDFPage } from "pdf-lib";
import { addPdfTextLayer, type PdfTextLine } from "./pdfTextLayer.ts";
import { checkAnonymousArtwork, type AnonymousPolicy } from "./anonymousResume.ts";
import type { PdfIdentity, PdfExportResult } from "./pdfInspection.ts";
import { DEFAULT_PAPER_SIZE, PAPER_SIZES, type PaperSize } from "./paperSize.ts";
import { profileTitleOverflows } from "./profileTitle.ts";
import { preparePdfFonts } from "./pdfFonts.ts";

/** 1mm in CSS pixels at 96dpi. */
const PX_PER_MM = 96 / 25.4;
/** 1pt in CSS pixels (1in = 72pt = 96px). */
const PX_PER_PT = 96 / 72;

/** Scale factor for rasterisation. 3× keeps serif strokes crisp even when the
 *  PDF is zoomed past 100 % on retina displays; pairs with PNG output. */
const RENDER_SCALE = 3;
const PT_PER_MM = 72 / 25.4;

/** Elements we never want to pull text from — decoration, not content. */
const SKIP_TAGS = new Set(["STYLE", "SCRIPT", "SVG", "CANVAS", "NOSCRIPT"]);

/** Fail visibly if a future template regression would otherwise crop its PDF. */
function assertExportFits(source: HTMLElement, paperSize: PaperSize): void {
  if (profileTitleOverflows(source)) {
    throw new Error(
      "Your title exceeds 4 lines. Open Profile and shorten the title or adjust its line breaks, then export again.",
    );
  }
  const paper = PAPER_SIZES[paperSize];
  const pages = source.querySelectorAll<HTMLElement>(".resume-page");
  if (!pages.length) throw new Error("The resume preview is still loading. Please try again.");
  pages.forEach((page, index) => {
    const pageRect = page.getBoundingClientRect();
    const scale = pageRect.width / (paper.widthMm * PX_PER_MM);
    const bottom = pageRect.top + paper.heightMm * PX_PER_MM * scale;
    const tolerance = 2 * scale;
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (
        !node.textContent?.trim() ||
        !node.parentElement ||
        node.parentElement.closest("style,script,svg")
      )
        continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        let clipped =
          rect.bottom > bottom + tolerance ||
          rect.top < pageRect.top - tolerance ||
          rect.left < pageRect.left - tolerance ||
          rect.right > pageRect.right + tolerance;
        for (
          let parent: HTMLElement | null = node.parentElement;
          !clipped && parent && parent !== page;
          parent = parent.parentElement
        ) {
          const style = getComputedStyle(parent);
          const box = parent.getBoundingClientRect();
          if (
            ["hidden", "clip"].includes(style.overflowY) &&
            (rect.bottom > box.bottom + tolerance || rect.top < box.top - tolerance)
          )
            clipped = true;
          if (
            ["hidden", "clip"].includes(style.overflowX) &&
            (rect.right > box.right + tolerance || rect.left < box.left - tolerance)
          )
            clipped = true;
        }
        if (clipped)
          throw new Error(
            `Page ${index + 1} could not be laid out completely. Please retry after the preview updates.`,
          );
      }
    }
  });
}

/**
 * Walk every `<a href>` inside `pageEl` and register it as a PDF link
 * annotation at the anchor's on-page bounding box. Pairs with the raster
 * image and the invisible text layer: raster preserves the look, text
 * layer makes the content selectable/searchable, and this layer makes
 * URLs *actually* clickable in the exported PDF — which the raster
 * (being just an image) can't do on its own.
 *
 * Only external http/https/mailto/tel hrefs are emitted. javascript:
 * and in-document hash links are ignored.
 */
interface PdfLink {
  uri: string;
  rect: number[];
}

function collectLinks(pageEl: HTMLElement, widthMm: number, heightMm: number): PdfLink[] {
  const pageRect = pageEl.getBoundingClientRect();
  const links: PdfLink[] = [];
  for (const anchor of pageEl.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = anchor.getAttribute("href");
    if (!href || !/^(https?:|mailto:|tel:)/i.test(href)) continue;
    for (const rect of anchor.getClientRects()) {
      if (rect.width <= 0 || rect.height <= 0) continue;
      const x = Math.max(0, (rect.left - pageRect.left) / PX_PER_MM);
      const y = Math.max(0, (rect.top - pageRect.top) / PX_PER_MM);
      const w = Math.min(rect.width / PX_PER_MM, widthMm - x);
      const h = Math.min(rect.height / PX_PER_MM, heightMm - y);
      if (w > 0 && h > 0)
        links.push({
          uri: anchor.href,
          rect: [x, heightMm - y - h, x + w, heightMm - y].map((mm) => mm * PT_PER_MM),
        });
    }
  }
  return links;
}

function addLinkAnnotations(page: PDFPage, links: PdfLink[]) {
  const context = page.doc.context;
  for (const link of links) {
    const encoded = Array.from(new TextEncoder().encode(link.uri), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
    const annotation = context.obj({
      Type: "Annot",
      Subtype: "Link",
      Border: [0, 0, 0],
      Rect: link.rect,
      A: { S: "URI", URI: PDFHexString.of(encoded) },
    });
    page.node.addAnnot(context.register(annotation));
  }
}

/**
 * Write every text node inside `pageEl` into `pdf` at its on-page
 * position as invisible text. This gives the PDF a real text stream
 * (DOM order → reading order) without changing the raster appearance.
 *
 * Coordinates are computed from `Range.getBoundingClientRect()` of each
 * text node, translated into mm relative to `pageEl`'s top-left.
 */
function collectTextLines(pageEl: HTMLElement, widthMm: number, heightMm: number): PdfTextLine[] {
  const pageRect = pageEl.getBoundingClientRect();
  const walker = document.createTreeWalker(pageEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const text = node.nodeValue;
      if (!text) return NodeFilter.FILTER_REJECT;
      let ancestor: HTMLElement | null = node.parentElement;
      while (ancestor) {
        if (SKIP_TAGS.has(ancestor.tagName)) return NodeFilter.FILTER_REJECT;
        ancestor = ancestor.parentElement;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  // Use a reasonable default (13px ≈ 9.75pt) for parents that don't yield
  // a numeric font-size (shouldn't happen, but keep defensive).
  const DEFAULT_PT = 9.75;

  const lines: PdfTextLine[] = [];
  let pendingSpace: DOMRect | null = null;
  let node = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    if (parent && node instanceof Text) {
      if (!node.data.trim()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const rect = range.getBoundingClientRect();
        if (rect.width && rect.height) pendingSpace = rect;
      }
      for (const line of renderedTextLines(node)) {
        const { rect } = line;
        const hasSeparator =
          pendingSpace &&
          rect.top < pendingSpace.bottom &&
          rect.bottom > pendingSpace.top &&
          rect.left >= pendingSpace.left - 1;
        const text = hasSeparator ? ` ${line.text}` : line.text;
        const left = hasSeparator ? pendingSpace!.left : rect.left;
        pendingSpace = null;
        const xMm = (left - pageRect.left) / PX_PER_MM;
        const topMm = (rect.top - pageRect.top) / PX_PER_MM;
        if (xMm >= -2 && xMm <= widthMm + 2 && topMm >= -2 && topMm <= heightMm + 2) {
          const fontSizePx = Number.parseFloat(window.getComputedStyle(parent).fontSize);
          const fontSizePt =
            Number.isFinite(fontSizePx) && fontSizePx > 0 ? fontSizePx / PX_PER_PT : DEFAULT_PT;
          const baselineMm = topMm + (rect.height / PX_PER_MM) * 0.8;
          lines.push({
            text,
            x: xMm * PT_PER_MM,
            baseline: (heightMm - baselineMm) * PT_PER_MM,
            width: (rect.right - left) / PX_PER_PT,
            size: fontSizePt,
          });
        }
      }
    }
    node = walker.nextNode();
  }
  return lines;
}

export type CompressionLevel = "light" | "balanced" | "strong";

const compressionPresets = {
  light: { scale: 2, quality: 0.82 },
  balanced: { scale: 1.5, quality: 0.68 },
  strong: { scale: 1, quality: 0.5 },
  // Preserve the existing smaller-copy setting for direct and anonymous downloads.
  standard: { scale: 1.5, quality: 0.76 },
};

function convertToGrayscale(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser could not convert this page to grayscale.");
  // Work in strips to bound the extra pixel buffer on phones.
  for (let y = 0; y < canvas.height; y += 128) {
    const strip = context.getImageData(0, y, canvas.width, Math.min(128, canvas.height - y));
    const pixels = strip.data;
    for (let p = 0; p < pixels.length; p += 4) {
      const gray = Math.round(0.299 * pixels[p]! + 0.587 * pixels[p + 1]! + 0.114 * pixels[p + 2]!);
      pixels[p] = pixels[p + 1] = pixels[p + 2] = gray;
    }
    context.putImageData(strip, 0, y);
  }
}

/** The original remains usable when a memory-constrained browser cannot
 * allocate or encode an additional scaled canvas. */
async function compactArtwork(png: string, level: keyof typeof compressionPresets) {
  const image = new Image();
  image.src = png;
  await image.decode();
  const { scale, quality } = compressionPresets[level];
  const small = document.createElement("canvas");
  try {
    small.width = Math.max(1, Math.round((image.naturalWidth * scale) / RENDER_SCALE));
    small.height = Math.max(1, Math.round((image.naturalHeight * scale) / RENDER_SCALE));
    const context = small.getContext("2d");
    if (!context) return null;
    context.drawImage(image, 0, 0, small.width, small.height);
    const candidates = [
      small.toDataURL("image/jpeg", quality),
      small.toDataURL("image/png"),
    ].filter((uri) => uri.startsWith("data:image/"));
    return candidates.sort((a, b) => a.length - b.length)[0] ?? null;
  } catch {
    return null;
  } finally {
    small.width = small.height = 0;
  }
}

/**
 * Render `source` (a `.resume-root` element) into a multi-page PDF
 * sized to the selected paper and check its text before handing it to the browser.
 */
export async function exportResumeToPdf(
  source: HTMLElement,
  identity: PdfIdentity,
  paperSize: PaperSize = DEFAULT_PAPER_SIZE,
  stillCurrent: () => boolean = () => true,
  anonymous?: AnonymousPolicy,
  grayscale = false,
) {
  await document.fonts.ready;
  await Promise.all(
    Array.from(source.querySelectorAll("img"), (img) => img.decode().catch(() => undefined)),
  );
  // Font/image completion schedules pagination in a layout effect/observer.
  // Wait for that live DOM to settle before making the export snapshot.
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  if (!stillCurrent() || !source.isConnected)
    throw new Error("The document changed while preparing. Export again to use the latest draft.");
  assertExportFits(source, paperSize);
  const { widthMm, heightMm } = PAPER_SIZES[paperSize];
  const pageHeightPx = heightMm * PX_PER_MM;

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.position = "fixed";
  host.style.left = "-99999px";
  host.style.top = "0";
  host.style.pointerEvents = "none";
  host.style.background = "#ffffff";
  host.style.width = `${widthMm}mm`;

  const clone = source.cloneNode(true) as HTMLElement;
  // Drop the zoom transform, vertical padding, and inter-page gap so the
  // clone renders each page at its true paper size with no decorative chrome.
  clone.style.transform = "none";
  clone.style.width = `${widthMm}mm`;
  clone.style.padding = "0";
  clone.style.gap = "0";
  // Republish paper dimensions so descendant styles (e.g. `.resume-page`)
  // that read CSS vars match the export target even if the live preview
  // was being rendered against the other size.
  clone.style.setProperty("--resume-page-w", `${widthMm}mm`);
  clone.style.setProperty("--resume-page-h", `${heightMm}mm`);

  // Any cloned <img> that came from an external URL needs `crossOrigin`
  // set BEFORE html2canvas reads it — otherwise the browser serves a
  // tainted version of the image and the canvas becomes unreadable. Data
  // URLs and blob: URLs are unaffected.
  for (const img of clone.querySelectorAll<HTMLImageElement>("img")) {
    const src = img.getAttribute("src") ?? "";
    if (src && !src.startsWith("data:") && !src.startsWith("blob:")) {
      img.crossOrigin = "anonymous";
    }
  }

  host.appendChild(clone);
  document.body.appendChild(host);

  try {
    await preparePdfFonts(clone);
    if (document.fonts && typeof document.fonts.ready?.then === "function") {
      await document.fonts.ready.catch(() => undefined);
    }
    // Give the browser a frame to settle layout/style on the freshly
    // inserted clone. Without this, html2canvas can occasionally read
    // positions before the first paint on complex templates.
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    const pageEls = Array.from(clone.querySelectorAll<HTMLElement>(".resume-page"));
    if (pageEls.length === 0) {
      throw new Error("No resume pages found to export.");
    }

    assertExportFits(clone, paperSize);

    const pdf = await PDFDocument.create({ updateMetadata: !anonymous });
    if (!anonymous) pdf.setProducer("CloakResume");
    const width = widthMm * PT_PER_MM;
    const height = heightMm * PT_PER_MM;
    const compactPages: { artwork: string; lines: PdfTextLine[]; links: PdfLink[] }[] = [];

    for (let i = 0; i < pageEls.length; i++) {
      if (!stillCurrent()) throw new Error("The PDF preparation was canceled.");
      const pageEl = pageEls[i]!;
      // Strip preview-only decoration from the clone page. The live proof stays
      // template-true in every theme; clearing filter remains a defensive export
      // guard for pages loaded from older cached styles.
      pageEl.style.boxShadow = "none";
      pageEl.style.borderRadius = "0";
      pageEl.style.filter = "none";

      if (anonymous) checkAnonymousArtwork(pageEl, anonymous);
      const canvas = await html2canvas(pageEl, {
        scale: RENDER_SCALE,
        backgroundColor: "#ffffff",
        useCORS: true,
        allowTaint: true,
        logging: false,
        // The library creates an about:blank iframe that inherits this document’s
        // CSP. Reapplying a cloned CSP meta there makes Firefox evaluate 'self'
        // against the blank document and reject our styles. Keep the inherited
        // policy, and omit the unrelated application UI (including its images).
        ignoreElements: (element) =>
          (element instanceof HTMLMetaElement &&
            element.httpEquiv.toLowerCase() === "content-security-policy") ||
          (element.parentElement === document.body && element !== host),
        // Exact paper dimensions, validated above before rasterisation.
        width: widthMm * PX_PER_MM,
        height: pageHeightPx,
        windowWidth: Math.ceil(widthMm * PX_PER_MM),
        windowHeight: Math.ceil(pageHeightPx),
      });

      const lines = collectTextLines(pageEl, widthMm, heightMm);
      const links = collectLinks(pageEl, widthMm, heightMm);
      if (!stillCurrent()) {
        canvas.width = canvas.height = 0;
        throw new Error("The PDF preparation was canceled.");
      }
      if (grayscale) convertToGrayscale(canvas);
      const png = canvas.toDataURL("image/png");
      canvas.width = canvas.height = 0;
      const artwork = await pdf.embedPng(png);
      // Release the decoded, multi-megabyte pixel array page by page.
      await artwork.embed();
      const page = pdf.addPage([width, height]);
      page.drawImage(artwork, { x: 0, y: 0, width, height });
      addPdfTextLayer(page, lines);
      addLinkAnnotations(page, links);
      // Retain the encoded artwork of this exact export, independent of future
      // edits, page size changes or template switches. Capture only once.
      compactPages.push({ artwork: png, lines, links });
    }

    const checkedFile = async (document: PDFDocument): Promise<PdfExportResult> => {
      const bytes = await document.save();
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
      try {
        const { inspectExportedPdf } = await import("./pdfInspection.ts");
        return { blob, ...(await inspectExportedPdf(bytes, identity, anonymous)) };
      } catch (error) {
        if (anonymous)
          throw new Error("The anonymous PDF could not be verified. No file was downloaded.", {
            cause: error,
          });
        // A blocked worker or a damaged offline cache must not lose a valid PDF.
        return {
          blob,
          pages: document.getPageCount(),
          details: [],
          text: [],
          warnings: [
            "The PDF was created, but its text could not be checked. Open the downloaded file to review it.",
          ],
        };
      }
    };
    const original = await checkedFile(pdf);
    const makeCompact = async (
      level: keyof typeof compressionPresets = "standard",
      current: () => boolean = () => true,
    ) => {
      const compactPdf = await PDFDocument.create({ updateMetadata: !anonymous });
      if (!anonymous) compactPdf.setProducer("CloakResume");
      for (const snapshot of compactPages) {
        if (!current()) throw new Error("Compression was canceled.");
        const artwork = await compactArtwork(snapshot.artwork, level);
        if (!artwork)
          throw new Error("The browser could not compress this page. Try the original size.");
        const page = compactPdf.addPage([width, height]);
        const image = await (artwork.startsWith("data:image/png")
          ? compactPdf.embedPng(artwork)
          : compactPdf.embedJpg(artwork));
        await image.embed();
        page.drawImage(image, { x: 0, y: 0, width, height });
        addPdfTextLayer(page, snapshot.lines);
        addLinkAnnotations(page, snapshot.links);
      }
      return checkedFile(compactPdf);
    };
    return { original, makeCompact };
  } finally {
    document.body.removeChild(host);
  }
}
