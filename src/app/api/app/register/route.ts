import { bad, isEmail, meta, readBody, str, stored } from "@/lib/appApi";
import { appOf, saveUser, type GithubProfile, type PcSpecs } from "@/lib/store";

const num = (v: unknown, max: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : undefined);
// PC specs from the app (untrusted): only known fields, size-limited.
function specsOf(v: unknown): PcSpecs | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const d = o.disk && typeof o.disk === "object" ? (o.disk as Record<string, unknown>) : {};
  return {
    os: str(o.os, 80), cpu: str(o.cpu, 100), cores: num(o.cores, 512), ramGB: num(o.ramGB, 4096), gpu: str(o.gpu, 120), screen: str(o.screen, 20),
    disk: { sizeGB: num(d.sizeGB, 1e6), freeGB: num(d.freeGB, 1e6) },
  };
}

// "Continue with GitHub" profile (untrusted): a valid username, and an avatar only from GitHub's own image host.
function githubOf(v: unknown): GithubProfile | undefined {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const login = str(o.login, 39);
  if (!login || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(login)) return undefined;
  const avatar = str(o.avatarUrl ?? o.avatar, 200); // Argus sends avatarUrl
  return {
    login, id: num(o.id, 1e12), avatar: avatar?.startsWith("https://avatars.githubusercontent.com/") ? avatar : undefined,
    company: str(o.company, 100), location: str(o.location, 100), followers: num(o.followers, 1e9), publicRepos: num(o.publicRepos, 1e7), createdAt: str(o.createdAt, 30),
  };
}

// Desktop app sign-up (first-run setup): email is the account; the rest is optional.
export async function POST(req: Request) {
  const b = await readBody(req);
  if (!b) return bad("invalid body");
  const email = str(b.email, 254)?.toLowerCase();
  if (!isEmail(email)) return bad("invalid email");
  const m = meta(b);
  if (!m.installId) return bad("missing installId");
  return stored(() =>
    saveUser({ ...m, installId: m.installId!, email, name: str(b.name, 60), theme: str(b.theme, 10), specs: specsOf(b.specs), github: githubOf(b.github),
      onboarded: typeof b.onboarded === "boolean" ? b.onboarded : undefined }, appOf(b.app)),
  );
}
