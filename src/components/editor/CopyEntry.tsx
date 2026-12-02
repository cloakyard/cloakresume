import { Check, Copy } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatDateRange } from "../../templates/shared.tsx";
import type { ResumeData } from "../../types.ts";
import { plainText } from "../../utils/richText.tsx";

type Entry = ResumeData["experience"][number] | ResumeData["education"][number];

function applicationText(entry: Entry) {
  const heading = "company" in entry ? [entry.title, entry.company] : [entry.degree, entry.school];
  const detail =
    "bullets" in entry
      ? entry.bullets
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
  const text = useMemo(() => applicationText(entry), [entry]);
  const label = "company" in entry ? "Copy role" : "Copy education entry";
  const [feedback, setFeedback] = useState<{ text: string; copied: boolean } | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const current = feedback?.text === text ? feedback : null;
  useEffect(() => {
    if (!current) return;
    if (current.copied) {
      const timer = window.setTimeout(() => setFeedback(null), 2400);
      return () => window.clearTimeout(timer);
    }
    if (document.activeElement === button.current) {
      field.current?.focus({ preventScroll: true });
      field.current?.select();
    }
  }, [current]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ text, copied: true });
    } catch {
      setFeedback({ text, copied: false });
    }
  }

  return (
    <div className="cr-field">
      <div className="resume-writing-actions">
        <button
          ref={button}
          type="button"
          className="air-button air-button--quiet"
          disabled={!text}
          aria-label={`${label} ${index + 1}`}
          onClick={copy}
        >
          {current?.copied ? (
            <Check size={18} strokeWidth={1.6} aria-hidden="true" />
          ) : (
            <Copy size={18} strokeWidth={1.6} aria-hidden="true" />
          )}
          {label}
        </button>
        <span className="air-help" role="status">
          {current
            ? current.copied
              ? "Copied"
              : "Clipboard unavailable. Select the text below to copy it."
            : ""}
        </span>
      </div>
      {current && !current.copied && (
        <textarea
          ref={field}
          className="air-field resume-writing-field"
          aria-label={`Application text for ${"company" in entry ? "role" : "education entry"} ${index + 1}`}
          readOnly
          rows={4}
          value={text}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </div>
  );
}
