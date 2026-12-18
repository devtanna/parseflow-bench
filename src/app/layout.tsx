import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ParseFlow Bench",
  description: "Local document-parsing benchmark for vision LLMs on German and English business documents.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
