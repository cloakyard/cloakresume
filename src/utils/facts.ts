import type { ResumeData } from "../types.ts";

type Section = "contact" | "experience" | "certifications";

interface Fact {
  key: string;
  section: Section;
  rowId: string;
  field: string;
  context: string;
  label: string;
  value: string;
}

/** Earlier source values used for comparison, stored only in the local base record. */
export interface PreviousFact {
  key: string;
  value: string;
  context: string;
}

export interface FactCorrection {
  previous: PreviousFact;
  current: Fact;
  copies: { key: string; label: string }[];
}

export function resumeFacts(resume: ResumeData) {
  const facts = new Map<string, Fact>();
  function add(
    section: Section,
    rowId: string,
    field: string,
    context: string,
    label: string,
    value: string,
    kind = "",
  ) {
    const key = JSON.stringify([section, rowId, field, kind]);
    facts.set(key, { key, section, rowId, field, context, label, value });
  }
  for (const contact of resume.contact) {
    const label =
      contact.kind === "phone"
        ? "Phone number"
        : contact.kind === "email"
          ? "Email address"
          : `${contact.kind} contact`;
    add("contact", contact.id, "value", contact.kind, label, contact.value, contact.kind);
  }
  for (const role of resume.experience) {
    const context = role.company || role.title;
    if (!context) continue;
    const label = [role.title, role.company].filter(Boolean).join(" at ");
    add("experience", role.id, "start", context, `${label} · Start date`, role.start);
    add("experience", role.id, "end", context, `${label} · End date`, role.end);
  }
  for (const cert of resume.certifications) {
    const label = cert.name || cert.issuer || "Certification";
    add("certifications", cert.id, "name", cert.issuer, `${label} · Credential name`, cert.name);
    add("certifications", cert.id, "issuer", cert.name, `${label} · Issuer`, cert.issuer);
    add("certifications", cert.id, "year", cert.name || cert.issuer, `${label} · Year`, cert.year);
    add(
      "certifications",
      cert.id,
      "url",
      cert.name || cert.issuer,
      `${label} · Credential link`,
      cert.url ?? "",
    );
  }
  return facts;
}

export function readPreviousFacts(value: unknown): PreviousFact[] {
  return Array.isArray(value)
    ? value.filter(
        (entry): entry is PreviousFact =>
          !!entry &&
          typeof entry.key === "string" &&
          typeof entry.value === "string" &&
          entry.value.trim().length > 0 &&
          typeof entry.context === "string",
      )
    : [];
}

function stillMatches(old: PreviousFact, current: Fact, target: Fact | undefined) {
  return (
    target?.value === old.value &&
    (current.section !== "experience" || old.context === current.context) &&
    (target.context === old.context || target.context === current.context)
  );
}

export function recordChangedFacts(
  previous: PreviousFact[],
  before: ResumeData,
  after: ResumeData,
  readCopies: () => ResumeData[],
): PreviousFact[] {
  const oldFacts = resumeFacts(before);
  const newFacts = resumeFacts(after);
  const changes = new Map(
    previous.map((item) => [JSON.stringify([item.key, item.value, item.context]), item]),
  );
  let changed = false;
  for (const old of oldFacts.values()) {
    const current = newFacts.get(old.key);
    if (current?.value === old.value && current.context === old.context) continue;
    changed = true;
    if (!current || !old.value.trim() || current.value === old.value) continue;
    const item = { key: old.key, value: old.value, context: old.context };
    changes.set(JSON.stringify([item.key, item.value, item.context]), item);
  }
  if (!changed || !changes.size) return previous;
  const copies = readCopies().map(resumeFacts);
  return [...changes.values()].filter((item) => {
    const current = newFacts.get(item.key);
    if (!current || current.value === item.value) return false;
    return copies.some((copy) => stillMatches(item, current, copy.get(item.key)));
  });
}

export function availableCorrections(
  base: ResumeData,
  previous: PreviousFact[],
  drafts: { key: string; label: string; resume: ResumeData }[],
) {
  const facts = resumeFacts(base);
  const targets = drafts.map(({ key, label, resume }) => ({
    key,
    label,
    facts: resumeFacts(resume),
  }));
  const results: FactCorrection[] = [];
  for (const item of previous) {
    const current = facts.get(item.key);
    if (!current || current.value === item.value) continue;
    const copies = targets
      .filter((target) => stillMatches(item, current, target.facts.get(item.key)))
      .map(({ key, label }) => ({ key, label }));
    if (copies.length) results.push({ previous: item, current, copies });
  }
  return results;
}

/** Patch a single authorized value in the latest copy. The row's text, position and other fields survive. */
export function correctFact(
  resume: ResumeData,
  previous: PreviousFact,
  current: Fact,
): ResumeData | undefined {
  if (
    previous.key !== current.key ||
    !stillMatches(previous, current, resumeFacts(resume).get(current.key))
  )
    return;
  const { section, rowId, field, value } = current;
  return {
    ...resume,
    [section]: resume[section].map((row) => (row.id === rowId ? { ...row, [field]: value } : row)),
  };
}
