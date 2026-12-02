import { describe, expect, it } from "vite-plus/test";
import { emptyBase, mergeDraft } from "../src/utils/drafts.ts";
import { blankResume } from "../src/data/blankResume.ts";
import type { ResumeData } from "../src/types.ts";
import {
  availableCorrections,
  correctFact,
  recordChangedFacts,
  readPreviousFacts,
} from "../src/utils/facts.ts";

const original: ResumeData = {
  ...blankResume,
  contact: [{ id: "phone", kind: "phone", value: "+1 202 555 0123" }],
  experience: [
    {
      id: "job",
      company: "Acme",
      title: "Engineer",
      location: "",
      start: "Jan 2020",
      end: "Dec 2022",
      bullets: ["Led the migration"],
    },
  ],
  certifications: [
    {
      id: "cert",
      name: "Certification",
      issuer: "Institute",
      year: "2020",
      url: "https://example.com/old",
    },
  ],
};
function reviews(after: ResumeData, copy: ResumeData = original) {
  const history = recordChangedFacts([], original, after, () => [copy]);
  return availableCorrections(after, history, [
    { key: "chosen", label: "Chosen role", resume: copy },
  ]);
}

describe("selective corrections to application facts", () => {
  it("keeps a real previously used value through an empty field and several paused typing edits", () => {
    let before = original;
    let changes: ReturnType<typeof readPreviousFacts> = [];
    for (const value of ["", "+1", "+1 202 555 0101"]) {
      const after = { ...before, contact: [{ ...before.contact[0], value }] };
      changes = recordChangedFacts(changes, before, after, () => [original]);
      before = after;
    }
    expect(changes.map((change) => change.value)).toEqual(["+1 202 555 0123"]);
    expect(
      availableCorrections(before, changes, [{ key: "chosen", label: "A", resume: original }])[0]
        .current.value,
    ).toBe("+1 202 555 0101");
    expect(recordChangedFacts(changes, before, original, () => [original])).toEqual([]);
  });

  it("matches stable IDs, original values and context across reordered and tailored entries", () => {
    const next = { ...original, experience: [{ ...original.experience[0], end: "Present" }] };
    const customized = {
      ...original,
      experience: [
        { ...original.experience[0], id: "other" },
        { ...original.experience[0], title: "Platform engineer", bullets: ["Tailored bullet"] },
      ],
    };
    const [review] = reviews(next, customized);
    const patched = correctFact(customized, review.previous, review.current)!;
    expect(patched.experience).toEqual([
      customized.experience[0],
      { ...customized.experience[1], end: "Present" },
    ]);
    for (const field of [{ id: "other" }, { company: "Other company" }, { end: "Jan 2023" }]) {
      expect(
        reviews(next, { ...customized, experience: [{ ...original.experience[0], ...field }] }),
      ).toEqual([]);
    }
    const contact = {
      ...original,
      contact: [{ ...original.contact[0], value: "+1 202 555 0111" }],
    };
    expect(
      reviews(contact, { ...original, contact: [{ ...original.contact[0], kind: "other" }] }),
    ).toEqual([]);
  });

  it("updates one certification fact at a time without copying its entire row, another section or review notes", () => {
    const next = {
      ...original,
      certifications: [
        {
          ...original.certifications[0],
          name: "New certification",
          issuer: "New institute",
          year: "2024",
          url: "https://example.com/new",
        },
      ],
    };
    const candidates = reviews(next);
    expect(
      candidates.map((candidate) => candidate.current.field).sort((a, b) => a.localeCompare(b)),
    ).toEqual(["issuer", "name", "url", "year"]);
    const review = candidates.find((candidate) => candidate.current.field === "year")!;
    const copy = {
      ...original,
      profile: { ...original.profile, summary: "Role-specific summary" },
      review: { language: "es" },
    };
    const corrected = correctFact(copy, review.previous, review.current);
    expect(corrected).toEqual({
      ...copy,
      certifications: [{ ...original.certifications[0], year: "2024" }],
    });
    expect(correctFact(next, review.previous, review.current)).toBeUndefined();
    expect(reviews(next, { ...original, certifications: [] })).toEqual([]);
  });

  it("preserves concurrent tailoring in an identified role while a date correction lands", () => {
    const base = { ...emptyBase().content, resume: original };
    const local = {
      ...base,
      resume: {
        ...original,
        experience: [{ ...original.experience[0], bullets: ["Tailored while open"] }],
      },
    };
    const remote = {
      ...base,
      resume: { ...original, experience: [{ ...original.experience[0], end: "Present" }] },
    };
    expect(mergeDraft(base, local, remote)).toMatchObject({
      conflict: false,
      content: { resume: { experience: [{ end: "Present", bullets: ["Tailored while open"] }] } },
    });
  });

  it("can review a cleared fact and never applies a new employer's dates to a previous job", () => {
    const cleared = { ...original, certifications: [{ ...original.certifications[0], url: "" }] };
    const [candidate] = reviews(cleared);
    expect(
      correctFact(original, candidate.previous, candidate.current)?.certifications[0].url,
    ).toBe("");
    expect(
      reviews({
        ...original,
        experience: [
          { ...original.experience[0], company: "A different employer", end: "Present" },
        ],
      }),
    ).toEqual([]);
  });

  it("does not build history on ordinary tailoring, imports of a different contact, or previously missing fields", () => {
    const after = {
      ...original,
      experience: [{ ...original.experience[0], title: "Lead", bullets: ["New bullet"] }],
    };
    expect(
      recordChangedFacts([], original, after, () => {
        throw new Error("unrelated edit read copies");
      }),
    ).toEqual([]);
    expect(
      reviews({ ...original, contact: [{ ...original.contact[0], id: "another", value: "123" }] }),
    ).toEqual([]);
    expect(
      recordChangedFacts(
        [],
        { ...original, certifications: [{ ...original.certifications[0], url: "" }] },
        original,
        () => [original],
      ),
    ).toEqual([]);
    expect(readPreviousFacts([null, {}, { key: "x", value: "", context: "a" }])).toEqual([]);
  });
});
