"use client";

import { useEffect, useRef, useState } from "react";
import { type BenchDoc, fmtTime, LANG_LABEL, type Lang, type Status } from "./types";

type Subset = "all" | Lang;

export default function RunTab({
  docs, status, refresh, showResults,
}: { docs: BenchDoc[]; status: Status | null; refresh: () => void; showResults: () => void }) {
  const [model, setModel] = useState("gemma4:e4b");
  const [custom, setCustom] = useState("");
  const [subset, setSubset] = useState<Subset>("all");
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const live = status?.live ?? null;
  const running = live?.phase === "loading" || live?.phase === "parsing";

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  const chosen = custom.trim() || model;
  const installed = status?.installed ?? [];
  const isInstalled = installed.includes(chosen) || installed.includes(`${chosen}:latest`);
  const selected = docs.filter((d) => subset === "all" || d.lang === subset);
  const selPages = selected.reduce((n, d) => n + d.pages, 0);

  async function start() {
    setError(null);
    const r = await fetch("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: chosen, docIds: selected.map((d) => d.id) }),
    });
    if (!r.ok) setError((await r.json()).error);
    refresh();
  }

  async function pull(id: string) {
    await fetch("/api/pull", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: id }) });
    refresh();
  }

  return (
    <>
      {status && !status.ollama && (
        <div className="banner">
          Ollama is not reachable on localhost:11434. Start it with <code>ollama serve</code> (or open the Ollama app).
        </div>
      )}

      <h2>1 · Model</h2>
      <div className="models">
        {(status?.models ?? []).map((m) => {
          const p = status?.pulls.find((x) => x.model === m.id);
          return (
            <div key={m.id} className={`model ${chosen === m.id ? "on" : ""}`} onClick={() => { setModel(m.id); setCustom(""); }}>
              <input type="radio" readOnly checked={chosen === m.id} />
              <div>
                <span className="name">{m.name}</span>
                <div className="small mono">{m.id}</div>
              </div>
              <div className="small">{m.note}</div>
              <div className="small mono">{m.size}</div>
              <div onClick={(e) => e.stopPropagation()}>
                {m.installed ? (
                  <span className="small ok">● installed</span>
                ) : p && !p.done ? (
                  <div>
                    <div className="small">{p.status}{p.total ? ` · ${Math.round((p.completed / p.total) * 100)}%` : ""}</div>
                    <div className="bar thin"><div style={{ width: `${p.total ? (p.completed / p.total) * 100 : 0}%` }} /></div>
                  </div>
                ) : p?.error ? (
                  <span className="small err" title={p.error}>pull failed · <button className="btn sm" onClick={() => pull(m.id)}>retry</button></span>
                ) : (
                  <button className="btn sm" disabled={!status?.ollama} onClick={() => pull(m.id)}>Pull {m.size}</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="pills" style={{ marginTop: 10 }}>
        <span className="small">Or any installed vision model:</span>
        <input className="search mono" list="installed" placeholder="e.g. qwen3.5:9b" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <datalist id="installed">{installed.map((n) => <option key={n} value={n} />)}</datalist>
      </div>

      <h2>2 · Documents</h2>
      <div className="pills">
        {(["all", "de", "en", "mixed"] as Subset[]).map((s) => {
          const n = s === "all" ? docs.length : docs.filter((d) => d.lang === s).length;
          return (
            <button key={s} className={`pill ${subset === s ? "on" : ""}`} onClick={() => setSubset(s)}>
              {s === "all" ? "All" : LANG_LABEL[s]}<span className="n">{n}</span>
            </button>
          );
        })}
        <span className="small" style={{ marginLeft: 8 }}>
          {selected.length} documents · {selPages} pages{subset !== "all" && " · only full runs are ranked on the leaderboard"}
        </span>
      </div>

      <div className="pills" style={{ marginTop: 24 }}>
        <button className="btn primary" disabled={running || !status?.ollama || !isInstalled} onClick={start}>
          Run {chosen}
        </button>
        {!isInstalled && status?.ollama && <span className="small">Pull the model first.</span>}
        {error && <span className="small err">{error}</span>}
      </div>

      {live && <Progress live={live} docs={docs} now={now} showResults={showResults} />}
    </>
  );
}

function Progress({ live, docs, now, showResults }: { live: NonNullable<Status["live"]>; docs: BenchDoc[]; now: number; showResults: () => void }) {
  const tailRef = useRef<HTMLPreElement>(null);
  useEffect(() => {
    tailRef.current?.scrollTo({ top: tailRef.current.scrollHeight });
  }, [live.tail]);

  const running = live.phase === "loading" || live.phase === "parsing";
  const pct = (live.donePages / live.totalPages) * 100;
  const doc = docs.find((d) => d.id === live.docIds[live.docIndex]);
  const parseSecs = live.parseStartedAt ? ((running ? now : Date.now()) - live.parseStartedAt) / 1000 : 0;
  const perPage = live.donePages ? parseSecs / live.donePages : NaN;
  const eta = perPage * (live.totalPages - live.donePages);
  const tps = parseSecs > 0 ? live.tokens / parseSecs : 0;
  const avg = live.last.length ? live.last.reduce((n, r) => n + r.overall, 0) / live.last.length : NaN;

  const headline =
    live.phase === "loading" ? `Loading ${live.model} into memory…`
    : live.phase === "parsing" ? `${doc?.id ?? ""} · page ${live.page}/${doc?.pages ?? 1}`
    : live.phase === "done" ? "Run complete"
    : live.phase === "cancelled" ? "Run cancelled"
    : `Run failed: ${live.error}`;

  return (
    <div className="progress">
      <div className="progress-head">
        <div>
          <div className="small mono">run #{live.runId} · {live.model}</div>
          <div style={{ fontWeight: 550 }} className={live.phase === "error" ? "err" : ""}>{headline}</div>
        </div>
        <div className="big">{Math.floor(pct)}%</div>
      </div>
      <div className="bar"><div style={{ width: `${live.phase === "loading" ? 0 : pct}%` }} /></div>
      <div className="stats">
        <div className="stat"><span className="small">Pages</span><b>{live.donePages} / {live.totalPages}</b></div>
        <div className="stat"><span className="small">Documents</span><b>{live.last.length} / {live.docIds.length}</b></div>
        <div className="stat"><span className="small">Elapsed</span><b>{fmtTime(((running ? now : Date.now()) - live.startedAt) / 1000)}</b></div>
        <div className="stat"><span className="small">ETA</span><b>{running ? fmtTime(eta) : "–"}</b></div>
        <div className="stat"><span className="small">s / page</span><b>{isFinite(perPage) ? perPage.toFixed(1) : "–"}</b></div>
        <div className="stat"><span className="small">tokens / s</span><b>{tps ? tps.toFixed(1) : "–"}</b></div>
        <div className="stat"><span className="small">Score so far</span><b>{isFinite(avg) ? avg.toFixed(1) : "–"}</b></div>
        <div style={{ marginLeft: "auto", alignSelf: "center" }}>
          {running ? (
            <button className="btn" onClick={() => fetch("/api/runs", { method: "DELETE" })}>Cancel</button>
          ) : live.phase === "done" ? (
            <button className="btn primary" onClick={showResults}>View results →</button>
          ) : null}
        </div>
      </div>
      {running && <pre className="tail" ref={tailRef}>{live.tail || (live.phase === "loading" ? "waiting for the model…" : "")}</pre>}
      {live.last.length > 0 && (
        <div className="donelist">
          {live.last.map((r) => (
            <div key={r.docId}>
              <span className="mono">{r.docId}</span>
              <span>
                <b>{r.overall.toFixed(1)}</b> <span className="small">· {r.seconds.toFixed(0)}s</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
