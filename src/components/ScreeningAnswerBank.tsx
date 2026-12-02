import { useCallback, useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { OptionsDialog } from "./OptionsDialog.tsx";
import { CopyTextButton } from "./CopyTextButton.tsx";
import { TextArea } from "./fields.tsx";
import {
  countAnswer,
  emptyAnswer,
  isAnswerKey,
  listAnswers,
  removeAnswer,
  saveAnswer,
  type AnswerFields,
  type ScreeningAnswer,
} from "../utils/screeningAnswers.ts";

function errorMessage(error: unknown) {
  return error instanceof Error && !(error instanceof DOMException)
    ? error.message
    : "Browser storage is unavailable. You can still copy your answer and retry.";
}

export function ScreeningAnswerBank({
  open,
  onClose,
  draftKey,
  application,
}: {
  open: boolean;
  onClose: () => void;
  draftKey: string;
  application: string;
}) {
  const id = useId();
  const [answers, setAnswers] = useState<ScreeningAnswer[]>([]);
  const [original, setOriginal] = useState<ScreeningAnswer>();
  const [fields, setFields] = useState<AnswerFields>(emptyAnswer);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [discard, setDiscard] = useState<{ next: () => void } | null>(null);
  const [removing, setRemoving] = useState(false);
  const baseline = original ?? emptyAnswer;
  const dirty =
    fields.question !== baseline.question ||
    fields.answer !== baseline.answer ||
    fields.unit !== baseline.unit ||
    fields.limit !== baseline.limit;
  const own = !!original && original.draftKey === draftKey;
  const total = useMemo(
    () => countAnswer(fields.answer, fields.unit),
    [fields.answer, fields.unit],
  );
  const over = fields.limit ? total - Number(fields.limit) : 0;

  const refresh = useCallback(() => {
    try {
      setAnswers(listAnswers());
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    refresh();
    const storage = (event: StorageEvent) => {
      if (!event.key || isAnswerKey(event.key)) refresh();
    };
    window.addEventListener("storage", storage);
    return () => window.removeEventListener("storage", storage);
  }, [open, refresh]);
  useEffect(() => {
    if (!open || !dirty) return;
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [open, dirty]);

  function choose(answer?: ScreeningAnswer) {
    setOriginal(answer);
    setFields(answer ?? emptyAnswer);
    setMessage("");
    setError("");
  }
  function change(next: Partial<AnswerFields>) {
    setFields((current) => ({ ...current, ...next }));
    setMessage("");
    setError("");
  }
  function leave(next: () => void) {
    if (working.current) return;
    if (dirty) setDiscard({ next });
    else next();
  }
  async function save(newVersion = false) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const saved = await saveAnswer(
        fields,
        draftKey,
        application,
        newVersion ? undefined : original,
      );
      choose(saved);
      refresh();
      setMessage(own && !newVersion ? "Changes saved." : "Answer saved for " + application + ".");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function remove() {
    if (!original || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      await removeAnswer(original);
      choose();
      refresh();
      setMessage("Answer removed.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      working.current = false;
      setBusy(false);
      setRemoving(false);
    }
  }
  const close = () =>
    leave(() => {
      choose();
      onClose();
    });
  return (
    <>
      <OptionsDialog
        open={open}
        id={id}
        title="Screening answers"
        closeLabel="Close screening answers"
        onClose={close}
      >
        <form
          className="cr-stack resume-answer-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="cr-field">
            <label htmlFor={id + "-saved"} className="air-label">
              Saved answers
            </label>
            <select
              id={id + "-saved"}
              name="saved-answer"
              className="air-field"
              disabled={busy}
              value={original?.id ?? ""}
              onChange={(event) => {
                const selected = answers.find((item) => item.id === event.target.value);
                leave(() => choose(selected));
              }}
            >
              <option value="">New answer</option>
              {original && !answers.some((item) => item.id === original.id) && (
                <option value={original.id}>Removed in another tab</option>
              )}
              {answers.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.application} · {item.question}
                </option>
              ))}
            </select>
            <p className="air-help">
              {original && !own
                ? "Saving creates a version for " +
                  application +
                  ". The original stays in your bank."
                : "Answers stay in this browser, separate from your résumé."}
            </p>
          </div>
          <fieldset className="resume-answer-fields cr-stack" disabled={busy}>
            <TextArea
              label="Screening question"
              value={fields.question}
              onChange={(question) => change({ question })}
              rows={2}
            />
            <TextArea
              label="Your answer"
              value={fields.answer}
              onChange={(answer) => change({ answer })}
              rows={5}
            />
            <div className="resume-answer-limits">
              <div className="cr-field">
                <label htmlFor={id + "-limit"} className="air-label">
                  Limit (optional)
                </label>
                <input
                  id={id + "-limit"}
                  name="answer-limit"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  step="1"
                  className="air-field"
                  value={fields.limit}
                  onChange={(e) => change({ limit: e.target.value })}
                />
              </div>
              <div className="cr-field">
                <label htmlFor={id + "-unit"} className="air-label">
                  Count by
                </label>
                <select
                  id={id + "-unit"}
                  name="answer-unit"
                  className="air-field"
                  value={fields.unit}
                  onChange={(e) =>
                    change({ unit: e.target.value === "characters" ? "characters" : "words" })
                  }
                >
                  <option value="words">Words</option>
                  <option value="characters">Characters</option>
                </select>
              </div>
            </div>
            <p className="air-help" aria-live="off" data-answer-count="">
              {total.toLocaleString()}
              {fields.limit && " of " + Number(fields.limit).toLocaleString()} {fields.unit}
              {over > 0 && " · " + over.toLocaleString() + " over the limit"}
            </p>
            <p className="sr-only" role="status">
              {over > 0 ? "Answer exceeds the limit." : ""}
            </p>
            <CopyTextButton
              text={fields.answer}
              label="Copy answer"
              fieldLabel="Answer to copy manually"
            />
          </fieldset>
          <div className="resume-writing-actions" aria-busy={busy}>
            <button
              type="submit"
              aria-disabled={busy || undefined}
              className="air-button air-button--primary"
            >
              {own ? "Save changes" : "Save answer"}
            </button>
            {own && (
              <button type="button" className="air-button" onClick={() => void save(true)}>
                Save as new version
              </button>
            )}
            {original && (
              <button
                type="button"
                className="air-button air-button--quiet"
                onClick={() => {
                  if (!working.current) setRemoving(true);
                }}
              >
                Remove answer
              </button>
            )}
          </div>
          {error && (
            <p className="air-help" role="alert">
              {error}
            </p>
          )}
          <p className="air-help" role="status">
            {busy ? "Saving changes…" : message}
          </p>
        </form>
      </OptionsDialog>
      <ConfirmDialog
        open={!!discard}
        title="Discard answer edits?"
        description="Your latest edits have not been saved."
        confirmLabel="Discard edits"
        cancelLabel="Keep editing"
        onCancel={() => setDiscard(null)}
        onConfirm={() => {
          const next = discard?.next;
          setDiscard(null);
          next?.();
        }}
      />
      <ConfirmDialog
        open={removing}
        title="Remove this answer?"
        description={`Remove “${original?.question}” for ${original?.application} from this browser?`}
        confirmLabel="Remove answer"
        tone="danger"
        onCancel={() => {
          if (!working.current) setRemoving(false);
        }}
        onConfirm={() => void remove()}
      />
    </>
  );
}
