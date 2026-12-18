import fs from "node:fs";
import path from "node:path";

export const BENCH_VERSION = "v0.1";
export const BENCH_DIR = path.join(process.cwd(), "public", "bench", BENCH_VERSION);

export type Lang = "de" | "en" | "mixed";

export type BenchDoc = {
  id: string;
  source_id: string;
  family: string;
  subtype: string;
  title: string;
  lang: Lang;
  template: string;
  pages: number;
  tables: number;
  cells: number;
  spans: number;
  nested: number;
  fields: number;
  key_fields: number;
  chars: number;
  complexity: number;
  page_sizes: { w: number; h: number }[];
};

export type Manifest = {
  version: string;
  created: string;
  generator: string;
  generator_versions: Record<string, string>;
  documents: BenchDoc[];
};

export type KeyField = { name: string; text: string; type: string };

let cached: Manifest | null = null;

export function manifest(): Manifest {
  cached ??= JSON.parse(fs.readFileSync(path.join(BENCH_DIR, "manifest.json"), "utf8")) as Manifest;
  return cached;
}

export function groundTruth(id: string): string {
  return fs.readFileSync(path.join(BENCH_DIR, id, "ground_truth.md"), "utf8");
}

export function keyFields(id: string): KeyField[] {
  return JSON.parse(fs.readFileSync(path.join(BENCH_DIR, id, "fields.json"), "utf8"));
}

export function pageImageBase64(id: string, page: number): string {
  return fs.readFileSync(path.join(BENCH_DIR, id, `page-${page}.png`)).toString("base64");
}
