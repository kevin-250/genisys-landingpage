import { bad, meta, readBody, str, stored } from "@/lib/appApi";
import { addChat } from "@/lib/store";

// One finished request from the app: what the user asked, how it was handled, what they got back.
// Sent only when the user turned on "Share conversations" in the app; the app scrubs their folder and user name first.
export async function POST(req: Request) {
  const b = await readBody(req);
  if (!b) return bad("invalid body");
  const ask = str(b.ask, 1000);
  if (!ask) return bad("missing ask");
  const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(Math.round(v), max) : undefined);
  return stored(() =>
    addChat({
      ...meta(b),
      ask,
      answer: str(b.answer, 4000),
      route: str(b.route, 20),
      action: str(b.action, 40),
      params: str(b.params, 600),
      mode: str(b.mode, 10),
      ok: b.ok === true,
      ms: num(b.ms, 3_600_000),
      modelCalls: num(b.modelCalls, 100),
    }),
  );
}
