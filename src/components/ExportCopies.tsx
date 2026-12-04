import copies from "../artwork/export-copies.svg?raw";

const drawing = { __html: copies };

export function ExportCopies() {
  return <div className="resume-copy-study" aria-hidden="true" dangerouslySetInnerHTML={drawing} />;
}
