"use client";

import { useCallback, useEffect, useState } from "react";
import DocumentsTab from "./DocumentsTab";
import ResultsTab from "./ResultsTab";
import RunTab from "./RunTab";
import type { BenchDoc, Status } from "./types";

const TABS = ["run", "results", "documents"] as const;
type Tab = (typeof TABS)[number];

export default function App({ version, docs }: { version: string; docs: BenchDoc[] }) {
  const [tab, setTab] = useState<Tab>("run");
  const [status, setStatus] = useState<Status | null>(null);
  const [openDoc, setOpenDoc] = useState<string | null>(null);

  // Tab lives in the URL hash so reloads keep it.
  useEffect(() => {
    const read = () => {
      const h = location.hash.slice(1) as Tab;
      if (TABS.includes(h)) setTab(h);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  const go = (t: Tab) => {
    location.hash = t;
    setTab(t);
  };

  const refresh = useCallback(async () => {
    const r = await fetch("/api/status", { cache: "no-store" });
    if (r.ok) setStatus(await r.json());
  }, []);

  // Poll fast while something is running or downloading, slowly otherwise.
  const busy =
    status?.live?.phase === "loading" || status?.live?.phase === "parsing" || !!status?.pulls.some((p) => !p.done);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, busy ? 700 : 5000);
    return () => clearInterval(t);
  }, [refresh, busy]);

  const pages = docs.reduce((n, d) => n + d.pages, 0);

  return (
    <>
      <header className="top">
        <div className="top-inner">
          <span className="brand">ParseFlow Bench</span>
          <span className="chip">
            {version} · {docs.length} docs · {pages} pages
          </span>
          <nav className="tabs">
            {TABS.map((t) => (
              <button key={t} className={`tab ${tab === t ? "on" : ""}`} onClick={() => go(t)}>
                {t[0].toUpperCase() + t.slice(1)}
                {t === "run" && busy && status?.live && " ●"}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <main>
        {tab === "run" && <RunTab docs={docs} status={status} refresh={refresh} showResults={() => go("results")} />}
        {tab === "results" && (
          <ResultsTab
            docs={docs}
            openDoc={(id) => {
              setOpenDoc(id);
              go("documents");
            }}
          />
        )}
        {tab === "documents" && <DocumentsTab version={version} docs={docs} openId={openDoc} setOpenId={setOpenDoc} />}
      </main>
    </>
  );
}
