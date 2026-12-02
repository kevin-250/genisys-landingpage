import { bad, meta, readBody, stored } from "@/lib/appApi";
import { appOf, markActive } from "@/lib/store";

// Once-a-day check-in from the desktop app (no email or personal data): counts daily active installs.
export async function POST(req: Request) {
  const b = await readBody(req);
  if (!b) return bad("invalid body");
  const { installId } = meta(b);
  if (!installId) return bad("missing installId");
  return stored(() => markActive(installId, appOf(b.app)));
}
