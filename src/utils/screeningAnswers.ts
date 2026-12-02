import { uniqueDraftId, withDraftWrite } from "./drafts.ts";

export interface AnswerFields {
  question: string;
  answer: string;
  unit: "words" | "characters";
  limit: string;
}

export interface ScreeningAnswer extends AnswerFields {
  id: string;
  revision: string;
  draftKey: string;
  application: string;
  savedAt: string;
}

const prefix = "cloakresume:screening-answer:v1:";
export const emptyAnswer: AnswerFields = { question: "", answer: "", unit: "words", limit: "" };

export function isAnswerKey(key: string) {
  return key.startsWith(prefix);
}

function storedAnswer(key: string): ScreeningAnswer | undefined {
  const raw = localStorage.getItem(key);
  if (!raw) return;
  try {
    const item = JSON.parse(raw);
    if (
      item &&
      item.id === key.slice(prefix.length) &&
      typeof item.question === "string" &&
      typeof item.answer === "string" &&
      typeof item.application === "string" &&
      typeof item.draftKey === "string" &&
      typeof item.revision === "string" &&
      typeof item.savedAt === "string" &&
      (item.unit === "words" || item.unit === "characters") &&
      typeof item.limit === "string"
    )
      return item;
  } catch {
    // A damaged record belongs to its owner until they remove site data.
  }
}

export function listAnswers(): ScreeningAnswer[] {
  const list: ScreeningAnswer[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !isAnswerKey(key)) continue;
    const answer = storedAnswer(key);
    if (answer) list.push(answer);
  }
  return list.sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.id.localeCompare(b.id));
}

export async function saveAnswer(
  fields: AnswerFields,
  draftKey: string,
  application: string,
  original?: ScreeningAnswer,
) {
  if (!fields.question.trim() || !fields.answer.trim())
    throw new Error("Enter a question and an answer.");
  if (
    fields.limit &&
    (!/^\d+$/.test(fields.limit) ||
      !Number.isSafeInteger(Number(fields.limit)) ||
      Number(fields.limit) < 1)
  ) {
    throw new Error("Enter a positive whole number for the limit, or leave it blank.");
  }
  const updating = original?.draftKey === draftKey ? original : undefined;
  const id = updating?.id ?? uniqueDraftId();
  const key = prefix + id;
  const saved: ScreeningAnswer = {
    question: fields.question,
    answer: fields.answer,
    unit: fields.unit,
    limit: fields.limit,
    id,
    revision: uniqueDraftId(),
    draftKey,
    application,
    savedAt: new Date().toISOString(),
  };
  await withDraftWrite(key, () => {
    if (updating && storedAnswer(key)?.revision !== updating.revision) {
      throw new Error("This answer changed in another tab. Save a new version to keep your edits.");
    }
    localStorage.setItem(key, JSON.stringify(saved));
  });
  return saved;
}

export async function removeAnswer(original: ScreeningAnswer) {
  const key = prefix + original.id;
  await withDraftWrite(key, () => {
    if (storedAnswer(key)?.revision !== original.revision)
      throw new Error(
        "This answer changed in another tab. Reopen the latest version before removing it.",
      );
    localStorage.removeItem(key);
  });
}

const counters: Partial<Record<AnswerFields["unit"], Intl.Segmenter>> = {};
export function countAnswer(text: string, unit: AnswerFields["unit"]) {
  if (!text) return 0;
  const segmenter = (counters[unit] ??= new Intl.Segmenter(undefined, {
    granularity: unit === "words" ? "word" : "grapheme",
  }));
  let count = 0;
  for (const part of segmenter.segment(text)) if (unit === "characters" || part.isWordLike) count++;
  return count;
}
