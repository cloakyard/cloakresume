import { SECTIONS, type SectionId } from "../components/SectionRail.tsx";
import { blankResume } from "../data/blankResume.ts";
import { TEMPLATES } from "../templates/index.ts";
import type { ResumeData, TemplateId } from "../types.ts";
import { normalizePrimaryColor } from "./colors.ts";
import {
  availableCorrections,
  correctFact,
  readPreviousFacts,
  recordChangedFacts,
  resumeFacts,
  type FactCorrection,
  type PreviousFact,
} from "./facts.ts";
import { normalizeResumeData } from "./fileIO.ts";
import { resolvePaperSize, type PaperSize } from "./paperSize.ts";

/** Existing installations keep their original record as the base résumé. */
export const BASE_DRAFT = "cloakresume:v1";
const APPLICATION_PREFIX = "cloakresume:application:";
const CURRENT_KEY = "cloakresume:current-draft";
export const DEFAULT_TEMPLATE_ID: TemplateId = "classic-sidebar";

export interface DraftContent {
  resume: ResumeData;
  templateId: TemplateId;
  primary: string;
  paperSize: PaperSize;
  jobDescription: string;
  activeSection: SectionId;
  applicationLabel: string;
}

export interface LocalDraft {
  /** Only this tab may write an isolated fallback copy without coordination. */
  isolatedWriter?: boolean;
  key: string;
  content: DraftContent;
  savedAt?: string;
  previousFacts?: PreviousFact[];
}

export function resolveTemplateId(candidate: unknown): TemplateId {
  return typeof candidate === "string" && Object.hasOwn(TEMPLATES, candidate)
    ? (candidate as TemplateId)
    : DEFAULT_TEMPLATE_ID;
}

export function readDraft(key: string, raw = localStorage.getItem(key)): LocalDraft | undefined {
  if (!raw) return;
  let record;
  try {
    record = JSON.parse(raw);
  } catch {
    return;
  }
  if (!record?.resume || typeof record.resume !== "object" || Array.isArray(record.resume)) return;
  return {
    key,
    previousFacts: key === BASE_DRAFT ? readPreviousFacts(record.previousFacts) : undefined,
    savedAt: typeof record.savedAt === "string" ? record.savedAt : undefined,
    content: {
      resume: normalizeResumeData(record.resume),
      templateId: resolveTemplateId(record.templateId),
      primary: normalizePrimaryColor(record.primary),
      paperSize: resolvePaperSize(record.paperSize),
      jobDescription: typeof record.jobDescription === "string" ? record.jobDescription : "",
      activeSection:
        SECTIONS.find((section) => section.id === record.activeSection)?.id ?? "profile",
      applicationLabel: typeof record.applicationLabel === "string" ? record.applicationLabel : "",
    },
  };
}

export function isDraftKey(key: string) {
  return key === BASE_DRAFT || key.startsWith(APPLICATION_PREFIX);
}

export function initialDraft(): LocalDraft {
  const keys = new Set<string>();
  for (const storageName of ["sessionStorage", "localStorage"] as const) {
    try {
      const key = window[storageName].getItem(CURRENT_KEY);
      if (key && isDraftKey(key)) keys.add(key);
    } catch {
      /* Storage may be restricted by browser settings. */
    }
  }
  keys.add(BASE_DRAFT);
  for (const key of keys) {
    try {
      const draft = readDraft(key);
      if (draft) return draft;
    } catch {
      /* An unreadable application copy does not hide the base résumé. */
    }
  }
  return emptyBase();
}

export function emptyBase(): LocalDraft {
  return {
    key: BASE_DRAFT,
    content: {
      resume: blankResume,
      templateId: DEFAULT_TEMPLATE_ID,
      primary: "#047857",
      paperSize: resolvePaperSize(undefined),
      jobDescription: "",
      activeSection: "profile",
      applicationLabel: "",
    },
  };
}

export function rememberDraft(key: string, shared = true) {
  try {
    sessionStorage.setItem(CURRENT_KEY, key);
    if (shared) localStorage.setItem(CURRENT_KEY, key);
  } catch {
    // The draft itself is already durable; a recent selection is optional.
  }
}

export function listDrafts() {
  const drafts: LocalDraft[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !isDraftKey(key)) continue;
    try {
      const draft = readDraft(key);
      if (draft) drafts.push(draft);
    } catch {
      // One malformed record must not hide other local work.
    }
  }
  if (!drafts.some((draft) => draft.key === BASE_DRAFT)) drafts.push(emptyBase());
  return drafts.sort(
    (a, b) =>
      Number(b.key === BASE_DRAFT) - Number(a.key === BASE_DRAFT) ||
      (b.savedAt ?? "").localeCompare(a.savedAt ?? ""),
  );
}

export function writeDraft(key: string, content: DraftContent, previous?: LocalDraft): LocalDraft {
  const previousFacts =
    key === BASE_DRAFT && previous
      ? recordChangedFacts(
          previous.previousFacts ?? [],
          previous.content.resume,
          content.resume,
          () =>
            listDrafts()
              .filter((draft) => draft.key !== BASE_DRAFT)
              .map((draft) => draft.content.resume),
        )
      : [];
  const savedAt = new Date().toISOString();
  localStorage.setItem(
    key,
    JSON.stringify({ ...content, savedAt, ...(previousFacts.length && { previousFacts }) }),
  );
  return { key, content, savedAt, previousFacts };
}

export function createApplication(content: DraftContent, name: string) {
  return writeDraft(APPLICATION_PREFIX + uniqueDraftId(), {
    ...content,
    applicationLabel: name.trim(),
  });
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, i) => same(value, b[i]));
  if (!object(a) || !object(b)) return false;
  // Optional properties can be omitted when JSON is reloaded.
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!same(a[key], b[key])) return false;
  }
  return true;
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Merge independent fields. Reordering a list and editing it concurrently keeps both versions. */
export function mergeDraft(base: DraftContent, local: DraftContent, remote: DraftContent) {
  let conflict = false;
  function merge(before: unknown, current: unknown, other: unknown, field: string): unknown {
    if (same(before, current)) return other;
    if (same(before, other) || same(current, other)) return current;
    // An open copy can edit the text of a role while its end date is being
    // corrected. Merge aligned identified rows without merging moves or deletions.
    if (
      Array.isArray(before) &&
      Array.isArray(current) &&
      Array.isArray(other) &&
      before.length === current.length &&
      before.length === other.length &&
      before.every(
        (row, i) =>
          typeof row?.id === "string" && row.id === current[i]?.id && row.id === other[i]?.id,
      )
    ) {
      return current.map((row, i) => merge(before[i], row, other[i], field));
    }
    if (object(before) && object(current) && object(other)) {
      const result: Record<string, unknown> = {};
      for (const key of new Set([
        ...Object.keys(before),
        ...Object.keys(current),
        ...Object.keys(other),
      ])) {
        const value = merge(before[key], current[key], other[key], key);
        if (value !== undefined) result[key] = value;
      }
      return result;
    }
    // Different editor tabs often have different panels open.
    if (field !== "activeSection") conflict = true;
    return current;
  }
  const content = merge(base, local, remote, "") as DraftContent;
  return { content, conflict };
}

export function uniqueDraftId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function signalWriter(key: string, current = true) {
  const requestKey = `cloakresume:request-lock:${key}`;
  localStorage.setItem(requestKey, uniqueDraftId());
  localStorage.removeItem(requestKey);
  if (current) window.dispatchEvent(new Event(requestKey));
}

/** A read-write IndexedDB transaction serializes callbacks on plain-HTTP LAN origins too. */
let lockDatabase: Promise<IDBDatabase> | undefined;
export async function withDraftWrite(key: string, apply: () => void, signal?: AbortSignal) {
  if (navigator.locks) {
    signalWriter(key);
    await navigator.locks.request(key, { signal }, apply);
    return;
  }
  lockDatabase ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("cloakresume-write-coordination", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("writers");
    open.onsuccess = () => {
      open.result.onversionchange = () => {
        open.result.close();
        lockDatabase = undefined;
      };
      resolve(open.result);
    };
    open.onerror = () => reject(open.error);
  }).catch((error: unknown) => {
    lockDatabase = undefined;
    throw error;
  });
  const db = await lockDatabase;
  if (signal?.aborted) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("writers", "readwrite");
    tx.objectStore("writers").get(key).onsuccess = () => {
      if (signal?.aborted) return;
      try {
        apply();
      } catch (error) {
        reject(error);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteApplication(key: string) {
  if (key === BASE_DRAFT || !isDraftKey(key)) throw new Error("Choose an application copy.");
  await withDraftWrite(key, () => localStorage.removeItem(key));
}

export function reviewFactCorrections(drafts: LocalDraft[]) {
  const base = drafts.find((draft) => draft.key === BASE_DRAFT);
  if (!base?.previousFacts?.length) return [];
  return availableCorrections(
    base.content.resume,
    base.previousFacts,
    drafts
      .filter((draft) => draft.key !== BASE_DRAFT)
      .map((draft) => ({
        key: draft.key,
        label: draft.content.applicationLabel || "Application copy",
        resume: draft.content.resume,
      })),
  );
}

export type CorrectionResult = "updated" | "changed" | "unavailable" | "failed";

/** Both records are re-read while locked; applying never writes a reviewed snapshot back. */
export async function applyDraftCorrection(
  reviewed: FactCorrection,
  key: string,
  signal: AbortSignal,
): Promise<CorrectionResult> {
  if (!key.startsWith(APPLICATION_PREFIX) || !reviewed.copies.some((copy) => copy.key === key))
    return "unavailable";
  const { previous, current } = reviewed;
  let result: CorrectionResult = "changed";
  const apply = () => {
    if (signal.aborted) return;
    const base = readDraft(BASE_DRAFT);
    const copy = readDraft(key);
    if (!copy || !base) {
      result = "unavailable";
      return;
    }
    const fresh = resumeFacts(base.content.resume).get(current.key);
    if (!fresh || fresh.value !== current.value || fresh.context !== current.context) return;
    if (
      !base.previousFacts?.some(
        (item) =>
          item.key === previous.key &&
          item.value === previous.value &&
          item.context === previous.context,
      )
    )
      return;
    const resume = correctFact(copy.content.resume, previous, fresh);
    if (!resume) return;
    writeDraft(key, { ...copy.content, resume });
    result = "updated";
  };
  try {
    if (navigator.locks) {
      // All multi-draft operations acquire the base first. The signal gives an
      // open editor a chance to save in-flight changes before yielding its lease.
      signalWriter(BASE_DRAFT);
      await navigator.locks.request(BASE_DRAFT, { signal }, async () => {
        await withDraftWrite(key, apply, signal);
      });
    } else {
      // A readwrite IndexedDB transaction already excludes all other draft writes.
      await withDraftWrite(key, apply, signal);
    }
  } catch {
    result = "failed";
  }
  return result;
}
