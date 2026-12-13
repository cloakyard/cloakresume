/**
 * Section panel: the middle column that hosts a single section's
 * editor body, with section identity and context at the top.
 *
 * The rail picks the active section; this panel owns rendering it.
 * Self-contained as a full-height flex column in both desktop and the
 * mobile 50:50 workbench.
 */

import { useMemo } from "react";
import { HiddenFitFields } from "./editor/BulletList.tsx";
import { excludedFitSegments } from "../utils/pageFit.ts";
import type { ResumeData } from "../types.ts";
import { Editor } from "./Editor.tsx";
import { SECTIONS, type SectionId } from "./SectionRail.tsx";

interface Props {
  active: SectionId;
  applicationLabel: string;
  onReviewCorrections?: () => void;
  resume: ResumeData;
  onChange: (next: ResumeData) => void;
  jobDescription: string;
  onJobDescriptionChange: (v: string) => void;
  onAnalyze?: () => void;
  /** Mobile-only: close this editor and reveal the inline section picker. */
  onClose?: () => void;
}

export function SectionPanel({
  active,
  applicationLabel,
  onReviewCorrections,
  resume,
  onChange,
  jobDescription,
  onJobDescriptionChange,
  onAnalyze,
  onClose,
}: Props) {
  const hidden = useMemo(() => excludedFitSegments(resume, resume.pageFit), [resume]);
  const meta = SECTIONS.find((s) => s.id === active) ?? SECTIONS[0];

  return (
    <section aria-label={`${meta.label} editor`} className="resume-section print:hidden">
      <header className="resume-section-heading">
        <div className="flex-1 min-w-0">
          {applicationLabel && <p className="air-help resume-draft-context">{applicationLabel}</p>}
          <h2 className="resume-section-title">
            <span>{meta.label}</span>
            {meta.id === "jd" && <span className="resume-section-optional">Optional</span>}
          </h2>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${meta.label} editor and choose another section`}
            className="air-button air-button--quiet resume-section-close"
          >
            Close
          </button>
        )}
      </header>
      <div key={active} className="air-scroll resume-section-body air-editor-switch">
        <div className="resume-section-help">{meta.description}</div>
        {onReviewCorrections && (
          <button
            type="button"
            className="air-button air-button--quiet resume-fact-review-link"
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              onReviewCorrections();
            }}
          >
            Review corrections in application copies
          </button>
        )}
        <HiddenFitFields.Provider value={hidden}>
          <Editor
            active={active}
            resume={resume}
            onChange={onChange}
            jobDescription={jobDescription}
            onJobDescriptionChange={onJobDescriptionChange}
            onAnalyze={onAnalyze}
          />
        </HiddenFitFields.Provider>
      </div>
    </section>
  );
}
