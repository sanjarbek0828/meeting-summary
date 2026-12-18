import { createSummarizeHandler } from "@/lib/handler";
import { summarizeTranscript } from "@/lib/llm";

export const runtime = "nodejs";
export const maxDuration = 60;

const handle = createSummarizeHandler((text) => summarizeTranscript(text));

export async function POST(request: Request) {
  return handle(request);
}
