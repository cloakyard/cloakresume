import { useRef, type ReactNode, type RefObject } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { BrandMark } from "./BrandLogo";
const GITHUB_URL = "https://github.com/cloakyard/cloakresume";
export function PublicShell({
  children,
  privacyPage,
  mainRef,
  navigate,
  menuRef,
}: {
  children: ReactNode;
  privacyPage: boolean;
  navigate?: React.MouseEventHandler<HTMLAnchorElement>;
  mainRef?: RefObject<HTMLElement | null>;
  menuRef?: RefObject<HTMLDetailsElement | null>;
}) {
  const fallbackMenu = useRef<HTMLDetailsElement>(null);
  const menu = menuRef ?? fallbackMenu;
  const navigation = (
    <>
      <a href={privacyPage ? `${import.meta.env.BASE_URL}#start` : "#start"} onClick={navigate}>
        Get started
      </a>
      <a
        href={privacyPage ? `${import.meta.env.BASE_URL}#features` : "#features"}
        onClick={navigate}
      >
        Features
      </a>
      <a href={privacyPage ? `${import.meta.env.BASE_URL}#privacy` : "#privacy"} onClick={navigate}>
        Privacy
      </a>
      <a href={GITHUB_URL} target="_blank" rel="noreferrer">
        Source <ArrowUpRight aria-hidden="true" />
      </a>
    </>
  );

  return (
    <div className="resume-site air-safe-frame">
      <a
        className="air-page-skip air-button air-button--primary"
        href="#main-content"
        onClick={navigate}
      >
        Skip to content
      </a>
      <header className="air-page-header resume-header resume-frame">
        <a
          className="air-page-brand resume-brand"
          href={import.meta.env.BASE_URL}
          aria-label="CloakResume home"
        >
          <BrandMark />
          <span translate="no">CloakResume</span>
        </a>
        <nav className="air-page-nav resume-nav" aria-label="Primary navigation">
          {navigation}
        </nav>
        <details className="resume-menu" ref={menu}>
          <summary className="air-button air-button--quiet">
            Menu <ChevronDown aria-hidden="true" />
          </summary>
          <nav
            className="air-page-nav"
            aria-label="Primary navigation"
            onClick={(event) => {
              if ((event.target as Element).closest("a") && menu.current?.open) {
                menu.current.open = false;
                menu.current.querySelector("summary")?.focus({ preventScroll: true });
              }
            }}
          >
            {navigation}
          </nav>
        </details>
      </header>
      <main
        ref={mainRef}
        id="main-content"
        tabIndex={-1}
        className={privacyPage ? "resume-frame" : undefined}
      >
        {children}
      </main>
      <footer className="air-page-footer resume-footer resume-frame">
        <p className="air-page-identity">
          <span translate="no">CloakResume v{__APP_VERSION__}</span>
          <span>
            Built by{" "}
            <a href="https://github.com/sumitsahoo" target="_blank" rel="noreferrer">
              Sumit Sahoo
            </a>
          </span>
        </p>
        <nav aria-label="Footer navigation">
          <a
            href={`${import.meta.env.BASE_URL}privacy/`}
            aria-current={privacyPage ? "page" : undefined}
          >
            Privacy
          </a>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">
            Source <ArrowUpRight aria-hidden="true" />
          </a>
          <a href={`${GITHUB_URL}/blob/main/LICENSE`} target="_blank" rel="noreferrer">
            MIT license <ArrowUpRight aria-hidden="true" />
          </a>
          <a href="https://cloakyard.com" target="_blank" rel="noreferrer">
            Cloakyard <ArrowUpRight aria-hidden="true" />
          </a>
          <a href="https://ko-fi.com/sumitsahoo21" target="_blank" rel="noopener noreferrer">
            Buy me a coffee <ArrowUpRight aria-hidden="true" />
          </a>
        </nav>
      </footer>
    </div>
  );
}
