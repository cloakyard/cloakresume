/** The same illustrative résumé as a printable copy and an editable document. */
export function ExportCopies() {
  return (
    <svg className="resume-copy-study" viewBox="0 0 284 156" aria-hidden="true" focusable="false">
      <g transform="rotate(-6 84 78)">
        <g data-export-copy="pdf">
          <use href="#resume-glass-leaf" x="24" y="7" width="113" height="140" />
          <text x="44" y="39">
            PDF
          </text>
          <g className="resume-copy-etch">
            <path d="M44 48h71" opacity=".62" />
            <path d="M48 64v52m0-51h9m-9 25h9m-9 26h9" />
            <g fill="var(--air-light-cloakresume)">
              <circle cx="48" cy="64" r="3.5" />
              <circle cx="48" cy="90" r="3.5" />
              <circle cx="48" cy="116" r="3.5" />
            </g>
            <path d="M63 64h43m-43 7h32m-32 19h45m-45 7h29m-29 19h35m-35 7h25" />
          </g>
        </g>
      </g>
      <g transform="rotate(5 195 83)">
        <g data-export-copy="json">
          <use href="#resume-glass-leaf" x="142" y="13" width="113" height="140" />
          <text x="161" y="45">
            JSON
          </text>
          <g className="resume-copy-etch">
            <path d="M161 53h73" opacity=".62" />
            <path d="M174 66h-3q-4 0-4 4v16q0 6-6 6 6 0 6 6v17q0 4 4 4h3m51-53h3q4 0 4 4v16q0 6 6 6-6 0-6 6v17q0 4-4 4h-3" />
            <path d="M180 76h12m5 0h14m-25 9h30m-36 13h11m7 0h12m-24 9h28" />
          </g>
        </g>
      </g>
    </svg>
  );
}
