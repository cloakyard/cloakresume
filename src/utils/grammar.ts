/**
 * Grammar / spelling / style analysis powered by Harper.
 *
 * Harper is a Rust grammar checker compiled to WebAssembly — it runs in a
 * dedicated worker (owned by `WorkerLinter`) so main-thread keystrokes
 * stay buttery. The WASM payload is ~18 MB raw / ~7 MB gzipped, so the
 * download is surfaced as visible progress on the first analysis tap.
 *
 * Once loaded, the linter is held by the application hook for the lifetime
 * of the tab — subsequent scans don't re-download or re-instantiate.
 *
 * Nothing leaves the browser; everything (binary, dictionary, rules) is
 * bundled at build time.
 */

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { GrammarIssue, GrammarIssueKind, GrammarReport, ResumeData } from "../types.ts";

import { excludedFitSegments } from "./pageFit.ts";
import { hasWritingReview } from "./requirements.ts";
import { plainText } from "./richText.tsx";

/**
 * Flatten the résumé into labelled prose segments. Only free-form writing
 * fields are included — structured fields (names, employers, dates) would
 * produce pure noise.
 */
type GrammarSource = Pick<ResumeData, "experience" | "projects" | "awards" | "custom"> & {
  summary: string;
  language: string;
  hidden: Set<string>;
};

function buildGrammarSegments(resume: GrammarSource) {
  const out: Array<{ id: string; label: string; text: string }> = [];
  const summary = resume.summary.trim();
  if (summary) {
    out.push({
      id: "profile.summary",
      label: "Professional summary",
      text: plainText(summary),
    });
  }
  resume.experience.forEach((role, i) => {
    const roleLabel = role.title.trim() || role.company.trim() || `Role #${i + 1}`;
    role.bullets.forEach((b, bi) => {
      const trimmed = b.trim();
      if (!trimmed) return;
      out.push({
        id: `experience.${i}.bullets.${bi}`,
        label: `${roleLabel} · bullet ${bi + 1}`,
        text: plainText(trimmed),
      });
    });
  });
  resume.projects.forEach((p, i) => {
    const projLabel = p.name.trim() || `Project #${i + 1}`;
    const desc = p.description.trim();
    if (desc) {
      out.push({
        id: `projects.${i}.description`,
        label: `${projLabel} · description`,
        text: plainText(desc),
      });
    }
    (p.roles ?? []).forEach((r, ri) => {
      const trimmed = r.trim();
      if (!trimmed) return;
      out.push({
        id: `projects.${i}.roles.${ri}`,
        label: `${projLabel} · role ${ri + 1}`,
        text: plainText(trimmed),
      });
    });
  });
  resume.awards.forEach((a, i) => {
    const detail = a.detail.trim();
    if (detail) {
      out.push({
        id: `awards.${i}.detail`,
        label: `${a.title.trim() || `Award #${i + 1}`} · detail`,
        text: plainText(detail),
      });
    }
  });
  resume.custom.forEach((section, i) => {
    section.bullets.forEach((bullet, bi) => {
      if (bullet.trim())
        out.push({
          id: `custom.${i}.bullets.${bi}`,
          label: `${section.header.trim() || "Custom section"} · bullet ${bi + 1}`,
          text: plainText(bullet.trim()),
        });
    });
  });
  return resume.hidden.size ? out.filter((segment) => !resume.hidden.has(segment.id)) : out;
}

/**
 * Map Harper's rich lint kinds into the four buckets the ATS panel cares
 * about. Anything Harper considers "Style" (passive voice, wordiness,
 * clarity) lands in the style bucket; punctuation/agreement/tense land in
 * grammar; spelling is its own; repetition piggybacks on grammar so
 * "the the" isn't buried as style.
 */
function classify(rawKind: string): GrammarIssueKind {
  const k = rawKind.toLowerCase();
  if (k.includes("spell") || k.includes("misspell")) return "spelling";
  if (k.includes("style") || k.includes("passive") || k.includes("word")) return "style";
  if (k.includes("read") || k.includes("sentence") || k.includes("clarity")) return "readability";
  return "grammar";
}

/** Count words in the segment for issue-density scoring. */
function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

type HarperLinter = {
  setup(): Promise<void>;
  getDialect(): Promise<number>;
  setDialect(dialect: number): Promise<void>;
  lint(
    text: string,
    options?: { language?: "plaintext" | "markdown" },
  ): Promise<
    Array<{
      get_problem_text(): string;
      lint_kind_pretty(): string;
      message(): string;
      suggestions(): Array<{ get_replacement_text(): string }>;
    }>
  >;
  importWords(words: string[]): Promise<void>;
};

/**
 * Acronyms, product names, and newer tech/AI jargon that Harper's curated
 * dictionary may still flag. Imported once per linter lifetime.
 */
const PERSONAL_DICTIONARY = [
  "agentic",
  "multimodal",
  "observability",
  "autoscaling",
  "containerization",
  "dockerized",
  "kubernetes",
  "microservices",
  "microservice",
  "serverless",
  "roadmap",
  "roadmaps",
  "upskilling",
  "reskilling",
  "onboarding",
  "offboarding",
  "fullstack",
  "webhook",
  "webhooks",
  "backend",
  "frontend",
  "MLOps",
  "DevOps",
  "GraphQL",
  "Kubernetes",
  "TypeScript",
  "JavaScript",
  "Postgres",
  "PostgreSQL",
  "MongoDB",
  "SaaS",
  "PaaS",
  "IaaS",
  "APIs",
  "LLM",
  "LLMs",
  "RAG",
  "OKRs",
  "KPIs",
  "NPS",
  "ARR",
  "MRR",
  "GTM",
];

/**
 * Fetch Harper's WASM with a streaming reader so callers can render
 * byte-level progress, then hand it to a WorkerLinter as a blob URL.
 * Release the blob after setup; repeat scans reuse the initialized worker.
 */
async function loadLinter(onProgress: (pct: number | null) => void): Promise<HarperLinter> {
  // Importing `harper.js/binary` makes Vite fingerprint + emit the .wasm
  // and sets `binary.url` to the resolved asset URL. We piggyback on that
  // URL to do our own progress-tracked fetch.
  const [{ binary }, { createBinaryModuleFromUrl, WorkerLinter, Dialect }] = await Promise.all([
    import("harper.js/binary"),
    import("harper.js"),
  ]);

  const wasmUrl = binary.url.toString();
  const resp = await fetch(wasmUrl);
  if (!resp.ok || !resp.body) {
    throw new Error(`Failed to fetch Harper WASM: ${resp.status}`);
  }
  // Fetch exposes decoded bytes; an encoded Content-Length is not that total.
  const encoding = resp.headers.get("content-encoding");
  const length = Number(resp.headers.get("content-length"));
  const total =
    (!encoding || encoding === "identity") && Number.isFinite(length) && length > 0 ? length : null;
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  onProgress(total === null ? null : 0);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    received += value.length;
    if (total) onProgress(Math.min(1, received / total));
  }
  onProgress(1);

  const blob = new Blob(chunks as BlobPart[], { type: "application/wasm" });
  const blobUrl = URL.createObjectURL(blob);
  const customBinary = createBinaryModuleFromUrl(blobUrl);
  const linter = new WorkerLinter({
    binary: customBinary,
    dialect: Dialect.American,
  }) as unknown as HarperLinter;
  try {
    await linter.setup();
    await linter.importWords(PERSONAL_DICTIONARY);
    return linter;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/**
 * Filter out spelling hits on capitalised proper-noun-looking tokens.
 * Résumés are full of names, employers, and products that neither Harper's
 * curated dictionary nor our personal list will know about; flagging every
 * one drowns real typos.
 */
function isProperNoun(actual: string): boolean {
  return /^[A-Z]/.test(actual) && !/^[A-Z]+$/.test(actual);
}

export interface UseGrammarScan {
  /** Latest completed report, or null if nothing has been scanned yet. */
  report: GrammarReport | null;
  error: string | null;
  /** True while a scan is in flight (includes first-time engine download). */
  scanning: boolean;
  /** True once the Harper WASM is loaded and the linter is ready. */
  engineReady: boolean;
  /** Measured 0…1 download fraction, or null when the total is unknown. */
  engineProgress: number | null;
  /** Completion of the current document's report, never the time the dialog opened. */
  completedAt: number | null;
  /** Trigger a fresh scan. First call also downloads + instantiates Harper. */
  scan: () => void;
}

export function useGrammarScan(document: ResumeData): UseGrammarScan {
  const {
    profile: { summary },
    experience,
    projects,
    awards,
    custom,
  } = document;
  const language = document.review?.language ?? "en-US";
  const fit = document.pageFit;
  const resume = useMemo(
    () => ({
      summary,
      experience,
      projects,
      awards,
      custom,
      language,
      hidden: excludedFitSegments({ experience, projects, custom }, fit),
    }),
    [summary, experience, projects, awards, custom, language, fit],
  );
  const [result, setResult] = useState<{
    resume: GrammarSource;
    report: GrammarReport | null;
    scanning: boolean;
    error: string | null;
    completedAt: number | null;
  } | null>(null);
  const [engineReady, setEngineReady] = useState(false);
  const [engineProgress, setEngineProgress] = useState<number | null>(null);
  const inFlight = useRef<{ resume: GrammarSource; requestId: number } | null>(null);
  const linterRef = useRef<HarperLinter | null>(null);
  const linterPromiseRef = useRef<Promise<HarperLinter> | null>(null);
  const latestRequestRef = useRef(0);
  const resumeRef = useRef(resume);

  useLayoutEffect(() => {
    resumeRef.current = resume;
    // A report belongs to one document revision, including while a scan is running.
    latestRequestRef.current++;
  }, [resume]);

  const scan = useCallback(() => {
    const scannedResume = resumeRef.current;
    if (!hasWritingReview(scannedResume.language)) return;
    if (
      inFlight.current?.resume === scannedResume &&
      inFlight.current.requestId === latestRequestRef.current
    )
      return;
    const requestId = ++latestRequestRef.current;
    inFlight.current = { resume: scannedResume, requestId };
    setResult({
      resume: scannedResume,
      report: null,
      scanning: true,
      error: null,
      completedAt: null,
    });

    const ensureLinter = async (): Promise<HarperLinter> => {
      if (linterRef.current) return linterRef.current;
      if (!linterPromiseRef.current) {
        setEngineProgress(null);
        linterPromiseRef.current = loadLinter((pct) => {
          setEngineProgress(pct);
        })
          .then((linter) => {
            linterRef.current = linter;
            setEngineReady(true);
            return linter;
          })
          .catch((failure: unknown) => {
            linterPromiseRef.current = null;
            throw failure;
          });
      }
      return linterPromiseRef.current;
    };

    void (async () => {
      try {
        const linter = await ensureLinter();
        if (requestId !== latestRequestRef.current) return;
        const { Dialect } = await import("harper.js");
        if (requestId !== latestRequestRef.current) return;
        const nextDialect = scannedResume.language === "en-GB" ? Dialect.British : Dialect.American;
        const currentDialect = await linter.getDialect();
        if (requestId !== latestRequestRef.current) return;
        if (currentDialect !== nextDialect) {
          // Harper constructs a fresh dictionary when switching dialects.
          await linter.setDialect(nextDialect);
          await linter.importWords(PERSONAL_DICTIONARY);
        }
        const segments = buildGrammarSegments(scannedResume);
        const issues: GrammarIssue[] = [];
        let wordsChecked = 0;
        for (const seg of segments) {
          if (requestId !== latestRequestRef.current) return;
          wordsChecked += countWords(seg.text);
          const lints = await linter.lint(seg.text, { language: "plaintext" });
          for (const lint of lints) {
            const rawKind = lint.lint_kind_pretty();
            const kind = classify(rawKind);
            const actual = lint.get_problem_text();
            if (kind === "spelling" && isProperNoun(actual)) continue;
            const suggestions = lint
              .suggestions()
              .map((s) => s.get_replacement_text())
              .filter((s) => s.length > 0)
              .slice(0, 3);
            issues.push({
              segmentId: seg.id,
              segmentLabel: seg.label,
              kind,
              actual,
              suggestions,
              reason: lint.message(),
            });
          }
        }
        if (requestId !== latestRequestRef.current) return;
        setResult({
          resume: scannedResume,
          report: { issues, wordsChecked },
          completedAt: Date.now(),
          scanning: false,
          error: null,
        });
      } catch {
        if (requestId !== latestRequestRef.current) return;
        setResult({
          resume: scannedResume,
          report: null,
          completedAt: null,
          scanning: false,
          error:
            "Writing review could not finish. Check your connection if the engine has not downloaded, then choose Re-scan. Your résumé stays on this device.",
        });
      } finally {
        if (inFlight.current?.requestId === requestId) inFlight.current = null;
      }
    })();
  }, []);

  // Invalidate stale results during render without scheduling another update on
  // every keystroke. Only actual scan progress writes to state.
  const current = result?.resume === resume ? result : null;
  return {
    report: current?.report ?? null,
    scanning: current?.scanning ?? false,
    engineReady,
    engineProgress,
    completedAt: current?.completedAt ?? null,
    error: current?.error ?? null,
    scan,
  };
}
