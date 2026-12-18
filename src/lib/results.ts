import { BENCH_VERSION, manifest, type Lang } from "./bench";
import { db, type ResultRow, type RunRow } from "./db";

export type Agg = { overall: number; text: number; fields: number; secPerPage: number; docs: number };

export type LeaderRow = Agg & {
  runId: number;
  model: string;
  date: string;
  byLang: Record<Lang, number | null>;
};

export type RunSummary = RunRow & { done_docs: number; overall: number | null };

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const r1 = (n: number) => Math.round(n * 10) / 10;

function aggregate(rows: ResultRow[]): Agg {
  const pages = rows.reduce((n, r) => n + r.pages, 0);
  return {
    overall: r1(mean(rows.map((r) => r.overall))),
    text: r1(mean(rows.map((r) => r.text_score))),
    fields: r1(mean(rows.map((r) => r.field_score))),
    secPerPage: r1(rows.reduce((n, r) => n + r.seconds, 0) / Math.max(pages, 1)),
    docs: rows.length,
  };
}

/** One row per model: its latest finished run over the full document set of this version. */
export function leaderboard(): LeaderRow[] {
  const all = manifest().documents;
  const lang = new Map(all.map((d) => [d.id, d.lang]));
  const runs = db
    .prepare(`SELECT * FROM runs WHERE status = 'done' AND bench_version = ? AND doc_count = ? ORDER BY id DESC`)
    .all(BENCH_VERSION, all.length) as unknown as RunRow[];
  const seen = new Set<string>();
  const rows: LeaderRow[] = [];
  for (const run of runs) {
    if (seen.has(run.model)) continue;
    seen.add(run.model);
    const res = db.prepare(`SELECT * FROM results WHERE run_id = ?`).all(run.id) as unknown as ResultRow[];
    const byLang = {} as Record<Lang, number | null>;
    for (const l of ["de", "en", "mixed"] as Lang[]) {
      const xs = res.filter((r) => lang.get(r.doc_id) === l).map((r) => r.overall);
      byLang[l] = xs.length ? r1(mean(xs)) : null;
    }
    rows.push({ runId: run.id, model: run.model, date: run.finished_at ?? run.started_at, byLang, ...aggregate(res) });
  }
  return rows.sort((a, b) => b.overall - a.overall);
}

export function recentRuns(limit = 20): RunSummary[] {
  return db
    .prepare(
      `SELECT runs.*, COUNT(results.doc_id) AS done_docs, ROUND(AVG(results.overall), 1) AS overall
       FROM runs LEFT JOIN results ON results.run_id = runs.id
       GROUP BY runs.id ORDER BY runs.id DESC LIMIT ?`,
    )
    .all(limit) as unknown as RunSummary[];
}

export function runResults(runId: number): ResultRow[] {
  return db.prepare(`SELECT * FROM results WHERE run_id = ? ORDER BY doc_id`).all(runId) as unknown as ResultRow[];
}

/** Latest output for a document from each model (any run status), best first. */
export function docOutputs(docId: string) {
  const rows = db
    .prepare(
      `SELECT results.*, runs.model FROM results JOIN runs ON runs.id = results.run_id
       WHERE results.doc_id = ? AND runs.bench_version = ? ORDER BY results.run_id DESC`,
    )
    .all(docId, BENCH_VERSION) as unknown as (ResultRow & { model: string })[];
  const seen = new Set<string>();
  return rows
    .filter((r) => (seen.has(r.model) ? false : (seen.add(r.model), true)))
    .map((r) => ({
      model: r.model, runId: r.run_id, overall: r.overall, text: r.text_score, fields: r.field_score,
      seconds: r.seconds, missed: JSON.parse(r.missed_fields) as string[], output: r.output_md, error: r.error,
    }))
    .sort((a, b) => b.overall - a.overall);
}

export function deleteRun(runId: number): void {
  db.prepare(`DELETE FROM results WHERE run_id = ?`).run(runId);
  db.prepare(`DELETE FROM runs WHERE id = ? AND status != 'running'`).run(runId);
}
