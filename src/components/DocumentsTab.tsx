"use client";

import { useEffect, useMemo, useState } from "react";
import { type BenchDoc, LANG_LABEL, type Lang } from "./types";

type Output = { model: string; overall: number; text: number; fields: number; seconds: number; missed: string[]; output: string; error: string | null };
type Detail = { groundTruth: string; fields: { name: string; text: string }[]; outputs: Output[] };

const label = (s: string) => s.replace(/_/g, " ");

export default function DocumentsTab({
  version, docs, openId, setOpenId,
}: { version: string; docs: BenchDoc[]; openId: string | null; setOpenId: (id: string | null) => void }) {
  const [lang, setLang] = useState<"all" | Lang>("all");
  const [q, setQ] = useState("");

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return docs.filter(
      (d) =>
        (lang === "all" || d.lang === lang) &&
        (!needle || [d.id, d.family, d.subtype, d.template, d.title].join(" ").toLowerCase().includes(needle)),
    );
  }, [docs, lang, q]);

  const idx = shown.findIndex((d) => d.id === openId);
  const base = `/bench/${version}`;

  return (
    <>
      <div className="toolbar">
        <div className="pills">
          {(["all", "de", "en", "mixed"] as const).map((l) => (
            <button key={l} className={`pill ${lang === l ? "on" : ""}`} onClick={() => setLang(l)}>
              {l === "all" ? "All" : LANG_LABEL[l]}
              <span className="n">{l === "all" ? docs.length : docs.filter((d) => d.lang === l).length}</span>
            </button>
          ))}
        </div>
        <input className="search" placeholder="Search family, template…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="grid">
        {shown.map((d) => (
          <button key={d.id} className="card" onClick={() => setOpenId(d.id)} title={d.title}>
            <div className="thumb">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${base}/${d.id}/thumb.jpg`} alt={d.title} loading="lazy" />
              {d.pages > 1 && <span className="pages">{d.pages}p</span>}
            </div>
            <div className="cap">{d.id}</div>
          </button>
        ))}
      </div>

      {idx >= 0 && (
        <Lightbox
          doc={shown[idx]}
          base={base}
          close={() => setOpenId(null)}
          prev={() => setOpenId(shown[(idx - 1 + shown.length) % shown.length].id)}
          next={() => setOpenId(shown[(idx + 1) % shown.length].id)}
          position={`${idx + 1} of ${shown.length}`}
        />
      )}
    </>
  );
}

function Lightbox({
  doc, base, close, prev, next, position,
}: { doc: BenchDoc; base: string; close: () => void; prev: () => void; next: () => void; position: string }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [view, setView] = useState("truth");

  useEffect(() => {
    setDetail(null);
    fetch(`/api/docs/${doc.id}`).then((r) => r.json()).then((d: Detail) => {
      setDetail(d);
      setView(d.outputs[0]?.model ?? "truth");
    });
  }, [doc.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowLeft") prev();
      if (e.key === "ArrowRight") next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, prev, next]);

  const out = detail?.outputs.find((o) => o.model === view);
  const fieldName = new Map(detail?.fields.map((f) => [f.name, f.text]));

  return (
    <div className="lb" onClick={close}>
      <button className="btn sm lb-close" onClick={close}>Close ✕</button>
      <div className="lb-nav"><button onClick={(e) => { e.stopPropagation(); prev(); }} aria-label="Previous">‹</button></div>

      <div className="lb-page" onClick={(e) => e.stopPropagation()}>
        {doc.page_sizes.map((_, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={`${base}/${doc.id}/page-${i + 1}.png`} alt={`page ${i + 1}`} style={{ maxWidth: doc.page_sizes[i].w }} />
        ))}
        <div className="small mono">{doc.id} · {position}</div>
      </div>

      <aside className="lb-side" onClick={(e) => e.stopPropagation()}>
        <div>
          <div style={{ fontWeight: 600 }}>{doc.title || label(doc.subtype)}</div>
          <div className="small mono">{doc.id}</div>
        </div>
        <dl className="meta">
          <dt>Family</dt><dd>{label(doc.family)} · {label(doc.subtype)}</dd>
          <dt>Language</dt><dd>{LANG_LABEL[doc.lang]}</dd>
          <dt>Template</dt><dd className="mono small">{doc.template}</dd>
          <dt>Pages</dt><dd>{doc.pages}</dd>
          <dt>Tables</dt><dd>{doc.tables} ({doc.cells} cells{doc.spans ? `, ${doc.spans} merged` : ""}{doc.nested ? `, ${doc.nested} nested` : ""})</dd>
          <dt>Key fields</dt><dd>{doc.key_fields}</dd>
          <dt>Complexity</dt><dd>{doc.complexity}</dd>
        </dl>
        <div className="pills">
          <a className="btn sm" href={`${base}/${doc.id}/document.pdf`} target="_blank" rel="noreferrer">PDF</a>
          <select className="search" value={view} onChange={(e) => setView(e.target.value)} style={{ flex: 1, minWidth: 0 }}>
            <option value="truth">Ground truth</option>
            {detail?.outputs.map((o) => (
              <option key={o.model} value={o.model}>{o.model} · {o.overall.toFixed(1)}</option>
            ))}
          </select>
        </div>
        {out && (
          <div className="small">
            Overall <b>{out.overall.toFixed(1)}</b> · Text {out.text.toFixed(1)} · Fields {out.fields.toFixed(1)} · {out.seconds.toFixed(0)}s
            {out.error && <div className="err">{out.error}</div>}
            {out.missed.length > 0 && (
              <div className="missed" title={out.missed.join("\n")}>
                Missed {out.missed.length}: {out.missed.slice(0, 6).map((n) => fieldName.get(n) ?? n).join(" · ")}
                {out.missed.length > 6 && " …"}
              </div>
            )}
          </div>
        )}
        <pre className="out">{!detail ? "loading…" : out ? out.output || "(empty output)" : detail.groundTruth}</pre>
      </aside>

      <div className="lb-nav"><button onClick={(e) => { e.stopPropagation(); next(); }} aria-label="Next">›</button></div>
    </div>
  );
}
