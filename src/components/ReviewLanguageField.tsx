import { REVIEW_LANGUAGES } from "../utils/requirements.ts";
import { SelectField } from "./fields.tsx";

const labels = REVIEW_LANGUAGES.map(([, label]) => label);

export function ReviewLanguageField({
  language = "en-US",
  onChange,
}: {
  language?: string;
  onChange: (language: string) => void;
}) {
  return (
    <SelectField
      label="Document language"
      name="document-language"
      options={labels}
      value={REVIEW_LANGUAGES.find(([code]) => code === language)?.[1] ?? "Other language"}
      onChange={(label) =>
        onChange(REVIEW_LANGUAGES.find((option) => option[1] === label)?.[0] ?? "und")
      }
    />
  );
}
