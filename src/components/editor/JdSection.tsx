/** Target JD: privacy notice + textarea + analyze CTA. */

import { EyeOff, Sparkles } from "lucide-react";
import { ReviewLanguageField } from "../ReviewLanguageField.tsx";
import { TextArea } from "../fields.tsx";

interface Props {
  jobDescription: string;
  onJobDescriptionChange: (v: string) => void;
  onAnalyze?: () => void;
  language?: string;
  onLanguageChange: (language: string) => void;
}

export function JdSection({
  jobDescription,
  onJobDescriptionChange,
  onAnalyze,
  language = "en-US",
  onLanguageChange,
}: Props) {
  return (
    <div className="cr-stack">
      <p className="resume-section-note">
        <EyeOff aria-hidden="true" />
        <span>
          <strong>100% private.</strong> The JD is processed entirely in your browser — nothing
          leaves your device.
        </span>
      </p>
      <ReviewLanguageField language={language} onChange={onLanguageChange} />
      <TextArea
        label="Paste target job description"
        name="target-job-description"
        value={jobDescription}
        onChange={onJobDescriptionChange}
        rows={12}
        placeholder="Paste the posting to check its requirements against your résumé…"
      />
      {onAnalyze && (
        <button
          type="button"
          onClick={(event) => {
            event.currentTarget.focus();
            onAnalyze();
          }}
          className="air-button air-button--primary w-full"
        >
          <Sparkles size={18} strokeWidth={1.6} aria-hidden="true" />
          Review job requirements
        </button>
      )}
    </div>
  );
}
