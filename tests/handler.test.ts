import { describe, expect, it, vi } from "vitest";
import { createSummarizeHandler } from "@/lib/handler";
import { LlmError } from "@/lib/llm";

const post = (body: unknown) =>
  new Request("http://localhost/api/summarize", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("POST /api/summarize", () => {
  it("does not call the model for empty text", async () => {
    const summarize = vi.fn();
    const response = await createSummarizeHandler(summarize)(post({ text: "   " }));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("empty");
    expect(summarize).not.toHaveBeenCalled();
  });

  it("returns 400 for malformed JSON", async () => {
    const response = await createSummarizeHandler(vi.fn())(post("{oops"));
    expect(response.status).toBe(400);
  });

  it("returns the summary", async () => {
    const result = { summary: "Решили выпустить версию в пятницу.", tasks: [] };
    const response = await createSummarizeHandler(async () => result)(post({ text: "Встреча" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(result);
  });

  it("maps model errors to readable messages", async () => {
    const handler = createSummarizeHandler(async () => {
      throw new LlmError("timeout", "slow");
    });
    const response = await handler(post({ text: "Встреча" }));
    expect(response.status).toBe(504);
    expect((await response.json()).error.message).toMatch(/не ответила вовремя/);
  });
});
