import { useId, useRef, useState } from "react";
import { FileUp, FolderOpen } from "lucide-react";

export function SavedFileDrop({
  onLoadFile,
  loading,
}: {
  onLoadFile: (file: File) => void;
  loading: boolean;
}) {
  const hintId = useId();
  const picker = useRef<HTMLInputElement>(null);
  const browse = useRef<HTMLButtonElement>(null);
  const dragDepth = useRef(0);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");

  function open(files: File[]) {
    if (loading || !files.length) return;
    const [file] = files;
    if (files.length > 1) return setError("Choose one saved résumé at a time.");
    if (!file.size) return setError("This file is empty. Choose a saved CloakResume JSON file.");
    if (!file.name.toLowerCase().endsWith(".json") && file.type !== "application/json")
      return setError("Choose a CloakResume file saved as JSON.");
    setError("");
    browse.current?.focus({ preventScroll: true });
    onLoadFile(file);
  }

  return (
    <div
      className="air-file-drop resume-file-drop"
      data-dragging={(!loading && over) || undefined}
      onDragEnter={(event) => {
        if (loading || !event.dataTransfer.types.includes("Files")) return;
        dragDepth.current++;
        setOver(true);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = loading ? "none" : "copy";
        if (!loading) setOver(true);
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setOver(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
        dragDepth.current = 0;
        setOver(false);
        open(Array.from(event.dataTransfer.files));
      }}
    >
      <FileUp aria-hidden="true" />
      <h3>{over && !loading ? "Release to open" : "Drop a saved résumé"}</h3>
      <p id={hintId}>One CloakResume JSON file · Opens on your device</p>
      <button
        ref={browse}
        type="button"
        className="air-button"
        disabled={loading}
        aria-busy={loading}
        aria-describedby={error ? `${hintId} ${hintId}-error` : hintId}
        onClick={(event) => {
          event.currentTarget.focus();
          picker.current?.click();
        }}
      >
        <FolderOpen aria-hidden="true" />
        <span className="air-action-labels">
          <span data-active={!loading || undefined} aria-hidden={loading}>
            Open backup
          </span>
          <span data-active={loading || undefined} aria-hidden={!loading}>
            Opening file…
          </span>
        </span>
      </button>
      <input
        ref={picker}
        className="hidden"
        type="file"
        name="resume-file"
        accept=".json,application/json"
        aria-label="Choose a saved CloakResume JSON file"
        disabled={loading}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          open(files);
        }}
      />
      {error && (
        <p role="alert" id={`${hintId}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}
