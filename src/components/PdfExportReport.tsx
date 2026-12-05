import type { exportResumeToPdf } from "../utils/pdfExport.ts";
import type { PdfExportResult } from "../utils/pdfInspection.ts";

export interface ExportedResume extends Awaited<ReturnType<typeof exportResumeToPdf>> {
  filename: string;
  compact?: PdfExportResult;
  isCurrent: () => boolean;
}

export interface PdfDownloadDetails extends Omit<PdfExportResult, "blob"> {
  filename: string;
  bytes: number;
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

export function PdfExportReport({ report }: { report: PdfDownloadDetails }) {
  return (
    <details className="resume-last-export">
      <summary>Last PDF download</summary>
      <div className="resume-pdf-report">
        <p>
          {report.filename} · {report.pages} {report.pages === 1 ? "page" : "pages"} ·{" "}
          {fileSize(report.bytes)}
        </p>
        <h3>Text found in your PDF</h3>
        {report.details.length > 0 && (
          <dl>
            {report.details.map((detail, index) => (
              <div key={index}>
                <dt>{detail.label}</dt>
                <dd>{detail.found ? detail.value : `Could not find “${detail.value}”`}</dd>
              </div>
            ))}
          </dl>
        )}
        {report.warnings.map((warning) => (
          <p key={warning}>{warning}</p>
        ))}
        {report.text.length > 0 && (
          <details>
            <summary>Read extracted text</summary>
            {report.text.map((text, index) => (
              <div key={index}>
                {report.pages > 1 && <h4>Page {index + 1}</h4>}
                <pre>{text || "No text found on this page."}</pre>
              </div>
            ))}
          </details>
        )}
      </div>
    </details>
  );
}
