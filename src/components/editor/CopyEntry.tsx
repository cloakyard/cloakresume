import { useContext, useMemo } from "react";
import { HiddenFitFields } from "./BulletList.tsx";
import { CopyTextButton } from "../CopyTextButton.tsx";
import { formatDateRange } from "../../templates/shared.tsx";
import type { ResumeData } from "../../types.ts";
import { plainText } from "../../utils/richText.tsx";

type Entry =
  | ResumeData["experience"][number]
  | ResumeData["education"][number]
  | ResumeData["projects"][number]
  | ResumeData["certifications"][number]
  | ResumeData["skills"][number];

function applicationText(entry: Entry, index: number, hidden: ReadonlySet<string>) {
  const joinText = (parts: (string | undefined)[], separator = "\n") =>
    parts
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(separator);
  const bullets = (values: string[], prefix: string) =>
    values.flatMap((value, position) => {
      const text = plainText(value).trim();
      return text && !hidden.has(`${prefix}.${position}`) ? [`• ${text}`] : [];
    });
  if ("company" in entry) {
    return {
      kind: "role",
      text: joinText([
        joinText([entry.title, entry.company], " — "),
        entry.location,
        formatDateRange(entry.start.trim(), entry.end.trim()),
        ...bullets(entry.bullets, `experience.${index}.bullets`),
      ]),
    };
  }
  if ("school" in entry) {
    return {
      kind: "education entry",
      text: joinText([
        joinText([entry.degree, entry.school], " — "),
        entry.location,
        formatDateRange(entry.start.trim(), entry.end.trim()),
        entry.detail,
      ]),
    };
  }
  if ("stack" in entry) {
    return {
      kind: "project",
      text: joinText([
        entry.name,
        plainText(entry.description),
        ...bullets(entry.roles ?? [], `projects.${index}.roles`),
        joinText(entry.stack, ", "),
      ]),
    };
  }
  if ("issuer" in entry) {
    return {
      kind: "certification",
      text: joinText([joinText([entry.name, entry.issuer], " — "), entry.year, entry.url]),
    };
  }
  return { kind: "skill list", text: entry.items.trim() };
}

export function CopyEntry({ entry, index }: { entry: Entry; index: number }) {
  const hidden = useContext(HiddenFitFields);
  const { kind, text } = useMemo(
    () => applicationText(entry, index, hidden),
    [entry, index, hidden],
  );
  return (
    <CopyTextButton
      iconOnly
      text={text}
      label={`Copy ${kind} ${index + 1}`}
      fieldLabel={`Application text for ${kind} ${index + 1}`}
    />
  );
}
