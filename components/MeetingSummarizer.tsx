"use client";

import { useEffect, useId, useRef, useState } from "react";
import { EXAMPLE_TRANSCRIPT } from "@/lib/example";
import { formatSummaryAsText } from "@/lib/format";
import { MAX_TRANSCRIPT_LENGTH, type MeetingSummary } from "@/lib/schema";

type State =
  | { status: "idle" }
  | { status: "loading"; startedAt: number }
  | { status: "success"; result: MeetingSummary }
  | { status: "error"; message: string };

export default function MeetingSummarizer() {
  const [text, setText] = useState("");
  const [state, setState] = useState<State>({ status: "idle" });
  const [inputHint, setInputHint] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const hintId = useId();
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);

  const tooLong = text.length > MAX_TRANSCRIPT_LENGTH;
  const loading = state.status === "loading";

  useEffect(() => () => requestRef.current?.abort(), []);

  useEffect(() => {
    if (state.status === "success" || state.status === "error") {
      resultHeadingRef.current?.focus({ preventScroll: true });
    }
  }, [state.status]);

  async function summarize() {
    if (!text.trim()) {
      setInputHint("Вставьте текст встречи — без него нечего обрабатывать.");
      textareaRef.current?.focus();
      return;
    }
    if (tooLong) {
      setInputHint(
        `Текст длиннее ${MAX_TRANSCRIPT_LENGTH.toLocaleString("ru-RU")} символов. Сократите его или разбейте встречу на части.`,
      );
      return;
    }

    setInputHint(null);
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    setState({ status: "loading", startedAt: Date.now() });

    try {
      const response = await fetch("/api/summarize", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => null);

      if (!response.ok) {
        setState({
          status: "error",
          message:
            data?.error?.message ?? "Сервер вернул ошибку. Повторите запрос.",
        });
        return;
      }
      setState({ status: "success", result: data as MeetingSummary });
    } catch (error) {
      if ((error as Error).name === "AbortError") return;
      setState({
        status: "error",
        message: "Нет связи с сервером. Проверьте интернет и повторите запрос.",
      });
    }
  }

  function insertExample() {
    setText(EXAMPLE_TRANSCRIPT);
    setInputHint(null);
    textareaRef.current?.focus();
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-7">
      <section
        aria-labelledby="transcript-heading"
        className="rounded-xl border border-line bg-sheet shadow-[0_1px_0_#d5dbe5,0_12px_32px_-18px_rgb(27_42_74/0.35)] transition-[border-color,box-shadow] focus-within:border-carbon/60 focus-within:shadow-[0_0_0_3px_rgb(47_79_216/0.18),0_12px_32px_-18px_rgb(27_42_74/0.35)]"
      >
        <div className="flex items-baseline justify-between gap-4 px-5 pt-5 sm:px-6">
          <h2 id="transcript-heading" className="text-lg font-semibold">
            <label htmlFor="transcript">Расшифровка</label>
          </h2>
          <button
            type="button"
            onClick={insertExample}
            className="rounded-md px-2 py-1 text-sm font-medium text-carbon underline decoration-carbon/30 underline-offset-4 hover:decoration-carbon"
          >
            Вставить пример
          </button>
        </div>

        <textarea
          id="transcript"
          ref={textareaRef}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            if (inputHint) setInputHint(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              void summarize();
            }
          }}
          aria-invalid={Boolean(inputHint) || tooLong}
          aria-describedby={hintId}
          placeholder={"Ольга: Выпускаем версию в пятницу?\nДмитрий: Да. Я подключу оплату до среды."}
          className="ruled block min-h-[20rem] w-full resize-y bg-transparent px-5 py-4 text-[0.975rem] text-ink placeholder:text-muted/70 focus:outline-none sm:px-6 lg:min-h-[31rem]"
          spellCheck={false}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4 sm:px-6">
          <p id={hintId} className="min-h-5 min-w-0 flex-1 basis-56 text-sm" role={inputHint ? "alert" : undefined}>
            {inputHint ? (
              <span className="font-medium text-alert">{inputHint}</span>
            ) : (
              <span className={tooLong ? "font-medium text-alert" : "text-muted"}>
                {text.length.toLocaleString("ru-RU")} из{" "}
                {MAX_TRANSCRIPT_LENGTH.toLocaleString("ru-RU")} символов
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={() => void summarize()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg bg-carbon px-5 py-2.5 font-semibold text-white transition-colors hover:bg-carbon-deep disabled:cursor-wait disabled:opacity-70"
          >
            {loading ? "Подводим итоги…" : "Подвести итоги"}
            {!loading && (
              <kbd className="hidden rounded border border-white/30 px-1.5 font-sans text-xs font-normal text-white/80 sm:inline">
                Ctrl Enter
              </kbd>
            )}
          </button>
        </div>
      </section>

      <section
        aria-labelledby="result-heading"
        aria-live="polite"
        aria-busy={loading}
        className="rounded-xl border border-line bg-sheet/60 px-5 py-5 sm:px-6 lg:sticky lg:top-6"
      >
        {state.status === "idle" && <EmptyState />}
        {state.status === "loading" && <LoadingState startedAt={state.startedAt} />}
        {state.status === "error" && (
          <ErrorState
            message={state.message}
            headingRef={resultHeadingRef}
            onRetry={() => void summarize()}
          />
        )}
        {state.status === "success" && (
          <Result result={state.result} headingRef={resultHeadingRef} />
        )}
      </section>
    </div>
  );
}

function EmptyState() {
  return (
    <div>
      <h2 id="result-heading" className="text-lg font-semibold">
        Итоги
      </h2>
      <p className="mt-2 max-w-[46ch] text-muted">
        Здесь появятся короткое резюме и список задач. Исполнитель и срок будут
        отмечены, только если их назвали на встрече.
      </p>

      <div aria-hidden className="mt-7 space-y-5 opacity-60">
        <div className="space-y-2">
          <div className="h-3 w-11/12 rounded bg-line/70" />
          <div className="h-3 w-8/12 rounded bg-line/70" />
        </div>
        {[0, 1].map((row) => (
          <div key={row} className="flex gap-3">
            <span className="mt-0.5 size-4 shrink-0 rounded-[0.3rem] border-2 border-line" />
            <div className="flex-1 space-y-2">
              <div className="h-3 w-7/12 rounded bg-line/70" />
              <div className="flex gap-2">
                <span className="h-3 w-14 rounded bg-marker/60" />
                <span className="h-3 w-20 rounded bg-line/70" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LoadingState({ startedAt }: { startedAt: number }) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  return (
    <div>
      <h2 id="result-heading" className="text-lg font-semibold">
        Читаем расшифровку
      </h2>
      <p className="mt-2 text-muted">
        Обычно это занимает 5–20 секунд{seconds > 0 ? ` · прошло ${seconds} с` : ""}.
      </p>
      <div aria-hidden className="mt-7 space-y-6">
        <div className="space-y-2.5">
          <div className="skeleton h-3.5 w-full" />
          <div className="skeleton h-3.5 w-10/12" />
          <div className="skeleton h-3.5 w-7/12" />
        </div>
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex gap-3">
            <span className="mt-0.5 size-4 shrink-0 rounded-[0.3rem] border-2 border-line" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-3.5 w-8/12" />
              <div className="skeleton h-3 w-5/12" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ErrorState({
  message,
  headingRef,
  onRetry,
}: {
  message: string;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-lg border-l-4 border-alert bg-alert-soft px-4 py-4" role="alert">
      <h2
        id="result-heading"
        ref={headingRef}
        tabIndex={-1}
        className="font-semibold text-alert focus:outline-none"
      >
        Не получилось подвести итоги
      </h2>
      <p className="mt-1.5 text-ink">{message}</p>
      <p className="mt-1 text-sm text-muted">Текст встречи сохранён — его не нужно вставлять заново.</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 rounded-lg border border-alert/40 bg-white px-4 py-2 text-sm font-semibold text-alert hover:border-alert"
      >
        Повторить
      </button>
    </div>
  );
}

function Result({
  result,
  headingRef,
}: {
  result: MeetingSummary;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const [copied, setCopied] = useState(false);
  let markIndex = 0;

  async function copy() {
    try {
      await navigator.clipboard.writeText(formatSummaryAsText(result));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="result-enter">
      <h2
        id="result-heading"
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold focus:outline-none"
      >
        Резюме встречи
      </h2>
      <p className="mt-2 max-w-[60ch] text-[1.075rem] leading-relaxed">{result.summary}</p>

      <div className="mt-8 flex items-baseline justify-between gap-4">
        <h3 className="text-lg font-semibold">
          Задачи
          {result.tasks.length > 0 && (
            <span className="ml-2 font-normal text-muted">{result.tasks.length}</span>
          )}
        </h3>
      </div>

      {result.tasks.length === 0 ? (
        <p className="mt-2 rounded-lg border border-dashed border-line px-4 py-3 text-muted">
          На встрече не договорились о задачах.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-line">
          {result.tasks.map((task, index) => (
            <li key={`${task.title}-${index}`} className="flex gap-3 py-4 first:pt-1">
              <span
                aria-hidden
                className="mt-[0.3rem] size-4 shrink-0 rounded-[0.3rem] border-2 border-carbon/60"
              />
              <div className="min-w-0 flex-1">
                <p className="font-medium first-letter:uppercase">{task.title}</p>
                <dl className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                  <div className="flex gap-1.5">
                    <dt className="text-muted">Исполнитель</dt>
                    <dd>
                      {task.assignee ? (
                        <span className="marker" style={{ "--i": markIndex++ } as React.CSSProperties}>
                          {task.assignee}
                        </span>
                      ) : (
                        <span className="text-muted">не назван</span>
                      )}
                    </dd>
                  </div>
                  <div className="flex gap-1.5">
                    <dt className="text-muted">Срок</dt>
                    <dd>
                      {task.deadline ? (
                        <span className="marker" style={{ "--i": markIndex++ } as React.CSSProperties}>
                          {task.deadline}
                        </span>
                      ) : (
                        <span className="text-muted">не назван</span>
                      )}
                    </dd>
                  </div>
                </dl>
                {task.quote && (
                  <blockquote className="mt-2 border-l-2 border-carbon/25 pl-3 text-sm text-muted italic">
                    «{task.quote.replace(/^[«"]|[»"]$/g, "")}»
                  </blockquote>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6 flex items-center gap-3 border-t border-line pt-4">
        <button
          type="button"
          onClick={() => void copy()}
          className="shrink-0 rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold whitespace-nowrap text-ink hover:border-carbon/50"
        >
          {copied ? "Скопировано" : "Скопировать итоги"}
        </button>
        <span className="hidden text-sm text-muted sm:inline">Резюме и задачи простым текстом — для чата или трекера.</span>
      </div>
    </div>
  );
}
