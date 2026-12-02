import { isAdmin } from "@/lib/admin";
import { listChats } from "@/lib/store";

// Training export: every shared conversation as JSON Lines (one {"ask","answer",...} per line), oldest first.
export async function GET(req: Request) {
  if (!(await isAdmin())) return new Response("not allowed", { status: 403 });
  const only = new URL(req.url).searchParams.get("only");
  const rows = (await listChats()).filter((c) => (only === "ok" ? c.ok : only === "failed" ? !c.ok : true)).reverse();
  return new Response(rows.map((c) => JSON.stringify(c)).join("\n") + "\n", {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "content-disposition": `attachment; filename="genisys-chats-${new Date().toISOString().slice(0, 10)}.jsonl"` },
  });
}
