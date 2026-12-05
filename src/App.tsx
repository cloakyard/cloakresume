/**
 * Root application component for CloakResume.
 *
 * Owns the top-level state — the resume data, the chosen template id,
 * the primary colour, the optional job description, and the currently
 * active section in the icon rail. The shell is laid out as a CSS grid
 * (header / rail | panel | preview) and each region is fed by a single
 * piece of state owned here.
 *
 * All state is persisted to localStorage so refreshing doesn't lose
 * work. Nothing ever leaves the browser.
 */

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AtsReviewDialog } from "./components/AtsReviewDialog.tsx";
import { ErrorBoundary } from "./components/ErrorBoundary.tsx";
import { Layout } from "./components/Layout.tsx";
import { ReloadPrompt } from "./components/ReloadPrompt.tsx";
import { ToolbarActions } from "./components/ToolbarActions.tsx";
import { ToolbarCenter } from "./components/ToolbarCenter.tsx";
import { PageFitDialog } from "./components/PageFitDialog.tsx";
import { projectPageFit } from "./utils/pageFit.ts";
import { listAnswers } from "./utils/screeningAnswers.ts";
import { ScreeningAnswerBank } from "./components/ScreeningAnswerBank.tsx";
import { ToolbarOverflow } from "./components/ToolbarOverflow.tsx";
import { SectionPanel } from "./components/SectionPanel.tsx";
import { type SectionId } from "./components/SectionRail.tsx";
import type { MobileView } from "./components/ViewSegment.tsx";
import { Preview } from "./components/Preview.tsx";
import { PdfExportDialog } from "./components/PdfExportDialog.tsx";
import { AnonymousExportDialog } from "./components/AnonymousExportDialog.tsx";
import {
  PdfExportReport,
  downloadPdf,
  type ExportedResume,
} from "./components/PdfExportReport.tsx";

// Keep review panes lazy while dismissal/focus remain available in the shared frame.
const AtsReviewContent = lazy(() =>
  import("./components/AtsReviewContent.tsx").then((m) => ({ default: m.AtsReviewContent })),
);

import { CloakWorkbenchLanding } from "./components/CloakWorkbenchLanding.tsx";
import { ConfirmDialog } from "./components/ConfirmDialog.tsx";
import { generateSampleResume } from "./data/sampleResume.ts";
import { TEMPLATES } from "./templates/index.ts";
import type { ResumeData, TemplateId } from "./types.ts";
import { derivePalette } from "./utils/colors.ts";
import { DraftLibrary } from "./components/DraftLibrary.tsx";
import {
  BASE_DRAFT,
  DEFAULT_TEMPLATE_ID,
  createApplication,
  initialDraft,
  listDrafts,
  readDraft,
  rememberDraft,
  emptyBase,
  resolveTemplateId,
  type DraftContent,
  type LocalDraft,
} from "./utils/drafts.ts";
import { useFactCorrectionAvailability } from "./utils/useFactCorrectionAvailability.ts";
import { useAutosave } from "./utils/useAutosave.ts";
import { computeAts } from "./utils/ats.ts";
import { withRequirementDecision } from "./utils/requirements.ts";
import { useGrammarScan } from "./utils/grammar.ts";
import { FieldIssuesProvider } from "./utils/fieldIssues.tsx";
import { ProfileTitleOverflowContext } from "./utils/profileTitle.ts";
import { highlightField } from "./utils/highlightField.ts";
import { buildDownloadFilename, downloadResumeFile, readResumeFile } from "./utils/fileIO.ts";
import { type PaperSize } from "./utils/paperSize.ts";
import { blankResume, resumeHasContent } from "./data/blankResume.ts";

interface AppNotice {
  title: string;
  description: string;
}

export function App() {
  useEffect(() => {
    // Missing the acquisition target must not replace the app with a dropped
    // file. Text/link dragging keeps its normal browser behaviour.
    const preventFileNavigation = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes("Files")) event.preventDefault();
    };
    document.addEventListener("dragover", preventFileNavigation);
    document.addEventListener("drop", preventFileNavigation);
    return () => {
      document.removeEventListener("dragover", preventFileNavigation);
      document.removeEventListener("drop", preventFileNavigation);
    };
  }, []);
  const [session, setSession] = useState(() => ({
    draft: initialDraft(),
    editing: false,
    message: "",
  }));
  useEffect(() => {
    rememberDraft(session.draft.key, false);
  }, [session.draft.key]);
  const switchDraft = useCallback((draft: LocalDraft, message = "") => {
    rememberDraft(draft.key);
    setSession({ draft, editing: true, message });
  }, []);
  return (
    <DraftEditor
      key={session.draft.key}
      opened={session.draft}
      editing={session.editing}
      message={session.message}
      switchDraft={switchDraft}
    />
  );
}

function DraftEditor({
  opened,
  editing,
  message,
  switchDraft,
}: {
  opened: LocalDraft;
  editing: boolean;
  message: string;
  switchDraft: (draft: LocalDraft, message?: string) => void;
}) {
  const initial = opened.content;
  const [applicationLabel, setApplicationLabel] = useState(initial.applicationLabel);
  const [answersOpen, setAnswersOpen] = useState(false);
  const [pageFitOpen, setPageFitOpen] = useState(false);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [startWithCorrections, setStartWithCorrections] = useState(false);
  const corrections = useFactCorrectionAvailability(opened);
  useEffect(() => {
    if (!applicationLabel) return;
    const previous = document.title;
    document.title = `${applicationLabel} · CloakResume`;
    return () => {
      document.title = previous;
    };
  }, [applicationLabel]);
  useEffect(() => {
    if (editing && !message)
      document.getElementById("editor-content")?.focus({ preventScroll: true });
  }, [editing, message]);
  const [resume, setResume] = useState<ResumeData>(initial.resume);
  const visibleResume = useMemo(() => projectPageFit(resume), [resume]);
  const [titleOverflows, setTitleOverflows] = useState(false);
  const [templateId, setTemplateId] = useState<TemplateId>(initial.templateId);
  const [primary, setPrimary] = useState<string>(initial.primary);
  const [paperSize, setPaperSize] = useState<PaperSize>(initial.paperSize);
  const [jobDescription, setJobDescription] = useState<string>(initial.jobDescription);
  const [activeSection, setActiveSection] = useState<SectionId>(initial.activeSection);
  const [mobileView, setMobileView] = useState<MobileView>("panel");
  const [compactZoomHost, setCompactZoomHost] = useState<HTMLDivElement | null>(null);
  const [mobileSectionOpen, setMobileSectionOpen] = useState(true);
  const handleSectionChange = useCallback((next: SectionId) => {
    setActiveSection(next);
    setMobileSectionOpen(true);
  }, []);
  const [atsOpen, setAtsOpen] = useState(false);
  const [initialReviewTab, setInitialReviewTab] = useState<"overview" | "keywords">("overview");
  /**
   * The start landing shows on every app load — users always land here first and
   * pick "Resume editing" (when there's saved work) or one of the
   * fresh-start tiles. Mid-session "New" flow re-opens it with the same UI.
   */
  const [showLanding, setShowLanding] = useState(!editing);
  /**
   * True when the current résumé has any user-entered content — gates
   * the "Resume editing" tile on the welcome screen so it only shows
   * when there's something worth resuming, and enables Escape/backdrop
   * dismiss (since dismissing would otherwise drop the user into a blank
   * editor with no clear way back).
   */
  const hasSavedWork = useMemo(
    () =>
      resumeHasContent(resume) ||
      Boolean(resume.pageFit) ||
      jobDescription.trim().length > 0 ||
      Boolean(resume.review?.language && resume.review.language !== "en-US"),
    [resume, jobDescription],
  );
  const hasSavedAnswers = useMemo(() => {
    if (!showLanding || hasSavedWork) return false;
    try {
      return listAnswers().length > 0;
    } catch {
      return false;
    }
  }, [showLanding, hasSavedWork]);
  const hasSavedApplications = useMemo(() => {
    if (!showLanding || hasSavedWork) return false;
    try {
      return listDrafts().some((draft) => draft.key !== BASE_DRAFT);
    } catch {
      return false;
    }
  }, [showLanding, hasSavedWork]);
  const latestHasSavedWork = useRef(hasSavedWork);
  useEffect(() => {
    latestHasSavedWork.current = hasSavedWork;
  }, [hasSavedWork]);
  /** Open start options without discarding the current draft. */
  const [newConfirmOpen, setNewConfirmOpen] = useState(false);
  const [pendingStart, setPendingStart] = useState<ResumeData | null>(null);
  const [pendingFile, setPendingFile] = useState<Awaited<ReturnType<typeof readResumeFile>> | null>(
    null,
  );
  const replacePreview = useRef<{ before: string | null } | undefined>(undefined);
  const [loadingFile, setLoadingFile] = useState(false);
  const fileLoadInFlight = useRef(false);
  /** Family notice used for recoverable file and export failures. */
  const [notice, setNotice] = useState<AppNotice | null>(
    message ? { title: "Local drafts", description: message } : null,
  );

  const persisted = useMemo(
    () => ({
      resume,
      templateId,
      primary,
      paperSize,
      jobDescription,
      activeSection,
      applicationLabel,
    }),
    [resume, templateId, primary, paperSize, jobDescription, activeSection, applicationLabel],
  );
  const acceptContent = useCallback((content: DraftContent) => {
    setResume(content.resume);
    setTemplateId(content.templateId);
    setPrimary(content.primary);
    setPaperSize(content.paperSize);
    setJobDescription(content.jobDescription);
    setActiveSection(content.activeSection);
    setApplicationLabel(content.applicationLabel);
  }, []);
  const returnToBase = useCallback(() => {
    const base = readDraft(BASE_DRAFT) ?? emptyBase();
    switchDraft(base, "The application copy was removed. Your base résumé is open.");
  }, [switchDraft]);
  const {
    error: saveError,
    savedAt,
    flush,
    flushInPlace,
    replacement,
  } = useAutosave(
    opened,
    persisted,
    !showLanding,
    acceptContent,
    switchDraft,
    returnToBase,
    corrections.onSaved,
  );
  const openDrafts = (reviewCorrections = false) => {
    if (exportInFlight.current || fileLoadInFlight.current) {
      setNotice({
        title: "File operation in progress",
        description: "Finish the current file operation before switching drafts.",
      });
      return;
    }
    if (flushInPlace()) {
      setStartWithCorrections(reviewCorrections);
      setDraftsOpen(true);
    }
  };
  useEffect(() => {
    if (saveError) setNotice({ title: "Draft not saved", description: saveError });
  }, [saveError]);

  /** Change-in-one-place: derive palette from primary, memoised. */
  const palette = useMemo(() => derivePalette(primary), [primary]);

  /**
   * Grammar / spelling analysis runs in a Web Worker to keep language
   * processing off the main thread. It's triggered lazily when
   * the user opens the ATS review — no per-keystroke work.
   */
  const {
    report: grammarReport,
    error: grammarError,
    scanning: grammarScanning,
    engineReady: grammarEngineReady,
    engineProgress: grammarEngineProgress,
    completedAt: grammarCompletedAt,
    scan: runGrammarScan,
  } = useGrammarScan(resume);

  /** ATS scoring depends on the resume body, the optional JD, and (once ready) the grammar report. */
  const atsReport = useMemo(
    () => computeAts(visibleResume, jobDescription, grammarReport),
    [visibleResume, jobDescription, grammarReport],
  );

  const openAts = useCallback(() => {
    setInitialReviewTab("overview");
    runGrammarScan();
    setAtsOpen(true);
  }, [runGrammarScan]);

  // Only the current document revision needs a background scan. An edit made
  // during the initial engine download must also be scanned when it becomes ready.
  useEffect(() => {
    if ((!atsOpen && !grammarEngineReady) || grammarScanning || grammarReport || grammarError)
      return;
    const id = window.setTimeout(runGrammarScan, 800);
    return () => window.clearTimeout(id);
  }, [
    resume,
    atsOpen,
    grammarEngineReady,
    grammarScanning,
    grammarReport,
    grammarError,
    runGrammarScan,
  ]);

  /** Switch the rail to the JD section when the user clicks "add JD" in the panel. */
  const focusJdEditor = useCallback(() => {
    setAtsOpen(false);
    setActiveSection("jd");
    setMobileSectionOpen(true);
    setMobileView("panel");
    highlightField("target-job-description");
  }, []);

  /**
   * Tap-to-fix jump from the Insights tab: translate a grammar segment id
   * (e.g. `experience.0.bullets.2`) into the editor rail section, close
   * the review modal, then focus the specific bullet / summary / description.
   */
  const handleJumpToField = useCallback((segmentId: string) => {
    const prefix = segmentId.split(".")[0];
    const target: SectionId | null =
      prefix === "profile"
        ? "profile"
        : prefix === "experience"
          ? "experience"
          : prefix === "projects"
            ? "projects"
            : prefix === "awards"
              ? "awards"
              : prefix === "custom"
                ? "custom"
                : null;
    if (!target) return;
    setActiveSection(target);
    setMobileSectionOpen(true);
    // On mobile the edit mode contains the split preview/editor workbench.
    setMobileView("panel");
    setAtsOpen(false);
    // The field helper waits for the section mount; review dismissal is immediate.
    highlightField(segmentId);
  }, []);

  const TemplateComponent = TEMPLATES[templateId].component;
  const exportInFlight = useRef(false);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState("");
  const [pdfReport, setPdfReport] = useState<(ExportedResume & { id: number }) | null>(null);
  const [pdfOptionsOpen, setPdfOptionsOpen] = useState(false);
  const pdfSequence = useRef(0);
  const exportRevision = useRef(0);
  useLayoutEffect(() => {
    setPdfReport(null);
    setPdfOptionsOpen(false);
    setExportStatus("");
    return () => {
      exportRevision.current++;
    };
  }, [resume, templateId, primary, paperSize, applicationLabel, opened.key, showLanding]);

  const [anonymousOpen, setAnonymousOpen] = useState(false);

  const beginExport = useCallback(() => {
    if (exportInFlight.current) return false;
    exportInFlight.current = true;
    setExporting(true);
    return true;
  }, []);
  const endExport = useCallback(() => {
    exportInFlight.current = false;
    setExporting(false);
  }, []);

  const preparePdf = useCallback(
    async (grayscale: boolean, active: () => boolean): Promise<ExportedResume> => {
      const root = document.querySelector<HTMLElement>(
        '.resume-editor-preview .resume-root[data-template-ready="true"]',
      );
      if (!root) throw new Error("Wait for the résumé preview to finish loading, then try again.");
      const revision = exportRevision.current;
      const isCurrent = () => exportRevision.current === revision;
      const { exportResumeToPdf } = await import("./utils/pdfExport.ts");
      const prepared = await exportResumeToPdf(
        root,
        { name: resume.profile.name, title: resume.profile.title, contact: resume.contact },
        paperSize,
        () => isCurrent() && active(),
        undefined,
        grayscale,
      );
      const filename = buildDownloadFilename(resume.profile.name, "pdf", applicationLabel);
      return {
        ...prepared,
        isCurrent,
        filename: grayscale ? filename.replace(/\.pdf$/, "-grayscale.pdf") : filename,
      };
    },
    [resume.profile, resume.contact, paperSize, applicationLabel],
  );

  const savePdf = useCallback((report: ExportedResume) => {
    if (!report.isCurrent()) return;
    const file = report.compact ?? report.original;
    const filename = report.compact
      ? report.filename.replace(/\.pdf$/, "-compact.pdf")
      : report.filename;
    downloadPdf(file.blob, filename);
    setPdfReport({ ...report, id: ++pdfSequence.current });
    setExportStatus("PDF download started.");
  }, []);

  const handleExportPdf = useCallback(async () => {
    const root = document.querySelector<HTMLElement>(
      '.resume-editor-preview .resume-root[data-template-ready="true"]',
    );
    if (!root) {
      setExportStatus("Document is still preparing. Try again when the preview is ready.");
      setNotice({
        title: "Document is still preparing",
        description:
          "Wait a moment for the selected template to finish loading, then export again.",
      });
      return;
    }
    if (!beginExport()) return;
    setExportStatus("Preparing your PDF…");
    try {
      savePdf(await preparePdf(false, () => true));
    } catch (err) {
      setExportStatus("PDF export failed. Dismiss the message, then try again.");
      setNotice({
        title: "PDF export failed",
        description: `CloakResume couldn't generate the PDF. ${
          err instanceof Error ? err.message : "Please try again."
        }`,
      });
    } finally {
      endExport();
    }
  }, [preparePdf, savePdf, beginExport, endExport]);

  const handleSaveFile = useCallback(() => {
    try {
      downloadResumeFile({
        resume,
        templateId,
        primary,
        paperSize,
        jobDescription,
        applicationLabel,
      });
    } catch (err) {
      setNotice({
        title: "Resume file couldn’t be saved",
        description: `Your draft is still here. ${err instanceof Error ? err.message : "Please try again."}`,
      });
    }
  }, [resume, templateId, primary, paperSize, jobDescription, applicationLabel]);

  const applyFile = useCallback(
    (payload: Awaited<ReturnType<typeof readResumeFile>>) => {
      setResume(payload.resume);
      setApplicationLabel(payload.applicationLabel ?? opened.content.applicationLabel);
      setTemplateId(resolveTemplateId(payload.templateId));
      setPrimary(payload.primary);
      setPaperSize(payload.paperSize);
      setJobDescription(payload.jobDescription);
      setActiveSection("profile");
      setMobileSectionOpen(true);
      setMobileView("panel");
      setShowLanding(false);
    },
    [opened.content.applicationLabel],
  );

  const captureReplaceTarget = useCallback(() => {
    try {
      replacePreview.current = { before: localStorage.getItem(opened.key) };
    } catch {
      replacePreview.current = undefined;
    }
  }, [opened.key]);

  const handleLoadFile = useCallback(
    async (file: File) => {
      if (fileLoadInFlight.current) return;
      fileLoadInFlight.current = true;
      setLoadingFile(true);
      try {
        if (!flushInPlace()) return;
        captureReplaceTarget();
        const payload = await readResumeFile(file);
        // Validate before asking to replace; a bad file must never discard a draft.
        if (latestHasSavedWork.current) setPendingFile(payload);
        else {
          replacement.current = replacePreview.current;
          applyFile(payload);
        }
      } catch (err) {
        setNotice({
          title: "Resume file couldn't be opened",
          description: `CloakResume couldn't load that file. ${err instanceof Error ? err.message : "Choose another CloakResume file and try again."}`,
        });
      } finally {
        fileLoadInFlight.current = false;
        setLoadingFile(false);
      }
    },
    [applyFile, flushInPlace, captureReplaceTarget, replacement],
  );

  const prepareStart = (data: ResumeData) => {
    if (!hasSavedWork) {
      startWithResume(data);
      return;
    }
    captureReplaceTarget();
    setPendingStart(data);
  };

  /** Welcome-screen → seed with the given resume data and close the overlay. */
  const startWithResume = useCallback((data: ResumeData) => {
    setResume(data);
    setJobDescription("");
    setActiveSection("profile");
    setMobileSectionOpen(true);
    setMobileView(data === blankResume ? "panel" : "preview");
    setTemplateId(DEFAULT_TEMPLATE_ID);
    setShowLanding(false);
  }, []);

  /**
   * "New" button in the header — prompts before clearing current work,
   * then reuses the welcome screen (with a close affordance so the user
   * can still back out without losing anything).
   */
  const handleNewResume = useCallback(() => {
    setNewConfirmOpen(true);
  }, []);

  const confirmNewResume = useCallback(() => {
    setNewConfirmOpen(false);
    if (!flushInPlace()) return;
    setShowLanding(true);
  }, [flushInPlace]);

  const dismissLanding = useCallback(() => {
    setShowLanding(false);
  }, []);

  const beforeReload = useCallback(() => {
    if (exportInFlight.current || fileLoadInFlight.current)
      return "Finish the current file operation, then try updating again. Your draft stays here.";
    return flush()
      ? null
      : "Your latest changes could not be saved. Keep editing or download a JSON copy before leaving. Free browser storage, then retry the update.";
  }, [flush]);

  return (
    <div className={showLanding ? "resume-app" : "resume-app resume-app--editing"}>
      {/* The editor and the welcome screen are mutually exclusive — only
       * one is mounted at a time. Keeping both mounted (with the editor
       * hidden behind a fixed overlay) was the previous approach, but
       * the editor's `body { overflow: hidden }` lock prevents the
       * document from scrolling, and iOS Safari only collapses its URL
       * bar when the *document* scrolls. By unmounting the editor while
       * the landing is shown, CloakWorkbenchLanding can let the document
       * scroll naturally and the URL bar collapses to its slim pill. */}
      {!showLanding && (
        <Layout
          toolbarCenter={
            <ToolbarCenter
              templateId={templateId}
              onTemplateChange={setTemplateId}
              primary={primary}
              onPrimaryChange={setPrimary}
              paperSize={paperSize}
              onPaperSizeChange={setPaperSize}
              onScanAts={openAts}
              resume={visibleResume}
            />
          }
          toolbarRight={
            <>
              <ToolbarActions
                onExportPdf={handleExportPdf}
                onPdfOptions={() => setPdfOptionsOpen(true)}
                exporting={exporting}
                exportStatus={exportStatus}
                loadingFile={loadingFile}
                onSaveFile={handleSaveFile}
                onLoadFile={handleLoadFile}
                onNewResume={handleNewResume}
                onDrafts={openDrafts}
                onScanAts={openAts}
              />
              <ToolbarOverflow
                zoomHostRef={setCompactZoomHost}
                onPageFit={() => setPageFitOpen(true)}
                onPdfOptions={() => setPdfOptionsOpen(true)}
                onAnonymousExport={() => setAnonymousOpen(true)}
                onAnswers={() => setAnswersOpen(true)}
                lastExport={
                  pdfReport && (
                    <PdfExportReport
                      key={pdfReport.id}
                      report={pdfReport}
                      beginExport={beginExport}
                      endExport={endExport}
                      exporting={exporting}
                    />
                  )
                }
                primary={primary}
                onPrimaryChange={setPrimary}
                paperSize={paperSize}
                onPaperSizeChange={setPaperSize}
                onExportPdf={handleExportPdf}
                exporting={exporting}
                exportStatus={exportStatus}
                loadingFile={loadingFile}
                onNewResume={handleNewResume}
                onDrafts={openDrafts}
                onSaveFile={handleSaveFile}
                onLoadFile={handleLoadFile}
              />
            </>
          }
          activeSection={activeSection}
          onSectionChange={handleSectionChange}
          mobileView={mobileView}
          onMobileViewChange={setMobileView}
          mobileSectionOpen={mobileSectionOpen}
          onMobileSectionOpenChange={setMobileSectionOpen}
          panel={
            <FieldIssuesProvider report={grammarReport}>
              <ProfileTitleOverflowContext value={titleOverflows}>
                <SectionPanel
                  onReviewCorrections={corrections.available ? () => openDrafts(true) : undefined}
                  applicationLabel={applicationLabel}
                  active={activeSection}
                  resume={resume}
                  onChange={setResume}
                  jobDescription={jobDescription}
                  onJobDescriptionChange={setJobDescription}
                  onAnalyze={() => {
                    openAts();
                    setInitialReviewTab("keywords");
                  }}
                  onClose={() => setMobileSectionOpen(false)}
                />
              </ProfileTitleOverflowContext>
            </FieldIssuesProvider>
          }
          preview={
            <Preview
              compactZoomHost={compactZoomHost}
              resume={visibleResume}
              palette={palette}
              paperSize={paperSize}
              TemplateComponent={TemplateComponent}
              onTitleOverflowChange={setTitleOverflows}
            />
          }
        />
      )}

      {!showLanding && (
        <ErrorBoundary title="ATS review hit a snag">
          <AtsReviewDialog open={atsOpen} onClose={() => setAtsOpen(false)}>
            <Suspense
              fallback={
                <div className="air-scroll resume-review-body">
                  <p role="status">Loading the local review workspace…</p>
                </div>
              }
            >
              <AtsReviewContent
                report={atsReport}
                resume={visibleResume}
                hasJobDescription={jobDescription.trim().length > 0}
                initialTab={initialReviewTab}
                onLanguageChange={(language) =>
                  setResume((current) => ({ ...current, review: { ...current.review, language } }))
                }
                onOpenJdEditor={focusJdEditor}
                onDecision={(requirement, choice) =>
                  setResume((current) => ({
                    ...current,
                    review: withRequirementDecision(
                      current.review,
                      jobDescription,
                      requirement,
                      choice,
                    ),
                  }))
                }
                grammarScanning={grammarScanning}
                grammarError={grammarError}
                engineReady={grammarEngineReady}
                engineProgress={grammarEngineProgress}
                scannedAt={grammarCompletedAt}
                onRescan={runGrammarScan}
                onJumpToField={handleJumpToField}
              />
            </Suspense>
          </AtsReviewDialog>
        </ErrorBoundary>
      )}

      {showLanding && (
        <CloakWorkbenchLanding
          onStartBlank={() => prepareStart(blankResume)}
          onLoadSample={() => prepareStart(generateSampleResume())}
          onLoadFile={handleLoadFile}
          loading={loadingFile}
          onDismiss={hasSavedWork ? dismissLanding : undefined}
          onResumeEditing={
            hasSavedWork || hasSavedAnswers || opened.key !== BASE_DRAFT
              ? dismissLanding
              : undefined
          }
          onDrafts={hasSavedWork || hasSavedApplications ? openDrafts : undefined}
          applicationLabel={applicationLabel}
          lastSavedAt={hasSavedWork ? (savedAt ?? opened.savedAt) : undefined}
        />
      )}

      <ConfirmDialog
        open={pendingStart !== null || pendingFile !== null}
        title="Replace this draft?"
        description="Your current résumé will be replaced. Cancel to keep it, or save a JSON copy from the editor first."
        confirmLabel="Replace draft"
        tone="danger"
        onConfirm={() => {
          replacement.current = replacePreview.current;
          if (pendingFile) applyFile(pendingFile);
          else if (pendingStart) startWithResume(pendingStart);
          replacePreview.current = undefined;
          setPendingFile(null);
          setPendingStart(null);
        }}
        onCancel={() => {
          replacePreview.current = undefined;
          setPendingFile(null);
          setPendingStart(null);
        }}
      />

      <ConfirmDialog
        open={newConfirmOpen}
        title="Open start options?"
        description="Your current draft stays available under Resume editing until you choose to replace it."
        confirmLabel="Continue"
        cancelLabel="Cancel"
        onConfirm={confirmNewResume}
        onCancel={() => setNewConfirmOpen(false)}
      />

      {pdfOptionsOpen && (
        <PdfExportDialog
          prepare={preparePdf}
          paperSize={paperSize}
          onDownload={savePdf}
          onClose={() => setPdfOptionsOpen(false)}
        />
      )}
      {anonymousOpen && (
        <AnonymousExportDialog
          source={resume}
          visible={visibleResume}
          templateId={templateId}
          palette={palette}
          paperSize={paperSize}
          onClose={() => setAnonymousOpen(false)}
          beginExport={beginExport}
          endExport={endExport}
        />
      )}
      <PageFitDialog
        open={pageFitOpen}
        onClose={() => setPageFitOpen(false)}
        resume={resume}
        palette={palette}
        templateId={templateId}
        paperSize={paperSize}
        jobDescription={jobDescription}
        onApply={(pageFit) => setResume((current) => ({ ...current, pageFit }))}
      />
      <ScreeningAnswerBank
        open={answersOpen}
        onClose={() => setAnswersOpen(false)}
        draftKey={opened.key}
        application={applicationLabel || "Base résumé"}
      />
      <DraftLibrary
        onFactsApplied={corrections.refresh}
        startWithCorrections={startWithCorrections}
        open={draftsOpen}
        current={opened.key}
        applicationLabel={applicationLabel}
        onClose={() => {
          setDraftsOpen(false);
          corrections.refresh();
        }}
        onSelect={(draft) => {
          if (!flushInPlace()) return;
          if (draft.key === opened.key) {
            setDraftsOpen(false);
            setShowLanding(false);
          } else switchDraft(draft);
        }}
        onCreate={(name) => {
          if (!flushInPlace()) return;
          const original = readDraft(opened.key)?.content ?? persisted;
          const review = original.resume.review?.language
            ? { language: original.resume.review.language }
            : undefined;
          switchDraft(
            createApplication(
              { ...original, resume: { ...original.resume, review }, jobDescription: "" },
              name,
            ),
          );
        }}
        onDeleted={(key) => {
          if (key === opened.key) returnToBase();
        }}
      />

      <ReloadPrompt beforeReload={beforeReload} />
      <ConfirmDialog
        open={notice !== null}
        title={notice?.title ?? "Action couldn't be completed"}
        description={notice?.description}
        confirmLabel="Dismiss"
        variant="notice"
        tone="danger"
        onConfirm={() => setNotice(null)}
        onCancel={() => setNotice(null)}
      />
    </div>
  );
}
