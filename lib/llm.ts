import {
  BadModelResponseError,
  parseModelOutput,
  type MeetingSummary,
} from "./schema";
import {
  JSON_MODE_INSTRUCTIONS,
  SUMMARY_JSON_SCHEMA,
  SUMMARY_TOOL_NAME,
  SYSTEM_PROMPT,
  buildUserMessage,
} from "./prompt";

export type Provider = "anthropic" | "openai" | "deepseek" | "gemini" | "mock";

export type LlmErrorCode =
  | "not_configured"
  | "provider_error"
  | "bad_response"
  | "timeout";

export class LlmError extends Error {
  constructor(
    public readonly code: LlmErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

type Env = Record<string, string | undefined>;

const DEFAULT_MODELS: Record<Exclude<Provider, "mock">, string> = {
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-6.2-astra",
  deepseek: "deepseek-v4-pro",
  gemini: "gemini-3.5-flash-lite",
};

const KEY_NAMES: Record<Exclude<Provider, "mock">, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  gemini: "GEMINI_API_KEY",
};

export interface ProviderConfig {
  provider: Provider;
  model: string;
  apiKey: string;
}

/**
 * Uses LLM_PROVIDER when set; otherwise the first provider that has a key,
 * in the order Anthropic → OpenAI → DeepSeek → Gemini.
 */
export function resolveProvider(env: Env = process.env): ProviderConfig {
  const requested = env.LLM_PROVIDER?.trim().toLowerCase() as Provider | undefined;

  if (requested === "mock") {
    return { provider: "mock", model: "mock", apiKey: "" };
  }

  const candidates = requested
    ? [requested]
    : (Object.keys(KEY_NAMES) as Exclude<Provider, "mock">[]);

  for (const provider of candidates) {
    if (!(provider in KEY_NAMES)) {
      throw new LlmError(
        "not_configured",
        `Unknown LLM_PROVIDER "${requested}". Use anthropic, openai, deepseek, gemini or mock.`,
      );
    }
    const key = env[KEY_NAMES[provider as Exclude<Provider, "mock">]]?.trim();
    if (key) {
      return {
        provider,
        model: env.LLM_MODEL?.trim() || DEFAULT_MODELS[provider as Exclude<Provider, "mock">],
        apiKey: key,
      };
    }
  }

  throw new LlmError(
    "not_configured",
    requested
      ? `${KEY_NAMES[requested as Exclude<Provider, "mock">]} is not set`
      : "No LLM API key is set (ANTHROPIC_API_KEY, OPENAI_API_KEY, DEEPSEEK_API_KEY or GEMINI_API_KEY)",
  );
}

interface SummarizeOptions {
  env?: Env;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Base pause between Gemini retries; tests set it to 0. */
  retryDelayMs?: number;
}

export async function summarizeTranscript(
  transcript: string,
  { env = process.env, fetchImpl = fetch, timeoutMs = 50_000, retryDelayMs }: SummarizeOptions = {},
): Promise<MeetingSummary> {
  const config = resolveProvider(env);

  if (config.provider === "mock") {
    return mockSummary(transcript);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const raw =
      config.provider === "anthropic"
        ? await callAnthropic(transcript, config, fetchImpl, controller.signal)
        : config.provider === "gemini"
          ? await callGemini(transcript, config, fetchImpl, controller.signal, retryDelayMs)
          : await callOpenAiCompatible(transcript, config, fetchImpl, controller.signal);
    return parseModelOutput(raw);
  } catch (error) {
    if (error instanceof LlmError) throw error;
    if (error instanceof BadModelResponseError) {
      throw new LlmError("bad_response", error.message);
    }
    if (controller.signal.aborted) {
      throw new LlmError("timeout", `No response from ${config.provider} in ${timeoutMs} ms`);
    }
    throw new LlmError("provider_error", (error as Error).message);
  } finally {
    clearTimeout(timer);
  }
}

async function callAnthropic(
  transcript: string,
  { model, apiKey }: ProviderConfig,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await fetchImpl("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      tools: [
        {
          name: SUMMARY_TOOL_NAME,
          description: "Сохранить резюме встречи и список задач.",
          input_schema: SUMMARY_JSON_SCHEMA,
        },
      ],
      // Forcing the tool call makes the model return structured data instead of prose.
      tool_choice: { type: "tool", name: SUMMARY_TOOL_NAME },
      messages: [{ role: "user", content: buildUserMessage(transcript) }],
    }),
  });

  if (!response.ok) {
    throw new LlmError(
      "provider_error",
      `Anthropic responded ${response.status}: ${(await response.text()).slice(0, 300)}`,
    );
  }

  const data = (await response.json()) as {
    content?: Array<{ type: string; name?: string; input?: unknown }>;
  };
  const toolUse = data.content?.find(
    (block) => block.type === "tool_use" && block.name === SUMMARY_TOOL_NAME,
  );
  if (!toolUse) {
    throw new LlmError("bad_response", "Anthropic response has no tool_use block");
  }
  return toolUse.input;
}

async function callOpenAiCompatible(
  transcript: string,
  { provider, model, apiKey }: ProviderConfig,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<unknown> {
  const baseUrl =
    provider === "deepseek" ? "https://api.deepseek.com" : "https://api.openai.com/v1";

  const response = await fetchImpl(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `${SYSTEM_PROMPT}\n\n${JSON_MODE_INSTRUCTIONS}` },
        { role: "user", content: buildUserMessage(transcript) },
      ],
    }),
  });

  if (!response.ok) {
    throw new LlmError(
      "provider_error",
      `${provider} responded ${response.status}: ${(await response.text()).slice(0, 300)}`,
    );
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | null } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new LlmError("bad_response", `${provider} response has no message content`);
  }
  return content;
}

// Used for the last attempt if the primary model keeps failing.
const GEMINI_FALLBACK_MODEL = "gemini-3.1-flash-lite";
const GEMINI_RETRY_STATUSES = new Set([429, 500, 503]);
const GEMINI_MAX_ATTEMPTS = 3;

async function callGemini(
  transcript: string,
  { model, apiKey }: ProviderConfig,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
  retryDelayMs = 1_500,
): Promise<unknown> {
  const urlFor = (name: string) =>
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(name)}:generateContent`;
  const init: RequestInit = {
    method: "POST",
    signal,
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: `${SYSTEM_PROMPT}\n\n${JSON_MODE_INSTRUCTIONS}` }],
      },
      contents: [{ role: "user", parts: [{ text: buildUserMessage(transcript) }] }],
      generationConfig: {
        // JSON mode: the model returns a JSON string that parseModelOutput validates.
        responseMimeType: "application/json",
        // Gemini 4 thinks at HIGH by default (30+ s). Extracting tasks from a
        // transcript does not need that, so keep the answer fast.
        thinkingConfig: { thinkingLevel: "low" },
      },
    }),
  };

  // The Gemini API answers 503 "high demand" and 429 in bursts; a short retry usually clears it.
  // Attempts 1-2 use the configured model, the last one a lighter fallback model.
  let response = await fetchImpl(urlFor(model), init);
  for (
    let attempt = 1;
    !response.ok && GEMINI_RETRY_STATUSES.has(response.status) && attempt < GEMINI_MAX_ATTEMPTS;
    attempt++
  ) {
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs * attempt));
    const next = attempt === GEMINI_MAX_ATTEMPTS - 1 && model !== GEMINI_FALLBACK_MODEL ? GEMINI_FALLBACK_MODEL : model;
    response = await fetchImpl(urlFor(next), init);
  }

  if (!response.ok) {
    throw new LlmError(
      "provider_error",
      `gemini responded ${response.status}: ${(await response.text()).slice(0, 300)}`,
    );
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts
    ?.filter((part) => !part.thought && part.text)
    .map((part) => part.text)
    .join("");
  if (!text) {
    throw new LlmError("bad_response", "gemini response has no text");
  }
  return text;
}

/** Local UI development without an API key. Never used unless LLM_PROVIDER=mock. */
async function mockSummary(transcript: string): Promise<MeetingSummary> {
  await new Promise((resolve) => setTimeout(resolve, 1200));

  if (/\[ошибка\]/i.test(transcript)) {
    throw new LlmError("provider_error", "Mock provider error requested");
  }
  if (/\[без задач\]/i.test(transcript)) {
    return {
      summary: "Команда обсудила идеи для следующего квартала, но решений не приняла.",
      tasks: [],
    };
  }
  return {
    summary: "Команда договорилась выпустить первую версию в пятницу.",
    tasks: [
      { title: "Подготовить макет", assignee: "Аня", deadline: null, quote: "Аня подготовит макет" },
      { title: "Проверить форму", assignee: "Борис", deadline: null, quote: "Борис проверит форму" },
    ],
  };
}
