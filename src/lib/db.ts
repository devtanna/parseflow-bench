import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const FILE = process.env.BENCH_DB ?? path.join(process.cwd(), "data", "bench.sqlite");

export type RunRow = {
  id: number;
  model: string;
  bench_version: string;
  status: "running" | "done" | "cancelled" | "error";
  started_at: string;
  finished_at: string | null;
  doc_count: number;
  page_count: number;
  error: string | null;
};

export type ResultRow = {
  run_id: number;
  doc_id: string;
  output_md: string;
  text_score: number;
  field_score: number;
  overall: number;
  missed_fields: string; // JSON array of field names
  seconds: number;
  pages: number;
  out_tokens: number;
  error: string | null;
};

function open(): DatabaseSync {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const db = new DatabaseSync(FILE);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      model TEXT NOT NULL,
      bench_version TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      doc_count INTEGER NOT NULL,
      page_count INTEGER NOT NULL,
      error TEXT
    );
    CREATE TABLE IF NOT EXISTS results (
      run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      doc_id TEXT NOT NULL,
      output_md TEXT NOT NULL,
      text_score REAL NOT NULL,
      field_score REAL NOT NULL,
      overall REAL NOT NULL,
      missed_fields TEXT NOT NULL,
      seconds REAL NOT NULL,
      pages INTEGER NOT NULL,
      out_tokens INTEGER NOT NULL,
      error TEXT,
      PRIMARY KEY (run_id, doc_id)
    );
  `);
  // A dev-server restart kills in-flight runs; don't leave them "running" forever.
  db.prepare(`UPDATE runs SET status = 'cancelled', finished_at = ? WHERE status = 'running'`).run(
    new Date().toISOString(),
  );
  return db;
}

const g = globalThis as unknown as { __benchDb?: DatabaseSync };
export const db: DatabaseSync = (g.__benchDb ??= open());
