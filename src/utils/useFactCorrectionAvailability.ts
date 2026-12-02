import { useCallback, useEffect, useRef, useState } from "react";
import {
  BASE_DRAFT,
  isDraftKey,
  listDrafts,
  readDraft,
  reviewFactCorrections,
  type LocalDraft,
} from "./drafts.ts";
import { resumeFacts } from "./facts.ts";

/** A summary edit never needs to enumerate the application library. */
function sourceSignature(draft: LocalDraft) {
  if (!draft.previousFacts?.length) return "";
  const facts = resumeFacts(draft.content.resume);
  return JSON.stringify(
    draft.previousFacts.map((old) => {
      const current = facts.get(old.key);
      return [old.key, old.value, old.context, current?.value, current?.context];
    }),
  );
}

export function useFactCorrectionAvailability(opened: LocalDraft) {
  const base = useRef(opened);
  const signature = useRef("");
  const [available, setAvailable] = useState(false);
  const refresh = useCallback(() => {
    if (base.current.key !== BASE_DRAFT) return;
    try {
      setAvailable(
        Boolean(base.current.previousFacts?.length && reviewFactCorrections(listDrafts()).length),
      );
    } catch {
      setAvailable(false);
    }
  }, []);
  const onSaved = useCallback(
    (draft: LocalDraft, checked?: boolean) => {
      if (draft.key !== BASE_DRAFT) return;
      base.current = draft;
      const next = sourceSignature(draft);
      if (checked !== undefined) setAvailable(checked);
      else if (signature.current !== next) refresh();
      signature.current = next;
    },
    [refresh],
  );

  useEffect(() => {
    if (opened.key !== BASE_DRAFT) return;
    onSaved(opened);
    const onStorage = (event: StorageEvent) => {
      if (!event.key) {
        refresh();
        return;
      }
      if (event.key === BASE_DRAFT || !isDraftKey(event.key) || !base.current.previousFacts?.length)
        return;
      // Most edits in another tab are unrelated. Check just that one copy and
      // rescan the library only if its membership in the review has changed.
      const matches = (raw: string | null) => {
        const copy = readDraft(event.key!, raw);
        return !!copy && reviewFactCorrections([base.current, copy]).length > 0;
      };
      if (matches(event.oldValue) !== matches(event.newValue)) refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [opened, refresh, onSaved]);
  return { available, onSaved, refresh };
}
