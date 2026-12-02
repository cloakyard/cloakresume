/**
 * Applicant Tracking System (ATS) scoring.
 *
 * The scorer evaluates the resume data across several dimensions that
 * real-world ATS pipelines care about — contact completeness, keyword
 * relevance, quantifiable impact in bullets, action-verb usage, summary
 * length, structural markers like education & skills, and an optional
 * target job description match.
 *
 * Scoring is deterministic and purely local: nothing ever leaves the
 * browser.
 */

import type { AtsIssue, AtsReport, GrammarIssue, GrammarReport, ResumeData } from "../types.ts";
import { hasWritingReview, reviewRequirements } from "./requirements.ts";
import { plainText } from "./richText.tsx";

const ACTION_VERBS = new Set([
  "architected",
  "built",
  "created",
  "delivered",
  "designed",
  "developed",
  "drove",
  "drive",
  "engineered",
  "established",
  "expanded",
  "improved",
  "increased",
  "integrated",
  "launched",
  "led",
  "leveraged",
  "managed",
  "mentored",
  "migrated",
  "optimised",
  "optimized",
  "owned",
  "pioneered",
  "reduced",
  "refactored",
  "resolved",
  "scaled",
  "shipped",
  "spearheaded",
  "standardised",
  "standardized",
  "streamlined",
  "transformed",
  "translated",
  "unblocked",
  "rolled",
  "recognised",
  "recognized",
  "implemented",
]);

/** Numeric outcome cues in achievements. Ignore isolated calendar years. */
function containsMetric(text: string) {
  return (
    plainText(text)
      .normalize("NFKC")
      .match(/\p{N}+(?:[.,]\p{N}+)*\s*[%×+]?/gu) ?? []
  ).some((number) => !/^(?:19|20)\d{2}$/u.test(number.trim()));
}

/**
 * Lorem-ipsum vocabulary. A single occurrence is meaningless (Latin shows up
 * in real resumes — "ad hoc", "et al.") but a high density of these tokens in
 * prose is a near-certain signal of placeholder content.
 */
const LOREM_WORDS = new Set([
  "lorem",
  "ipsum",
  "dolor",
  "sit",
  "amet",
  "consectetur",
  "adipiscing",
  "elit",
  "sed",
  "eiusmod",
  "tempor",
  "incididunt",
  "labore",
  "dolore",
  "magna",
  "aliqua",
  "enim",
  "minim",
  "veniam",
  "quis",
  "nostrud",
  "exercitation",
  "ullamco",
  "laboris",
  "nisi",
  "aliquip",
  "commodo",
  "consequat",
  "duis",
  "aute",
  "irure",
  "reprehenderit",
  "voluptate",
  "velit",
  "esse",
  "cillum",
  "fugiat",
  "nulla",
  "pariatur",
  "excepteur",
  "sint",
  "occaecat",
  "cupidatat",
  "proident",
  "culpa",
  "officia",
  "deserunt",
  "mollit",
  "anim",
  "est",
]);

/** Tokenise a blob of resume text, lower-cased and stripped of punctuation. */
function tokenize(text: string): string[] {
  return plainText(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}+#.\-/\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
}

/** Count all words in the resume body (summary, bullets, project descriptions). */
function wordCount(resume: ResumeData): number {
  const text = [
    resume.profile.summary,
    ...resume.experience.flatMap((e) => e.bullets),
    ...resume.custom.flatMap((section) => section.bullets),
    ...resume.projects.map((p) => `${p.description} ${(p.roles ?? []).join(" ")}`),
  ].join(" ");
  return tokenize(text).length;
}

function startsWithActionVerb(bullet: string): boolean {
  const first =
    plainText(bullet)
      .trim()
      .split(/\s+/)[0]
      ?.toLowerCase()
      .replace(/[^a-z]/g, "") ?? "";
  return ACTION_VERBS.has(first);
}

/** Count a bullet as substantive only if it reads like a full clause. */
function isSubstantiveBullet(bullet: string): boolean {
  return tokenize(bullet).length >= 6;
}

/** Placeholder detection requires a distinctive lorem-ipsum sequence as well as density.
 * Common Latin words also occur in genuine French and Spanish writing. */
function hasPlaceholderProse(text: string) {
  const words = tokenize(text);
  return (
    /\blorem\s+ipsum\b/i.test(words.join(" ")) &&
    words.filter((w) => LOREM_WORDS.has(w)).length >= words.length * 0.08
  );
}

/**
 * Map issue density (findings per 100 words) to an earned-points value
 * on a `max`-point scale. Short résumés with a few issues aren't punished
 * as hard as tight ones riddled with errors.
 */
function densityScore(issueCount: number, wordsChecked: number, max: number): number {
  if (wordsChecked === 0) return 0;
  if (issueCount === 0) return max;
  const per100 = (issueCount / wordsChecked) * 100;
  if (per100 >= 6) return 0;
  if (per100 >= 4) return Math.round(max * 0.35);
  if (per100 >= 2) return Math.round(max * 0.65);
  if (per100 >= 1) return Math.round(max * 0.85);
  return max;
}

/**
 * Compute the writing-polish score (0–100) from a Harper report. Split
 * across four sub-categories that map directly to Harper's lint kinds:
 * spelling (30), grammar (30), style (20), readability (20).
 */
function computeWritingBreakdown(grammar: GrammarReport): {
  breakdown: AtsReport["writingBreakdown"];
  issues: AtsIssue[];
  wins: string[];
} {
  const issues: AtsIssue[] = [];
  const wins: string[] = [];
  const byKind = new Map<GrammarIssue["kind"], GrammarIssue[]>();
  for (const issue of grammar.issues) {
    const existing = byKind.get(issue.kind) ?? [];
    existing.push(issue);
    byKind.set(issue.kind, existing);
  }
  const spelling = byKind.get("spelling") ?? [];
  const grammarIssues = byKind.get("grammar") ?? [];
  const style = byKind.get("style") ?? [];
  const readability = byKind.get("readability") ?? [];
  const wordsChecked = grammar.wordsChecked;

  const breakdown: AtsReport["writingBreakdown"] = [
    {
      category: "Spelling",
      earned: densityScore(spelling.length, wordsChecked, 30),
      max: 30,
      note:
        spelling.length === 0
          ? "No spelling issues detected."
          : `${spelling.length} possible misspelling${spelling.length === 1 ? "" : "s"}`,
    },
    {
      category: "Grammar",
      earned: densityScore(grammarIssues.length, wordsChecked, 30),
      max: 30,
      note:
        grammarIssues.length === 0
          ? "Grammar looks clean."
          : `${grammarIssues.length} grammar finding${grammarIssues.length === 1 ? "" : "s"}`,
    },
    {
      category: "Style",
      earned: densityScore(style.length, wordsChecked, 20),
      max: 20,
      note:
        style.length === 0
          ? "Tight, active prose."
          : `${style.length} style finding${style.length === 1 ? "" : "s"} (passive voice, wordiness)`,
    },
    {
      category: "Readability",
      earned: densityScore(readability.length, wordsChecked, 20),
      max: 20,
      note:
        readability.length === 0
          ? "Easy to scan."
          : `${readability.length} hard-to-scan sentence${readability.length === 1 ? "" : "s"}`,
    },
  ];

  if (spelling.length > 0) {
    const sample = spelling
      .slice(0, 3)
      .map((i) => `"${i.actual}"`)
      .join(", ");
    issues.push({
      severity: spelling.length >= 3 ? "fail" : "warn",
      message: `${spelling.length} possible spelling issue${spelling.length === 1 ? "" : "s"} detected.`,
      suggestion: `Review ${sample}${spelling.length > 3 ? " and others" : ""} — open the Insights tab for fixes.`,
    });
  }
  if (grammarIssues.length > 0) {
    issues.push({
      severity: grammarIssues.length >= 3 ? "warn" : "info",
      message: `${grammarIssues.length} grammar finding${grammarIssues.length === 1 ? "" : "s"}.`,
      suggestion:
        "Harper flagged agreement, tense, or punctuation — check the Insights tab for specifics.",
    });
  }
  if (style.length >= 3) {
    issues.push({
      severity: "info",
      message: `${style.length} stylistic issue${style.length === 1 ? "" : "s"}.`,
      suggestion: 'Recruiters favour active verbs. Rewrite "was delivered" as "delivered".',
    });
  }
  if (readability.length >= 2) {
    issues.push({
      severity: "info",
      message: `${readability.length} hard-to-scan sentence${readability.length === 1 ? "" : "s"}.`,
      suggestion: "Split long bullets into two — recruiters spend ~6 seconds per résumé.",
    });
  }
  if (grammar.issues.length === 0 && wordsChecked >= 100) {
    wins.push("Writing is clean — no spelling, grammar, style, or readability flags.");
  }
  return { breakdown, issues, wins };
}

export function computeAts(
  resume: ResumeData,
  jobDescription: string = "",
  grammar?: GrammarReport | null,
): AtsReport {
  const issues: AtsIssue[] = [];
  const wins: string[] = [];
  const breakdown: AtsReport["atsBreakdown"] = [];

  // ── Content authenticity ───────────────────────────────────────
  // Computed once up-front so every prose-driven category can honour it.
  // Structural categories (contact, education presence) are exempt — missing
  // contacts shouldn't be masked by a lorem ipsum penalty, and vice-versa.
  const english = hasWritingReview(resume.review?.language);
  const proseBullets = [
    ...resume.experience.flatMap((e) => e.bullets),
    ...resume.projects.flatMap((p) => p.roles ?? []),
    ...resume.custom.flatMap((s) => s.bullets),
  ].filter((b) => plainText(b).trim());
  const placeholder = hasPlaceholderProse(
    [resume.profile.summary, ...proseBullets, ...resume.projects.map((p) => p.description)].join(
      " ",
    ),
  );
  if (placeholder)
    issues.push({
      severity: "fail",
      message: "Résumé body contains placeholder (lorem ipsum) text.",
      suggestion: "Replace placeholder copy with your own work before exporting.",
    });
  const contentMultiplier = placeholder ? 0 : 1;
  // ── Contact completeness (max 10) ───────────────────────────────
  const kinds = new Set(resume.contact.filter((c) => c.value.trim()).map((c) => c.kind));
  const essential = ["email", "phone"] as const;
  const missingContacts = essential.filter((k) => !kinds.has(k));
  const contactEarned = (essential.length - missingContacts.length) * 5;
  breakdown.push({
    category: "Contact details",
    earned: contactEarned,
    max: 10,
    note:
      missingContacts.length === 0
        ? "All essential contacts present."
        : `Missing: ${missingContacts.join(", ")}`,
  });
  if (missingContacts.length > 0) {
    issues.push({
      severity: "warn",
      message: `Missing ${missingContacts.join(", ")} in contact block.`,
      suggestion: "Include a contact method the hiring team can use to reach you.",
    });
  } else {
    wins.push("Contact block has email and phone.");
  }

  // ── Summary length (max 10) ─────────────────────────────────────
  const summaryWords = tokenize(resume.profile.summary).length;
  let summaryEarned = 0;
  let summaryNote = "";
  if (summaryWords === 0) {
    summaryNote = "No professional summary provided.";
    issues.push({
      severity: "fail",
      message: "Professional summary is empty.",
      suggestion: "Add a 50–100 word summary that leads with your role and impact.",
    });
  } else if (!english) {
    summaryEarned = 10;
    summaryNote = "Summary provided.";
  } else if (summaryWords < 30) {
    summaryEarned = 4;
    summaryNote = `Summary is only ${summaryWords} words — a little thin.`;
    issues.push({
      severity: "warn",
      message: "Summary is shorter than recruiters expect.",
      suggestion: "Aim for 50–100 words with role, experience, and headline wins.",
    });
  } else if (summaryWords <= 120) {
    summaryEarned = 10;
    summaryNote = `Summary is a healthy ${summaryWords} words.`;
    if (contentMultiplier === 1) {
      wins.push("Summary length is in the recruiter-friendly 50–120 word range.");
    }
  } else {
    summaryEarned = 6;
    summaryNote = `Summary is ${summaryWords} words — consider trimming.`;
    issues.push({
      severity: "info",
      message: "Summary runs a bit long.",
      suggestion: "Tighten to ≤120 words; move detail into experience bullets.",
    });
  }
  breakdown.push({
    category: "Professional summary",
    earned: Math.round(summaryEarned * contentMultiplier),
    max: 10,
    note: summaryNote,
  });

  // ── Experience bullets: count & action verbs (max 15) ───────────
  // Only full-clause bullets (>=6 words) count toward the count score —
  // placeholder fragments like "Lorem ipsum." shouldn't earn credit.
  const allBullets = proseBullets;
  const totalBullets = allBullets.length;
  const substantiveBullets = english ? allBullets.filter(isSubstantiveBullet) : allBullets;
  const substantiveCount = substantiveBullets.length;
  let bulletEarned = 0;
  if (substantiveCount >= 10) bulletEarned = 8;
  else if (substantiveCount >= 6) bulletEarned = 6;
  else if (substantiveCount >= 3) bulletEarned = 4;
  else if (substantiveCount >= 1) bulletEarned = 2;
  const actionCount = substantiveBullets.filter(startsWithActionVerb).length;
  const actionRatio = substantiveCount === 0 ? 0 : actionCount / substantiveCount;
  const actionEarned = english ? Math.round(actionRatio * 7) : 0;
  const bulletTotal = Math.round((bulletEarned + actionEarned) * contentMultiplier);
  breakdown.push({
    category: "Achievement bullets",
    earned: bulletTotal,
    max: english ? 15 : 8,
    note: english
      ? `${totalBullets} bullets · ${actionCount} start with strong action verbs`
      : `${totalBullets} achievement bullets`,
  });
  if (english && substantiveCount < 6) {
    issues.push({
      severity: "warn",
      message: "Add detail to your achievements.",
      suggestion: "Describe a contribution from a role, project, or community activity.",
    });
  }
  if (english && substantiveCount > 0 && actionRatio < 0.6) {
    issues.push({
      severity: "warn",
      message: "Many bullets don't start with strong action verbs.",
      suggestion:
        "Lead every bullet with a verb like 'Architected', 'Delivered', 'Reduced', 'Shipped'.",
    });
  } else if (english && substantiveCount > 0 && contentMultiplier === 1) {
    wins.push("Most bullets lead with strong action verbs.");
  }

  // ── Quantifiable impact (max 15) ────────────────────────────────
  const metricBullets = substantiveBullets.filter((b) => containsMetric(b));
  const metricRatio = substantiveCount === 0 ? 0 : metricBullets.length / substantiveCount;
  const metricEarned = Math.round(metricRatio * 15 * contentMultiplier);
  breakdown.push({
    category: "Quantifiable impact",
    earned: metricEarned,
    max: 15,
    note: `${metricBullets.length} of ${substantiveCount} bullets include metrics (%, $, counts).`,
  });
  if (substantiveCount > 0 && metricBullets.length === 0) {
    issues.push({
      severity: "info",
      message: "Achievement bullets have no numeric detail.",
      suggestion: "If you know the scale or result, include it in the relevant achievement.",
    });
  } else if (substantiveCount > 0 && metricRatio < 0.4) {
    issues.push({
      severity: "warn",
      message: "Few bullets include measurable outcomes.",
      suggestion:
        "Add numbers where possible — e.g. 'reduced EMI collection time by 40%', '5× award winner'.",
    });
  } else if (substantiveCount > 0 && contentMultiplier === 1) {
    wins.push("Achievement bullets include numeric detail.");
  }

  // ── Skills coverage (max 10) ────────────────────────────────────
  // Dedupe skills (case-insensitive) and drop lorem-ipsum tokens — otherwise
  // "Lorem, Ipsum, Dolor, Lorem, Ipsum, Dolor" would pass the breadth check.
  const skillSet = new Set<string>();
  for (const group of resume.skills) {
    for (const raw of group.items.split(",")) {
      const s = raw.trim().toLowerCase();
      if (!s) continue;
      if (LOREM_WORDS.has(s)) continue;
      skillSet.add(s);
    }
  }
  const skillItemCount = skillSet.size;
  let skillsEarned = 0;
  if (skillItemCount >= 20) skillsEarned = 10;
  else if (skillItemCount >= 10) skillsEarned = 7;
  else if (skillItemCount >= 5) skillsEarned = 4;
  breakdown.push({
    category: "Skills coverage",
    earned: skillsEarned,
    max: 10,
    note: `${skillItemCount} unique skills across ${resume.skills.length} groups`,
  });
  if (skillItemCount < 10) {
    issues.push({
      severity: "warn",
      message: "Skills section is light.",
      suggestion: "Add at least 10–20 relevant skills grouped by category.",
    });
  } else {
    wins.push("Skills section has good breadth.");
  }

  // ── Education present (max 5) ───────────────────────────────────
  const hasEducation = resume.education.some((e) => e.degree.trim() || e.school.trim());
  breakdown.push({
    category: "Education",
    earned: hasEducation ? 5 : 0,
    max: 5,
    note: hasEducation ? `${resume.education.length} entry/entries` : "No education entry.",
  });
  if (!hasEducation) {
    issues.push({
      severity: "warn",
      message: "No education entry provided.",
      suggestion: "Most ATS parsers flag missing education — add at least one entry.",
    });
  }

  // ── Projects (max 5) ────────────────────────────────────────────
  const projCount = resume.projects.filter(
    (p) => p.name.trim() || p.description.trim() || p.roles?.some((role) => role.trim()),
  ).length;
  const baseProjEarned = projCount >= 3 ? 5 : projCount >= 1 ? 3 : 0;
  const projEarned = Math.round(baseProjEarned * contentMultiplier);
  breakdown.push({
    category: "Projects",
    earned: projEarned,
    max: 5,
    note: `${projCount} project${projCount === 1 ? "" : "s"} listed`,
  });

  // ── Overall length (max 10) ─────────────────────────────────────
  const words = wordCount(resume);
  let baseLengthEarned = 0;
  const lengthNote = english
    ? `${words} words across summary + bullets + projects`
    : words
      ? "Résumé body contains text."
      : "Résumé body is empty.";
  if (words === 0) {
    baseLengthEarned = 0;
    issues.push({
      severity: "fail",
      message: "Resume body is empty.",
      suggestion: "Add a summary, experience bullets, or project descriptions before exporting.",
    });
  } else if (!english) {
    baseLengthEarned = 10;
  } else if (words < 250) {
    baseLengthEarned = 4;
    issues.push({
      severity: "warn",
      message: "Resume body is on the short side.",
      suggestion: "Aim for 250–900 words of substance — hiring managers scan for depth.",
    });
  } else if (words <= 900) {
    baseLengthEarned = 10;
    if (contentMultiplier === 1) {
      wins.push("Resume length is in the optimal 250–900 word range.");
    }
  } else {
    baseLengthEarned = 7;
    issues.push({
      severity: "info",
      message: "Resume body is long.",
      suggestion: "Consider trimming older or less relevant detail to stay under ~900 words.",
    });
  }
  const lengthEarned = Math.round(baseLengthEarned * contentMultiplier);
  breakdown.push({ category: "Overall length", earned: lengthEarned, max: 10, note: lengthNote });

  // ── Keyword match (max 20 when JD provided; 0 otherwise) ────────
  const { requirements, evidence } = reviewRequirements(resume, jobDescription);
  const matched = requirements
    .filter((r) => r.status === "matched" || r.status === "linked")
    .map((r) => r.requirement);
  const missing = requirements
    .filter((r) => r.status !== "matched" && r.status !== "linked")
    .map((r) => r.requirement);
  if (!jobDescription.trim()) {
    breakdown.push({
      category: "Keyword match",
      earned: 0,
      max: 0,
      note: "Paste a target job description to score keyword coverage.",
    });
  } else {
    const keywords = requirements;
    if (keywords.length === 0) {
      // JD was non-empty but resolved to zero distinctive keywords (e.g. only
      // stop-words or numbers). Don't let that silently cost 20 points.
      breakdown.push({
        category: "Keyword match",
        earned: 0,
        max: 0,
        note: "Job description didn't contain scorable keywords.",
      });
    } else {
      const ratio = matched.length / keywords.length;
      breakdown.push({
        category: "Keyword match",
        earned: Math.round(ratio * 20),
        max: 20,
        note: `${matched.length} of ${keywords.length} requirements have supporting text.`,
      });
      if (ratio < 0.5) {
        issues.push({
          severity: "warn",
          message: "Less than half of the job requirements have supporting text.",
          suggestion: "Review the evidence, link a relevant example, or mark a gap.",
        });
      } else if (ratio >= 0.75) {
        wins.push("The draft has supporting text for most reviewed job requirements.");
      }
    }
  }

  // ── Assemble ATS score ──────────────────────────────────────────
  const atsMax = breakdown.reduce((acc, b) => acc + b.max, 0);
  const atsEarned = breakdown.reduce((acc, b) => acc + b.earned, 0);
  let atsScore = atsMax === 0 ? 0 : Math.round((atsEarned / atsMax) * 100);

  // Hard ceiling when content is unusable — even perfect structure shouldn't
  // masquerade as an "Excellent" résumé if the words are placeholder text.
  if (placeholder) atsScore = Math.min(atsScore, 15);

  // ── Assemble Writing score ──────────────────────────────────────
  let writingScore = 0;
  let writingBreakdown: AtsReport["writingBreakdown"] = [];
  const writingReady = Boolean(english && grammar && grammar.wordsChecked >= 20);
  if (writingReady && grammar) {
    const { breakdown: wb, issues: wIssues, wins: wWins } = computeWritingBreakdown(grammar);
    writingBreakdown = wb;
    const wMax = wb.reduce((acc, b) => acc + b.max, 0);
    const wEarned = wb.reduce((acc, b) => acc + b.earned, 0);
    writingScore = wMax === 0 ? 0 : Math.round((wEarned / wMax) * 100);
    for (const i of wIssues) issues.push(i);
    for (const w of wWins) wins.push(w);
  }

  // Drop inherited wins when content integrity failed — a positive note next
  // to a "placeholder text detected" issue would read as contradictory.
  const finalWins = placeholder ? [] : wins;

  return {
    atsScore,
    atsBreakdown: breakdown,
    writingScore,
    writingBreakdown,
    writingReady,
    issues,
    wins: finalWins,
    requirements,
    evidence,
    keywords: { matched, missing },
    grammar: english ? (grammar ?? undefined) : undefined,
  };
}

/** Semantic score labels and chart ink; these never style application surfaces. */
export function scoreBand(score: number): { label: string; color: string } {
  if (score >= 85) return { label: "Excellent", color: "var(--air-success)" };
  if (score >= 70) return { label: "Strong", color: "var(--air-accent)" };
  if (score >= 55) return { label: "Decent", color: "var(--air-warning)" };
  return { label: score >= 40 ? "Needs work" : "Critical", color: "var(--air-danger)" };
}
