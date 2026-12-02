import { useEffect, useId, useRef, useState } from "react";
import { applyDraftCorrection, type CorrectionResult } from "../utils/drafts.ts";
import type { FactCorrection } from "../utils/facts.ts";

const resultText: Record<CorrectionResult, string> = {
  updated: "Updated",
  changed: "Changed since review",
  unavailable: "Unavailable",
  failed: "Couldn’t save",
};

export function FactCorrections({
  reviews,
  onBack,
  onApplied,
}: {
  reviews: FactCorrection[];
  onBack: () => void;
  onApplied: () => void;
}) {
  const id = useId();
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [results, setResults] = useState<Record<number, Record<string, CorrectionResult>>>({});
  const [working, setWorking] = useState(false);
  const session = useRef<AbortController | null>(null);
  useEffect(() => () => session.current?.abort(), []);
  const review = reviews[index];
  const outcomes = results[index] ?? {};

  const apply = async () => {
    if (session.current || !selected.length || !review) return;
    const controller = new AbortController();
    session.current = controller;
    setWorking(true);
    let updated = false;
    try {
      for (const key of selected) {
        const outcome = await applyDraftCorrection(review, key, controller.signal);
        if (outcome === "updated") updated = true;
        if (controller.signal.aborted) break;
        setResults((current) => ({ ...current, [index]: { ...current[index], [key]: outcome } }));
      }
      if (!controller.signal.aborted) setSelected([]);
    } finally {
      session.current = null;
      if (updated) onApplied();
      if (!controller.signal.aborted) setWorking(false);
    }
  };

  return (
    <div className="cr-stack">
      {review ? (
        <>
          {reviews.length > 1 ? (
            <label className="cr-field">
              <span className="air-label">Changed fact</span>
              <select
                name="changed-fact"
                className="air-field"
                value={index}
                disabled={working}
                onChange={(event) => {
                  setIndex(Number(event.target.value));
                  setSelected([]);
                }}
              >
                {reviews.map((item, i) => (
                  <option key={i} value={i}>
                    {item.current.label} · {item.previous.value}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <h3 className="air-label">{review.current.label}</h3>
          )}
          <dl className="resume-correction-values">
            <div>
              <dt className="air-label">Previous value</dt>
              <dd dir="auto">{review.previous.value}</dd>
            </div>
            <div>
              <dt className="air-label">Corrected in base résumé</dt>
              <dd dir="auto">
                {review.current.value.trim() ? review.current.value : "Clear this value"}
              </dd>
            </div>
          </dl>
          <fieldset className="resume-correction-copies" disabled={working}>
            <legend className="air-label">Apply to these copies</legend>
            {review.copies.map((copy) => {
              const outcome = outcomes[copy.key];
              return (
                <label key={copy.key} className="air-check-label">
                  <input
                    type="checkbox"
                    className="air-check"
                    name="correct-copy"
                    value={copy.key}
                    checked={selected.includes(copy.key)}
                    disabled={!!outcome && outcome !== "failed"}
                    onChange={(event) =>
                      setSelected(
                        event.target.checked
                          ? [...selected, copy.key]
                          : selected.filter((key) => key !== copy.key),
                      )
                    }
                  />
                  <span>
                    {copy.label}
                    {outcome && <span className="air-help"> · {resultText[outcome]}</span>}
                  </span>
                </label>
              );
            })}
          </fieldset>
          <p className="air-help" id={id}>
            Only copies with the previous value are listed. Each selected copy is checked again
            before saving.
          </p>
          <button
            type="button"
            className="air-button air-button--primary"
            aria-describedby={id}
            disabled={!selected.length || working}
            onClick={apply}
          >
            {working ? "Applying correction…" : "Apply correction"}
          </button>
          <div role="status" aria-live="polite" aria-atomic="true">
            {!working && review.copies.some((copy) => outcomes[copy.key]) && (
              <p className="air-help">
                {review.copies.filter((copy) => outcomes[copy.key] === "updated").length} of{" "}
                {review.copies.length} matching copies updated.
              </p>
            )}
          </div>
        </>
      ) : (
        <p className="air-help">
          No matching corrections. Edit a contact detail, employment date or certification in your
          base résumé to review copies that still use its previous value.
        </p>
      )}
      <button
        type="button"
        className="air-button air-button--quiet"
        onClick={onBack}
        disabled={working}
      >
        Back to local drafts
      </button>
    </div>
  );
}
