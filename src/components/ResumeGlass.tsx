/** The directory’s photographic plate and a clear field for the product’s own engravings. */
export function ResumeGlassDefinitions() {
  return (
    <svg width="0" height="0" className="resume-glass-defs" aria-hidden="true" focusable="false">
      <defs>
        <filter
          id="resume-glass-pigment"
          x="0"
          y="0"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feColorMatrix
            type="matrix"
            values=".2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 0 0 0 0 1"
          />
          <feComponentTransfer result="engraving">
            <feFuncR type="table" tableValues={toneCurve} />
            <feFuncG type="table" tableValues={toneCurve} />
            <feFuncB type="table" tableValues={toneCurve} />
          </feComponentTransfer>
          <feFlood floodColor="var(--resume-glass-pigment)" result="pigment" />
          <feBlend in="engraving" in2="pigment" mode="hard-light" />
          <feComposite in2="SourceAlpha" operator="in" />
        </filter>
        <symbol id="resume-glass-leaf" viewBox="0 0 255 408" preserveAspectRatio="none">
          <image
            href={`${import.meta.env.BASE_URL}glass/resume-blank.webp`}
            width="255"
            height="408"
            filter="url(#resume-glass-pigment)"
          />
          <path
            d="M24 73l-1-24q-1-25 22-26l39-1m105 359 19-1q20-1 21-21l1-23"
            fill="none"
            stroke="var(--air-light-cloakresume)"
            strokeWidth="2"
            strokeOpacity=".43"
            strokeLinecap="round"
          />
        </symbol>
      </defs>
    </svg>
  );
}

const toneCurve = "0 .08 .14 .2 .27 .34 .41 .5 .575 .74 .985";
