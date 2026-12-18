import { STARTER_MODELS } from "@/lib/models";
import { installedModels, pulls } from "@/lib/ollama";
import { live } from "@/lib/runner";

export const dynamic = "force-dynamic";

/** Ollama reachability, installed models, pulls in progress and the live run. Polled by the UI. */
export async function GET() {
  const installed = await installedModels();
  const has = (id: string) => !!installed?.some((n) => n === id || (!id.includes(":") && n === `${id}:latest`));
  return Response.json({
    ollama: installed !== null,
    models: STARTER_MODELS.map((m) => ({ ...m, installed: has(m.id) })),
    installed: installed ?? [],
    pulls: [...pulls.values()],
    live: live(),
  });
}
