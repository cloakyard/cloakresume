import { closeNavigationMenu, prepareSectionScroll } from "../../docs/air/motion.mjs";
import { PublicShell } from "./PublicShell";
import { mountLandingReveals } from "../../docs/air/landing-reveal.mjs";
import "../../docs/air/landing-reveal.css";
import { useEffect, useMemo, useRef } from "react";
import { ArrowRight, ArrowUpRight, FilePlus2, Sparkles } from "lucide-react";
import { TEMPLATE_COUNT } from "../templates/meta.ts";
import { Storyline } from "./Storyline.tsx";
import { PaperStudy } from "./PaperStudy.tsx";
import { ExportCopies } from "./ExportCopies.tsx";
import { SavedFileDrop } from "./SavedFileDrop.tsx";
import { PrivacyPolicy } from "./PrivacyPolicy.tsx";

interface Props {
  onStartBlank: () => void;
  onLoadSample: () => void;
  onLoadFile: (file: File) => void;
  onDismiss?: () => void;
  onResumeEditing?: () => void;
  onDrafts?: () => void;
  applicationLabel?: string;
  lastSavedAt?: string;
  loading?: boolean;
}

function formatSavedAt(value?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return "A local draft is ready";
  const elapsed = Date.parse(value) - Date.now();
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  for (const [unit, duration, limit] of [
    ["minute", 60_000, 60],
    ["hour", 3_600_000, 24],
    ["day", 86_400_000, 7],
  ] as const) {
    const amount = Math.round(elapsed / duration);
    if (Math.abs(amount) < limit) return `Saved ${relative.format(amount, unit)}`;
  }
  return `Saved ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(Date.parse(value))}`;
}

export function CloakWorkbenchLanding({
  onStartBlank,
  onLoadSample,
  onLoadFile,
  onDismiss,
  onResumeEditing,
  onDrafts,
  applicationLabel,
  lastSavedAt,
  loading = false,
}: Props) {
  const mainRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const privacyPage =
    new URLSearchParams(location.search).get("view") === "privacy" ||
    location.hash === "#privacy-policy";
  const savedLabel = useMemo(() => formatSavedAt(lastSavedAt), [lastSavedAt]);

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || privacyPage || loading) return;
      if (menuRef.current?.open) {
        menuRef.current.open = false;
        menuRef.current.querySelector("summary")?.focus();
      } else onDismiss?.();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onDismiss, privacyPage, loading]);

  // The entry page owns document scrolling; editor overflow is restored on exit.
  useEffect(() => {
    const elements = [document.documentElement, document.body];
    const previous = elements.map((el) => ({
      height: el.style.height,
      overflow: el.style.overflow,
    }));
    elements.forEach((el) => {
      el.style.height = "auto";
      el.style.overflow = "visible";
    });
    return () => elements.forEach((el, i) => Object.assign(el.style, previous[i]));
  }, []);

  useEffect(() => {
    const main = mainRef.current;
    if (privacyPage || !main) return;
    const device = navigator as Navigator & {
      deviceMemory?: number;
      connection?: EventTarget & { saveData?: boolean };
    };
    const stop = mountLandingReveals(main, { restoreFragment: true, followReadingLine: true });
    const updateResources = () => {
      const eligible =
        typeof main.animate === "function" &&
        typeof window.IntersectionObserver === "function" &&
        !device.connection?.saveData &&
        (device.deviceMemory ?? Infinity) > 4;
      main.toggleAttribute("data-chapter-motion", eligible);
      if (!eligible) stop?.();
    };
    updateResources();
    device.connection?.addEventListener?.("change", updateResources);
    return () => {
      device.connection?.removeEventListener?.("change", updateResources);
      stop?.();
    };
  }, [privacyPage]);

  const activate = (event: React.MouseEvent<HTMLButtonElement>, action: () => void) => {
    // Safari does not focus a pointer-activated button by default. Remember the
    // actual opener so modal dismissal returns to the same action in every engine.
    event.currentTarget.focus({ preventScroll: true });
    action();
  };
  const navigate = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (
      privacyPage ||
      event.button !== 0 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    const target = document.getElementById(event.currentTarget.hash.slice(1));
    if (!target) return;
    prepareSectionScroll(event.nativeEvent);
    event.preventDefault();
    if (menuRef.current) closeNavigationMenu(menuRef.current, event.currentTarget);
    if (location.hash !== event.currentTarget.hash)
      history.pushState(null, "", event.currentTarget.hash);
    target.scrollIntoView();
    target.focus({ preventScroll: true });
  };
  return (
    <PublicShell navigate={navigate} privacyPage={privacyPage} mainRef={mainRef} menuRef={menuRef}>
      {privacyPage ? (
        <PrivacyPolicy />
      ) : (
        <>
          <section className="resume-hero resume-frame air-hero" aria-labelledby="landing-title">
            <div className="resume-hero-copy">
              <h1 id="landing-title">
                Your story.
                <br />
                <span>Taking shape.</span>
              </h1>
              <p className="air-hero-lead">
                Build, tailor and export your résumé in your browser. Your draft and job description
                stay on your device.
              </p>
              {onResumeEditing && (
                <div className="resume-continue">
                  <button
                    type="button"
                    className="air-button air-button--primary"
                    data-air-arrow="right"
                    disabled={loading}
                    onClick={onResumeEditing}
                  >
                    Resume editing <ArrowRight aria-hidden="true" />
                  </button>
                  <span>
                    {applicationLabel ? `${applicationLabel} · ${savedLabel}` : savedLabel}
                  </span>
                  {onDrafts && (
                    <button
                      type="button"
                      className="air-button air-button--quiet"
                      disabled={loading}
                      onClick={(event) => activate(event, onDrafts)}
                    >
                      Local drafts
                    </button>
                  )}
                </div>
              )}
              {!onResumeEditing && (
                <div className="resume-hero-actions air-hero-actions">
                  <button
                    type="button"
                    className="air-button air-button--primary"
                    data-air-arrow="right"
                    disabled={loading}
                    onClick={(event) => activate(event, onStartBlank)}
                  >
                    Start blank <ArrowRight aria-hidden="true" />
                  </button>
                  <a
                    className="air-button air-button--quiet"
                    href={privacyPage ? `${import.meta.env.BASE_URL}#start` : "#start"}
                    onClick={navigate}
                    data-air-arrow="right"
                  >
                    Explore options <ArrowRight aria-hidden="true" />
                  </a>
                </div>
              )}
            </div>
            <Storyline />
          </section>
          <section
            id="start"
            className="resume-start resume-frame"
            tabIndex={-1}
            aria-labelledby="start-title"
          >
            <h2 id="start-title">Start with what you have.</h2>
            <div className="resume-start-options">
              <div data-air-reveal="">
                <FilePlus2 aria-hidden="true" />
                <h3>A fresh page</h3>
                <p>Make room for your experience, skills and the work you’re proud of.</p>
                <button
                  className="air-button air-button--primary"
                  data-air-arrow="right"
                  disabled={loading}
                  onClick={(event) => activate(event, onStartBlank)}
                >
                  Start blank <ArrowRight aria-hidden="true" />
                </button>
                <span className="air-reveal-veil" aria-hidden="true" />
              </div>
              <div data-air-reveal="">
                <Sparkles aria-hidden="true" />
                <h3>A little inspiration</h3>
                <p>Explore a complete sample, then make the content and layout your own.</p>
                <button
                  className="air-button"
                  disabled={loading}
                  onClick={(event) => activate(event, onLoadSample)}
                >
                  Load sample
                </button>
                <span className="air-reveal-veil" aria-hidden="true" />
              </div>
              <div data-air-reveal="">
                <SavedFileDrop onLoadFile={onLoadFile} loading={loading} />
                {!onResumeEditing && onDrafts && (
                  <button
                    type="button"
                    className="air-button air-button--quiet"
                    disabled={loading}
                    onClick={(event) => activate(event, onDrafts)}
                  >
                    Local drafts
                  </button>
                )}
                <span className="air-reveal-veil" aria-hidden="true" />
              </div>
            </div>
          </section>
          <section
            id="features"
            className="resume-features resume-frame"
            tabIndex={-1}
            aria-labelledby="features-title"
          >
            <h2 id="features-title">From first draft to ready to send.</h2>
            <div>
              <article>
                <div data-air-reveal="">
                  <h3>Find the right shape</h3>
                  <p>
                    Choose from {TEMPLATE_COUNT} templates, set your colour, and preview every page
                    in A4 or Letter.
                  </p>
                  <span className="air-reveal-veil" aria-hidden="true" />
                </div>
                <PaperStudy kind="proof" />
              </article>
              <article>
                <div data-air-reveal="">
                  <h3>Write for the role</h3>
                  <p>
                    Compare your draft with a job description. Local writing checks and keyword
                    review help you spot what to improve.
                  </p>
                  <p className="resume-note">
                    Review scores are guidance, not a guarantee of hiring-system success.
                  </p>
                  <span className="air-reveal-veil" aria-hidden="true" />
                </div>
                <PaperStudy kind="application" />
              </article>
              <article className="resume-export-chapter">
                <div data-air-reveal="">
                  <h3>Keep a copy</h3>
                  <p>
                    Export a PDF to share and a JSON file to edit again. Browser-saved drafts make
                    it easy to return on this device.
                  </p>
                  <span className="air-reveal-veil" aria-hidden="true" />
                </div>
                <ExportCopies />
              </article>
            </div>
          </section>
          <section
            data-air-reveal=""
            id="privacy"
            className="resume-privacy resume-frame"
            tabIndex={-1}
            aria-labelledby="privacy-title"
          >
            <h2 id="privacy-title">
              Personal work.
              <br />
              Kept personal.
            </h2>
            <div>
              <p>
                Editing, writing review and export happen on your device. No account, document
                uploads or product analytics.
              </p>
              <p>
                App and language assets may download when needed. Keep a JSON copy of important
                work; browser storage can be cleared.
              </p>
              <a
                className="air-button"
                data-air-arrow="out"
                href={`${import.meta.env.BASE_URL}privacy/`}
              >
                Read the privacy policy <ArrowUpRight aria-hidden="true" />
              </a>
            </div>
            <span className="air-reveal-veil" aria-hidden="true" />
          </section>
        </>
      )}
    </PublicShell>
  );
}
