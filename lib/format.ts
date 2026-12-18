import type { MeetingSummary } from "./schema";

/** Plain-text version for pasting into a chat or a task tracker. */
export function formatSummaryAsText({ summary, tasks }: MeetingSummary): string {
  const lines = ["Резюме встречи", summary, "", "Задачи"];

  if (tasks.length === 0) {
    lines.push("На встрече не договорились о задачах.");
  } else {
    for (const task of tasks) {
      const meta = [task.assignee, task.deadline].filter(Boolean).join(", ");
      lines.push(`— ${task.title}${meta ? ` (${meta})` : ""}`);
    }
  }

  return lines.join("\n");
}
