/** Explicit PWA updates: save current work before activation and again before reload. */
import { useEffect, useRef, useState } from "react";
import { useRegisterSW } from "virtual:pwa-register/react";
import { activateAppUpdate, observeAppUpdates } from "../../docs/air/pwa-updates.ts";
import { AirUpdateNotice, type UpdateNoticeState } from "../../docs/air/update-notice.tsx";

export function ReloadPrompt({ beforeReload }: { beforeReload: () => string | null }) {
  const stopObserving = useRef<(() => void) | undefined>(undefined);
  const registration = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const offered = useRef<ServiceWorker | null>(null);
  const attempt = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const [state, setState] = useState<UpdateNoticeState>("update");
  const [error, setError] = useState<string>();
  const [paused, setPaused] = useState(false);

  function offer(worker: ServiceWorker) {
    if (worker !== offered.current && !attempt.current) {
      setState("update");
      setError(undefined);
    }
    offered.current = worker;
    setNeedRefresh(true);
  }

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
  } = useRegisterSW({
    onNeedReload() {
      // Workbox also signals updates activated by a different tab.
      const worker = registration.current?.active;
      if (mounted.current && worker) offer(worker);
    },
    onRegisteredSW(_url, nextRegistration) {
      if (!nextRegistration || !mounted.current) return;
      registration.current = nextRegistration;
      stopObserving.current?.();
      stopObserving.current = observeAppUpdates(nextRegistration, {
        onWaiting: offer,
        onControllerChange: offer,
      });
    },
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      attempt.current?.abort();
      stopObserving.current?.();
    };
  }, []);

  function fail(detail?: string) {
    attempt.current?.abort();
    attempt.current = null;
    setError(detail);
    setState("error");
  }

  const handleUpdate = () => {
    if (attempt.current) return;
    const blocked = beforeReload();
    if (blocked) {
      fail(blocked);
      return;
    }
    const reg = registration.current;
    // With no controlled clients, a worker may already be active by the time the user clicks.
    const worker = reg?.waiting ?? offered.current;
    if (!reg || !worker) {
      fail(
        "The update is no longer waiting. Keep working and try again when a new version is ready.",
      );
      return;
    }
    offered.current = worker;
    const consent = new AbortController();
    attempt.current = consent;
    setState("updating");
    activateAppUpdate(reg, worker, {
      signal: consent.signal,
      onError: () => fail(),
      onActivated: () => {
        const latest = beforeReload();
        if (latest) {
          fail(latest);
          return;
        }
        consent.abort();
        window.location.reload();
      },
    });
  };
  const close = () => {
    if (attempt.current) return;
    setState("update");
    setOfflineReady(false);
    setNeedRefresh(false);
  };
  useEffect(() => {
    if (!offlineReady || needRefresh || paused) return;
    const timer = window.setTimeout(() => setOfflineReady(false), 4000);
    return () => window.clearTimeout(timer);
  }, [offlineReady, needRefresh, paused, setOfflineReady]);

  return (
    <AirUpdateNotice
      open={needRefresh || offlineReady}
      state={needRefresh ? state : "offline"}
      detail={state === "error" ? error : undefined}
      onClose={close}
      onUpdate={handleUpdate}
      onPause={setPaused}
    />
  );
}
