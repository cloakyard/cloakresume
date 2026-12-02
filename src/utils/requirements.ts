import type {
  EvidencePassage,
  RequirementDecision,
  RequirementResult,
  ResumeData,
  ReviewSettings,
} from "../types.ts";
import { plainText } from "./richText.tsx";

export const REVIEW_LANGUAGES = [
  ["en-US", "English (US)"],
  ["en-GB", "English (UK)"],
  ["es", "Spanish"],
  ["fr", "French"],
  ["de", "German"],
  ["hi", "Hindi"],
  ["ja", "Japanese"],
  ["pt", "Portuguese"],
  ["zh", "Chinese"],
  ["und", "Other language"],
] as const;

export function hasWritingReview(language = "en-US") {
  return language === "en-US" || language === "en-GB";
}

export function normalizeReviewSettings(value: unknown): ReviewSettings | undefined {
  if (!value || typeof value !== "object") return;
  const input = value as Record<string, unknown>;
  const settings: ReviewSettings = {};
  if (REVIEW_LANGUAGES.some(([code]) => code === input.language))
    settings.language = input.language as string;
  if (typeof input.jobDescription === "string" && Array.isArray(input.decisions)) {
    const decisions: RequirementDecision[] = [];
    for (const entry of input.decisions) {
      if (!entry || typeof entry.requirement !== "string" || !entry.requirement.trim()) continue;
      if (!Object.hasOwn(entry, "passage")) decisions.push({ requirement: entry.requirement });
      else if (typeof entry.passage?.source === "string" && typeof entry.passage?.text === "string")
        decisions.push({
          requirement: entry.requirement,
          passage: { source: entry.passage.source, text: entry.passage.text },
        });
    }
    if (decisions.length)
      Object.assign(settings, { jobDescription: input.jobDescription, decisions });
  }
  return Object.keys(settings).length ? settings : undefined;
}

export function withRequirementDecision(
  review: ReviewSettings | undefined,
  jobDescription: string,
  requirement: string,
  choice: "automatic" | "gap" | EvidencePassage,
): ReviewSettings {
  const decisions = (
    review?.jobDescription === jobDescription ? (review.decisions ?? []) : []
  ).filter((item) => item.requirement !== requirement);
  if (choice === "gap") decisions.push({ requirement });
  else if (choice !== "automatic")
    decisions.push({ requirement, passage: { source: choice.source, text: choice.text } });
  return { language: review?.language, jobDescription, decisions };
}

function collectEvidence(r: ResumeData): EvidencePassage[] {
  const passages: EvidencePassage[] = [];
  function add(source: string, label: string, ...fields: (string | undefined)[]) {
    const text = fields
      .map((s) => plainText(s || "").trim())
      .filter(Boolean)
      .join(" · ");
    if (text) passages.push({ source, label, text });
  }
  for (const job of r.experience) {
    const label = [job.title, job.company].filter(Boolean).join(" at ") || "Experience";
    for (const bullet of job.bullets) add("experience.bullet." + job.id, label, bullet);
    add(
      "experience.role." + job.id,
      "Experience",
      job.title,
      job.company,
      job.location,
      job.start,
      job.end,
    );
  }
  for (const p of r.projects) {
    const label = p.name || "Project";
    for (const bullet of p.roles ?? []) add("project.role." + p.id, label, bullet);
    add("project.description." + p.id, label, p.description);
    add("project.name." + p.id, "Project", p.name);
    add("project.stack." + p.id, label, ...p.stack);
  }
  add("profile.summary", "Professional summary", r.profile.summary);
  for (const s of r.skills) add("skill." + s.id, "Skills", s.label, s.items);
  for (const s of r.custom) {
    for (const b of s.bullets) add("custom.bullet." + s.id, s.header || "Custom section", b);
    add("custom.heading." + s.id, "Section", s.header);
  }
  for (const e of r.education)
    add("education." + e.id, "Education", e.degree, e.school, e.location, e.start, e.end, e.detail);
  for (const c of r.certifications)
    add("certification." + c.id, "Certification", c.name, c.issuer, c.year);
  for (const a of r.awards) add("award." + a.id, "Award", a.title, a.detail);
  for (const l of r.languages) add("language." + l.id, "Language", l.name, l.level);
  for (const q of r.quickStats) add("stat." + q.id, "Quick stat", q.value, q.label);
  for (const e of r.extras) add("extra." + e.id, "Additional details", e.label, e.value);
  for (const t of r.tools) add("tool", r.toolsLabel || "Tools", t);
  for (const i of r.interests) add("interest", r.interestsLabel || "Interests", i);
  add("profile.title", "Profile title", r.profile.title);
  return passages;
}

const listWords = new Set(
  "java javascript typescript kubernetes terraform python go ai ux ui c c++ c# r sql rust leadership mentoring retention aws php css html kotlin swift react accessibility excel tableau".split(
    " ",
  ),
);
const stopWords = new Set(
  "a an and are as at be been being by can could do does for from has have in into is it its may must of on or our should that the their these this those to we will with would you your".split(
    " ",
  ),
);
const requirementPrefix =
  /^(?:(?:demonstrated|prior|professional|proven|hands-on)\s+)?(?:experience|proficiency|knowledge|familiarity|expertise)\s+(?:with|in|of)\s+/iu;
const headings =
  /^(?:(?:minimum|required|preferred|desired|essential|key|basic|job|technical)\s+)*(?:qualifications?|requirements?|responsibilities|skills|nice to have|must have)\s*:?$/iu;

function requirementsFromPosting(jd: string) {
  const phrases = new Map<string, string>();
  function add(label: string) {
    const key = label.toLowerCase();
    if (!phrases.has(key)) phrases.set(key, label);
  }
  for (const part of jd
    .normalize("NFKC")
    .split(/(?:\r?\n|[•;；。！？、]|,(?!\d)\s*|[.!?](?=\s|$))+/u)) {
    const phrase = part
      .trim()
      .replace(/^(?:[-*–—]\s*|and\s+)/iu, "")
      .replace(
        /^(?:(?:required|preferred|essential|technical|minimum)\s*(?:skills|qualifications|requirements)?|skills|qualifications|requirements)\s*:\s*/iu,
        "",
      )
      .trim();
    if (
      !phrase ||
      headings.test(phrase) ||
      phrase
        .toLowerCase()
        .split(/\s+/u)
        .every((w) => stopWords.has(w) || /^\d+$/u.test(w)) ||
      !/\p{L}/u.test(phrase)
    )
      continue;
    const words = phrase.replace(requirementPrefix, "").split(/\s+(?:and\s+)?/iu);
    const standalone = (word: string) =>
      listWords.has(word.toLowerCase()) || /^[A-Z][A-Z0-9+#]{1,8}$/u.test(word);
    // A pasted list may contain both individual skills and a phrase such as "cloud systems".
    // Keep full sentences and ordinary multi-word requirements intact.
    if (
      words.length > 1 &&
      standalone(words[0]) &&
      standalone(words[1]) &&
      !words.some((word) => stopWords.has(word.toLowerCase()))
    ) {
      let group: string[] = [];
      for (const word of words) {
        if (standalone(word)) {
          if (group.length) add(group.join(" "));
          group = [];
          add(word);
        } else group.push(word);
      }
      if (group.length) add(group.join(" "));
    } else add(phrase);
  }
  return Array.from(phrases);
}

function searchText(text: string) {
  return text.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}

const continuesWord = /[\p{L}\p{M}\p{N}_+#]/u;
const unspacedScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

// Match literal words and phrases without building regular expressions from pasted postings.
function countOccurrences(text: string, phrase: string) {
  if (!phrase) return 0;
  let count = 0;
  for (
    let index = text.indexOf(phrase);
    index !== -1;
    index = text.indexOf(phrase, index + phrase.length)
  ) {
    const before = text.slice(Math.max(0, index - 2), index).match(/.$/u)?.[0] ?? "";
    const after =
      text.slice(index + phrase.length, index + phrase.length + 2).match(/^./u)?.[0] ?? "";
    if (
      (!continuesWord.test(before) || unspacedScript.test(phrase[0])) &&
      (!continuesWord.test(after) || unspacedScript.test(phrase.at(-1)!))
    )
      count++;
  }
  return count;
}

export function reviewRequirements(resume: ResumeData, jobDescription: string) {
  const evidence = jobDescription.trim() ? collectEvidence(resume) : [];
  const texts = evidence.map((p) => searchText(p.text));
  const decisions = new Map(
    (resume.review?.jobDescription === jobDescription ? resume.review.decisions : [])?.map((d) => [
      d.requirement,
      d,
    ]),
  );
  const requirements: RequirementResult[] = requirementsFromPosting(jobDescription).map(
    ([requirement, label]) => {
      const decision = decisions.get(requirement);
      if (decision) {
        if (!decision.passage) return { requirement, label, status: "gap", count: 0 };
        const linked = evidence.find(
          (p) => p.source === decision.passage!.source && p.text === decision.passage!.text,
        );
        return {
          requirement,
          label,
          status: linked ? "linked" : "changed",
          evidence: linked,
          count: 0,
        };
      }
      const phrase = searchText(requirement).replace(requirementPrefix, "");
      let count = 0;
      let first: EvidencePassage | undefined;
      for (const [index, text] of texts.entries()) {
        const matches = countOccurrences(text, phrase);
        if (matches) {
          count += matches;
          first ??= evidence[index];
        }
      }
      return { requirement, label, status: count ? "matched" : "absent", count, evidence: first };
    },
  );
  return { requirements, evidence };
}
