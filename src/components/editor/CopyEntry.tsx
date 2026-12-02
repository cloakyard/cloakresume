import { useContext, useMemo } from "react";
import { HiddenFitFields } from "./BulletList.tsx";
import { CopyTextButton } from "../CopyTextButton.tsx";
import { formatDateRange } from "../../templates/shared.tsx";
import type { ResumeData } from "../../types.ts";
import { plainText } from "../../utils/richText.tsx";

type Entry = ResumeData["experience"][number] | ResumeData["education"][number];

function applicationText(entry: Entry, index: number, hidden: ReadonlySet<string>) {
  const heading = "company" in entry ? [entry.title, entry.company] : [entry.degree, entry.school];
  const detail =
    "bullets" in entry
      ? entry.bullets
          .filter((_, position) => !hidden.has(`experience.${index}.bullets.${position}`))
          .map(plainText)
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => `• ${s}`)
      : [entry.detail.trim()];
  return [
    heading
      .map((s) => s.trim())
      .filter(Boolean)
      .join(" — "),
    entry.location.trim(),
    formatDateRange(entry.start.trim(), entry.end.trim()),
    ...detail,
  ]
    .filter(Boolean)
    .join("\n");
}

export function CopyEntry({ entry, index }: { entry: Entry; index: number }) {
  const hidden = useContext(HiddenFitFields);
  const text = useMemo(() => applicationText(entry, index, hidden), [entry, index, hidden]);
  const label = "company" in entry ? "Copy role" : "Copy education entry";
  return (
    <CopyTextButton
      text={text}
      label={label}
      accessibleLabel={`${label} ${index + 1}`}
      fieldLabel={`Application text for ${"company" in entry ? "role" : "education entry"} ${index + 1}`}
    />
  );
}
