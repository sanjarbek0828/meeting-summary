import { describe, expect, it } from "vitest";
import { LlmError, resolveProvider, summarizeTranscript } from "@/lib/llm";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("resolveProvider", () => {
  it("picks the first available key", () => {
    expect(resolveProvider({ DEEPSEEK_API_KEY: "d" })).toMatchObject({ provider: "deepseek", model: "deepseek-v4-pro" });
    expect(resolveProvider({ ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" }).provider).toBe("anthropic");
  });

  it("honours LLM_PROVIDER and LLM_MODEL", () => {
    expect(
      resolveProvider({ LLM_PROVIDER: "openai", OPENAI_API_KEY: "o", ANTHROPIC_API_KEY: "a", LLM_MODEL: "x" }),
    ).toMatchObject({ provider: "openai", model: "x" });
  });

  it("fails clearly without keys", () => {
    expect(() => resolveProvider({})).toThrow(LlmError);
  });
});

describe("summarizeTranscript", () => {
  it("reads the forced tool call from Anthropic", async () => {
    let sentBody: Record<string, unknown> = {};
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      sentBody = JSON.parse(String(init.body));
      return jsonResponse({
        content: [
          {
            type: "tool_use",
            name: "save_meeting_summary",
            input: {
              summary: "Выпуск в пятницу.",
              tasks: [{ title: "подготовить макет", assignee: "Аня", deadline: null, quote: "Аня подготовит макет" }],
            },
          },
        ],
      });
    }) as unknown as typeof fetch;

    const result = await summarizeTranscript("Аня подготовит макет", { env: { ANTHROPIC_API_KEY: "k" }, fetchImpl });
    expect(sentBody.tool_choice).toEqual({ type: "tool", name: "save_meeting_summary" });
    expect(result.tasks[0].assignee).toBe("Аня");
  });

  it("parses JSON mode from OpenAI-compatible providers", async () => {
    const fetchImpl = (async () =>
      jsonResponse({ choices: [{ message: { content: '{"summary":"Задач нет.","tasks":[]}' } }] })) as unknown as typeof fetch;
    const result = await summarizeTranscript("Поговорили", { env: { DEEPSEEK_API_KEY: "k" }, fetchImpl });
    expect(result).toEqual({ summary: "Задач нет.", tasks: [] });
  });

  it("parses JSON mode from Gemini", async () => {
    let url = "";
    let headers: Record<string, string> = {};
    const fetchImpl = (async (u: string, init: RequestInit) => {
      url = u;
      headers = init.headers as Record<string, string>;
      return jsonResponse({
        candidates: [{ content: { parts: [{ text: '{"summary":"Решили.","tasks":[{"title":"проверить форму","assignee":"Борис","deadline":null,"quote":"Борис проверит форму"}]}' }] } }],
      });
    }) as unknown as typeof fetch;
    const result = await summarizeTranscript("Борис проверит форму", { env: { GEMINI_API_KEY: "g" }, fetchImpl });
    expect(url).toContain("/models/gemini-3.5-flash-lite:generateContent");
    expect(headers["x-goog-api-key"]).toBe("g");
    expect(result.tasks[0].assignee).toBe("Борис");
  });

  it("sends a low thinking level to Gemini", async () => {
    let body: { generationConfig?: { thinkingConfig?: { thinkingLevel?: string } } } = {};
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      body = JSON.parse(init.body as string);
      return jsonResponse({ candidates: [{ content: { parts: [{ text: '{"summary":"Ок.","tasks":[]}' }] } }] });
    }) as unknown as typeof fetch;
    await summarizeTranscript("Текст", { env: { GEMINI_API_KEY: "g" }, fetchImpl });
    expect(body.generationConfig?.thinkingConfig?.thinkingLevel).toBe("low");
  });

  it("retries Gemini 503 and then succeeds", async () => {
    let calls = 0;
    const urls: string[] = [];
    const fetchImpl = (async (u: string) => {
      urls.push(u);
      calls += 1;
      if (calls < 3) return jsonResponse({ error: { code: 503, status: "UNAVAILABLE" } }, 503);
      return jsonResponse({ candidates: [{ content: { parts: [{ text: '{"summary":"Ок.","tasks":[]}' }] } }] });
    }) as unknown as typeof fetch;
    const result = await summarizeTranscript("Текст", { env: { GEMINI_API_KEY: "g" }, fetchImpl, retryDelayMs: 0 });
    expect(calls).toBe(3);
    expect(urls[2]).toContain("gemini-3.1-flash-lite");
    expect(result.summary).toBe("Ок.");
  });

  it("gives up after three Gemini attempts", async () => {
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return jsonResponse({ error: { code: 503 } }, 503);
    }) as unknown as typeof fetch;
    await expect(
      summarizeTranscript("Текст", { env: { GEMINI_API_KEY: "g" }, fetchImpl, retryDelayMs: 0 }),
    ).rejects.toMatchObject({ code: "provider_error" });
    expect(calls).toBe(3);
  });

  it("reports provider HTTP errors", async () => {
    const fetchImpl = (async () => jsonResponse({ error: "bad key" }, 401)) as unknown as typeof fetch;
    await expect(
      summarizeTranscript("Текст", { env: { OPENAI_API_KEY: "k" }, fetchImpl }),
    ).rejects.toMatchObject({ code: "provider_error" });
  });

  it("times out", async () => {
    const fetchImpl = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })) as unknown as typeof fetch;
    await expect(
      summarizeTranscript("Текст", { env: { OPENAI_API_KEY: "k" }, fetchImpl, timeoutMs: 20 }),
    ).rejects.toMatchObject({ code: "timeout" });
  });
});
