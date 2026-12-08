import "../styles/storyline.css";
import { useLayoutEffect, useRef, useState } from "react";
import { mountComposer } from "../../docs/air/composer.mjs";

const roles = [
  ["2024", "Fieldwork Studio"],
  ["2021", "Northline"],
  ["2018", "Arc Press"],
] as const;

export function Storyline() {
  const root = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(0);
  const [year, employer] = roles[selected];
  const variant = selected ? "-" + year : "";
  useLayoutEffect(() => {
    if (root.current) return mountComposer(root.current, 32, 1050);
  }, [selected]);

  return (
    <div className="resume-story" data-year={year}>
      <div ref={root} className="air-artwork air-composer">
        <picture>
          <source
            media="(prefers-color-scheme: dark)"
            srcSet={`${import.meta.env.BASE_URL}composer/cloakresume-opening${variant}-dark.webp`}
          />
          <img
            src={`${import.meta.env.BASE_URL}composer/cloakresume-opening${variant}-light.webp`}
            alt=""
            width="1200"
            height="900"
            fetchPriority="high"
          />
        </picture>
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
