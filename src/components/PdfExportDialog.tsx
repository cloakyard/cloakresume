import { ChevronLeft, ChevronRight, ScanLine, UserRoundMinus, ZoomIn, ZoomOut } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import type { CompressionLevel } from "../utils/pdfExport.ts";
import { PAPER_SIZES, type PaperSize } from "../utils/paperSize.ts";
import { useMediaQuery } from "../utils/useMediaQuery.ts";
import { OptionsDialog } from "./OptionsDialog.tsx";
import { fileSize, type ExportedResume } from "./PdfExportReport.tsx";

type Prepare = (grayscale: boolean, active: () => boolean) => Promise<ExportedResume>;
type Build = (active: () => boolean) => Promise<ExportedResume>;

// Key each result to its settings so quick changes can never enable an old download.
function usePreparedFile(build: Build | null, retry: number) {
  const [result, setResult] = useState<{
    build: Build;
    file?: ExportedResume;
    error?: string;
  } | null>(null);
  useEffect(() => {
    setResult(null);
    if (!build) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const file = await build(() => active);
        if (active && file.isCurrent()) setResult({ build, file });
      } catch (reason) {
        if (active)
          setResult({
            build,
            error: reason instanceof Error ? reason.message : "Please try again.",
          });
      }
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [build, retry]);
  return result?.build === build ? result : null;
}

function PdfPagePreview({ file, page, zoomed }: { file: Blob; page: number; zoomed: boolean }) {
  const paper = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<{ file: Blob; pdf: PDFDocumentProxy } | null>(null);
  const pdf = loaded?.file === file ? loaded.pdf : null;
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    let task: ReturnType<typeof import("../utils/pdfInspection.ts").openLocalPdf> | undefined;
    setLoaded(null);
    setError(false);
    void (async () => {
      const [{ openLocalPdf }, bytes] = await Promise.all([
        import("../utils/pdfInspection.ts"),
        file.arrayBuffer(),
      ]);
      if (!active) return;
      task = openLocalPdf(new Uint8Array(bytes));
      const document = await task.promise;
      if (active) setLoaded({ file, pdf: document });
    })().catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
      void task?.destroy();
    };
  }, [file, retry]);
  useEffect(() => {
    const host = paper.current;
    if (!host || !pdf) return;
    setError(false);
    let active = true;
    let render: RenderTask | undefined;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", `PDF page ${page} of ${pdf.numPages}`);
    void (async () => {
      const documentPage = await pdf.getPage(page);
      if (!active) return;
      const viewport = documentPage.getViewport({ scale: zoomed ? 2 : 1.5 });
      if (zoomed) canvas.style.width = documentPage.getViewport({ scale: 96 / 72 }).width + "px";
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      render = documentPage.render({ canvas, viewport });
      await render.promise;
      if (active) host.replaceChildren(canvas);
    })().catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
      render?.cancel();
      canvas.remove();
      canvas.width = canvas.height = 0;
    };
  }, [pdf, page, zoomed]);
  return (
    <div className="resume-pdf-stage">
      <div
        className="resume-pdf-paper"
        data-zoomed={zoomed || undefined}
        ref={paper}
        tabIndex={zoomed ? 0 : -1}
        role="region"
        aria-label={zoomed ? "Enlarged PDF page" : "PDF page preview"}
      />
      <div className="resume-pdf-feedback">
        <span className="air-help" role="status">
          {error ? "The PDF preview could not be displayed." : `Rendering page ${page}…`}
        </span>
        {error && (
          <button
            className="air-button"
            type="button"
            onClick={() => {
              paper.current?.focus({ preventScroll: true });
              setRetry((n) => n + 1);
            }}
          >
            Retry preview
          </button>
        )}
      </div>
    </div>
  );
}

export function PdfExportDialog({
  prepare,
  onPageFit,
  onAnonymousExport,
  lastExport,
  paperSize,
  onDownload,
  onClose,
}: {
  prepare: Prepare;
  onPageFit: () => void;
  onAnonymousExport: () => void;
  lastExport: ReactNode;
  paperSize: PaperSize;
  onDownload: (report: ExportedResume) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(true);
  const [grayscale, setGrayscale] = useState(false);
  const [compress, setCompress] = useState(false);
  const [level, setLevel] = useState<CompressionLevel>("balanced");
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState(1);
  const [zoomed, setZoomed] = useState(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const split = useMediaQuery("(min-width: 48rem) and (min-height: 32rem)");
  const build = useCallback<Build>((active) => prepare(grayscale, active), [prepare, grayscale]);
  const base = usePreparedFile(open ? build : null, retry);
  const source = base?.file;
  const buildCompact = useMemo<Build | null>(() => {
    if (!source || !compress) return null;
    return async (active) => {
      const compact = await source.makeCompact(level, active);
      return compact.blob.size < source.original.blob.size ? { ...source, compact } : source;
    };
  }, [source, compress, level]);
  const smaller = usePreparedFile(open ? buildCompact : null, retry);
  const report = compress ? smaller?.file : source;
  const error = base?.error || smaller?.error;
  const file = report?.compact ?? report?.original;
  useEffect(() => setDownloadFailed(false), [file]);
  const pageNumber = Math.min(page, file?.pages ?? 1);
  const nextDialog = useRef<(() => void) | null>(null);
  const close = () => setOpen(false);
  const openTool = (next: () => void) => {
    nextDialog.current = next;
    close();
  };
  const showPreview = split || previewOpen;
  const previewOnly = previewOpen && !split;
  const showButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const grayscaleSwitch = useRef<HTMLInputElement>(null);
  const wasSplit = useRef(split);
  const wasPreviewOnly = useRef(false);
  useLayoutEffect(() => {
    if (previewOnly) backButton.current?.focus();
    else if (
      wasPreviewOnly.current ||
      (wasSplit.current !== split && !document.getElementById(id)?.contains(document.activeElement))
    ) {
      (showButton.current ?? grayscaleSwitch.current)?.focus();
    }
    wasPreviewOnly.current = previewOnly;
    wasSplit.current = split;
  }, [id, previewOnly, split]);
  const preparationError = error && (
    <div className="resume-pdf-error">
      <p className="air-help" role="alert">
        {error}
      </p>
      <button
        type="button"
        className="air-button"
        onClick={() => {
          (backButton.current ?? grayscaleSwitch.current)?.focus({ preventScroll: true });
          setRetry((n) => n + 1);
        }}
      >
        Retry
      </button>
    </div>
  );
  return (
    <OptionsDialog
      open={open}
      id={id}
      wide
      title={previewOnly ? "PDF preview" : "Export PDF"}
      closeLabel="Close PDF export"
      onClose={close}
      onAfterClose={() => {
        onClose();
        nextDialog.current?.();
      }}
    >
      <div className="resume-pdf-options" data-split={split || undefined}>
        <div className="resume-pdf-settings" hidden={previewOnly}>
          <label className="air-switch-row">
            <span>
              Grayscale
              <small id={id + "-gray"}>Convert photos, logos and text to shades of gray.</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="air-switch"
              ref={grayscaleSwitch}
              aria-label="Grayscale"
              aria-describedby={id + "-gray"}
              checked={grayscale}
              onChange={(e) => setGrayscale(e.target.checked)}
            />
          </label>
          <label className="air-switch-row">
            <span>
              Compress PDF
              <small id={id + "-compress"}>Reduce file size for uploads with a size limit.</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="air-switch"
              aria-label="Compress PDF"
              aria-describedby={id + "-compress"}
              checked={compress}
              onChange={(e) => setCompress(e.target.checked)}
            />
          </label>
          {compress && (
            <label className="cr-field">
              <span className="air-label">Compression level</span>
              <select
                className="air-field"
                value={level}
                onChange={(e) => setLevel(e.target.value as CompressionLevel)}
              >
                <option value="light">Light · more detail</option>
                <option value="balanced">Balanced</option>
                <option value="strong">Strong · less detail</option>
              </select>
            </label>
          )}
          <p className="air-help" role="status">
            {file ? (
              <>
                {PAPER_SIZES[paperSize].label} · {file.pages} {file.pages === 1 ? "page" : "pages"}{" "}
                ·{" "}
                <span title={file.blob.size.toLocaleString() + " bytes"}>
                  {fileSize(file.blob.size)}
                </span>
                {compress &&
                  (report?.compact
                    ? ` (from ${fileSize(report.original.blob.size)})`
                    : " · Original is already smaller")}
              </>
            ) : error ? (
              ""
            ) : (
              "Preparing PDF…"
            )}
          </p>
          {!showPreview && preparationError}
          {downloadFailed && (
            <p role="alert">
              The browser could not start the download. Select Download PDF to try again.
            </p>
          )}
          <button
            type="button"
            className="air-button air-button--primary"
            data-download-pdf=""
            disabled={!report}
            onClick={() => {
              if (open && report && report.isCurrent()) {
                try {
                  onDownload(report);
                  close();
                } catch {
                  setDownloadFailed(true);
                }
              }
            }}
          >
            Download PDF
          </button>
          {!split && (
            <button
              type="button"
              className="air-button"
              ref={showButton}
              onClick={() => setPreviewOpen(true)}
            >
              Show PDF preview
            </button>
          )}
          <div className="resume-pdf-tools">
            <button
              type="button"
              className="air-button air-button--quiet"
              aria-haspopup="dialog"
              onClick={() => openTool(onPageFit)}
            >
              <ScanLine size={18} aria-hidden="true" /> Fit to a page limit
            </button>
            <button
              type="button"
              className="air-button air-button--quiet"
              aria-haspopup="dialog"
              onClick={() => openTool(onAnonymousExport)}
            >
              <UserRoundMinus size={18} aria-hidden="true" /> Anonymous export
            </button>
            {lastExport}
          </div>
        </div>
        {showPreview && (
          <section id={id + "-preview"} className="resume-pdf-proof" aria-label="PDF preview">
            <div className="resume-pdf-proof-heading">
              {previewOnly ? (
                <button
                  ref={backButton}
                  type="button"
                  className="air-button"
                  onClick={() => setPreviewOpen(false)}
                >
                  Back to options
                </button>
              ) : (
                <h3>PDF preview</h3>
              )}
              {file && (
                <div className="resume-pdf-pager">
                  <button
                    type="button"
                    className="air-icon-button air-button--quiet"
                    aria-label="Enlarge PDF preview"
                    title={zoomed ? "Fit page" : "Enlarge preview"}
                    aria-pressed={zoomed}
                    onClick={() => setZoomed(!zoomed)}
                  >
                    {zoomed ? (
                      <ZoomOut aria-hidden="true" size={18} strokeWidth={1.6} />
                    ) : (
                      <ZoomIn aria-hidden="true" size={18} strokeWidth={1.6} />
                    )}
                  </button>
                  {file.pages > 1 && (
                    <>
                      <button
                        type="button"
                        className="air-icon-button air-button--quiet"
                        aria-label="Previous PDF page"
                        title="Previous PDF page"
                        aria-disabled={pageNumber <= 1 || undefined}
                        onClick={() => setPage(Math.max(1, pageNumber - 1))}
                      >
                        <ChevronLeft aria-hidden="true" size={18} strokeWidth={1.6} />
                      </button>
                      <span aria-live="polite">
                        {pageNumber} / {file.pages}
                      </span>
                      <button
                        type="button"
                        className="air-icon-button air-button--quiet"
                        aria-label="Next PDF page"
                        title="Next PDF page"
                        aria-disabled={pageNumber >= file.pages || undefined}
                        onClick={() => setPage(Math.min(file.pages, pageNumber + 1))}
                      >
                        <ChevronRight aria-hidden="true" size={18} strokeWidth={1.6} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            {file ? (
              <PdfPagePreview file={file.blob} page={pageNumber} zoomed={zoomed} />
            ) : (
              <div className="resume-pdf-paper">
                {preparationError || (
                  <span className="air-help" role={previewOnly ? "status" : undefined}>
                    Preparing preview…
                  </span>
                )}
              </div>
            )}
            {file && report && (
              <p className="air-help resume-pdf-caption">
                {report.compact
                  ? report.filename.replace(/\.pdf$/i, "-compact.pdf")
                  : report.filename}
              </p>
            )}
          </section>
        )}
      </div>
    </OptionsDialog>
  );
}
