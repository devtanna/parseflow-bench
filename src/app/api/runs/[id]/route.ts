import { deleteRun, runResults } from "@/lib/results";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: RouteContext<"/api/runs/[id]">) {
  const { id } = await ctx.params;
  const rows = runResults(Number(id)).map(({ output_md: _omit, ...r }) => ({ ...r, missed_fields: JSON.parse(r.missed_fields) }));
  return Response.json({ results: rows });
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/runs/[id]">) {
  const { id } = await ctx.params;
  deleteRun(Number(id));
  return Response.json({ ok: true });
}
