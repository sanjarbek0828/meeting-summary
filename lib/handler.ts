import { LlmError, type LlmErrorCode } from "./llm";
import { validateTranscript, type MeetingSummary } from "./schema";

export type ErrorCode =
  | "invalid_request"
  | "empty"
  | "too_long"
  | "invalid"
  | LlmErrorCode
  | "internal";

export interface ErrorBody {
  error: { code: ErrorCode; message: string };
}

const LLM_ERRORS: Record<LlmErrorCode, { status: number; message: string }> = {
  not_configured: {
    status: 503,
    message: "Сервис не настроен: на сервере не задан ключ языковой модели.",
  },
  timeout: {
    status: 504,
    message: "Модель не ответила вовремя. Повторите запрос.",
  },
  provider_error: {
    status: 502,
    message: "Языковая модель вернула ошибку. Повторите запрос через минуту.",
  },
  bad_response: {
    status: 502,
    message: "Модель ответила в неожиданном формате. Повторите запрос.",
  },
};

function json(status: number, body: MeetingSummary | ErrorBody): Response {
  return Response.json(body, { status });
}

/** Separated from the route file so it can be tested with a fake summarizer. */
export function createSummarizeHandler(
  summarize: (text: string) => Promise<MeetingSummary>,
) {
  return async function handle(request: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json(400, {
        error: { code: "invalid_request", message: "Не удалось прочитать запрос." },
      });
    }

    const validation = validateTranscript((body as { text?: unknown } | null)?.text);
    if (!validation.ok) {
      return json(validation.code === "too_long" ? 413 : 400, {
        error: { code: validation.code, message: validation.message },
      });
    }

    try {
      return json(200, await summarize(validation.text));
    } catch (error) {
      if (error instanceof LlmError) {
        console.error(`[summarize] ${error.code}: ${error.message}`);
        const { status, message } = LLM_ERRORS[error.code];
        return json(status, { error: { code: error.code, message } });
      }
      console.error("[summarize] unexpected error", error);
      return json(500, {
        error: { code: "internal", message: "Что-то пошло не так на сервере. Повторите запрос." },
      });
    }
  };
}
