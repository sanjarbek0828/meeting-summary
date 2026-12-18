// TEMPORARY diagnostics for Gemini latency. Removed after debugging.
export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function probe(model: string, thinking: string | null) {
  const key = process.env.GEMINI_API_KEY ?? "";
  const t0 = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 40_000);
  try {
    const generationConfig: Record<string, unknown> = {};
    if (thinking) generationConfig.thinkingConfig = { thinkingLevel: thinking };
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        signal: controller.signal,
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Ответь одним словом: ок" }] }],
          generationConfig,
        }),
      },
    );
    const text = await r.text();
    return { model, thinking, status: r.status, ms: Date.now() - t0, body: text.slice(0, 220) };
  } catch (e) {
    return { model, thinking, error: String(e), ms: Date.now() - t0 };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  const key = process.env.GEMINI_API_KEY ?? "";
  const list = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=100", {
    headers: { "x-goog-api-key": key },
  })
    .then(async (r) => ({ status: r.status, body: (await r.text()).slice(0, 200) }))
    .catch((e) => ({ error: String(e) }));
  const results = await Promise.all([
    probe("gemini-3.5-flash-lite", "low"),
    probe("gemini-3.8-flash", "low"),
    probe("gemini-3.6-flash", "low"),
    probe("gemini-3.1-flash-lite", null),
    probe("gemini-3.8-flash", null),
  ]);
  return Response.json({ keyLength: key.length, list, results });
}
