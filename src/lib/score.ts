// Deterministic scoring, no LLM judge. Two numbers per document, both 0-100:
//
//   Text   1 - word-level edit distance between the model's Markdown and the ground truth,
//          after both are reduced to plain words (formatting, tags and spacing ignored).
//          Catches omissions, hallucinations and reading-order errors.
//   Fields share of the document's key printed values (amounts, dates, IDs, names) found
//          verbatim in the output. One wrong digit fails the field, as it would in production.
//
//   Overall = mean(Text, Fields).

import type { KeyField } from "./bench";

const QUOTES: [RegExp, string][] = [
  [/[\u2018\u2019\u201A\u201B\u2032]/g, "'"],
  [/[\u201C\u201D\u201E\u201F\u2033]/g, '"'],
  [/[\u2010-\u2015\u2212]/g, "-"],
  [/[\u00A0\u2007\u202F]/g, " "],
];

/** Strip Markdown/HTML syntax and normalise characters that look alike. */
export function plain(md: string): string {
  let s = md.normalize("NFC");
  s = s.replace(/<\|ref\|>|<\|\/ref\|>|<\|det\|>.*?<\|\/det\|>|<\|grounding\|>/g, " "); // DeepSeek-OCR tags
  s = s.replace(/```[a-z]*\n?/gi, " ");
  s = s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ");
  s = s.replace(/^\s{0,3}#{1,6}\s+/gm, "").replace(/^\s*[-*+]\s+/gm, "");
  s = s.replace(/\*\*|__|(?<!\w)[*_](?!\s)|(?<!\s)[*_](?!\w)|`/g, "");
  s = s.replace(/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/gm, " "); // table separator rows
  s = s.replace(/\|/g, " ");
  s = s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  for (const [re, to] of QUOTES) s = s.replace(re, to);
  return s.replace(/\s+/g, " ").trim();
}

function words(s: string): string[] {
  return s.split(" ").filter(Boolean);
}

/** Levenshtein distance over word arrays, two-row DP. */
function editDistance(a: string[], b: string[]): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = new Uint32Array(b.length + 1).map((_, j) => j);
  let cur = new Uint32Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ai = a[i - 1];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ai === b[j - 1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

export type DocScore = { text: number; fields: number; overall: number; missed: string[] };

export function scoreDoc(outputMd: string, truthMd: string, fields: KeyField[]): DocScore {
  const out = plain(outputMd);
  const truth = words(plain(truthMd));
  const pred = words(out);
  const dist = editDistance(pred, truth);
  const text = Math.max(0, 1 - dist / Math.max(truth.length, pred.length, 1)) * 100;

  const hay = ` ${out} `;
  const missed = fields.filter((f) => !hay.includes(plain(f.text))).map((f) => f.name);
  const fieldScore = fields.length ? ((fields.length - missed.length) / fields.length) * 100 : 100;

  const r = (n: number) => Math.round(n * 10) / 10;
  return { text: r(text), fields: r(fieldScore), overall: r((text + fieldScore) / 2), missed };
}
