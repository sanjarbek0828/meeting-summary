import { z } from "zod";

export const MAX_TRANSCRIPT_LENGTH = 30_000;

/** Values a model sometimes uses instead of null when something was not said. */
const EMPTY_MARKERS = /^(null|none|n\/a|нет|не указан[оаы]?|не назван[оаы]?|неизвестно|—|-)$/i;

const optionalText = z
  .union([z.string(), z.null()])
  .optional()
  .transform((value) => {
    const trimmed = (value ?? "").trim();
    return trimmed && !EMPTY_MARKERS.test(trimmed) ? trimmed : null;
  });

export const taskSchema = z.object({
  title: z.string().trim(),
  assignee: optionalText,
  deadline: optionalText,
  quote: optionalText,
});

export const meetingSummarySchema = z.object({
  summary: z.string().trim().min(1),
  tasks: z
    .array(taskSchema)
    .default([])
    .transform((tasks) => tasks.filter((task) => task.title.length > 0)),
});

export type MeetingSummary = z.output<typeof meetingSummarySchema>;
export type MeetingTask = MeetingSummary["tasks"][number];

export class BadModelResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BadModelResponseError";
  }
}

/**
 * Accepts either an object (Anthropic tool input) or a JSON string
 * (OpenAI-compatible JSON mode, sometimes wrapped in ``` fences).
 */
export function parseModelOutput(raw: unknown): MeetingSummary {
  let data: unknown = raw;

  if (typeof raw === "string") {
    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "");
    try {
      data = JSON.parse(cleaned);
    } catch {
      throw new BadModelResponseError("Model output is not valid JSON");
    }
  }

  const parsed = meetingSummarySchema.safeParse(data);
  if (!parsed.success) {
    throw new BadModelResponseError(
      `Model output does not match the schema: ${parsed.error.issues
        .map((issue) => issue.path.join(".") || "root")
        .join(", ")}`,
    );
  }
  return parsed.data;
}

export type TranscriptValidation =
  | { ok: true; text: string }
  | { ok: false; code: "empty" | "too_long" | "invalid"; message: string };

export function validateTranscript(input: unknown): TranscriptValidation {
  if (typeof input !== "string") {
    return {
      ok: false,
      code: "invalid",
      message: "Передайте текст встречи в поле text.",
    };
  }

  const text = input.trim();
  if (!text) {
    return {
      ok: false,
      code: "empty",
      message: "Вставьте текст встречи — без него нечего обрабатывать.",
    };
  }

  if (text.length > MAX_TRANSCRIPT_LENGTH) {
    return {
      ok: false,
      code: "too_long",
      message: `Текст длиннее ${MAX_TRANSCRIPT_LENGTH.toLocaleString("ru-RU")} символов. Сократите его или разбейте встречу на части.`,
    };
  }

  return { ok: true, text };
}
