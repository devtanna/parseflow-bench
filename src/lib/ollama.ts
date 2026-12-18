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

/** One page in, Markdown out (streamed). Returns the full text and output token count. */
export async function parsePage(o: ChatOpts): Promise<{ text: string; tokens: number }> {
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: "POST",
    signal: o.signal,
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
  for await (const chunk of ndjson(r.body)) {
    if (chunk.error) throw new Error(String(chunk.error));
    const piece = (chunk.message as { content?: string } | undefined)?.content ?? "";
    if (piece) {
      text += piece;
      o.onToken(piece);
    }
    if (chunk.done) tokens = Number(chunk.eval_count ?? 0);
  }
  return { text, tokens };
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
