/** Export stays directly reachable; secondary compact commands live in Actions. */

import {
  Check,
  ChevronDown,
  Download,
  FilePlus2,
  Folders,
  Save,
  ScanSearch,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BP, useMediaQuery } from "../utils/useMediaQuery.ts";

interface ToolbarActionsProps {
  onExportPdf: () => void;
  onPdfOptions: () => void;
  exporting?: boolean;
  exportStatus: string;
  loadingFile: boolean;
  onSaveFile: () => void;
  onLoadFile: (file: File) => void;
  onNewResume: () => void;
  onDrafts: () => void;
  onScanAts: () => void;
}

function ToolbarDivider() {
  return <span aria-hidden="true" className="resume-header-divider" />;
}

export function ToolbarActions({
  onExportPdf,
  onPdfOptions,
  exporting = false,
  exportStatus,
  loadingFile,
  onSaveFile,
  onLoadFile,
  onNewResume,
  onDrafts,
  onScanAts,
}: ToolbarActionsProps) {
  const loadInputRef = useRef<HTMLInputElement>(null);
  const [showDownloaded, setShowDownloaded] = useState(false);
  useEffect(() => {
    if (exportStatus !== "PDF download started.") {
      setShowDownloaded(false);
      return;
    }
    setShowDownloaded(true);
    const timeout = window.setTimeout(() => setShowDownloaded(false), 2400);
    return () => window.clearTimeout(timeout);
  }, [exportStatus]);
  const ExportIcon = showDownloaded && !exporting ? Check : Download;
  const isMobile = useMediaQuery(BP.mobile);

  return (
    <>
      {!isMobile && (
        <>
          <button
            type="button"
            onClick={(event) => {
              event.currentTarget.focus();
              onScanAts();
            }}
            className="air-icon-button air-button--quiet resume-toolbar-action"
            title="Scan résumé for ATS and writing issues"
            aria-label="Scan résumé for ATS and writing issues"
          >
            <ScanSearch aria-hidden="true" size={18} strokeWidth={1.6} />
            <span className="resume-toolbar-label">Scan résumé</span>
          </button>

          <ToolbarDivider />

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              className="air-icon-button air-button--quiet resume-toolbar-action"
              aria-label="Local drafts"
              title="Local drafts"
              onClick={(event) => {
                event.currentTarget.focus();
                onDrafts();
              }}
            >
              <Folders aria-hidden="true" size={18} strokeWidth={1.6} />
              <span className="resume-toolbar-label">Drafts</span>
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.focus();
                onNewResume();
              }}
              className="air-icon-button air-button--quiet resume-toolbar-action"
              title="Start a new blank resume"
              aria-label="Start a new blank resume"
            >
              <FilePlus2 aria-hidden="true" size={18} strokeWidth={1.6} />
              <span className="resume-toolbar-label">New</span>
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.focus();
                onSaveFile();
              }}
              className="air-icon-button air-button--quiet resume-toolbar-action"
              title="Save resume data as JSON file"
              aria-label="Save resume data as JSON file"
            >
              <Save aria-hidden="true" size={18} strokeWidth={1.6} />
              <span className="resume-toolbar-label">Save</span>
            </button>
            <button
              type="button"
              aria-disabled={loadingFile || undefined}
              aria-busy={loadingFile || undefined}
              onClick={(event) => {
                event.currentTarget.focus();
                if (!loadingFile) loadInputRef.current?.click();
              }}
              className="air-icon-button air-button--quiet resume-toolbar-action"
              title="Load a previously saved resume file"
              aria-label="Load a previously saved resume file"
            >
              <Upload aria-hidden="true" size={18} strokeWidth={1.6} />
              <span className="resume-toolbar-label">Load</span>
            </button>
          </div>

          <ToolbarDivider />

          <input
            ref={loadInputRef}
            type="file"
            name="resume-file"
            aria-label="Load résumé JSON file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onLoadFile(f);
              e.target.value = "";
            }}
          />
        </>
      )}
      <button
        type="button"
        data-export-pdf=""
        onClick={(event) => {
          event.currentTarget.focus();
          if (!exporting) onExportPdf();
        }}
        aria-disabled={exporting || undefined}
        aria-busy={exporting}
        className={`air-icon-button resume-toolbar-action ${isMobile ? "air-button--quiet" : "air-button--primary"}`}
        aria-label={exporting ? "Exporting PDF…" : "Export to PDF"}
        title={exporting ? "Exporting PDF…" : "Export to PDF"}
      >
        <ExportIcon aria-hidden="true" size={18} strokeWidth={1.6} />
        <span className="resume-toolbar-label">
          <span className="air-action-labels">
            <span data-active={!exporting || undefined} aria-hidden={exporting || undefined}>
              Export PDF
            </span>
            <span data-active={exporting || undefined} aria-hidden={!exporting || undefined}>
              Exporting PDF…
            </span>
          </span>
        </span>
      </button>
      {!isMobile && (
        <button
          type="button"
          className="air-icon-button air-button--quiet resume-pdf-options-trigger"
          aria-label="PDF export options"
          title="PDF export options"
          aria-haspopup="dialog"
          disabled={exporting}
          onClick={(event) => {
            event.currentTarget.focus();
            onPdfOptions();
          }}
        >
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      )}
      <span className="sr-only" role="status">
        {exportStatus}
      </span>
    </>
  );
}
