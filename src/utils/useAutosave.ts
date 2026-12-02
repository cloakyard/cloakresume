import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  createApplication,
  mergeDraft,
  BASE_DRAFT,
  signalWriter,
  readDraft,
  writeDraft,
  withDraftWrite,
  type DraftContent,
  type LocalDraft,
} from "./drafts.ts";

const SAVE_ERROR =
  "Your browser could not save this draft locally. Use Save to download a JSON copy before closing this page. You can also remove a large photo or free browser storage and try again.";

export function useAutosave(
  opened: LocalDraft,
  value: DraftContent,
  enabled: boolean,
  onRemote: (value: DraftContent) => void,
  onCopy: (draft: LocalDraft, reason: string) => void,
  onRemoved: () => void,
  onSaved: (draft: LocalDraft, matchingFacts?: boolean) => void,
) {
  const { key } = opened;
  const latest = useRef(value);
  const base = useRef(opened.content);
  const replacement = useRef<{ before: string | null } | undefined>(undefined);
  const dirty = useRef(false);
  const knownRecord = useRef(opened.key !== BASE_DRAFT || Boolean(opened.savedAt));
  const movedToCopy = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState(opened.savedAt);
  const ownsLock = useRef(false);
  const releaseLock = useRef<(() => void) | undefined>(undefined);
  const ensureWriter = useRef<(() => void) | undefined>(undefined);
  const requestKey = `cloakresume:request-lock:${key}`;

  useLayoutEffect(() => {
    if (
      !enabled ||
      Object.keys(value).every((field) => {
        const k = field as keyof DraftContent;
        return latest.current[k] === value[k];
      })
    )
      return;
    latest.current = value;
    dirty.current = true;
  }, [value, enabled]);

  const accept = useCallback(
    (draft: LocalDraft, matchingFacts?: boolean) => {
      onSaved(draft, matchingFacts);
      base.current = draft.content;
      latest.current = draft.content;
      knownRecord.current = true;
      dirty.current = false;
      setSavedAt(draft.savedAt);
      setError(null);
      onRemote(draft.content);
    },
    [onRemote, onSaved],
  );

  const flush = useCallback(() => {
    if (!dirty.current) return true;
    try {
      const raw = localStorage.getItem(key);
      const remote = readDraft(key, raw);
      const unreadable = raw !== null && !remote;
      const changedDuringReplacement = replacement.current && raw !== replacement.current.before;
      const merged = replacement.current
        ? { content: latest.current, conflict: !!changedDuringReplacement }
        : remote
          ? mergeDraft(base.current, latest.current, remote.content)
          : { content: latest.current, conflict: knownRecord.current };
      // A synchronous last-keystroke save cannot wait for a lock. Keeping an
      // independent copy also works when an older browser lacks Web Locks.
      if (unreadable || merged.conflict || (!ownsLock.current && !opened.isolatedWriter)) {
        const label = merged.content.applicationLabel || "Base résumé";
        const copy = createApplication(merged.content, `${label} (recovered copy)`);
        copy.isolatedWriter = !navigator.locks && !window.indexedDB;
        dirty.current = false;
        movedToCopy.current = true;
        replacement.current = undefined;
        onCopy(
          copy,
          unreadable
            ? "Your edits are saved in this recovery copy. The previous local record could not be read and has been preserved in browser storage."
            : changedDuringReplacement
              ? "The previous draft changed in another tab while you were replacing it. Both documents are available in Local drafts."
              : !remote && knownRecord.current
                ? "The draft was removed in another tab. Your later edits are saved in this recovery copy."
                : merged.conflict
                  ? "Two tabs changed the same part of this résumé. Your edits are in this copy. The other version is available in Local drafts."
                  : "Your latest changes are stored in this independent copy. You can open either version in Local drafts.",
        );
        return true;
      }
      const saved = writeDraft(key, merged.content, replacement.current ? undefined : remote);
      replacement.current = undefined;
      // recordChangedFacts already checked every copy for a changed source.
      const matched =
        saved.previousFacts !== remote?.previousFacts
          ? Boolean(saved.previousFacts?.length)
          : undefined;
      accept(saved, matched);
      return true;
    } catch {
      setError(SAVE_ERROR);
      return false;
    }
  }, [key, accept, onCopy, opened.isolatedWriter]);

  useEffect(() => {
    let disposed = false;
    const controller = new AbortController();
    let waiting = false;
    let releaseWhenGranted = false;
    // Request fairly: a page may reload while its old document still holds the lock.
    const acquire = () => {
      if (waiting || ownsLock.current || !navigator.locks) return;
      waiting = true;
      void navigator.locks
        .request(key, { signal: controller.signal }, async () => {
          if (disposed) return;
          waiting = false;
          ownsLock.current = true;
          try {
            flush();
            if (!releaseWhenGranted) {
              await new Promise<void>((resolve) => {
                releaseLock.current = resolve;
              });
            }
          } finally {
            ownsLock.current = false;
            releaseLock.current = undefined;
            releaseWhenGranted = false;
          }
        })
        .catch(() => {
          if (!disposed) setError(SAVE_ERROR);
        });
    };
    ensureWriter.current = acquire;
    acquire();
    const requested = () => {
      if (releaseLock.current) {
        flush();
        releaseLock.current();
      } else if (waiting) releaseWhenGranted = true;
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === requestKey && event.newValue) requested();
      if (event.key === key && event.newValue === null && !dirty.current && key !== BASE_DRAFT) {
        onRemoved();
        return;
      }
      if (event.key !== key || !event.newValue || dirty.current) return;
      try {
        const remote = readDraft(key);
        if (remote)
          accept({
            ...remote,
            content: { ...remote.content, activeSection: latest.current.activeSection },
          });
      } catch {
        // Ignore malformed external records; keep the usable document in memory.
      }
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") {
        flush();
        releaseLock.current?.();
      } else acquire();
    };
    const onLeave = (event: BeforeUnloadEvent) => {
      if (!flush()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener(requestKey, requested);
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", onLeave);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      disposed = true;
      controller.abort();
      ensureWriter.current = undefined;
      window.removeEventListener(requestKey, requested);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", onLeave);
      document.removeEventListener("visibilitychange", onHidden);
      flush();
      releaseLock.current?.();
    };
  }, [key, requestKey, accept, flush, onRemoved]);

  useEffect(() => {
    if (!enabled || !dirty.current) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      if (ownsLock.current || opened.isolatedWriter || (!navigator.locks && !window.indexedDB)) {
        flush();
        return;
      }
      if (navigator.locks) {
        try {
          ensureWriter.current?.();
          signalWriter(key, false);
        } catch {
          setError(SAVE_ERROR);
        }
        return;
      }
      void withDraftWrite(
        key,
        () => {
          ownsLock.current = true;
          try {
            flush();
          } finally {
            ownsLock.current = false;
          }
        },
        controller.signal,
      ).catch(() => {
        if (!controller.signal.aborted) setError(SAVE_ERROR);
      });
    }, 300);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [value, enabled, flush, key, opened.isolatedWriter]);

  const flushInPlace = useCallback(() => flush() && !movedToCopy.current, [flush]);
  return { error, savedAt, flush, flushInPlace, replacement };
}
