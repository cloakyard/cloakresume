import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export function CopyTextButton({
  text,
  label,
  fieldLabel,
  iconOnly = false,
}: {
  text: string;
  label: string;
  fieldLabel: string;
  iconOnly?: boolean;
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

  const action = (
    <button
      ref={button}
      type="button"
      className={
        iconOnly
          ? "air-icon-button air-button--quiet resume-copy-icon"
          : "air-button air-button--quiet"
      }
      disabled={!text.trim()}
      aria-label={label}
      title={iconOnly ? label : undefined}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true });
        void copy();
      }}
    >
      {current?.copied ? (
        <Check size={18} strokeWidth={1.6} aria-hidden="true" />
      ) : (
        <Copy size={18} strokeWidth={1.6} aria-hidden="true" />
      )}
      {!iconOnly && label}
    </button>
  );
  const status = (
    <span className={iconOnly ? "sr-only" : "air-help"} role="status">
      {current
        ? current.copied
          ? "Copied"
          : "Clipboard unavailable. Select the text below to copy it."
        : ""}
    </span>
  );
  const dismiss = () => {
    setFeedback(null);
    button.current?.focus();
  };
  const manual = current && !current.copied && (
    <div
      className="cr-field resume-copy-fallback"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          dismiss();
        }
      }}
    >
      {iconOnly && (
        <span className="air-help">Clipboard unavailable. Select the text to copy it.</span>
      )}
      <textarea
        ref={field}
        className="air-field resume-writing-field"
        aria-label={fieldLabel}
        readOnly
        rows={4}
        value={text}
        onFocus={(event) => event.currentTarget.select()}
      />
      <button type="button" className="air-button air-button--quiet" onClick={dismiss}>
        Done
      </button>
    </div>
  );
  return iconOnly ? (
    <>
      {action}
      {status}
      {manual}
    </>
  ) : (
    <div className="cr-field">
      <div className="resume-writing-actions">
        {action}
        {status}
      </div>
      {manual}
    </div>
  );
}
