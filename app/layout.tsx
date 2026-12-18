import type { Metadata, Viewport } from "next";
import "@fontsource-variable/onest";
import "@fontsource/unbounded/500.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Итоги встречи — резюме и задачи из расшифровки",
  description:
    "Вставьте расшифровку встречи и получите краткое резюме и список задач с исполнителями и сроками, если их назвали.",
};

export const viewport: Viewport = {
  themeColor: "#EEF1F5",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
