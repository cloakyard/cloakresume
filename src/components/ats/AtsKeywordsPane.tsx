import { ArrowRight } from "lucide-react";
import { useId, useState } from "react";
import type { AtsReport, EvidencePassage, RequirementResult } from "../../types.ts";
import { Card, CardHead } from "./AtsCard.tsx";
import { toneColor } from "./atsShared.ts";

interface Props {
  report: AtsReport;
  hasJobDescription: boolean;
  onOpenJdEditor: () => void;
  onDecision?: (requirement: string, choice: "automatic" | "gap" | EvidencePassage) => void;
}

const statuses: Record<RequirementResult["status"], string> = {
  matched: "Found in draft",
  linked: "Linked by you",
  absent: "Absent",
  gap: "Marked as a gap",
  changed: "Evidence changed. Review this link.",
};

export function AtsKeywordsPane({ report, hasJobDescription, onOpenJdEditor, onDecision }: Props) {
  const [editing, setEditing] = useState<string>();
  const [limit, setLimit] = useState(15);
  const id = useId();
  if (!hasJobDescription) {
    return (
      <section className="resume-review-guidance">
        <h3 className="resume-review-fix-title">Add a target job description</h3>
        <p className="resume-review-description">
          Paste the posting to compare its requirements with your résumé.
        </p>
        <button type="button" className="air-button air-button--primary" onClick={onOpenJdEditor}>
          Add job description <ArrowRight size={18} strokeWidth={1.6} aria-hidden="true" />
        </button>
      </section>
    );
  }

  const total = report.keywords.matched.length + report.keywords.missing.length;
  const percent = total ? (report.keywords.matched.length / total) * 100 : 0;
  return (
    <Card>
      <CardHead
        title="Job requirements"
        sub={`${report.keywords.matched.length} of ${total} matched with evidence`}
      />
      <div
        role="progressbar"
        aria-label="Requirements with evidence"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        className="air-file-progress"
      >
        <span style={{ transform: `scaleX(${percent / 100})`, background: toneColor(percent) }} />
      </div>
      {total === 0 ? (
        <p className="resume-review-description">
          No reviewable requirements were found in this job description.
        </p>
      ) : (
        <ul className="resume-review-requirements">
          {report.requirements.slice(0, limit).map((result, index) => {
            const { requirement, evidence, status } = result;
            const open = editing === requirement;
            const choice =
              status === "gap"
                ? "gap"
                : status === "linked"
                  ? String(report.evidence.indexOf(evidence!))
                  : status === "changed"
                    ? "changed"
                    : "automatic";
            const fieldId = id + "-source-" + index;
            return (
              <li key={requirement}>
                <h4 className="resume-review-fix-title">{result.label}</h4>
                <p className="resume-review-meta" aria-live={open ? "polite" : "off"}>
                  {statuses[status]}
                  {result.count > 0 && ` ×${result.count}`}
                </p>
                {evidence && (
                  <p className="resume-review-description">
                    <strong>{evidence.label}</strong> · {evidence.text}
                  </p>
                )}
                {onDecision && (
                  <>
                    <button
                      type="button"
                      className="air-button air-button--quiet"
                      aria-label={`Review evidence for ${result.label}`}
                      aria-expanded={open}
                      aria-controls={fieldId}
                      onClick={() => setEditing(open ? undefined : requirement)}
                    >
                      Review evidence
                    </button>
                    <div id={fieldId} hidden={!open}>
                      {open && (
                        <div className="cr-field">
                          <label className="air-label" htmlFor={fieldId + "-select"}>
                            Evidence for {result.label}
                          </label>
                          <select
                            className="air-field"
                            name="requirement-evidence"
                            id={fieldId + "-select"}
                            value={choice}
                            onChange={(event) => {
                              const value = event.target.value;
                              if (value === "automatic" || value === "gap")
                                onDecision(requirement, value);
                              else if (report.evidence[Number(value)])
                                onDecision(requirement, report.evidence[Number(value)]);
                            }}
                          >
                            <option value="automatic">Use text match</option>
                            <option value="gap">Mark as a gap</option>
                            {status === "changed" && (
                              <option value="changed" disabled>
                                Choose updated evidence
                              </option>
                            )}
                            <optgroup label="Passages from this draft">
                              {report.evidence.map((p, i) => (
                                <option key={i} value={String(i)}>
                                  {p.label} · {p.text}
                                </option>
                              ))}
                            </optgroup>
                          </select>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {report.requirements.length > limit && (
        <button type="button" className="air-button" onClick={() => setLimit(limit + 15)}>
          Show more requirements
        </button>
      )}
    </Card>
  );
}
