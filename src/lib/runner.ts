// Runs one benchmark at a time inside the Next.js server process.
// Live progress is kept in memory; finished documents are written to SQLite as they complete.

import { BENCH_VERSION, groundTruth, keyFields, manifest, pageImageBase64 } from "./bench";
import { db } from "./db";
import { DEFAULT_PROMPT, modelInfo } from "./models";
import { capabilities, loadModel, parsePage } from "./ollama";
import { scoreDoc } from "./score";

export type Live = {
  runId: number;
  model: string;
  phase: "loading" | "parsing" | "done" | "cancelled" | "error";
  docIds: string[];
  totalPages: number;
  donePages: number;
  docIndex: number; // 0-based index of the current document
  page: number; // 1-based page of the current document
  tail: string; // last part of the output being streamed
  tokens: number;
  startedAt: number;
  parseStartedAt: number | null;
  error: string | null;
  last: { docId: string; overall: number; text: number; fields: number; seconds: number }[];
};

const g = globalThis as unknown as { __live?: Live | null; __abort?: AbortController | null };

export const live = (): Live | null => g.__live ?? null;

export function cancelRun(): void {
  g.__abort?.abort();
}

export function startRun(model: string, docIds: string[]): number {
  if (g.__live && (g.__live.phase === "loading" || g.__live.phase === "parsing")) {
    throw new Error("A run is already in progress.");
  }
  const docs = manifest().documents.filter((d) => docIds.includes(d.id));
  if (!docs.length) throw new Error("No documents selected.");
  const totalPages = docs.reduce((n, d) => n + d.pages, 0);
  const now = new Date();
  const runId = Number(
    db
      .prepare(
        `INSERT INTO runs (model, bench_version, status, started_at, doc_count, page_count) VALUES (?, ?, 'running', ?, ?, ?)`,
      )
      .run(model, BENCH_VERSION, now.toISOString(), docs.length, totalPages).lastInsertRowid,
  );

  const st: Live = {
    runId, model, phase: "loading", docIds: docs.map((d) => d.id), totalPages, donePages: 0,
    docIndex: 0, page: 1, tail: "", tokens: 0, startedAt: now.getTime(), parseStartedAt: null, error: null, last: [],
  };
  const abort = new AbortController();
  g.__live = st;
  g.__abort = abort;

  const finish = (status: "done" | "cancelled" | "error", error: string | null = null) => {
    st.phase = status;
    st.error = error;
    db.prepare(`UPDATE runs SET status = ?, finished_at = ?, error = ? WHERE id = ?`).run(
      status, new Date().toISOString(), error, runId,
    );
  };

  const insert = db.prepare(`INSERT OR REPLACE INTO results
    (run_id, doc_id, output_md, text_score, field_score, overall, missed_fields, seconds, pages, out_tokens, error)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  (async () => {
    try {
      const caps = await capabilities(model);
      if (!caps.includes("vision")) throw new Error(`${model} does not accept images (no vision capability).`);
      await loadModel(model, abort.signal);
      st.phase = "parsing";
      st.parseStartedAt = Date.now();
      const prompt = modelInfo(model).prompt ?? DEFAULT_PROMPT;
      const think = caps.includes("thinking") ? false : undefined;

      for (const [i, doc] of docs.entries()) {
        st.docIndex = i;
        const t0 = Date.now();
        const parts: string[] = [];
        let tokens = 0;
        let error: string | null = null;
        for (let p = 1; p <= doc.pages; p++) {
          st.page = p;
          st.tail = "";
          try {
            const r = await parsePage({
              model, prompt, think, imageBase64: pageImageBase64(doc.id, p), signal: abort.signal,
              onToken: (t) => {
                st.tail = (st.tail + t).slice(-1500);
                st.tokens++;
              },
            });
            parts.push(r.text);
            tokens += r.tokens;
            if (r.looped) {
              const note = `page ${p}: stopped a repetition loop`;
              error = error ? `${error}; ${note}` : note;
              st.tail += "\n\n[repetition loop detected: page stopped, moving on]";
            }
          } catch (e) {
            if (abort.signal.aborted) throw e;
            error = `page ${p}: ${(e as Error).message}`;
            parts.push("");
          }
          st.donePages++;
        }
        const seconds = (Date.now() - t0) / 1000;
        const output = parts.join("\n\n");
        const s = scoreDoc(output, groundTruth(doc.id), keyFields(doc.id));
        insert.run(runId, doc.id, output, s.text, s.fields, s.overall, JSON.stringify(s.missed), seconds, doc.pages, tokens, error);
        st.last.unshift({ docId: doc.id, overall: s.overall, text: s.text, fields: s.fields, seconds });
      }
      finish("done");
    } catch (e) {
      if (abort.signal.aborted) finish("cancelled");
      else finish("error", (e as Error).message);
    } finally {
      g.__abort = null;
    }
  })();

  return runId;
}
