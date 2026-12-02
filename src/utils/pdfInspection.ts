import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { ContactLink } from "../types.ts";

GlobalWorkerOptions.workerSrc = workerUrl;

export interface PdfIdentity {
  name: string;
  title: string;
  contact: ContactLink[];
}

export interface PdfExportResult {
  blob: Blob;
  pages: number;
  text: string[];
  details: { label: string; value: string; found: boolean }[];
  warnings: string[];
}

function normalizedText(text: string) {
  // Extraction can split a wrapped email or a name at a layout boundary.
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\u00ad\u200b]+/gu, "");
}

/** Read the finalized bytes with an independent parser, exactly as a recipient could. */
export async function inspectExportedPdf(bytes: Uint8Array, identity: PdfIdentity) {
  const task = getDocument({ data: bytes, useSystemFonts: false, useWorkerFetch: false });
  try {
    const doc = await task.promise;
    const text: string[] = [];
    for (let index = 1; index <= doc.numPages; index++) {
      const page = await doc.getPage(index);
      const content = await page.getTextContent({ disableNormalization: true });
      let pageText = "";
      for (const item of content.items)
        if ("str" in item) pageText += item.str + (item.hasEOL ? "\n" : "");
      text.push(pageText);
      page.cleanup();
    }
    const extracted = text.map((page) => {
      const offsets: number[] = [];
      let searchable = "";
      for (const { segment, index } of new Intl.Segmenter(undefined, {
        granularity: "grapheme",
      }).segment(page)) {
        const normalized = normalizedText(segment);
        searchable += normalized;
        for (let i = 0; i < normalized.length; i++) offsets.push(index);
      }
      return { page, searchable, offsets };
    });
    const contacts = identity.contact.filter((contact) => contact.value.trim());
    const expected = [
      { label: "Name", value: identity.name },
      ...contacts.map(({ kind, value }) => ({
        label: kind === "linkedin" ? "LinkedIn" : kind[0].toUpperCase() + kind.slice(1),
        value,
      })),
    ].filter(({ value }) => value.trim());
    const details = expected.map(({ label, value }) => {
      const needle = normalizedText(value);
      for (const { page, searchable, offsets } of extracted) {
        const start = searchable.indexOf(needle);
        if (needle && start >= 0) {
          const end = offsets[start + needle.length] ?? page.length;
          return { label, value: page.slice(offsets[start], end).trim(), found: true };
        }
      }
      return { label, value, found: false };
    });
    const warnings: string[] = [];
    if (!identity.name.trim()) warnings.push("Your draft has no name.");
    if (!contacts.length) warnings.push("Your draft has no contact details.");
    if (identity.name.trim() === "Your Name" || identity.title.trim() === "Your headline")
      warnings.push("Your draft still contains an example name or headline.");
    return { pages: doc.numPages, details, warnings, text };
  } finally {
    await task.destroy();
  }
}
