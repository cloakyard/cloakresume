import {
  memo,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import type { PageFitSettings, ResumeData, TemplateId } from "../types.ts";
import type { PrimaryPalette } from "../utils/colors.ts";
import { PAPER_SIZES, type PaperSize } from "../utils/paperSize.ts";
import {
  coveredRequirements,
  fitBullets,
  orderedFitCuts,
  projectPageFit,
} from "../utils/pageFit.ts";
import { TEMPLATES } from "../templates/index.ts";
import { MeasuredPagesContext, PaperSizeContext } from "./PaginatedCanvas.tsx";
import { OptionsDialog } from "./OptionsDialog.tsx";

interface DocumentProps {
  resume: ResumeData;
  templateId: TemplateId;
  paperSize: PaperSize;
  palette: PrimaryPalette;
}
interface Props extends DocumentProps {
  onClose: () => void;
  jobDescription: string;
  onApply: (settings: PageFitSettings | undefined) => void;
}

interface Measurement {
  resume: ResumeData;
  templateId: TemplateId;
  paperSize: PaperSize;
  pages: number;
}
type Report = (result: Measurement) => void;

const Measure = memo(function Measure({
  resume,
  templateId,
  paperSize,
  palette,
  onReport,
}: DocumentProps & { onReport: Report }) {
  const Template = TEMPLATES[templateId].component;
  const { widthMm, heightMm } = PAPER_SIZES[paperSize];
  const report = useCallback(
    (pages: number) => onReport({ resume, templateId, paperSize, pages }),
    [resume, templateId, paperSize, onReport],
  );
  return (
    <div inert aria-hidden="true" className="resume-fit-measure" data-fit-measure="">
      <div
        className="resume-root"
        style={
          {
            width: widthMm + "mm",
            "--resume-page-w": widthMm + "mm",
            "--resume-page-h": heightMm + "mm",
          } as CSSProperties
        }
      >
        <MeasuredPagesContext.Provider value={report}>
          <PaperSizeContext.Provider value={paperSize}>
            <Suspense fallback={null}>
              <Template resume={resume} palette={palette} />
            </Suspense>
          </PaperSizeContext.Provider>
        </MeasuredPagesContext.Provider>
      </div>
    </div>
  );
});

function pagesLabel(count: number | undefined) {
  return count === undefined ? "Measuring…" : `${count} ${count === 1 ? "page" : "pages"}`;
}

const emptyPlan: PageFitSettings = { limit: 1, excluded: [], pinned: [] };

function planVersion({ limit, pinned, excluded }: PageFitSettings) {
  return JSON.stringify([limit, pinned, excluded]);
}

interface Search {
  order: string[];
  low: number;
  high: number;
  take: number;
  resume: ResumeData;
  posting: string;
}

export function PageFitDialog({
  resume,
  templateId,
  paperSize,
  palette,
  jobDescription,
  onApply,
  onClose,
}: Props) {
  const [open, setOpen] = useState(true);
  const close = () => setOpen(false);
  const bullets = useMemo(() => fitBullets(resume), [resume]);
  const savedPlan = resume.pageFit ?? emptyPlan;
  const version = useMemo(() => planVersion(savedPlan), [savedPlan]);
  const [openedVersion, setOpenedVersion] = useState(version);
  const savedChoicesChanged = openedVersion !== version;
  const [plan, setPlan] = useState<PageFitSettings>(savedPlan);
  const [undo, setUndo] = useState<PageFitSettings>();
  const [search, setSearch] = useState<Search>();
  const [message, setMessage] = useState("");
  const [fullSize, setFullSize] = useState<Measurement>();
  const [cutSize, setCutSize] = useState<Measurement>();
  const activeSearch =
    search?.resume === resume && search.posting === jobDescription ? search : undefined;
  const candidate = useMemo(
    () =>
      activeSearch
        ? {
            ...plan,
            excluded: [...plan.excluded, ...activeSearch.order.slice(0, activeSearch.take)],
          }
        : plan,
    [activeSearch, plan],
  );
  const projected = useMemo(() => projectPageFit(resume, candidate), [resume, candidate]);
  const current = (value: Measurement | undefined, doc: ResumeData) =>
    value?.resume === doc && value.templateId === templateId && value.paperSize === paperSize
      ? value.pages
      : undefined;
  const fullCount = current(fullSize, resume);
  const after = projected === resume ? fullCount : current(cutSize, projected);
  const baseline = useMemo(
    () => coveredRequirements(resume, jobDescription),
    [resume, jobDescription],
  );
  const preview = useMemo(() => projectPageFit(resume, plan), [resume, plan]);
  const retained = useMemo(
    () => new Set(coveredRequirements(preview, jobDescription)),
    [preview, jobDescription],
  );
  const lost = baseline.filter((r) => !retained.has(r));
  const validKeys = useMemo(() => new Set(bullets.map((b) => b.key)), [bullets]);
  const hidden = new Set(plan.excluded.filter((k) => validKeys.has(k)));
  const pinned = new Set(plan.pinned.filter((k) => validKeys.has(k)));

  function change(next: PageFitSettings) {
    setUndo(plan);
    setPlan(next);
    setMessage("");
    setSearch(undefined);
  }

  // The upper bound is measured first. Only a measured, successful set of cuts is offered.
  useEffect(() => {
    if (!activeSearch || after === undefined) return;
    const { order, take } = activeSearch;
    if (take === order.length && after > plan.limit) {
      setMessage(
        `Removing every unpinned bullet still leaves ${pagesLabel(after)}. Shorten other content, unpin bullets, or choose another template.`,
      );
      setSearch(undefined);
      return;
    }
    const low = after > plan.limit ? take : activeSearch.low;
    const high = after <= plan.limit ? take : activeSearch.high;
    if (high - low <= 1) {
      setUndo(plan);
      setPlan({ ...plan, excluded: [...plan.excluded, ...order.slice(0, high)] });
      setMessage(
        `Suggested ${high} ${high === 1 ? "cut" : "cuts"}. Review the selection before applying.`,
      );
      setSearch(undefined);
    } else setSearch({ ...activeSearch, low, high, take: Math.floor((low + high) / 2) });
  }, [activeSearch, after, plan]);

  function suggest() {
    const order = orderedFitCuts(resume, plan, jobDescription, bullets);
    if (!order.length) {
      setMessage(
        "Every remaining bullet is pinned or the draft has no removable bullets. Shorten other content or choose another template.",
      );
      return;
    }
    setMessage("");
    setSearch({
      order,
      low: 0,
      high: order.length,
      take: order.length,
      resume,
      posting: jobDescription,
    });
  }

  return (
    <OptionsDialog
      id="page-fit-dialog"
      open={open}
      onClose={close}
      onAfterClose={onClose}
      title="Fit to a page limit"
      closeLabel="Close page limit"
      footer={
        <>
          <button type="button" className="air-button" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="air-button air-button--primary"
            disabled={savedChoicesChanged || Boolean(activeSearch) || after === undefined}
            onClick={() => {
              const next = { ...plan, excluded: [...hidden], pinned: [...pinned] };
              setOpenedVersion(planVersion(next));
              onApply(next);
              close();
            }}
          >
            Apply
          </button>
        </>
      }
    >
      <div className="resume-fit-body">
        <p className="air-help">
          {TEMPLATES[templateId].name} · {PAPER_SIZES[paperSize].label}. Hidden bullets stay in your
          editable draft. Editing a hidden bullet includes its new wording.
        </p>
        {savedChoicesChanged && (
          <div className="resume-fit-body">
            <p role="alert" className="air-help">
              The saved page choices changed in another tab. Load those choices before applying
              further changes.
            </p>
            <button
              type="button"
              className="air-button"
              onClick={() => {
                setOpenedVersion(version);
                setUndo(undefined);
                setSearch(undefined);
                setMessage("");
                setPlan(savedPlan);
              }}
            >
              Load saved page choices
            </button>
          </div>
        )}
        <fieldset className="air-segments resume-fit-target">
          <legend className="sr-only">Page limit</legend>
          {([1, 2] as const).map((n) => (
            <label key={n} className="air-segment">
              <input
                type="radio"
                name="fit-page-limit"
                value={n}
                checked={plan.limit === n}
                onChange={() => change({ ...plan, limit: n })}
              />
              <span>
                {n} {n === 1 ? "page" : "pages"}
              </span>
            </label>
          ))}
        </fieldset>
        <p role="status" className="air-help" data-fit-count="">
          Full résumé <strong>{pagesLabel(fullCount)}</strong> ·{" "}
          {activeSearch ? (
            "Trying cuts…"
          ) : (
            <>
              With these cuts <strong>{pagesLabel(after)}</strong>
            </>
          )}
          {!activeSearch && after !== undefined && (
            <>
              {" "}
              ·{" "}
              {after <= plan.limit
                ? "Within limit"
                : `${after - plan.limit} ${after - plan.limit === 1 ? "page" : "pages"} over limit`}
            </>
          )}
        </p>
        <div className="resume-fit-actions">
          {activeSearch ? (
            <button type="button" className="air-button" onClick={() => setSearch(undefined)}>
              Cancel suggestion
            </button>
          ) : (
            <button
              type="button"
              className="air-button"
              onClick={suggest}
              disabled={after === undefined || after <= plan.limit}
            >
              Suggest cuts
            </button>
          )}
          {undo && (
            <button
              type="button"
              className="air-button air-button--quiet"
              onClick={() => {
                setPlan(undo);
                setUndo(undefined);
                setSearch(undefined);
                setMessage("");
              }}
            >
              Undo last change
            </button>
          )}
          {hidden.size > 0 && (
            <button
              type="button"
              className="air-button air-button--quiet"
              onClick={() => change({ ...plan, excluded: [] })}
            >
              Restore all bullets
            </button>
          )}
        </div>
        {message && (
          <p role="status" className="air-help" data-fit-message="">
            {message}
          </p>
        )}
        {jobDescription.trim() && (
          <details className="resume-fit-evidence" open={lost.length > 0 || undefined}>
            <summary>
              Job evidence · {baseline.length - lost.length} retained · {lost.length} lost
            </summary>
            {baseline.length === 0 ? (
              <p className="air-help">The full résumé has no confirmed matches for this posting.</p>
            ) : (
              <ul>
                {baseline.map((r) => (
                  <li key={r}>
                    {retained.has(r) ? "Retained" : "Lost"} · {r}
                  </li>
                ))}
              </ul>
            )}
          </details>
        )}
        {bullets.length ? (
          <fieldset className="resume-fit-bullets" disabled={Boolean(activeSearch)}>
            <legend>Choose bullets</legend>
            {bullets.map((b, i) => (
              <div key={b.key} className="resume-fit-bullet">
                <span className="air-label">{b.label}</span>
                <p id={`fit-bullet-${i}`}>{b.text}</p>
                <div className="resume-fit-actions">
                  <label className="air-check-label">
                    <input
                      className="air-check"
                      type="checkbox"
                      aria-describedby={`fit-bullet-${i}`}
                      checked={hidden.has(b.key)}
                      disabled={pinned.has(b.key)}
                      onChange={(e) =>
                        change({
                          ...plan,
                          excluded: e.target.checked
                            ? [...plan.excluded, b.key]
                            : plan.excluded.filter((k) => k !== b.key),
                        })
                      }
                    />
                    Hide<span className="sr-only"> bullet {i + 1}</span>
                  </label>
                  <label className="air-check-label">
                    <input
                      className="air-check"
                      type="checkbox"
                      aria-describedby={`fit-bullet-${i}`}
                      checked={pinned.has(b.key)}
                      onChange={(e) =>
                        change({
                          ...plan,
                          pinned: e.target.checked
                            ? [...plan.pinned, b.key]
                            : plan.pinned.filter((k) => k !== b.key),
                          excluded: plan.excluded.filter((k) => k !== b.key),
                        })
                      }
                    />
                    Pin<span className="sr-only"> bullet {i + 1}</span>
                  </label>
                </div>
              </div>
            ))}
          </fieldset>
        ) : (
          <p className="air-help">
            Experience, project and custom-section bullets will appear here when you add them.
          </p>
        )}
        <Measure
          resume={resume}
          templateId={templateId}
          paperSize={paperSize}
          palette={palette}
          onReport={setFullSize}
        />
        {projected !== resume && (
          <Measure
            resume={projected}
            templateId={templateId}
            paperSize={paperSize}
            palette={palette}
            onReport={setCutSize}
          />
        )}
      </div>
    </OptionsDialog>
  );
}
