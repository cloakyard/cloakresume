import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { PdfOutputSettings, type PdfSettings } from "./PdfOutputSettings.tsx";
import { OptionsDialog } from "./OptionsDialog.tsx";
import { Preview } from "./Preview.tsx";
import { downloadPdf, fileSize } from "./PdfExportReport.tsx";
import {
  anonymousChoices,
  anonymousDefaults,
  makeAnonymousResume,
} from "../utils/anonymousResume.ts";
import { TEMPLATES } from "../templates/index.ts";
import type { ResumeData, TemplateId } from "../types.ts";
import type { PrimaryPalette } from "../utils/colors.ts";
import type { PaperSize } from "../utils/paperSize.ts";
import type { exportResumeToPdf } from "../utils/pdfExport.ts";

const ignoreOverflow = () => {};
type CheckedExport = Awaited<ReturnType<typeof exportResumeToPdf>>;

export function AnonymousExportDialog({
  source,
  initialSettings,
  visible,
  templateId,
  palette,
  paperSize,
  onClose,
  beginExport,
  endExport,
}: {
  initialSettings: PdfSettings;
  source: ResumeData;
  visible: ResumeData;
  templateId: TemplateId;
  palette: PrimaryPalette;
  paperSize: PaperSize;
  onClose: () => void;
  beginExport: () => boolean;
  endExport: () => void;
}) {
  const [open, setOpen] = useState(true);
  const [choices, setChoices] = useState(anonymousDefaults);
  const [extra, setExtra] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [settings, setSettings] = useState(initialSettings);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const preview = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const revision = useRef(0);
  const model = useMemo(
    () => makeAnonymousResume(source, visible, choices, extra),
    [source, visible, choices, extra],
  );
  const [checked, setChecked] = useState<{ revision: number; file: CheckedExport } | null>(null);
  useLayoutEffect(() => {
    revision.current++;
    setChecked(null);
    setStatus("");
    setError("");
    return () => {
      revision.current++;
    };
  }, [model, templateId, paperSize, palette, settings.grayscale]);
  const close = () => {
    revision.current++;
    setOpen(false);
  };
  const save = async () => {
    if (pending.current) return;
    const root = preview.current?.querySelector<HTMLElement>(
      '.resume-root[data-template-ready="true"]',
    );
    if (!root) {
      setError("The preview is still preparing. Try again when the document appears.");
      return;
    }
    const snapshot = revision.current;
    if (!beginExport()) {
      setError("Another PDF is being prepared. Try again when it finishes.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setStatus("Checking the generated PDF…");
    setError("");
    try {
      const { exportResumeToPdf } = await import("../utils/pdfExport.ts");
      const isCurrent = () => revision.current === snapshot;
      const file =
        checked?.revision === snapshot
          ? checked.file
          : await exportResumeToPdf(
              root,
              {
                name: model.resume.profile.name,
                title: model.resume.profile.title,
                contact: model.resume.contact,
              },
              paperSize,
              isCurrent,
              model.policy,
              settings.grayscale,
            );
      if (!isCurrent()) return;
      const candidate = settings.compress
        ? await file.makeCompact(settings.level, isCurrent)
        : file.original;
      if (!isCurrent()) return;
      setChecked({ revision: snapshot, file });
      const smaller = candidate.blob.size < file.original.blob.size;
      const result = smaller ? candidate : file.original;
      const filename = smaller ? "anonymous-resume-compact.pdf" : "anonymous-resume.pdf";
      downloadPdf(result.blob, filename);
      const sizeNote = settings.compress && !smaller ? " The original was already smaller." : "";
      setStatus(
        `Verified text, links and metadata. Download started for ${filename} (${fileSize(result.blob.size)}).${sizeNote}`,
      );
    } catch (reason) {
      if (revision.current === snapshot) {
        setError(
          reason instanceof Error ? reason.message : "Verification failed. No file was downloaded.",
        );
        setStatus("");
      }
    } finally {
      pending.current = false;
      setBusy(false);
      endExport();
    }
  };

  return (
    <OptionsDialog
      open={open}
      id={id}
      wide
      title="Anonymous export"
      closeLabel="Close anonymous export"
      onClose={close}
      onAfterClose={onClose}
    >
      <div className="resume-anonymous">
        <div className="resume-anonymous-settings resume-pdf-settings">
          <fieldset disabled={busy}>
            <legend>Remove from this copy</legend>
            {(Object.keys(anonymousChoices) as (keyof typeof anonymousChoices)[]).map((key) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={choices[key]}
                  onChange={(e) => setChoices({ ...choices, [key]: e.currentTarget.checked })}
                />
                {anonymousChoices[key]}
              </label>
            ))}
          </fieldset>
          <label className="cr-field">
            <span className="air-label">Other text to remove</span>
            <textarea
              className="air-field"
              value={extra}
              rows={2}
              disabled={busy}
              onChange={(e) => setExtra(e.currentTarget.value)}
              aria-describedby={id + "-extra"}
            />
          </label>
          <p id={id + "-extra"} className="air-help">
            Enter one name or phrase per line. Check the preview for identifying details in your own
            words.
          </p>
          {model.changedFields > 0 && (
            <p className="air-help">
              Repeated identifiers removed from {model.changedFields}{" "}
              {model.changedFields === 1 ? "field" : "fields"}.
            </p>
          )}
          <PdfOutputSettings
            value={settings}
            disabled={busy}
            onChange={(next) => {
              setSettings(next);
              setStatus("");
              setError("");
            }}
          />
        </div>
        <div
          className="resume-anonymous-proof"
          ref={preview}
          data-grayscale={settings.grayscale || undefined}
        >
          <h3>Anonymous preview</h3>
          <Preview
            resume={model.resume}
            palette={palette}
            paperSize={paperSize}
            TemplateComponent={TEMPLATES[templateId].component}
            compactZoomHost={null}
            onTitleOverflowChange={ignoreOverflow}
          />
        </div>
        <div className="resume-anonymous-download">
          <button
            className="air-button air-button--primary"
            type="button"
            aria-disabled={busy || undefined}
            aria-busy={busy}
            onClick={() => void save()}
          >
            Download anonymous PDF
          </button>
          <p className="air-help" role="status">
            {status}
          </p>
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
    </OptionsDialog>
  );
}
