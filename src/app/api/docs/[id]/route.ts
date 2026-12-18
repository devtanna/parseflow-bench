import { groundTruth, keyFields, manifest } from "@/lib/bench";
import { docOutputs } from "@/lib/results";

export const dynamic = "force-dynamic";

/** Ground truth, key fields and every model's latest output for one document. */
export async function GET(_req: Request, ctx: RouteContext<"/api/docs/[id]">) {
  const { id } = await ctx.params;
  if (!manifest().documents.some((d) => d.id === id)) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ groundTruth: groundTruth(id), fields: keyFields(id), outputs: docOutputs(id) });
}
