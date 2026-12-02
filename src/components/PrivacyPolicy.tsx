import { PrivacyPage, type PrivacySection } from "../../docs/air/privacy.tsx";
const REPO_URL = "https://github.com/cloakyard/cloakresume";
const CLOAKYARD_URL = "https://cloakyard.com";
export const PRIVACY_DATE = "2026-12-02";
export const PRIVACY_LEAD =
  "Your résumé and target job description stay on your device. App and language assets may download when needed.";
export const privacySections: PrivacySection[] = [
  {
    id: "local-processing",
    title: "Your résumé stays on your device",
    body: (
      <>
        <p>
          Editing, template selection, ATS analysis, spelling and grammar checks, and PDF export run
          inside this browser tab. Your résumé bytes, target job description, document metadata, and
          edits are not sent to a CloakResume upload service because no file-upload route exists.
        </p>
        <p>
          Results are created in browser memory and offered back to you as a PDF or a versioned{" "}
          <code>.cloakresume.json</code> browser download.
        </p>
      </>
    ),
  },
  {
    id: "local-draft",
    title: "Your working draft remains local",
    body: (
      <>
        <p>
          This browser stores your base résumé and any application copies you create. Each draft
          includes its job description, review language, linked evidence, template, colour and paper
          size. Screening questions and answers are stored separately in this browser. Your résumé
          files do not include the answer bank. The editor remembers which draft you opened.
        </p>
        <p>
          Clearing this site’s data in your browser removes local drafts and screening answers. Save
          a JSON file first to keep a copy. When you choose to copy a role, education entry, or
          screening answer, its text goes to your device’s clipboard.
        </p>
      </>
    ),
  },
  {
    id: "data-tracking",
    title: "No accounts, advertising, or analytics",
    body: (
      <>
        <p>
          CloakResume has no accounts, advertising, analytics, or tracking cookies. Names, contact
          details, and other information you enter belong to your local résumé; they are not sent to
          the CloakResume project.
        </p>
        <ul>
          <li>No account or profile database</li>
          <li>No résumé-content telemetry</li>
          <li>No advertising identifiers or behavioural tracking</li>
          <li>Local drafts and cached app assets are not tracking cookies</li>
        </ul>
      </>
    ),
  },
  {
    id: "network-requests",
    title: "Static assets can use the network",
    body: (
      <>
        <p>
          The browser can download CloakResume’s code, fonts, and local language-tooling assets when
          the app needs them. A Service Worker may cache those static assets for later use. Résumé
          content and job-description text are not attached to those requests.
        </p>
        <p>
          The application is hosted as a static site. The hosting provider may retain standard
          access logs—such as IP address, requested path, and timestamp—for security and operations
          under its own privacy policy. Those requests do not contain résumé content.
        </p>
      </>
    ),
  },
  {
    id: "source-rights",
    title: "The implementation is inspectable",
    body: (
      <>
        <p>
          Inspect the source at <PolicyLink href={REPO_URL}>CloakResume on GitHub</PolicyLink>.
          CloakResume is part of <PolicyLink href={CLOAKYARD_URL}>Cloakyard</PolicyLink>, a family
          of privacy-focused open-source tools by Sumit Sahoo.
        </p>
        <p>
          Because CloakResume does not collect personal data, there is nothing for us to disclose,
          correct, or delete on your behalf. Ask a policy question through{" "}
          <PolicyLink href={`${REPO_URL}/issues`}>GitHub Issues</PolicyLink>.
        </p>
      </>
    ),
  },
  {
    id: "revisions",
    title: "Policy revisions remain visible",
    body: (
      <>
        <p>
          If this policy changes, the revised version and date will appear in this document. The
          privacy architecture—local processing, no required account, and no product
          analytics—remains the product contract.
        </p>
      </>
    ),
  },
];
export function PrivacyPolicy() {
  return (
    <PrivacyPage
      product="CloakResume"
      home={import.meta.env.BASE_URL}
      date={PRIVACY_DATE}
      lead={PRIVACY_LEAD}
      sections={privacySections}
    />
  );
}
function PolicyLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}
