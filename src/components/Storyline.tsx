import "../styles/storyline.css";
import { useLayoutEffect, useRef, useState } from "react";
import { mountAirArtwork } from "../../docs/air/artwork.mjs";
import careerFile from "../artwork/career-file.svg?raw";

const drawing = { __html: careerFile };
const roles = [
  ["2024", "Fieldwork Studio"],
  ["2021", "Northline"],
  ["2018", "Arc Press"],
] as const;

export function Storyline() {
  const root = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(0);
  const [year, employer] = roles[selected];
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    const stage = element.querySelector<HTMLElement>(".resume-story-stage")!;
    let playbackWidth: number | undefined;
    const artwork = mountAirArtwork(element, {
      settle() {}, // The paper rests inside its sleeve in the authored SVG.
      run: (animate) => {
        // The lifecycle starts playback after the page stylesheet has loaded.
        playbackWidth = stage.clientWidth;
        return animate([
          {
            element: stage.querySelector(".career-inserts")!,
            keyframes: [{ transform: "translateY(-10px)" }, { transform: "none" }],
            options: {
              duration: 1050,
              easing: getComputedStyle(element).getPropertyValue("--air-ease-in-out").trim(),
            },
          },
        ]);
      },
    });
    const resize =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(() => {
            if (playbackWidth !== undefined && stage.clientWidth !== playbackWidth) {
              playbackWidth = undefined;
              artwork.finish();
            }
          })
        : undefined;
    resize?.observe(stage);
    return () => {
      resize?.disconnect();
      artwork.destroy();
    };
  }, []);

  return (
    <div className="resume-story" ref={root} data-year={year}>
      <div className="air-artwork">
        <div className="resume-story-stage" aria-hidden="true" dangerouslySetInnerHTML={drawing} />
        <button
          className="air-artwork-replay"
          type="button"
          aria-label="Replay CloakResume animation"
          hidden
        />
      </div>
      <div className="resume-story-caption">
        <span aria-live="polite">
          {year} · {employer}
        </span>
        <button
          type="button"
          onClick={() => setSelected((current) => (current + 1) % roles.length)}
        >
          {selected === 2 ? "Latest role" : "Previous role"}
        </button>
      </div>
    </div>
  );
}
