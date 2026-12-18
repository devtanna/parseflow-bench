"use client";

import { Fragment, useEffect, useState } from "react";
import { STARTER_MODELS } from "@/lib/models";
import type { BenchDoc, LeaderRow, RunSummary } from "./types";

type DocResult = { doc_id: string; overall: number; text_score: number; field_score: number; seconds: number; error: string | null };

const name = (id: string) => STARTER_MODELS.find((m) => m.id === id);
const fmt = (n: number | null) => (n == null || !isFinite(n) ? "–" : n.toFixed(1));

export default function ResultsTab({ docs, openDoc }: { docs: BenchDoc[]; openDoc: (id: string) => void }) {
  const [data, setData] = useState<{ leaderboard: LeaderRow[]; runs: RunSummary[] } | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [detail, setDetail] = useState<DocResult[]>([]);

  const load = () => fetch("/api/runs", { cache: "no-store" }).then((r) => r.json()).then(setData);
  useEffect(() => { load(); }, []);

  async function toggle(runId: number) {
    if (open === runId) return setOpen(null);
    setOpen(runId);
    setDetail((await (await fetch(`/api/runs/${runId}`)).json()).results);
  }

  async function remove(runId: number) {
    await fetch(`/api/runs/${runId}`, { method: "DELETE" });
    load();
  }

  if (!data) return null;
  const lb = data.leaderboard;

  return (
    <>
      <h2>Leaderboard</h2>
      <p className="lede">
        Overall is the mean of <b>Text</b> (how much of the page came out right, in order) and <b>Fields</b> (share of key values like
        amounts, dates and IDs reproduced exactly). Scored deterministically, no LLM judge. One row per model: its latest full run.
      </p>
      {lb.length === 0 ? (
        <div className="empty">No complete runs yet. Start one in the Run tab.</div>
      ) : (
        <table>
          <thead>
            <tr>
              <th style={{ width: 30 }}>#</th>
              <th>Model</th>
              <th style={{ width: "26%" }}>Overall</th>
              <th className="num">DE</th>
              <th className="num">EN</th>
              <th className="num">Mixed</th>
              <th className="num">Text</th>
              <th className="num">Fields</th>
              <th className="num">s / page</th>
            </tr>
          </thead>
          <tbody>
            {lb.map((r, i) => (
              <Fragment key={r.runId}>
                <tr className="click" onClick={() => toggle(r.runId)}>
                  <td className="small">{i + 1}</td>
                  <td>
                    {name(r.model)?.name ?? r.model}
                    <div className="small mono">{r.model}</div>
                  </td>
                  <td>
                    <div className="scorebar">
                      <b style={{ width: 38 }}>{fmt(r.overall)}</b>
                      <div className="bar"><div style={{ width: `${r.overall}%` }} /></div>
                    </div>
                  </td>
                  <td className="num">{fmt(r.byLang.de)}</td>
                  <td className="num">{fmt(r.byLang.en)}</td>
                  <td className="num">{fmt(r.byLang.mixed)}</td>
                  <td className="num">{fmt(r.text)}</td>
                  <td className="num">{fmt(r.fields)}</td>
                  <td className="num">{fmt(r.secPerPage)}</td>
                </tr>
                {open === r.runId && <Detail rows={detail} docs={docs} openDoc={openDoc} />}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}

      {data.runs.length > 0 && (
        <>
          <h2>All runs</h2>
          <table>
            <thead>
              <tr>
                <th>Run</th><th>Model</th><th>Status</th><th className="num">Docs</th><th className="num">Score</th><th>Started</th><th />
              </tr>
            </thead>
            <tbody>
              {data.runs.map((r) => (
                <Fragment key={r.id}>
                  <tr className="click" onClick={() => toggle(r.id)}>
                    <td className="mono small">#{r.id}</td>
                    <td className="mono small">{r.model}</td>
                    <td className={`small ${r.status === "error" ? "err" : r.status === "done" ? "ok" : ""}`} title={r.error ?? ""}>{r.status}</td>
                    <td className="num small">{r.done_docs} / {r.doc_count}</td>
                    <td className="num">{fmt(r.overall)}</td>
                    <td className="small">{new Date(r.started_at).toLocaleString()}</td>
                    <td className="num">
                      {r.status !== "running" && (
                        <button className="btn sm" onClick={(e) => { e.stopPropagation(); remove(r.id); }}>Delete</button>
                      )}
                    </td>
                  </tr>
                  {open === r.id && !lb.some((l) => l.runId === r.id) && <Detail rows={detail} docs={docs} openDoc={openDoc} />}
                </Fragment>
              ))}
            </tbody>
          </table>
        </>
      )}

      <details>
        <summary>How the benchmark works</summary>
        <p>
          {docs.length} synthetic business documents (German, English and mixed) from Parseflow Synth, picked as the most complex
          of ~11,600 generated ones: multi-page item tables, merged cells, nested tables, thermal receipts and bilingual contracts.
          Every value in the ground truth is verified against the rendered PDF.
        </p>
        <p>
          Each page is rendered at 150 DPI and sent to the model through Ollama with one fixed prompt (temperature 0). Pages are
          joined and compared with the ground-truth Markdown. Formatting, tags and whitespace are ignored; quotes and dashes are
          normalised. Seconds per page exclude model load time. Scores are only comparable within one benchmark version.
        </p>
      </details>
    </>
  );
}

function Detail({ rows, docs, openDoc }: { rows: DocResult[]; docs: BenchDoc[]; openDoc: (id: string) => void }) {
  const order = new Map(docs.map((d, i) => [d.id, i]));
  const sorted = [...rows].sort((a, b) => (order.get(a.doc_id) ?? 0) - (order.get(b.doc_id) ?? 0));
  return (
    <tr className="sub">
      <td />
      <td colSpan={8}>
        <table>
          <thead>
            <tr><th>Document</th><th className="num">Overall</th><th className="num">Text</th><th className="num">Fields</th><th className="num">Seconds</th></tr>
          </thead>
          <tbody>
            {sorted.map((d) => (
              <tr key={d.doc_id} className="click" onClick={() => openDoc(d.doc_id)} title="Open in Documents">
                <td className="mono">{d.doc_id}{d.error && <span className="err"> · {d.error}</span>}</td>
                <td className="num"><b>{fmt(d.overall)}</b></td>
                <td className="num">{fmt(d.text_score)}</td>
                <td className="num">{fmt(d.field_score)}</td>
                <td className="num">{d.seconds.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </td>
    </tr>
  );
}
