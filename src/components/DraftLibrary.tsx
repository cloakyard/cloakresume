import { useEffect, useId, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  BASE_DRAFT,
  deleteApplication,
  emptyBase,
  isDraftKey,
  listDrafts,
  readDraft,
  reviewFactCorrections,
  type LocalDraft,
} from "../utils/drafts.ts";
import { OptionsDialog } from "./OptionsDialog.tsx";
import type { FactCorrection } from "../utils/facts.ts";
import { FactCorrections } from "./FactCorrections.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";

interface Props {
  open: boolean;
  startWithCorrections: boolean;
  onFactsApplied: () => void;
  current: string;
  applicationLabel: string;
  onClose: () => void;
  onSelect: (draft: LocalDraft) => void;
  onCreate: (name: string) => void;
  onDeleted: (key: string) => void;
}

export function DraftLibrary({
  open,
  startWithCorrections,
  onFactsApplied,
  current,
  applicationLabel,
  onClose,
  onSelect,
  onCreate,
  onDeleted,
}: Props) {
  const id = useId();
  const [drafts, setDrafts] = useState<LocalDraft[]>([]);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<LocalDraft>();
  const [deleting, setDeleting] = useState(false);
  const [review, setReview] = useState<FactCorrection[] | null>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const returnToLibrary = () => {
    setReview(null);
    try {
      setDrafts(listDrafts());
    } catch {
      setError("Your browser could not read local drafts.");
    }
    requestAnimationFrame(() => reviewButton.current?.focus());
  };

  useEffect(() => {
    if (!open) return;
    setReview(null);
    setName("");
    setError("");
    setPendingDelete(undefined);
    const refresh = () => {
      try {
        setDrafts(listDrafts());
      } catch {
        setError("Your browser could not read local drafts.");
      }
    };
    const storage = (event: StorageEvent) => {
      if (!event.key || isDraftKey(event.key)) refresh();
    };
    refresh();
    if (startWithCorrections) {
      try {
        setReview(reviewFactCorrections(listDrafts()));
      } catch {
        setError("Your browser could not read corrections.");
      }
    }
    window.addEventListener("storage", storage);
    return () => window.removeEventListener("storage", storage);
  }, [open, startWithCorrections]);

  return (
    <>
      <OptionsDialog
        open={open}
        id={id}
        title={review ? "Fact corrections" : "Local drafts"}
        closeLabel={review ? "Close fact corrections" : "Close local drafts"}
        onClose={onClose}
      >
        {review ? (
          <div ref={heading} tabIndex={-1} aria-label="Review fact corrections" role="group">
            <FactCorrections reviews={review} onBack={returnToLibrary} onApplied={onFactsApplied} />
          </div>
        ) : (
          <div className="cr-stack">
            {current === BASE_DRAFT && drafts.some((draft) => draft.key !== BASE_DRAFT) && (
              <button
                ref={reviewButton}
                type="button"
                className="air-button"
                onClick={() => {
                  try {
                    setReview(reviewFactCorrections(listDrafts()));
                    requestAnimationFrame(() => heading.current?.focus());
                  } catch {
                    setError("Your browser could not read corrections.");
                  }
                }}
              >
                Review fact corrections
              </button>
            )}
            <form
              className="cr-stack"
              onSubmit={(event) => {
                event.preventDefault();
                if (!name.trim()) {
                  setError("Enter an employer or role for this copy.");
                  return;
                }
                try {
                  onCreate(name.trim());
                } catch {
                  setError(
                    "Couldn’t save the copy. Free browser storage or save a JSON file and try again.",
                  );
                }
              }}
            >
              <label className="cr-field">
                <span className="air-label">Application name</span>
                <input
                  className="air-field resume-writing-field"
                  autoComplete="off"
                  name="application-name"
                  value={name}
                  maxLength={90}
                  placeholder="Employer or role"
                  required
                  onChange={(event) => {
                    setName(event.target.value);
                    setError("");
                  }}
                />
              </label>
              <p className="air-help">
                Copy {applicationLabel || "your base résumé"} for a job. You can remove bullets from
                the copy and keep them in the original.
              </p>
              <button className="air-button air-button--primary" type="submit">
                Create application copy
              </button>
            </form>
            {error && (
              <p className="air-help" role="alert">
                {error}
              </p>
            )}
            <ul className="resume-draft-list" aria-label="Saved résumés">
              {drafts.map((draft) => {
                const label = draft.content.applicationLabel || "Base résumé";
                return (
                  <li key={draft.key}>
                    <button
                      type="button"
                      className="air-button air-button--quiet resume-draft-name"
                      aria-current={draft.key === current ? "true" : undefined}
                      onClick={() => {
                        try {
                          const newest =
                            readDraft(draft.key) ??
                            (draft.key === BASE_DRAFT ? emptyBase() : undefined);
                          if (newest) onSelect(newest);
                          else {
                            setDrafts(listDrafts());
                            setError("This draft was removed in another tab.");
                          }
                        } catch {
                          setError("Your browser could not open this draft.");
                        }
                      }}
                    >
                      {label}
                      {current === draft.key && <span className="air-help">Current</span>}
                    </button>
                    {draft.key !== BASE_DRAFT && (
                      <button
                        type="button"
                        className="air-icon-button air-button--quiet"
                        aria-label={`Remove ${label}`}
                        onClick={(event) => {
                          event.currentTarget.focus();
                          setPendingDelete(draft);
                        }}
                      >
                        <Trash2 size={18} aria-hidden="true" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </OptionsDialog>
      <ConfirmDialog
        open={!!pendingDelete}
        title="Remove application copy?"
        description={`“${pendingDelete?.content.applicationLabel}” will be removed from this browser.`}
        confirmLabel={deleting ? "Removing…" : "Remove copy"}
        tone="danger"
        onCancel={() => {
          if (!deleting) setPendingDelete(undefined);
        }}
        onConfirm={async () => {
          if (!pendingDelete || deleting) return;
          setDeleting(true);
          try {
            await deleteApplication(pendingDelete.key);
            setDrafts(listDrafts());
            onDeleted(pendingDelete.key);
          } catch {
            setError("Your browser could not remove this copy. Try again.");
          } finally {
            setDeleting(false);
            setPendingDelete(undefined);
          }
        }}
      />
    </>
  );
}
