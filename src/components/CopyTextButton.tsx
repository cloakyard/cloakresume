import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function CopyTextButton({
  text,
  label,
  accessibleLabel = label,
  fieldLabel,
}: {
  text: string;
  label: string;
  accessibleLabel?: string;
  fieldLabel: string;
}) {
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
          aria-label={accessibleLabel}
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
          aria-label={fieldLabel}
          readOnly
          rows={4}
          value={text}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </div>
  );
}
