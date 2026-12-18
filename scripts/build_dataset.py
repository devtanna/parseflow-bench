"""Build a benchmark version from Parseflow Synth output.

Ranks every generated document by parsing complexity, picks a diverse set of the
hardest ones (families x languages), and copies them into public/bench/<version>/
with page images, ground-truth Markdown and the key fields to score.

Run with the generator's Python (it has pypdfium2 and Pillow):
    make dataset          # or see the Makefile for the full command
"""

from __future__ import annotations

import argparse
import collections
import json
import re
import shutil
import unicodedata
from datetime import date
from pathlib import Path

import pypdfium2 as pdfium

DPI = 150           # page images sent to the models
MAX_SIDE = 2000     # cap the long side (px)
THUMB_W = 300       # gallery thumbnails
MAX_PAGES = 4       # keep local runs reasonable


# ---------------------------------------------------------------- ranking

def walk(blocks):
    for b in blocks or []:
        yield b
        yield from walk(b.get("children"))
        for it in b.get("items") or []:
            yield from walk(it.get("blocks"))
        for sect in ("header_rows", "body_rows", "footer_rows"):
            for r in b.get(sect) or []:
                for c in r.get("cells") or []:
                    yield from walk(c.get("blocks"))


def describe(doc_dir: Path) -> dict:
    gt = json.loads((doc_dir / "ground_truth.json").read_text())
    meta = json.loads((doc_dir / "metadata.json").read_text())
    d = gt["document"]
    tables = cells = spans = nested = 0
    for b in walk(d["blocks"]):
        if b.get("type") != "table" or not b.get("visible", True):
            continue
        tables += 1
        for sect in ("header_rows", "body_rows", "footer_rows"):
            for r in b.get(sect) or []:
                for c in r.get("cells") or []:
                    cells += 1
                    spans += (c.get("colspan") or 1) > 1 or (c.get("rowspan") or 1) > 1
                    nested += bool(c.get("blocks"))
    fields = sum(1 for f in d["fields"] if f.get("visible"))
    pages = meta["page"]["count"]
    lang = d["language"]["mode"]
    chars = len((doc_dir / "ground_truth.md").read_text())
    form = meta["template"]["form"]
    # Tables and spans dominate, then multi-page, field density and length.
    score = (tables * 4 + cells * 0.15 + spans * 3 + nested * 6 + fields * 0.2
             + (pages - 1) * 6 + chars / 800 + (4 if lang == "mixed" else 0) + (3 if form == "receipt" else 0))
    return dict(source=str(doc_dir), source_id=doc_dir.name, family=d["family"], subtype=d["subtype"],
                title=d.get("title") or "", lang=lang, template=meta["template"]["id"], pages=pages,
                tables=tables, cells=cells, spans=spans, nested=nested, fields=fields, chars=chars,
                complexity=round(score, 1))


def select(rows: list[dict], n: int, quota: dict[str, int]) -> list[dict]:
    """Round-robin over families (hardest first), each round taking a family's hardest
    document in the language that is furthest behind its quota."""
    rows = sorted((r for r in rows if 1 <= r["pages"] <= MAX_PAGES), key=lambda r: -r["complexity"])
    by_family = collections.defaultdict(list)
    for r in rows:
        by_family[r["family"]].append(r)
    families = sorted(by_family, key=lambda f: -by_family[f][0]["complexity"])
    lang_n, tpl_n, chosen, used = collections.Counter(), collections.Counter(), [], set()
    per_family = {"invoice": 3}
    for rnd in range(3):
        for f in families:
            if len(chosen) >= n:
                break
            if sum(c["family"] == f for c in chosen) >= per_family.get(f, 2 if rnd < 2 else 0):
                continue
            have = {c["lang"] for c in chosen if c["family"] == f}
            pick = None
            for lang in sorted(quota, key=lambda l: lang_n[l] / quota[l]):
                if lang_n[lang] >= quota[lang] or lang in have:
                    continue
                pick = next((r for r in by_family[f] if r["lang"] == lang and r["source"] not in used
                             and tpl_n[r["template"]] < 6), None)
                if pick:
                    break
            if pick:
                chosen.append(pick)
                used.add(pick["source"])
                lang_n[pick["lang"]] += 1
                tpl_n[pick["template"]] += 1
    return sorted(chosen, key=lambda r: -r["complexity"])


# ---------------------------------------------------------------- export

def norm(s: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", s)).strip()


def key_fields(doc_dir: Path) -> list[dict]:
    """Printed field values to look for in a model's output. Values that are too short
    to be meaningful on their own (a quantity of '2') are left out."""
    d = json.loads((doc_dir / "ground_truth.json").read_text())["document"]
    out, seen = [], set()
    for f in d["fields"]:
        text = norm(str(f.get("visible_text") or ""))
        if not f.get("visible") or len(text) < 3 or re.fullmatch(r"\d{1,2}", text) or text in seen:
            continue
        seen.add(text)
        out.append({"name": f["name"], "text": text, "type": f.get("value_type", "text")})
    return out


def render(pdf: Path, dest: Path) -> list[dict]:
    pages = []
    doc = pdfium.PdfDocument(str(pdf))
    for i, page in enumerate(doc, start=1):
        w_pt, h_pt = page.get_size()
        scale = min(DPI / 72, MAX_SIDE / max(w_pt, h_pt))
        img = page.render(scale=scale).to_pil().convert("RGB")
        img.save(dest / f"page-{i}.png", optimize=True)
        if i == 1:
            t = img.copy()
            t.thumbnail((THUMB_W, THUMB_W * 4))
            t.save(dest / "thumb.jpg", quality=82)
        pages.append({"w": img.width, "h": img.height})
    doc.close()
    return pages


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--version", required=True, help="benchmark version, e.g. v0.1")
    ap.add_argument("--out", default="public/bench")
    ap.add_argument("--count", type=int, default=30)
    ap.add_argument("--quota", default="de=12,en=10,mixed=8")
    ap.add_argument("pools", nargs="+", help="Parseflow Synth dataset directories (with documents/)")
    a = ap.parse_args()

    quota = {k: int(v) for k, v in (p.split("=") for p in a.quota.split(","))}
    assert sum(quota.values()) == a.count, "quota must add up to --count"

    rows = []
    for pool in a.pools:
        for doc_dir in sorted(Path(pool, "documents").iterdir()):
            if (doc_dir / "ground_truth.json").exists():
                rows.append(describe(doc_dir))
    print(f"ranked {len(rows)} documents from {len(a.pools)} pools")

    chosen = select(rows, a.count, quota)
    root = Path(a.out, a.version)
    if root.exists():
        shutil.rmtree(root)
    docs = []
    for i, r in enumerate(chosen, start=1):
        src = Path(r["source"])
        doc_id = f"{r['lang']}-{r['family'].replace('_', '-')}-{i:02d}"
        dest = root / doc_id
        dest.mkdir(parents=True)
        shutil.copy(src / "document.pdf", dest / "document.pdf")
        shutil.copy(src / "ground_truth.md", dest / "ground_truth.md")
        fields = key_fields(src)
        (dest / "fields.json").write_text(json.dumps(fields, ensure_ascii=False, indent=1))
        page_sizes = render(src / "document.pdf", dest)
        meta = json.loads((src / "metadata.json").read_text())
        docs.append({"id": doc_id, **{k: v for k, v in r.items() if k != "source"},
                     "source_dataset": src.parent.parent.name, "key_fields": len(fields),
                     "page_sizes": page_sizes, "seed": str(meta.get("seed"))})
        print(f"  {doc_id:40s} {r['pages']}p  {r['tables']:>2} tables  {len(fields):>3} fields  {r['complexity']}")

    gen_versions = json.loads((Path(chosen[0]["source"]) / "metadata.json").read_text()).get("versions", {})
    manifest = {
        "version": a.version,
        "created": date.today().isoformat(),
        "generator": "Parseflow Synth",
        "generator_versions": gen_versions,
        "selection": {"count": a.count, "quota": quota, "max_pages": MAX_PAGES, "dpi": DPI},
        "documents": docs,
    }
    (root / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1))
    total_pages = sum(d["pages"] for d in docs)
    print(f"wrote {len(docs)} documents ({total_pages} pages) to {root}")


if __name__ == "__main__":
    main()
