import { APP_REPO } from "@/lib/github";
// Tiny Upstash Redis client over its REST API (plain fetch, no package).
// Vercel's Upstash integration adds KV_REST_API_URL / KV_REST_API_TOKEN to the project's env vars.
const REDIS_URL = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
export const storageConnected = Boolean(REDIS_URL && REDIS_TOKEN);

export type Release = { version: string; exe: string; zip?: string; at: number };
type Cmd = (string | number)[];

// shortcut: without the env vars (local dev) data lives in memory and resets on restart; connect Upstash before going live.
// Kept on globalThis so every route in the same dev process shares one copy.
const g = globalThis as typeof globalThis & { __genisysMem?: Map<string, unknown> };
const mem = (g.__genisysMem ??= new Map());
function memRun([op, key, ...args]: Cmd): unknown {
  const k = String(key);
  const list = () => (mem.get(k) as string[] | undefined) ?? [];
  const hash = () => (mem.get(k) as Record<string, string> | undefined) ?? {};
  switch (op) {
    case "HSET": {
      const h = hash();
      const isNew = !(String(args[0]) in h);
      mem.set(k, { ...h, [String(args[0])]: String(args[1]) });
      return isNew ? 1 : 0;
    }
    case "HGETALL":
      return Object.entries(hash()).flat();
    case "HLEN":
      return Object.keys(hash()).length;
    case "LLEN":
      return list().length;
    case "INCR": {
      const v = ((mem.get(k) as number | undefined) ?? 0) + 1;
      mem.set(k, v);
      return v;
    }
    case "MGET":
      return [key, ...args].map((x) => mem.get(String(x)) ?? null);
    case "LPUSH":
      mem.set(k, [String(args[0]), ...list()]);
      return list().length;
    case "LTRIM":
      mem.set(k, list().slice(Number(args[0]), Number(args[1]) + 1));
      return "OK";
    case "SADD": {
      const s = new Set(list());
      const had = s.has(String(args[0]));
      mem.set(k, [...s.add(String(args[0]))]);
      return had ? 0 : 1;
    }
    case "SCARD":
      return list().length;
    case "EXPIRE":
      return 1; // in-memory data never outlives the dev process anyway
    case "DEL":
      return mem.delete(k) ? 1 : 0;
    case "LRANGE":
      return list().slice(Number(args[0]), Number(args[1]) + 1);
    default:
      throw new Error(`unsupported ${op}`);
  }
}

async function run(cmds: Cmd[]): Promise<unknown[]> {
  if (!storageConnected) return cmds.map(memRun);
  const res = await fetch(`${REDIS_URL}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` },
    body: JSON.stringify(cmds),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Redis HTTP ${res.status}`);
  const out = (await res.json()) as { result?: unknown; error?: string }[];
  return out.map((r) => {
    if (r.error) throw new Error(r.error);
    return r.result;
  });
}

const day = (d = new Date()) => d.toISOString().slice(0, 10); // UTC day
const KEY = { visit: "visits", download: "downloads" } as const;

/** Two products share this database: Genisys keeps the original key names, Argus's keys start with "argus:". */
export type AppId = "genisys" | "argus";
export const APPS: AppId[] = ["genisys", "argus"];
const k = (app: AppId, key: string) => (app === "argus" ? `argus:${key}` : key);
/** Which product a desktop-app request came from: Argus sends app "gargantua" (its old name) or "argus". */
export const appOf = (v: unknown): AppId => (v === "argus" || v === "gargantua" ? "argus" : "genisys");

export async function track(type: keyof typeof KEY, app: AppId = "genisys") {
  await run([["INCR", k(app, KEY[type])], ["INCR", k(app, `${KEY[type]}:${day()}`)]]);
}

/** Totals plus the last `n` days (oldest first). */
export async function stats(n = 14, app: AppId = "genisys") {
  const days = Array.from({ length: n }, (_, i) => day(new Date(Date.now() - (n - 1 - i) * 86_400_000)));
  const keys = ["visits", "downloads", ...days.map((d) => `visits:${d}`), ...days.map((d) => `downloads:${d}`)].map((x) => k(app, x));
  const [vals] = (await run([["MGET", ...keys]])) as unknown[][];
  const num = (v: unknown) => Number(v ?? 0) || 0;
  return {
    visits: num(vals[0]),
    downloads: num(vals[1]),
    days: days.map((d, i) => ({ day: d, visits: num(vals[2 + i]), downloads: num(vals[2 + n + i]) })),
  };
}

/** Daily check-in from the app: one install counts once per day. Kept 120 days. */
export async function markActive(installId: string, app: AppId) {
  const key = k(app, `active:${day()}`);
  await run([["SADD", key, installId], ["EXPIRE", key, 120 * 86_400]]);
}

/** Installs that opened the app on each of the last `n` days (oldest first). */
export async function activeDays(n: number, app: AppId) {
  const days = Array.from({ length: n }, (_, i) => day(new Date(Date.now() - (n - 1 - i) * 86_400_000)));
  const counts = (await run(days.map((d) => ["SCARD", k(app, `active:${d}`)]))) as number[];
  return counts.map((c) => Number(c) || 0);
}

/** First launch of an install: each installId counts once, ever (a set per app), plus a count of new installs per day. */
export async function markInstall(installId: string, app: AppId) {
  const [isNew] = (await run([["SADD", k(app, "installs"), installId]])) as number[];
  if (isNew === 1) await run([["INCR", k(app, `installs:${day()}`)]]);
}

/** Unique installs all time, and new installs on each of the last `n` days (oldest first). */
export async function installStats(n: number, app: AppId) {
  const days = Array.from({ length: n }, (_, i) => day(new Date(Date.now() - (n - 1 - i) * 86_400_000)));
  const [total, perDay] = (await run([["SCARD", k(app, "installs")], ["MGET", ...days.map((d) => k(app, `installs:${d}`))]])) as [number, unknown[]];
  return { total: Number(total) || 0, days: (perDay ?? []).map((v) => Number(v ?? 0) || 0) };
}

export async function releases(limit = 20): Promise<Release[]> {
  const [rows] = (await run([["LRANGE", "releases", 0, limit - 1]])) as string[][];
  return (rows ?? []).map((r) => JSON.parse(r) as Release);
}

/** The link pasted in /admin, if any. Links to our own GitHub releases are skipped: the newest release is used automatically, so an old one never pins the Download button. */
export async function latestRelease(): Promise<Release | null> {
  const r = (await releases(1))[0];
  return r && !`${r.exe ?? ""} ${r.zip ?? ""}`.includes(`github.com/${APP_REPO}/`) ? r : null;
}

export async function addRelease(r: Release) {
  await run([["LPUSH", "releases", JSON.stringify(r)], ["LTRIM", "releases", 0, 49]]);
}

/** Drops the manual links, so the homepage goes back to the newest GitHub release. */
export async function clearReleases() {
  await run([["DEL", "releases"]]);
}

/* ---------- Desktop apps: accounts, error reports, user reports (per product) ---------- */

export type PcSpecs = { os?: string; cpu?: string; cores?: number; ramGB?: number; gpu?: string; screen?: string; disk?: { sizeGB?: number; freeGB?: number } };
export type GithubProfile = { login: string; id?: number; avatar?: string; company?: string; location?: string; followers?: number; publicRepos?: number; createdAt?: string };
/** onboarded: false = signed in but has not finished the first-run setup yet; missing = older app versions, which only register after it. */
export type AppUser = { email: string; name?: string; theme?: string; installId: string; version?: string; os?: string; specs?: PcSpecs; github?: GithubProfile; onboarded?: boolean; at: number };
export type AppError = { kind: string; message: string; stack?: string; installId?: string; version?: string; os?: string; at: number };
export type AppReport = { type: string; message: string; email?: string; name?: string; installId?: string; version?: string; os?: string; at: number };

const parse = <T>(rows: unknown) => ((rows as string[] | null) ?? []).map((r) => JSON.parse(r) as T);

/** One entry per email, so reinstalling never counts a user twice. */
export async function saveUser(u: AppUser, app: AppId = "genisys") {
  const [isNew] = (await run([["HSET", k(app, "users"), u.email, JSON.stringify(u)]])) as number[];
  if (isNew === 1) await run([["INCR", k(app, `signups:${day()}`)]]);
}

export async function listUsers(app: AppId = "genisys"): Promise<AppUser[]> {
  const [flat] = (await run([["HGETALL", k(app, "users")]])) as string[][];
  const users: AppUser[] = [];
  for (let i = 1; i < (flat ?? []).length; i += 2) users.push(JSON.parse(flat[i]) as AppUser);
  return users.sort((a, b) => b.at - a.at);
}

export async function appCounts(app: AppId = "genisys") {
  const [users, errors, reports] = (await run([["HLEN", k(app, "users")], ["LLEN", k(app, "errors")], ["LLEN", k(app, "reports")]])) as number[];
  return { users: Number(users) || 0, errors: Number(errors) || 0, reports: Number(reports) || 0 };
}

export async function addError(e: AppError, app: AppId = "genisys") {
  await run([["LPUSH", k(app, "errors"), JSON.stringify(e)], ["LTRIM", k(app, "errors"), 0, 499]]);
}
export async function listErrors(limit = 200, app: AppId = "genisys") {
  const [rows] = await run([["LRANGE", k(app, "errors"), 0, limit - 1]]);
  return parse<AppError>(rows);
}
export async function clearErrors(app: AppId = "genisys") {
  await run([["DEL", k(app, "errors")]]);
}

export async function addReport(r: AppReport, app: AppId = "genisys") {
  await run([["LPUSH", k(app, "reports"), JSON.stringify(r)], ["LTRIM", k(app, "reports"), 0, 999]]);
}
export async function listReports(limit = 200, app: AppId = "genisys") {
  const [rows] = await run([["LRANGE", k(app, "reports"), 0, limit - 1]]);
  return parse<AppReport>(rows);
}

/* ---------- Desktop app: conversations shared for training (opt-in in the app's Settings) ---------- */

export type AppChat = {
  ask: string; answer?: string; route?: string; action?: string; params?: string; ok: boolean;
  ms?: number; modelCalls?: number; mode?: string; installId?: string; version?: string; os?: string; at: number;
};

export async function addChat(c: AppChat) {
  await run([["LPUSH", "chats", JSON.stringify(c)], ["LTRIM", "chats", 0, 4999]]);
}
export async function listChats(limit = 5000) {
  const [rows] = await run([["LRANGE", "chats", 0, limit - 1]]);
  return parse<AppChat>(rows);
}
export async function clearChats() {
  await run([["DEL", "chats"]]);
}
