import { useState } from "react";
import type { exportResumeToPdf } from "../utils/pdfExport.ts";
import type { PdfExportResult } from "../utils/pdfInspection.ts";

export interface ExportedResume extends Awaited<ReturnType<typeof exportResumeToPdf>> {
  filename: string;
  compact?: PdfExportResult;
  isCurrent: () => boolean;
}

export function downloadPdf(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  try {
    link.click();
    // Keep the URL alive while Safari dispatches the asynchronous navigation.
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  } finally {
    link.remove();
  }
}

export function fileSize(bytes: number) {
  return new Intl.NumberFormat(undefined, {
    style: "unit",
    unit: bytes >= 1_000_000 ? "megabyte" : "kilobyte",
    unitDisplay: "short",
    maximumFractionDigits: bytes >= 1_000_000 ? 2 : 1,
  }).format(bytes / (bytes >= 1_000_000 ? 1_000_000 : 1000));
}

export function PdfExportReport({
  report,
  beginExport,
  endExport,
  exporting,
}: {
  report: ExportedResume;
  beginExport: () => boolean;
  endExport: () => void;
  exporting: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [compact, setCompact] = useState<PdfExportResult | null>(report.compact ?? null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const result = compact ?? report.original;
  const downloadSmaller = async () => {
    if (!report.isCurrent() || !beginExport()) return;
    setBusy(true);
    setError("");
    try {
      const file = compact ?? (await report.makeCompact());
      if (!report.isCurrent()) return;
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
      endExport();
      setBusy(false);
    }
  };

  return (
    <details className="resume-last-export">
      <summary>Last PDF download</summary>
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
        {!report.compact && (
          <button
            type="button"
            className="air-button"
            aria-busy={busy}
            aria-disabled={exporting || undefined}
            onClick={downloadSmaller}
          >
            {busy ? "Preparing smaller PDF…" : "Download smaller PDF"}
          </button>
        )}
        <p role="status">{busy ? "Preparing a smaller copy of this PDF." : message}</p>
        {error && <p role="alert">{error}</p>}
      </div>
    </details>
  );
}
