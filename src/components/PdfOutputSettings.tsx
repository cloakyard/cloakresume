import { useId, type Ref } from "react";
import type { CompressionLevel } from "../utils/pdfExport.ts";

export interface PdfSettings {
  grayscale: boolean;
  compress: boolean;
  level: CompressionLevel;
}

export const defaultPdfSettings: PdfSettings = {
  grayscale: false,
  compress: false,
  level: "balanced",
};

export function PdfOutputSettings({
  value,
  onChange,
  grayscaleSwitch,
  disabled,
}: {
  value: PdfSettings;
  onChange: (next: PdfSettings) => void;
  grayscaleSwitch?: Ref<HTMLInputElement>;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <>
      <label className="air-switch-row">
        <span>
          Grayscale
          <small id={id + "-gray"}>Convert photos, logos and text to shades of gray.</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="air-switch"
          disabled={disabled}
          ref={grayscaleSwitch}
          aria-label="Grayscale"
          aria-describedby={id + "-gray"}
          checked={value.grayscale}
          onChange={(e) => onChange({ ...value, grayscale: e.target.checked })}
        />
      </label>
      <label className="air-switch-row">
        <span>
          Compress PDF
          <small id={id + "-compress"}>Reduce file size for uploads with a size limit.</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          className="air-switch"
          disabled={disabled}
          aria-label="Compress PDF"
          aria-describedby={id + "-compress"}
          checked={value.compress}
          onChange={(e) => onChange({ ...value, compress: e.target.checked })}
        />
      </label>
      {value.compress && (
        <label className="cr-field">
          <span className="air-label">Compression level</span>
          <select
            className="air-field"
            disabled={disabled}
            value={value.level}
            onChange={(e) => onChange({ ...value, level: e.target.value as CompressionLevel })}
          >
            <option value="light">Light · more detail</option>
            <option value="balanced">Balanced</option>
            <option value="strong">Strong · less detail</option>
          </select>
        </label>
      )}
    </>
  );
}
