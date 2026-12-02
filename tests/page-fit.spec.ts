import { describe, expect, it } from "vite-plus/test";
import { blankResume } from "../src/data/blankResume.ts";
import { normalizeResumeData } from "../src/utils/fileIO.ts";
import {
  coveredRequirements,
  excludedFitSegments,
  fitBullets,
  normalizePageFit,
  orderedFitCuts,
  projectPageFit,
} from "../src/utils/pageFit.ts";

function sample() {
  return {
    ...blankResume,
    experience: [
      {
        id: "work",
        title: "Coordinator",
        company: "Club",
        start: "",
        end: "",
        location: "",
        bullets: ["Led pantry work.", "Built a SQL report.", "Led pantry work."],
      },
    ],
    projects: [
      {
        id: "project",
        name: "Archive",
        description: "",
        roles: ["Designed a workshop."],
        stack: [],
      },
    ],
    custom: [{ id: "custom", header: "Volunteer", bullets: ["Mentored local students."] }],
  };
}
describe("non-destructive page fitting", () => {
  it("preserves source text, pins, formatting and field links through rearrangement and JSON load", () => {
    const original = sample(),
      bullets = fitBullets(original);
    const fit = {
      limit: 1 as const,
      excluded: [bullets[1].key, bullets[3].key, bullets[4].key],
      pinned: [bullets[4].key],
    };
    expect(JSON.stringify(fit)).not.toContain("Built a SQL report.");
    const loaded = normalizeResumeData(JSON.parse(JSON.stringify({ ...original, pageFit: fit })));
    expect(loaded.pageFit).toEqual({ ...fit, excluded: fit.excluded.slice(0, 2) });
    loaded.experience[0].bullets.reverse();
    loaded.experience[0].bullets[1] = "Built a **SQL** report.";
    const rendered = projectPageFit(loaded);
    expect(rendered.experience[0].bullets).toEqual(["Led pantry work.", "Led pantry work."]);
    expect(loaded.experience[0].bullets[1]).toBe("Built a **SQL** report.");
    expect(rendered.projects[0].roles).toEqual([]);
    expect(rendered.custom[0].bullets).toEqual(original.custom[0].bullets);
    expect([...excludedFitSegments(loaded, loaded.pageFit)]).toEqual([
      "experience.0.bullets.1",
      "projects.0.roles.0",
    ]);
    loaded.experience[0].bullets[1] = "Built a dashboard.";
    expect(projectPageFit(loaded).experience[0].bullets).toContain("Built a dashboard.");
  });
  it("keeps duplicate occurrences distinct and restores ambiguous references after removal", () => {
    const src = sample(),
      rows = fitBullets(src);
    const settings = { limit: 2 as const, excluded: [rows[0].key], pinned: [] };
    expect(projectPageFit(src, settings).experience[0].bullets).toEqual([
      "Built a SQL report.",
      "Led pantry work.",
    ]);
    src.experience[0].bullets.pop();
    expect(projectPageFit(src, settings)).toBe(src);
    expect(normalizePageFit({ limit: 9, excluded: [] })).toBeUndefined();
    expect(normalizePageFit({ limit: 2, excluded: ["x", "x", 5], pinned: "bad" })).toEqual({
      limit: 2,
      excluded: ["x"],
      pinned: [],
    });
  });
  it("removes the heading and its evidence when a custom section's last bullet is hidden", () => {
    const src = sample();
    const cut = fitBullets(src).at(-1)!;
    const output = projectPageFit(src, { limit: 1, excluded: [cut.key], pinned: [] });
    expect(output.custom).toEqual([]);
    expect(coveredRequirements(output, "Volunteer")).toEqual([]);
    expect(src.custom).toHaveLength(1);
  });
  it("puts unique supporting evidence after optional cuts and excludes pins from suggestions", () => {
    const src = sample(),
      rows = fitBullets(src);
    const plan = { limit: 1 as const, excluded: [], pinned: [rows[4].key] };
    const order = orderedFitCuts(src, plan, "SQL", rows);
    expect(order).not.toContain(rows[4].key);
    expect(order.at(-1)).toBe(rows[1].key);
    expect(
      coveredRequirements(projectPageFit(src, { ...plan, excluded: order.slice(0, -1) }), "SQL"),
    ).toEqual(["SQL"]);
    expect(coveredRequirements(projectPageFit(src, { ...plan, excluded: order }), "SQL")).toEqual(
      [],
    );
  });
});
