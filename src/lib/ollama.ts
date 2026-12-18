// Minimal Ollama client: tags, show, load, streaming chat and pull.

export const OLLAMA = (process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434").replace(/\/$/, "");

export async function installedModels(): Promise<string[] | null> {
  try {
    const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(2000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { models: { name: string }[] };
    return j.models.map((m) => m.name);
  } catch {
    return null; // Ollama not running
  }
}

export async function capabilities(model: string): Promise<string[]> {
  const r = await fetch(`${OLLAMA}/api/show`, { method: "POST", body: JSON.stringify({ model }) });
  if (!r.ok) throw new Error(`Model ${model} is not installed in Ollama (${r.status}).`);
  const j = (await r.json()) as { capabilities?: string[] };
  return j.capabilities ?? [];
}

/** Load the model into memory so load time is not counted as parse time. */
export async function loadModel(model: string, signal: AbortSignal): Promise<void> {
  const r = await fetch(`${OLLAMA}/api/generate`, {
    method: "POST",
    body: JSON.stringify({ model, keep_alive: "15m" }),
    signal,
  });
  if (!r.ok) throw new Error(`Could not load ${model}: ${await r.text()}`);
  await r.text();
}

async function* ndjson(body: ReadableStream<Uint8Array>): AsyncGenerator<Record<string, unknown>> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line);
    }
  }
  if (buf.trim()) yield JSON.parse(buf);
}

export type ChatOpts = {
  model: string;
  prompt: string;
  imageBase64: string;
  think: boolean | undefined; // undefined: model has no thinking switch
  signal: AbortSignal;
  onToken: (text: string) => void;
};

const LOOP_WINDOW = 1000; // chars at the end of the output that must be one repeated unit
const LOOP_MAX_PERIOD = 200; // longest repeated unit considered (covers repeated lines and table rows)

/**
 * If the output ends in a degenerate loop (at least LOOP_WINDOW chars made of one unit of up to
 * LOOP_MAX_PERIOD chars, repeated), return where the loop starts and the unit length.
 * Legitimate content (dot leaders, rule lines, table separators) is far shorter than the window.
 */
export function findLoop(text: string): { start: number; period: number } | null {
  const n = text.length;
  if (n < LOOP_WINDOW) return null;
  for (let p = 1; p <= LOOP_MAX_PERIOD; p++) {
    // Walk back while each char equals the one p positions earlier.
    let i = n - 1;
    while (i - p >= 0 && text[i] === text[i - p]) i--;
    // text[i-p+1 .. n) is periodic with period p
    if (n - (i - p + 1) >= LOOP_WINDOW) return { start: i - p + 1, period: p };
  }
  return null;
}

export type PageOutput = { text: string; tokens: number; looped: boolean };

/**
 * One page in, Markdown out (streamed). Stops early when the model gets stuck repeating itself;
 * the output then keeps one copy of the repeated unit and `looped` is set.
 */
export async function parsePage(o: ChatOpts): Promise<PageOutput> {
  const stop = new AbortController();
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: "POST",
    signal: AbortSignal.any([o.signal, stop.signal]),
    body: JSON.stringify({
      model: o.model,
      stream: true,
      keep_alive: "15m",
      ...(o.think === undefined ? {} : { think: o.think }),
      options: { temperature: 0, seed: 42, num_ctx: 16384, num_predict: 6144 },
      messages: [{ role: "user", content: o.prompt, images: [o.imageBase64] }],
    }),
  });
  if (!r.ok || !r.body) throw new Error(`Ollama error ${r.status}: ${await r.text()}`);
  let text = "";
  let tokens = 0;
  let chunks = 0;
  try {
    for await (const chunk of ndjson(r.body)) {
      if (chunk.error) throw new Error(String(chunk.error));
      const piece = (chunk.message as { content?: string } | undefined)?.content ?? "";
      if (piece) {
        text += piece;
        o.onToken(piece);
        chunks++;
      }
      if (chunk.done) tokens = Number(chunk.eval_count ?? 0);
      if (chunks % 25 === 0) {
        const loop = findLoop(text);
        if (loop) {
          stop.abort();
          return { text: text.slice(0, loop.start + loop.period), tokens: chunks, looped: true };
        }
      }
    }
  } catch (e) {
    if (!stop.signal.aborted) throw e;
  }
  return { text, tokens, looped: false };
}

export type PullState = { model: string; status: string; completed: number; total: number; done: boolean; error?: string };

const g = globalThis as unknown as { __pulls?: Map<string, PullState> };
export const pulls: Map<string, PullState> = (g.__pulls ??= new Map());

/** Start `ollama pull` in the background; progress is read from `pulls`. */
export function startPull(model: string): void {
  const cur = pulls.get(model);
  if (cur && !cur.done) return;
  const st: PullState = { model, status: "starting", completed: 0, total: 0, done: false };
  pulls.set(model, st);
  (async () => {
    try {
      const r = await fetch(`${OLLAMA}/api/pull`, { method: "POST", body: JSON.stringify({ model, stream: true }) });
      if (!r.ok || !r.body) throw new Error(`Ollama error ${r.status}`);
      for await (const c of ndjson(r.body)) {
        if (c.error) throw new Error(String(c.error));
        st.status = String(c.status ?? st.status);
        if (c.total) {
          st.total = Number(c.total);
          st.completed = Number(c.completed ?? 0);
        }
      }
      st.status = "success";
    } catch (e) {
      st.error = (e as Error).message;
    } finally {
      st.done = true;
    }
  })();
}
