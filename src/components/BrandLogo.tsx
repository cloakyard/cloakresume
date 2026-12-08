export function BrandMark() {
  return (
    <picture className="shrink-0">
      <source
        media="(prefers-color-scheme: dark)"
        srcSet={`${import.meta.env.BASE_URL}composer/cloakresume-dark.webp`}
      />
      <source
        media="(prefers-color-scheme: light)"
        srcSet={`${import.meta.env.BASE_URL}composer/cloakresume-light.webp`}
      />
      <img
        src={`${import.meta.env.BASE_URL}composer/cloakresume-light.webp`}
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
