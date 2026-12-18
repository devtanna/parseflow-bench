import { leaderboard, recentRuns } from "@/lib/results";
import { cancelRun, startRun } from "@/lib/runner";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ leaderboard: leaderboard(), runs: recentRuns() });
}

/** Start a run: { model, docIds }. */
export async function POST(req: Request) {
  const { model, docIds } = (await req.json()) as { model?: string; docIds?: string[] };
  if (!model || !docIds?.length) return Response.json({ error: "model and docIds are required" }, { status: 400 });
  try {
    return Response.json({ runId: startRun(model, docIds) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 409 });
  }
}

/** Cancel the live run. */
export async function DELETE() {
  cancelRun();
  return Response.json({ ok: true });
}
