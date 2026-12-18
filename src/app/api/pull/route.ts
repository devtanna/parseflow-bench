import { startPull } from "@/lib/ollama";

/** Download a model through Ollama (runs in the background; progress via /api/status). */
export async function POST(req: Request) {
  const { model } = (await req.json()) as { model?: string };
  if (!model) return Response.json({ error: "model is required" }, { status: 400 });
  startPull(model);
  return Response.json({ ok: true });
}
