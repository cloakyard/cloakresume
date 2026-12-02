import { decode as decodeDomainLabel } from "punycode/punycode.es6.js";
import type { ResumeData } from "../types.ts";
import { plainText } from "./richText.tsx";

export const anonymousChoices = {
  name: "Name",
  portrait: "Photo and header logo",
  contact: "Email, phone and personal links",
  schools: "School names",
  employers: "Employer names",
  places: "Locations",
} as const;
export type AnonymousChoices = Record<keyof typeof anonymousChoices, boolean>;
export const anonymousDefaults: AnonymousChoices = {
  name: true,
  portrait: true,
  contact: true,
  schools: true,
  employers: false,
  places: true,
};

interface Identifier {
  value: string;
  category: string;
}
export interface AnonymousPolicy {
  identifiers: Identifier[];
  hidePortrait: boolean;
}

const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function fold(text: string) {
  return text
    .normalize("NFKD")
    .toUpperCase()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{Extended_Pictographic}]/gu, "");
}

/** Keep original offsets so rich names, ligatures and punctuation variants
 * can be removed without corrupting the rest of a passage. */
function matches(text: string, policy: AnonymousPolicy, embedded: boolean) {
  let joined = "";
  const starts: number[] = [],
    ends: number[] = [];
  for (const { segment, index } of characters.segment(text)) {
    const normalized = fold(segment);
    joined += normalized;
    for (let i = 0; i < normalized.length; i++) {
      starts.push(index);
      ends.push(index + segment.length);
    }
  }
  const ranges: { start: number; end: number; category: string }[] = [];
  for (const { value, category } of policy.identifiers) {
    let index = joined.indexOf(value);
    while (index >= 0) {
      const start = starts[index],
        end = ends[index + value.length - 1];
      // A short name like “Li” should remain distinguishable from “Linux”.
      // Cross-field URLs and compound account handles can embed a full name.
      if (
        embedded ||
        (!/[\p{L}\p{N}]$/u.test(text.slice(0, start)) && !/^[\p{L}\p{N}]/u.test(text.slice(end)))
      )
        ranges.push({ start, end, category });
      index = joined.indexOf(value, index + value.length);
    }
  }
  return ranges;
}

/** Match encoded annotation targets as well as visible URL labels. */
export function hasPrivateLink(value: string, policy: AnonymousPolicy): boolean {
  if (!policy.identifiers.length) return false;
  let decoded = value;
  for (let depth = 0; depth < 8; depth++) {
    if (matches(decoded, policy, true).length) return true;
    // URL.href serializes international hostnames as ASCII. Inspect the Unicode
    // labels, including those nested inside percent-encoded return URLs.
    try {
      const unicode = decoded.replace(/\bxn--([a-z0-9-]+)/gi, (_, label: string) =>
        decodeDomainLabel(label.toLowerCase()),
      );
      if (unicode !== decoded && matches(unicode, policy, true).length) return true;
    } catch {
      return true;
    }
    let malformed = false;
    const next = decoded.replace(/(?:%[0-9a-f]{2})+/gi, (encoded) => {
      try {
        return decodeURIComponent(encoded);
      } catch {
        malformed = true;
        return encoded;
      }
    });
    if (malformed) return true;
    if (next === decoded) return false;
    decoded = next;
  }
  // Do not approve a link whose repeatedly escaped destination wasn't verified.
  return true;
}

function hasPrivateText(value: string, policy: AnonymousPolicy) {
  return matches(value, policy, false).length > 0;
}

const linksAndAddresses =
  /(?:https?:\/\/|www\.|mailto:|tel:)[^\s<>]+|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+|(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,}\/[^\s<>]+/giu;

function redactPassage(value: string, policy: AnonymousPolicy) {
  // Structured contact values can also be written directly in bullets. Remove
  // whole personal URLs so an embedded identifier cannot survive in a path.
  let text = value.replace(linksAndAddresses, (url) => (hasPrivateLink(url, policy) ? "…" : url));
  // Markup may break a name across text nodes. In an affected passage, start
  // with the text a reader would see, then remove the identifying spans.
  const plain = plainText(text);
  if (text !== plain && hasPrivateText(plain, policy)) text = plain;
  const ranges = matches(text, policy, false).sort((a, b) => a.start - b.start || b.end - a.end);
  let end = 0,
    result = "";
  for (const range of ranges) {
    if (range.start >= end) result += text.slice(end, range.start) + "…";
    end = Math.max(end, range.end);
  }
  return result + text.slice(end);
}

export function makeAnonymousResume(
  source: ResumeData,
  visible: ResumeData,
  choices: AnonymousChoices,
  extra: string,
) {
  const identifiers = new Map<string, Identifier>();
  function add(value: string, category: string) {
    const normalized = fold(value);
    if (normalized && !identifiers.has(normalized))
      identifiers.set(normalized, { value: normalized, category });
  }
  if (choices.name) {
    add(source.profile.name, "name");
    for (const part of source.profile.name.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) add(part, "name");
  }
  for (const contact of source.contact) {
    if (contact.kind === "location" ? !choices.places : !choices.contact) continue;
    add(contact.value, contact.kind);
    if (contact.kind === "location")
      for (const part of contact.value.split(/[,;|]/)) add(part, "location");
    if (!["phone", "email", "location"].includes(contact.kind)) {
      try {
        const url = new URL(
          /^https?:\/\//i.test(contact.value) ? contact.value : "https://" + contact.value,
        );
        add(url.hostname + url.pathname.replace(/\/$/, ""), "personal link");
        // Generic site paths such as /work or /experience are not account
        // names. Only treat a recognised social profile path as a handle.
        const pieces = url.pathname.split("/").filter(Boolean);
        const handle =
          contact.kind === "linkedin" && pieces[0] === "in"
            ? pieces[1]
            : ["github", "twitter", "medium"].includes(contact.kind)
              ? pieces[0]
              : undefined;
        if (handle) add(decodeURIComponent(handle.replace(/^@/, "")), "personal link");
      } catch {
        /* Free-form contact text still has an exact exclusion above. */
      }
    }
  }
  if (choices.schools) for (const row of source.education) add(row.school, "school");
  if (choices.employers) for (const row of source.experience) add(row.company, "employer");
  if (choices.places)
    for (const row of [...source.experience, ...source.education])
      for (const part of [row.location, ...row.location.split(/[,;|]/)]) add(part, "location");
  for (const phrase of extra.split(/\r?\n/)) add(phrase, "additional text");
  const policy: AnonymousPolicy = {
    identifiers: [...identifiers.values()],
    hidePortrait: choices.portrait,
  };
  let changedFields = 0;
  const clean = (value: string) => {
    const next = redactPassage(value, policy);
    if (next !== value) changedFields++;
    return next;
  };
  // Only template fields cross this boundary. Draft names, private evidence,
  // posting text, imported IDs, and excluded content never enter the render.
  const resume: ResumeData = {
    profile: {
      name: choices.name ? "" : clean(visible.profile.name),
      title: clean(visible.profile.title),
      summary: clean(visible.profile.summary),
      ...(!choices.portrait && {
        photoUrl: visible.profile.photoUrl?.match(/^data:image\/(?:png|jpeg);base64,/i)
          ? visible.profile.photoUrl
          : undefined,
        logoIconName: visible.profile.logoIconName,
      }),
    },
    contact: visible.contact
      .filter(
        (c) =>
          (c.kind === "location" ? !choices.places : !choices.contact) &&
          !hasPrivateLink(c.value, policy),
      )
      .map((c, i) => ({ id: "contact-" + i, kind: c.kind, value: clean(c.value) })),
    skills: visible.skills.map((v, i) => ({
      id: "skill-" + i,
      label: clean(v.label),
      items: clean(v.items),
      iconName: v.iconName,
    })),
    experience: visible.experience.map((v, i) => ({
      id: "job-" + i,
      title: clean(v.title),
      company: choices.employers ? "" : clean(v.company),
      location: choices.places ? "" : clean(v.location),
      start: clean(v.start),
      end: clean(v.end),
      bullets: v.bullets.map(clean),
    })),
    education: visible.education.map((v, i) => ({
      id: "education-" + i,
      degree: clean(v.degree),
      school: choices.schools ? "" : clean(v.school),
      location: choices.places ? "" : clean(v.location),
      start: clean(v.start),
      end: clean(v.end),
      detail: clean(v.detail),
    })),
    projects: visible.projects.map((v, i) => ({
      id: "project-" + i,
      name: clean(v.name),
      description: clean(v.description),
      roles: v.roles?.map(clean),
      stack: v.stack.map(clean),
    })),
    certifications: visible.certifications.map((v, i) => ({
      id: "credential-" + i,
      name: clean(v.name),
      issuer: clean(v.issuer),
      year: clean(v.year),
      url: choices.contact || !v.url || hasPrivateLink(v.url, policy) ? undefined : v.url,
    })),
    awards: visible.awards.map((v, i) => ({
      id: "award-" + i,
      title: clean(v.title),
      detail: clean(v.detail),
      year: clean(v.year),
    })),
    languages: visible.languages.map((v, i) => ({
      id: "language-" + i,
      name: clean(v.name),
      level: clean(v.level),
    })),
    interests: visible.interests.map(clean),
    tools: visible.tools.map(clean),
    interestsLabel: clean(visible.interestsLabel ?? ""),
    toolsLabel: clean(visible.toolsLabel ?? ""),
    quickStats: visible.quickStats.map((v, i) => ({
      id: "stat-" + i,
      label: clean(v.label),
      value: clean(v.value),
    })),
    extras: visible.extras.map((v, i) => ({
      id: "extra-" + i,
      label: clean(v.label),
      value: clean(v.value),
    })),
    custom: visible.custom.map((v, i) => ({
      id: "custom-" + i,
      header: clean(v.header),
      bullets: v.bullets.map(clean),
    })),
  };
  return { resume, policy, changedFields };
}

export function checkAnonymousText(text: string, policy: AnonymousPolicy) {
  const match = matches(text, policy, false)[0];
  if (match)
    throw new Error(
      `The ${match.category} exclusion still matches text in this copy. Review the preview before trying again.`,
    );
  if ((text.match(linksAndAddresses) ?? []).some((url) => hasPrivateLink(url, policy)))
    throw new Error("A link in the document text still contains an excluded identifier.");
}

export function checkAnonymousArtwork(page: HTMLElement, policy: AnonymousPolicy) {
  if (policy.hidePortrait && page.querySelector("img, image"))
    throw new Error(
      "The export preview still contains an image. The anonymous download was stopped.",
    );
  checkAnonymousText(page.innerText, policy);
  for (const link of page.querySelectorAll<HTMLAnchorElement>("a[href]"))
    if (hasPrivateLink(link.href, policy))
      throw new Error("A link still contains an excluded identifier. The download was stopped.");
}
