import { bad, meta, readBody, stored } from "@/lib/appApi";
import { appOf, markInstall } from "@/lib/store";

// First launch of a new install (same body as heartbeat: app, installId, version, os; no personal data).
// Each installId counts once, so relaunches and repeated pings never inflate the number.
export async function POST(req: Request) {
  const b = await readBody(req);
  if (!b) return bad("invalid body");
  const { installId } = meta(b);
  if (!installId) return bad("missing installId");
  return stored(() => markInstall(installId, appOf(b.app)));
}
