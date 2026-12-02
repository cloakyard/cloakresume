import type { PageFitSettings, ResumeData } from "../types.ts";
import { plainText } from "./richText.tsx";
import { reviewRequirements } from "./requirements.ts";

type BulletSection = "experience" | "projects" | "custom";

export interface FitBullet {
  key: string;
  segmentId: string;
  label: string;
  text: string;
}

export function normalizePageFit(input: unknown): PageFitSettings | undefined {
  if (!input || typeof input !== "object") return;
  const data = input as Record<string, unknown>;
  if (data.limit !== 1 && data.limit !== 2) return;
  function strings(value: unknown) {
    return Array.isArray(value)
      ? [
          ...new Set(
            value.filter((item): item is string => typeof item === "string" && item.length > 0),
          ),
        ]
      : [];
  }
  const pinned = strings(data.pinned);
  const protectedKeys = new Set(pinned);
  return {
    limit: data.limit,
    pinned,
    excluded: strings(data.excluded).filter((k) => !protectedKeys.has(k)),
  };
}

// Two independent 32-bit hashes and the length identify a passage without keeping
// deleted résumé text in the saved fit settings.
function passageKey(text: string) {
  let fnv = 0x811c9dc5;
  let djb = 5381;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    fnv = Math.imul(fnv ^ unit, 16777619);
    djb = Math.imul(djb, 33) ^ unit;
  }
  return [text.length, fnv >>> 0, djb >>> 0].map((n) => n.toString(36)).join("-");
}

export function fitBullets(resume: Pick<ResumeData, BulletSection>): FitBullet[] {
  const bullets: FitBullet[] = [];
  function append(
    section: BulletSection,
    id: string,
    index: number,
    label: string,
    values: string[],
  ) {
    const texts = values.map((value) => plainText(value).trim());
    const totals = new Map<string, number>();
    for (const text of texts) totals.set(text, (totals.get(text) ?? 0) + 1);
    const seen = new Map<string, number>();
    texts.forEach((text, i) => {
      if (!text) return;
      const occurrence = seen.get(text) ?? 0;
      seen.set(text, occurrence + 1);
      // Unchanged text follows its row through reordering; editing a cut or changing
      // duplicate multiplicity fails open so an unrelated bullet is never hidden.
      const key = JSON.stringify([section, id, passageKey(text), occurrence, totals.get(text)]);
      const field = section === "projects" ? "roles" : "bullets";
      bullets.push({ key, segmentId: `${section}.${index}.${field}.${i}`, label, text });
    });
  }
  resume.experience.forEach((r, i) =>
    append(
      "experience",
      r.id,
      i,
      [r.title, r.company].filter(Boolean).join(" at ") || `Experience ${i + 1}`,
      r.bullets,
    ),
  );
  resume.projects.forEach((r, i) =>
    append("projects", r.id, i, r.name || `Project ${i + 1}`, r.roles ?? []),
  );
  resume.custom.forEach((r, i) =>
    append("custom", r.id, i, r.header || `Custom section ${i + 1}`, r.bullets),
  );
  return bullets;
}

export function excludedFitSegments(
  resume: Pick<ResumeData, BulletSection>,
  settings?: PageFitSettings,
) {
  const fields = new Set<string>();
  if (!settings?.excluded.length) return fields;
  const cut = new Set(settings.excluded);
  for (const pinned of settings.pinned) cut.delete(pinned);
  for (const bullet of fitBullets(resume)) if (cut.has(bullet.key)) fields.add(bullet.segmentId);
  return fields;
}

export function projectPageFit(
  resume: ResumeData,
  settings: PageFitSettings | undefined = resume.pageFit,
): ResumeData {
  const hidden = excludedFitSegments(resume, settings);
  if (!hidden.size) return resume;
  function keep(values: string[], prefix: string) {
    return values.filter((_, i) => !hidden.has(prefix + i));
  }
  return {
    ...resume,
    experience: resume.experience.map((r, i) => ({
      ...r,
      bullets: keep(r.bullets, `experience.${i}.bullets.`),
    })),
    projects: resume.projects.map((r, i) =>
      r.roles ? { ...r, roles: keep(r.roles, `projects.${i}.roles.`) } : r,
    ),
    custom: resume.custom.flatMap((r, i) => {
      const bullets = keep(r.bullets, `custom.${i}.bullets.`);
      // Templates omit headings without content. Evidence and text output follow the same cut.
      if (bullets.length < r.bullets.length && !bullets.some((b) => b.trim())) return [];
      return [{ ...r, bullets }];
    }),
  };
}

export function coveredRequirements(resume: ResumeData, posting: string) {
  return reviewRequirements(resume, posting)
    .requirements.filter((r) => r.status === "matched" || r.status === "linked")
    .map((r) => r.label);
}

/** Try larger removable passages first, leaving the last evidence for a requirement until last. */
export function orderedFitCuts(
  resume: ResumeData,
  plan: PageFitSettings,
  posting: string,
  bullets: FitBullet[],
) {
  const unavailable = new Set([...plan.pinned, ...plan.excluded]);
  const candidates = bullets
    .filter((b) => !unavailable.has(b.key))
    .sort((a, b) => b.text.length - a.text.length);
  if (!posting.trim()) return candidates.map((b) => b.key);
  const baseline = coveredRequirements(projectPageFit(resume, plan), posting).length;
  if (!baseline) return candidates.map((b) => b.key);
  const cuts = [...plan.excluded];
  const safe: string[] = [];
  const deferred: string[] = [];
  for (const bullet of candidates) {
    cuts.push(bullet.key);
    if (
      coveredRequirements(projectPageFit(resume, { ...plan, excluded: cuts }), posting).length >=
      baseline
    )
      safe.push(bullet.key);
    else {
      cuts.pop();
      deferred.push(bullet.key);
    }
  }
  return [...safe, ...deferred];
}
