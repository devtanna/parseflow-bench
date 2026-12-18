// Shapes returned by the API routes (client side).
export type { BenchDoc, Lang } from "@/lib/bench";
export type { Live } from "@/lib/runner";
export type { LeaderRow, RunSummary } from "@/lib/results";
export type { ModelInfo } from "@/lib/models";
export type { PullState } from "@/lib/ollama";

import type { Live } from "@/lib/runner";
import type { ModelInfo } from "@/lib/models";
import type { PullState } from "@/lib/ollama";

export type Status = {
  ollama: boolean;
  models: (ModelInfo & { installed: boolean })[];
  installed: string[];
  pulls: PullState[];
  live: Live | null;
};

export const LANG_LABEL = { de: "DE", en: "EN", mixed: "Mixed" } as const;

export const fmtTime = (s: number) =>
  !isFinite(s) ? "–" : s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, "0")}s`;
