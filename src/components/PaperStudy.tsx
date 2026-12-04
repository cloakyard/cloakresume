import { useState } from "react";
import editorialCopy from "../artwork/application-copy-1.svg";
import researchCopy from "../artwork/application-copy-0.svg";
import alternateProof from "../artwork/type-proof-1.svg";
import originalProof from "../artwork/type-proof-0.svg";

const studies = {
  proof: [
    [
      originalProof,
      "Résumé with a portfolio heading and margin ruler",
      "Preview the second layout",
    ],
    [alternateProof, "A second type layout with the same experience", "Preview the first layout"],
  ],
  application: [
    [
      researchCopy,
      "Field research application beside the base résumé",
      "Preview an editorial application",
    ],
    [
      editorialCopy,
      "Editorial design application beside the base résumé",
      "Preview a research application",
    ],
  ],
} as const;

export function PaperStudy({ kind }: { kind: keyof typeof studies }) {
  const [alternate, setAlternate] = useState(false);
  const [src, description, label] = studies[kind][alternate ? 1 : 0];
  return (
    <figure className="resume-paper-study">
      <img src={src} alt={description} loading="lazy" />
      <figcaption>
        <button type="button" onClick={() => setAlternate(!alternate)}>
          {label}
        </button>
      </figcaption>
    </figure>
  );
}
