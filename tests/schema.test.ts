import { describe, expect, it } from "vitest";
import { BadModelResponseError, parseModelOutput, validateTranscript } from "@/lib/schema";

describe("validateTranscript", () => {
  it("rejects empty and whitespace-only text", () => {
    expect(validateTranscript("")).toMatchObject({ ok: false, code: "empty" });
    expect(validateTranscript("   \n\t ")).toMatchObject({ ok: false, code: "empty" });
  });

  it("rejects non-string input", () => {
    expect(validateTranscript(undefined)).toMatchObject({ ok: false, code: "invalid" });
  });

  it("rejects text over the limit", () => {
    expect(validateTranscript("а".repeat(30_001))).toMatchObject({ ok: false, code: "too_long" });
  });

  it("trims valid text", () => {
    expect(validateTranscript("  Аня подготовит макет  ")).toEqual({ ok: true, text: "Аня подготовит макет" });
  });
});

describe("parseModelOutput", () => {
  it("parses JSON wrapped in code fences", () => {
    const raw = '```json\n{"summary":"Решили.","tasks":[]}\n```';
    expect(parseModelOutput(raw)).toEqual({ summary: "Решили.", tasks: [] });
  });

  it("turns 'not stated' placeholders into null", () => {
    const result = parseModelOutput({
      summary: "Выпуск в пятницу.",
      tasks: [{ title: "подготовить макет", assignee: "Аня", deadline: "не указан", quote: "" }],
    });
    expect(result.tasks[0]).toEqual({ title: "подготовить макет", assignee: "Аня", deadline: null, quote: null });
  });

  it("drops tasks without a title and defaults missing tasks to []", () => {
    expect(parseModelOutput({ summary: "Ок.", tasks: [{ title: "  " }] }).tasks).toEqual([]);
    expect(parseModelOutput({ summary: "Ок." }).tasks).toEqual([]);
  });

  it("throws on invalid shape", () => {
    expect(() => parseModelOutput({ tasks: [] })).toThrow(BadModelResponseError);
    expect(() => parseModelOutput("not json")).toThrow(BadModelResponseError);
  });
});
