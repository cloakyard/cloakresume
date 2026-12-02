import { useId, useRef, useState } from "react";
import { OptionsDialog } from "./OptionsDialog.tsx";
import type { PdfExportResult } from "../utils/pdfInspection.ts";

export interface ExportedResume {
  filename: string;
  original: PdfExportResult;
  makeCompact: () => Promise<PdfExportResult>;
}

export function downloadPdf(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Keep the URL alive while Safari dispatches the asynchronous navigation.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function fileSize(bytes: number) {
  return new Intl.NumberFormat(undefined, {
    style: "unit",
    unit: bytes >= 1_000_000 ? "megabyte" : "kilobyte",
    unitDisplay: "short",
    maximumFractionDigits: bytes >= 1_000_000 ? 2 : 1,
  }).format(bytes / (bytes >= 1_000_000 ? 1_000_000 : 1000));
}

export function PdfExportReport({
  report,
  open,
  onClose,
  onAfterClose,
  onBusyChange,
}: {
  report: ExportedResume;
  open: boolean;
  onClose: () => void;
  onAfterClose: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const id = useId();
  const generating = useRef(false);
  const [busy, setBusy] = useState(false);
  const [compact, setCompact] = useState<PdfExportResult | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const result = compact ?? report.original;
  const downloadSmaller = async () => {
    if (generating.current) return;
    generating.current = true;
    onBusyChange(true);
    setBusy(true);
    setError("");
    try {
      const file = compact ?? (await report.makeCompact());
      if (file.blob.size >= report.original.blob.size) {
        setMessage("The original PDF is already the smaller file.");
        return;
      }
      downloadPdf(file.blob, report.filename.replace(/\.pdf$/i, "-compact.pdf"));
      setCompact(file);
      setMessage(
        `Smaller PDF download started. ${fileSize(file.blob.size)}, down from ${fileSize(report.original.blob.size)}.`,
      );
    } catch (error) {
      setError(
        `The smaller PDF could not be created. ${error instanceof Error ? error.message : "Please try again."}`,
      );
    } finally {
      generating.current = false;
      onBusyChange(false);
      setBusy(false);
    }
  };

  return (
    <OptionsDialog
      id={id}
      title="PDF export"
      closeLabel="Close PDF export"
      open={open}
      onClose={onClose}
      onAfterClose={onAfterClose}
    >
      <div className="resume-pdf-report">
        <p>
          {compact ? report.filename.replace(/\.pdf$/i, "-compact.pdf") : report.filename} ·{" "}
          {result.pages} {result.pages === 1 ? "page" : "pages"} · {fileSize(result.blob.size)}
        </p>
        <h3>Text found in your PDF</h3>
        {result.details.length > 0 && (
          <dl>
            {result.details.map((detail, index) => (
              <div key={index}>
                <dt>{detail.label}</dt>
                <dd>{detail.found ? detail.value : `Could not find “${detail.value}”`}</dd>
              </div>
            ))}
          </dl>
        )}
        {result.warnings.map((warning) => (
          <p key={warning}>{warning}</p>
        ))}
        {result.text.length > 0 && (
          <details>
            <summary>Read extracted text</summary>
            {result.text.map((text, index) => (
              <div key={index}>
                {result.pages > 1 && <h4>Page {index + 1}</h4>}
                <pre>{text || "No text found on this page."}</pre>
              </div>
            ))}
          </details>
        )}
        <button
          type="button"
          className="air-button"
          aria-busy={busy}
          aria-disabled={busy || undefined}
          onClick={downloadSmaller}
        >
          {busy ? "Preparing smaller PDF…" : "Download smaller PDF"}
        </button>
        <p role="status">
          {busy ? "Preparing a smaller copy of this PDF." : message || "PDF download started."}
        </p>
        {error && <p role="alert">{error}</p>}
      </div>
    </OptionsDialog>
  );
}
