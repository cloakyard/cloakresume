/**
 * Shared TypeScript type definitions for the resume builder.
 *
 * The `ResumeData` shape is deliberately flat and template-agnostic —
 * every template consumes the same data and renders its own layout.
 */

export interface ContactLink {
  /** Stable identifier — used for React keys and for looking up icons. */
  id: string;
  /** Label shown to the reader (e.g. "email", "phone"). */
  kind:
    | "email"
    | "phone"
    | "location"
    | "website"
    | "linkedin"
    | "github"
    | "twitter"
    | "medium"
    | "other";
  /** The actual value (e.g. "sumitsahoo1988@gmail.com"). */
  value: string;
}

interface SkillGroup {
  id: string;
  label: string;
  items: string; // comma-separated for ergonomic editing
  /** Optional Lucide icon name rendered beside the group label in supported templates. */
  iconName?: string;
}

interface Experience {
  id: string;
  title: string;
  company: string;
  location: string;
  start: string; // free-form (e.g. "Mar 2020")
  end: string; // "Present" or date
  bullets: string[];
}

interface EducationItem {
  id: string;
  degree: string;
  school: string;
  location: string;
  start: string;
  end: string;
  detail: string; // e.g. "8.11 CGPA"
}

interface ProjectItem {
  id: string;
  name: string;
  description: string;
  /** Role bullets — short statements about ownership / responsibilities. */
  roles?: string[];
  stack: string[];
}

export interface Certification {
  id: string;
  issuer: string;
  name: string;
  year: string;
  /** Optional verification / credential link (e.g. Credly badge URL). */
  url?: string;
}

interface AwardItem {
  id: string;
  title: string;
  year: string;
  detail: string;
}

interface LanguageItem {
  id: string;
  name: string;
  level: string;
}

interface CustomSection {
  id: string;
  /** Custom heading label the user provides (e.g. "Volunteering", "Publications"). */
  header: string;
  /** Free-form bullet list. A single bullet renders as a paragraph in templates. */
  bullets: string[];
}

export interface EvidencePassage {
  source: string;
  text: string;
  label: string;
}

export interface RequirementDecision {
  requirement: string;
  /** A missing passage records a gap the author explicitly acknowledged. */
  passage?: Pick<EvidencePassage, "source" | "text">;
}

export interface ReviewSettings {
  language?: string;
  /** Decisions apply only to this exact posting. */
  jobDescription?: string;
  decisions?: RequirementDecision[];
}

export interface RequirementResult {
  requirement: string;
  label: string;
  status: "matched" | "linked" | "absent" | "gap" | "changed";
  count: number;
  evidence?: EvidencePassage;
}

export interface PageFitSettings {
  limit: 1 | 2;
  excluded: string[];
  pinned: string[];
}

export interface ResumeData {
  pageFit?: PageFitSettings;
  review?: ReviewSettings;
  /** Top-of-resume identity block. */
  profile: {
    name: string;
    title: string; // headline / role tagline
    photoUrl?: string;
    /** Optional Lucide icon name rendered as a header logo in supported templates. */
    logoIconName?: string;
    summary: string;
  };
  contact: ContactLink[];
  skills: SkillGroup[];
  experience: Experience[];
  education: EducationItem[];
  projects: ProjectItem[];
  certifications: Certification[];
  awards: AwardItem[];
  languages: LanguageItem[];
  interests: string[];
  tools: string[];
  /** Optional override for the "Interests" heading in templates that render one. */
  interestsLabel?: string;
  /** Optional override for the "Tools" heading in templates that render one. */
  toolsLabel?: string;
  /** One-line extras shown in quick-stat sidebars. */
  quickStats: { id: string; value: string; label: string }[];
  /** Free-form fields rendered at the end (e.g. Visa status). */
  extras: { id: string; label: string; value: string }[];
  /** User-defined sections with custom header + bullets (e.g. Volunteering, Publications). */
  custom: CustomSection[];
}

export type TemplateId =
  | "classic-sidebar"
  | "classic-impact"
  | "ledger"
  | "modern-minimal"
  | "executive-serif"
  | "compact-timeline"
  | "gradient-header"
  | "academic"
  | "ats-plain"
  | "ats-professional"
  | "minimalist"
  | "typographic"
  | "aurora"
  | "bauhaus"
  | "monograph"
  | "prism"
  | "horizon";

/** Broad design family used to group templates in the picker. */
export type TemplateCategory = "ats" | "classic" | "modern" | "creative" | "academic";

export interface TemplateMeta {
  id: TemplateId;
  name: string;
  description: string;
  /** Suggested accent colour that pairs well with the layout. */
  accent: string;
  /** Ideal experience level — shown as a hint inside the template picker. */
  level: string;
  /** Design family used to group templates in the picker. */
  category: TemplateCategory;
  /** Optional marketing badge (e.g. "Recommended", "New", "ATS-safe"). */
  badge?: { label: string; tone: "brand" | "ats" };
}

export interface AtsIssue {
  severity: "info" | "warn" | "fail";
  message: string;
  /** Optional actionable suggestion. */
  suggestion?: string;
}

interface AtsBreakdownItem {
  category: string;
  earned: number;
  max: number;
  note: string;
}

export interface AtsReport {
  /** Machine-parseability score: structure, contact, keywords, formatting. 0–100. */
  atsScore: number;
  /** Categories contributing to `atsScore`. */
  atsBreakdown: AtsBreakdownItem[];
  /**
   * Writing-polish score: spelling, grammar, style, readability. 0–100.
   * 0 (and `writingReady: false`) until the Harper scan finishes.
   */
  writingScore: number;
  /** Categories contributing to `writingScore`. */
  writingBreakdown: AtsBreakdownItem[];
  /** True once the writing pass has produced a scorable result. */
  writingReady: boolean;
  issues: AtsIssue[];
  wins: string[];
  requirements: RequirementResult[];
  evidence: EvidencePassage[];
  keywords: { matched: string[]; missing: string[] };
  /** Per-word / per-phrase grammar findings. Present once the scan has run. */
  grammar?: GrammarReport;
}

export type GrammarIssueKind = "spelling" | "grammar" | "style" | "readability";

export interface GrammarIssue {
  segmentId: string;
  segmentLabel: string;
  kind: GrammarIssueKind;
  /** The offending word or phrase surfaced by retext. */
  actual: string;
  /** Suggested replacements (only meaningful for spelling & repeated-word issues). */
  suggestions: string[];
  /** Raw message from retext, used as a fallback when we can't craft a friendlier one. */
  reason: string;
}

export interface GrammarReport {
  issues: GrammarIssue[];
  /** Total word count the worker inspected — used to scale severity in the ATS score. */
  wordsChecked: number;
}
