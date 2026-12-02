import { expect, it } from "vite-plus/test";
import { blankResume } from "../src/data/blankResume.ts";
import type { ResumeData } from "../src/types.ts";
import {
  anonymousDefaults,
  checkAnonymousText,
  hasPrivateLink,
  makeAnonymousResume,
} from "../src/utils/anonymousResume.ts";

const draft: ResumeData = {
  ...blankResume,
  profile: {
    name: "José Mira",
    title: "Product designer",
    summary:
      "I worked with Jo<u>sé</u> **Mira** at Atelier Opal. Find me at https://site.example/u/xxJos%C3%A9MiraID.",
    photoUrl: "data:image/png;base64,AAAA",
    logoIconName: "Camera",
  },
  review: { language: "fr", jobDescription: "Private posting", decisions: [] },
  contact: [
    { id: "original-private-id", kind: "email", value: "jmira@example.test" },
    { id: "social", kind: "website", value: "https://unrelated.test/work" },
  ],
  education: [
    {
      id: "s",
      degree: "BA",
      school: "Meridian College",
      location: "Paris",
      start: "2010",
      end: "2013",
      detail: "",
    },
  ],
  experience: [
    {
      id: "r",
      company: "Atelier Opal",
      title: "Designer",
      location: "Paris",
      start: "2011",
      end: "2018",
      bullets: ["Designed for Meridian College."],
    },
  ],
  certifications: [
    {
      id: "p",
      name: "Qualification",
      issuer: "Guild",
      year: "2020",
      url: "https://verify.test/n/xx%4Aos%C3%A9MiraID",
    },
  ],
};
it("isolates the projected data and removes repeated private text, photo, identifiers and links", () => {
  const before = structuredClone(draft);
  const { resume, policy, changedFields } = makeAnonymousResume(
    draft,
    draft,
    { ...anonymousDefaults, employers: true },
    "Guild",
  );
  expect(draft).toEqual(before);
  expect(resume.profile).toMatchObject({ name: "", title: "Product designer" });
  const copy = JSON.stringify(resume);
  for (const forbidden of [
    "José",
    "Mira",
    "Atelier Opal",
    "Meridian College",
    "original-private-id",
    "jmira@example.test",
    "Private posting",
    "Paris",
    "Guild",
    "Camera",
    "data:image",
    "verify.test",
    "site.example",
  ])
    expect(copy).not.toContain(forbidden);
  expect(changedFields).toBeGreaterThan(0);
  expect(hasPrivateLink("https://alias.test/?ref=xx%254Aos%25C3%25A9%254DiraID", policy)).toBe(
    true,
  );
  expect(() => checkAnonymousText("Continuation — JOSE MIRA", policy)).toThrow();
});
it("preserves selected public information and excludes identifiers discovered in the full draft", () => {
  const visible = {
    ...draft,
    education: [],
    experience: [{ ...draft.experience[0], bullets: ["Advised Meridian College on design."] }],
  };
  const { resume } = makeAnonymousResume(
    draft,
    visible,
    { ...anonymousDefaults, contact: false, places: false, portrait: false },
    "",
  );
  expect(resume.experience[0]).toMatchObject({
    company: "Atelier Opal",
    location: "Paris",
    bullets: ["Advised … on design."],
  });
  expect(resume.profile.photoUrl).toBe(draft.profile.photoUrl);
  expect(resume.contact).toEqual([
    { id: "contact-0", kind: "website", value: "https://unrelated.test/work" },
  ]);
  expect(resume.certifications[0].url).toBeUndefined();
  expect(resume.education).toEqual([]);
});
it("accepts a genuinely sparse proof and preserves ordinary words sharing part of a short name", () => {
  const source = {
    ...blankResume,
    profile: { name: "Li", title: "Linux engineer", summary: "Works with Li." },
  };
  const { resume } = makeAnonymousResume(source, source, anonymousDefaults, "");
  expect(resume.profile).toEqual({ name: "", title: "Linux engineer", summary: "Works with …." });
});

it("removing contacts keeps a chosen name and common public section headings", () => {
  const source = {
    ...blankResume,
    profile: { name: "Mira", title: "Engineer", summary: "Listed at portfolio.test/u/xxMiraCase." },
    contact: [
      { id: "mail", kind: "email" as const, value: "mira@example.org" },
      { id: "site", kind: "website" as const, value: "https://public.test/work" },
    ],
  };
  const { resume, policy } = makeAnonymousResume(
    source,
    source,
    { ...anonymousDefaults, name: false },
    "",
  );
  expect(resume.profile.name).toBe("Mira");
  expect(() => checkAnonymousText("Contact · Work Experience", policy)).not.toThrow();
  const hidden = makeAnonymousResume(source, source, anonymousDefaults, "");
  expect(hidden.resume.profile.summary).not.toContain("xxMiraCase");
});

it("checks encoded international domains while preserving unrelated international links", () => {
  const source = { ...blankResume, profile: { name: "李美玲", title: "Engineer", summary: "" } };
  const { policy } = makeAnonymousResume(source, source, anonymousDefaults, "");
  expect(hasPrivateLink(new URL("https://portfolio李美玲.example").href, policy)).toBe(true);
  expect(hasPrivateLink(new URL("https://東京.example").href, policy)).toBe(false);
});
