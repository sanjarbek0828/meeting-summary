import MeetingSummarizer from "@/components/MeetingSummarizer";

export default function Home() {
  return (
    <main className="mx-auto max-w-6xl px-5 pt-10 pb-16 sm:px-8 sm:pt-14">
      <header className="mb-8 max-w-3xl sm:mb-10">
        <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-carbon">
          <span aria-hidden className="inline-block h-2.5 w-5 -skew-x-12 rounded-sm bg-marker" />
          Итоги встречи
        </p>
        <h1 className="font-display text-[clamp(1.75rem,3.6vw,2.6rem)] leading-[1.12] font-medium tracking-[-0.01em] text-balance">
          Решения и задачи из расшифровки встречи
        </h1>
        <p className="mt-4 max-w-[60ch] text-lg text-muted">
          Вставьте текст разговора и получите короткое резюме со списком задач. Кто
          и к какому сроку — только если это прозвучало на встрече.
        </p>
      </header>

      <MeetingSummarizer />
    </main>
  );
}
