import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";
import { AtsInsightsPane } from "../src/components/ats/AtsInsightsPane.tsx";
import { AtsKeywordsPane } from "../src/components/ats/AtsKeywordsPane.tsx";
import { AtsOverviewPane } from "../src/components/ats/AtsOverviewPane.tsx";
import { AtsParsePreview } from "../src/components/ats/AtsParsePreview.tsx";
import { blankResume } from "../src/data/blankResume.ts";
import { normalizeResumeData } from "../src/utils/fileIO.ts";
import { withRequirementDecision } from "../src/utils/requirements.ts";
import { computeAts } from "../src/utils/ats.ts";

const draft = {
  ...blankResume,
  profile: {
    ...blankResume.profile,
    name: "Review fixture",
    summary: "Built **TypeScript** tools with TypeScript.",
  },
};
const report = computeAts(draft, "TypeScript Kubernetes");

describe("review report fidelity", () => {
  it("retains repeated findings, complete phrases and field context while capping the visible list", () => {
    const issue = {
      segmentId: "profile.summary",
      segmentLabel:
        "A complete field label with enough context to identify the source when several sections have similar titles",
      kind: "style" as const,
      actual:
        "A phrase requiring review that is deliberately longer than the retired seventy two character truncation limit",
      suggestions: ["A concise replacement", "An alternative"],
      reason: "The complete reason remains available before jumping to the source field.",
    };
    const html = renderToStaticMarkup(
      <AtsInsightsPane
        report={{
          ...report,
          grammar: { issues: Array.from({ length: 27 }, () => issue), wordsChecked: 100 },
        }}
        onJumpToField={() => {}}
      />,
    );
    expect(html.match(/aria-label="Jump to /g)).toHaveLength(25);
    expect(html).toContain("27 findings");
    expect(html).toContain("+2 more");
    expect(html).toContain(issue.actual);
    expect(html).toContain(issue.segmentLabel);
    expect(html).toContain(issue.reason);
    expect(html).toContain("A concise replacement");
    expect(html).toContain("An alternative");
    const descriptions = [...html.matchAll(/aria-describedby="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(descriptions).size).toBe(25);
    for (const id of descriptions) expect(html).toContain(`id="${id}"`);
  });

  it("preserves keyword match counts and distinguishes an absent JD from one without keywords", () => {
    const render = (hasJobDescription: boolean, keywords = report.keywords) =>
      renderToStaticMarkup(
        <AtsKeywordsPane
          report={{ ...report, keywords }}
          hasJobDescription={hasJobDescription}
          onOpenJdEditor={() => {}}
        />,
      );
    const html = render(true);
    expect(html).toContain("1 of 2 matched");
    expect(html).toContain("×2");
    expect(html).toContain("Kubernetes");
    expect(html).toContain("Absent");
    expect(render(false)).toContain("Add job description");
    expect(render(true, { matched: [], missing: [] })).toContain("No reviewable requirements");
  });

  it("renders all-clear and no-insights states without inventing fixes", () => {
    const clear = { ...report, issues: [], wins: [] };
    const overview = renderToStaticMarkup(
      <AtsOverviewPane report={clear} hasJobDescription={false} />,
    );
    expect(overview).toContain("All clear");
    expect(overview).not.toContain("Top fixes");
    expect(renderToStaticMarkup(<AtsInsightsPane report={clear} />)).toContain("No insights yet");
  });

  it("retains plain-text parsing of rich text and every auxiliary section", () => {
    const html = renderToStaticMarkup(
      <AtsParsePreview
        resume={{
          ...draft,
          quickStats: [{ id: "stat", value: "12", label: "projects" }],
          extras: [{ id: "extra", label: "Availability", value: "Immediately" }],
          custom: [{ id: "custom", header: "Volunteering", bullets: ["Built **useful** tools."] }],
          interests: ["Cycling"],
          tools: ["Git"],
        }}
      />,
    );
    for (const text of [
      "Built TypeScript tools with TypeScript.",
      "12 projects",
      "Availability",
      "Immediately",
      "Volunteering",
      "Built useful tools.",
      "Cycling",
      "Git",
    ])
      expect(html).toContain(text);
    expect(html).not.toContain("**");
  });
});

describe("requirements and document language", () => {
  const posting = "Required skills:\nJava, UX, R, Go, C, C++, C#, Node.js, stakeholder interviews";
  const research = "Led eight stakeholder interviews and reduced wait time by 50%.";
  const applicant = {
    ...blankResume,
    profile: { ...blankResume.profile, title: "JavaScript developer" },
    skills: [{ id: "s", label: "Tools", items: "R, C++, Node.js, UX, Go" }],
    projects: [{ id: "project", name: "Pantry", description: "", roles: [research], stack: [] }],
  };
  it("matches short skills and punctuation on boundaries and cites an actual project passage", () => {
    const report = computeAts(applicant, posting);
    expect(report.keywords.matched).toEqual([
      "ux",
      "r",
      "go",
      "c++",
      "node.js",
      "stakeholder interviews",
    ]);
    expect(report.keywords.missing).toEqual(["java", "c", "c#"]);
    expect(report.requirements.at(-1)?.evidence).toMatchObject({ label: "Pantry", text: research });
    expect(report.atsBreakdown.find((b) => b.category === "Quantifiable impact")?.earned).toBe(15);
    expect(
      report.atsBreakdown.find((b) => b.category === "Achievement bullets")?.earned,
    ).toBeGreaterThan(0);
  });
  it("preserves embedded phrases and individual terms in pasted skill lists", () => {
    const result = computeAts(
      applicant,
      "TypeScript React Kubernetes leadership cloud systems terraform accessibility\nExperience with Java and UX\ncustomer relationship management",
    );
    expect(result.requirements.map((r) => r.label)).toEqual([
      "TypeScript",
      "React",
      "Kubernetes",
      "leadership",
      "cloud systems",
      "terraform",
      "accessibility",
      "Java",
      "UX",
      "customer relationship management",
    ]);
    expect(computeAts(applicant, "the and is").requirements).toEqual([]);
  });

  it("keeps manual evidence through save, reordering, and rich-text formatting; flags edited or removed sources", () => {
    const original = computeAts(applicant, posting);
    const source = original.requirements.at(-1)!.evidence!;
    const review = withRequirementDecision(undefined, posting, "ux", source);
    const mapped = normalizeResumeData(JSON.parse(JSON.stringify({ ...applicant, review })));
    const status = (draft: typeof mapped, jd = posting) =>
      computeAts(draft, jd).requirements.find((r) => r.requirement === "ux");
    expect(status(mapped)?.status).toBe("linked");
    mapped.projects[0].roles = ["Other", "**" + research + "**"];
    expect(status(mapped)?.evidence?.text).toBe(research);
    mapped.projects[0].roles = ["Edited"];
    expect(status(mapped)?.status).toBe("changed");
    expect(status(mapped, posting + ", SQL")?.status).toBe("matched");
    mapped.review = withRequirementDecision(mapped.review, posting, "ux", "gap");
    expect(status(mapped)?.status).toBe("gap");
    mapped.review = withRequirementDecision(mapped.review, posting, "ux", "automatic");
    expect(status(mapped)?.status).toBe("matched");
  });
  it("reviews Spanish and Japanese content structurally and keeps writing scores disabled", () => {
    const summary = "Dirijo equipos responsables de los servicios para personas mayores. ".repeat(
      10,
    );
    const report = computeAts(
      { ...applicant, review: { language: "es" }, profile: { ...applicant.profile, summary } },
      "servicios para personas mayores",
      { wordsChecked: 90, issues: [] },
    );
    expect(report.issues.map((i) => i.message).join(" ")).not.toMatch(
      /English|natural English|action verbs|placeholder/,
    );
    expect(report.atsScore).toBeGreaterThan(35);
    expect(report.writingReady).toBe(false);
    expect(report.keywords.matched).toEqual(["servicios para personas mayores"]);
    expect(
      computeAts(
        {
          ...applicant,
          profile: { ...applicant.profile, summary: "社内の業務改善を担当しました。" },
          review: { language: "ja" },
        },
        "業務改善",
      ).keywords.matched,
    ).toEqual(["業務改善"]);
    expect(
      normalizeResumeData({
        ...applicant,
        review: {
          language: "en-GB",
          jobDescription: "R",
          decisions: [null, 5, { requirement: "r", passage: null }],
        },
      }).review,
    ).toEqual({ language: "en-GB" });
  });
  it("credits populated structural entries and identifies real placeholder prose", () => {
    const draft = normalizeResumeData({
      contact: [{ kind: "phone" }, { kind: "email" }],
      education: [{}],
      projects: [{}],
      profile: { summary: "Lorem ipsum dolor sit amet consectetur adipiscing elit." },
    });
    const report = computeAts(draft);
    expect(report.atsScore).toBeLessThanOrEqual(15);
    for (const category of ["Education", "Projects", "Contact details"])
      expect(report.atsBreakdown.find((b) => b.category === category)?.earned).toBe(0);
  });
});
