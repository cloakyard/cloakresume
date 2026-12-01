export function BrandMark() {
  return (
    <picture style={{ display: "contents" }}>
      <source
        media="(prefers-color-scheme: dark)"
        srcSet={`${import.meta.env.BASE_URL}cloakresume-mark-dark.svg`}
      />
      <source
        media="(prefers-color-scheme: light)"
        srcSet={`${import.meta.env.BASE_URL}cloakresume-mark-light.svg`}
      />
      <img
        src={`${import.meta.env.BASE_URL}cloakresume-mark.svg`}
        alt=""
        className="air-page-mark"
        width="36"
        height="36"
      />
    </picture>
  );
}

/** Shared family mark; document branding is independent of application chrome. */
export function BrandLogo() {
  return (
    <a
      href={import.meta.env.BASE_URL}
      aria-label="CloakResume home"
      className="resume-editor-brand"
    >
      <BrandMark />
      <span translate="no">CloakResume</span>
    </a>
  );
}
