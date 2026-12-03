/* eslint-disable @next/next/no-img-element -- tiny static SVG logo */
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { APP_COOKIE, isAdmin } from "@/lib/admin";
import { cookies } from "next/headers";
import { activeDays, appCounts, installStats, listChats, listErrors, listReports, listUsers, releases, stats, storageConnected, type AppChat, type AppError, type AppId, type AppUser } from "@/lib/store";
import { ARGUS_REPO, githubReleases, LATEST_EXE } from "@/lib/github";
import { addRelease, clearAppChats, clearAppErrors, login, logout, switchApp, switchToGithub } from "./actions";
import { BarChart, Change, TrendChart } from "./charts";

// Not linked from anywhere and kept out of search engines: reachable only by typing /admin.
// Installable on a phone ("Add to Home screen"): its own manifest, so only /admin becomes an app, not the public site.
export const metadata: Metadata = {
  title: "Admin · Genisys",
  robots: { index: false, follow: false },
  manifest: "/admin.webmanifest",
  appleWebApp: { capable: true, title: "Genisys Admin", statusBarStyle: "default" },
  icons: { apple: "/apple-touch-icon.png" },
};
export const viewport: Viewport = { themeColor: "#ece8e2", viewportFit: "cover" };

const fmt = (n: number) => n.toLocaleString("en-US");
const date = (ms: number) => new Date(ms).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
const when = (ms: number) => new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

const TABS = [
  { id: "overview", label: "Overview", icon: <path d="M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z" /> },
  { id: "users", label: "Users", icon: <path d="M16 11a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm-8 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm0 2c-2.3 0-7 1.2-7 3.5V19h7v-2.5c0-.9.4-2 2.1-2.9A10 10 0 0 0 8 13zm8 0c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4z" /> },
  { id: "reports", label: "Reports", icon: <path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zM6 9h12v2H6zm8 5H6v-2h8zm4-6H6V6h12z" /> },
  { id: "chats", label: "Conversations", icon: <path d="M4 4h16v11H7l-3 3zm3 4v2h10V8zm0 3v2h7v-2z" /> },
  { id: "errors", label: "Errors", icon: <path d="M1 21h22L12 2zm12-3h-2v-2h2zm0-4h-2v-4h2z" /> },
  { id: "releases", label: "Releases", icon: <path d="M5 20h14v-2H5zM19 9h-4V3H9v6H5l7 7z" /> },
] as const;
type Tab = (typeof TABS)[number]["id"];
// Each product in this admin: its name, GitHub releases repo, and tabs it does not have.
const PRODUCT: Record<AppId, { name: string; repo?: string; hide: Tab[] }> = {
  genisys: { name: "Genisys", hide: [] },
  argus: { name: "Argus", repo: ARGUS_REPO, hide: ["chats"] },
};

export default async function Admin(props: PageProps<"/admin">) {
  const sp = await props.searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  if (!(await isAdmin())) return <Login error={one("error") === "1"} />;
  const asked = one("tab") === "home" ? "releases" : one("tab"); // old links
  const app: AppId = (await cookies()).get(APP_COOKIE)?.value === "argus" ? "argus" : "genisys";
  const tabs = TABS.filter((t) => !PRODUCT[app].hide.includes(t.id));
  const tab: Tab = tabs.find((t) => t.id === asked)?.id ?? "overview";
  const [errors, reports] = await Promise.all([listErrors(500, app), listReports(200, app)]);
  const badge: Partial<Record<Tab, number>> = { reports: reports.length, errors: groupErrors(errors).length };

  return (
    <div className="adm">
      <header className="adm-top">
        <a className="brand" href="/admin"><img src="/logo.svg" alt="" width="26" height="26" /> Genisys <small>admin</small></a>
        <nav className="adm-tabs" aria-label="Admin">
          {tabs.map((t) => (
            <a key={t.id} href={t.id === "overview" ? "/admin" : `/admin?tab=${t.id}`} aria-current={tab === t.id ? "page" : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{t.icon}</svg>
              <span>{t.label}</span>
              {!!badge[t.id] && <b className="adm-badge">{badge[t.id]! > 99 ? "99+" : badge[t.id]}</b>}
            </a>
          ))}
        </nav>
        <form action={logout}>
          <button className="adm-icon-btn" type="submit" aria-label="Log out" title="Log out">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 17l1.4-1.4-2.6-2.6H20v-2H8.8l2.6-2.6L10 7l-5 5zM4 5h8V3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8v-2H4z" /></svg>
          </button>
        </form>
      </header>

      {!storageConnected && (
        <p className="adm-warn" role="status">
          Storage is not connected, so numbers and releases are kept in memory and will reset. Add Upstash Redis in Vercel → Storage.
        </p>
      )}

      <form action={switchApp} className="adm-app" aria-label="Product">
        {(Object.keys(PRODUCT) as AppId[]).map((id) => (
          <button key={id} name="app" value={id} aria-pressed={app === id}>{PRODUCT[id].name}</button>
        ))}
      </form>

      <main className="adm-main">
        {tab === "users" ? <Users q={one("q")} app={app} />
          : tab === "reports" ? <Reports reports={reports} type={one("type")} app={app} />
          : tab === "chats" ? <Chats show={one("show")} q={one("q")} confirm={one("confirm") === "1"} />
          : tab === "errors" ? <Errors errors={errors} confirm={one("confirm") === "1"} app={app} />
          : tab === "releases" ? <Releases saved={one("saved") === "1"} error={one("error") === "1"} auto={one("auto") === "1"} app={app} />
          : <Overview errors={errors} reports={reports} app={app} range={[7, 14, 30, 90].find((n) => String(n) === one("range")) ?? 30} />}
      </main>
    </div>
  );
}

function Login({ error }: { error: boolean }) {
  return (
    <main className="adm-login">
      <form action={login} className="card adm-card">
        <img src="/logo.svg" alt="" width="44" height="44" />
        <h1>Genisys admin</h1>
        <label htmlFor="pw">Password</label>
        <input id="pw" name="password" type="password" autoComplete="current-password" required autoFocus />
        {error && <p className="adm-err" role="alert">Wrong password. Try again.</p>}
        <button className="adm-btn" type="submit">Log in</button>
      </form>
    </main>
  );
}

function Head({ title, note, children }: { title: string; note?: string; children?: ReactNode }) {
  return (
    <div className="adm-head">
      <div>
        <h1 className="adm-h">{title}</h1>
        {note && <p className="adm-note">{note}</p>}
      </div>
      {children}
    </div>
  );
}

/* ---------- Overview ---------- */

async function Overview({ errors, reports, range, app }: { errors: AppError[]; reports: Awaited<ReturnType<typeof listReports>>; range: number; app: AppId }) {
  // twice the range: the older half is the "previous period" for the change arrows
  const [s, c, manual, gh, users, active, inst] = await Promise.all([
    stats(range * 2, app),
    appCounts(app),
    app === "genisys" ? releases(1) : [], // only the Genisys site has a manual download link
    githubReleases(PRODUCT[app].repo).catch(() => null),
    listUsers(app),
    activeDays(range * 2, app),
    app === "argus" ? installStats(range * 2, app) : null, // only Argus sends the first-launch install ping
  ]);
  const prev = s.days.slice(0, range), cur = s.days.slice(range);
  const days = cur.map((d) => d.day);
  const sum = (rows: typeof cur, k: "visits" | "downloads") => rows.reduce((t, d) => t + d[k], 0);
  const joined = (list: string[]) => list.map((d) => users.filter((u) => new Date(u.at).toISOString().slice(0, 10) === d).length);
  const newUsers = joined(days), newBefore = joined(prev.map((d) => d.day));
  const visits = sum(cur, "visits"), downloads = sum(cur, "downloads");
  const rate = visits ? Math.round((downloads / visits) * 100) : 0;
  const ratePrev = sum(prev, "visits") ? Math.round((sum(prev, "downloads") / sum(prev, "visits")) * 100) : 0;
  const live = manual[0]?.version ?? gh?.[0]?.tag;
  const groups = groupErrors(errors).slice(0, 3);
  const total = (a: number[]) => a.reduce((t, n) => t + n, 0);
  const activeNow = active.slice(range), today = activeNow.at(-1) ?? 0;
  // Argus: real installer downloads as GitHub counts them (every OS, all releases, all time), not clicks on /download.
  const ghDownloads = app === "argus" && gh ? gh.reduce((t, r) => t + r.installs, 0) : null;
  const newInstalls = inst ? inst.days.slice(range) : [], newInstallsBefore = inst ? inst.days.slice(0, range) : [];
  return (
    <>
      <Head title="Overview" note={live ? `Live version ${live} · ${manual[0] ? "manual link" : "automatic from GitHub"}` : undefined}>
        <nav className="adm-filter adm-range" aria-label="Range">
          {[7, 14, 30, 90].map((n) => <a key={n} href={`/admin?range=${n}`} aria-current={range === n ? "page" : undefined}>{n}d</a>)}
        </nav>
      </Head>
      <div className="adm-kpis">
        <Kpi label="Visits" value={fmt(visits)} change={<Change now={visits} before={sum(prev, "visits")} />} />
        {app === "argus" ? (
          <Kpi label="Downloads" value={ghDownloads === null ? "—" : fmt(ghDownloads)} change={<span>{ghDownloads === null ? "GitHub unreachable" : "all time, on GitHub"}</span>} />
        ) : (
          <Kpi label="Downloads" value={fmt(downloads)} change={<Change now={downloads} before={sum(prev, "downloads")} />} />
        )}
        <Kpi label="New users" value={fmt(total(newUsers))} change={<Change now={total(newUsers)} before={total(newBefore)} />} />
        <Kpi label={app === "argus" ? "Visit → download click" : "Visit → download"} value={`${rate}%`} change={<Change now={rate} before={ratePrev} />} />
        {total(active) > 0 && <Kpi label="Active today" value={fmt(today)} change={<Change now={today} before={activeNow.at(-2) ?? 0} />} />}
      </div>
      <p className="adm-alltime">Last {range} days vs the {range} before · all time: <b>{fmt(s.visits)}</b> visits · <b>{fmt(ghDownloads ?? s.downloads)}</b> downloads · <b>{fmt(c.users)}</b> users</p>

      <section className="card adm-card" aria-label={`Visits and downloads, last ${range} days`}>
        <div className="adm-card-h">
          <h2>Visits and downloads</h2>
          <span className="adm-legend"><i className="adm-v" /> visits <i className="adm-d" /> downloads</span>
        </div>
        <TrendChart days={days} series={[
          { key: "v", label: "Visits", color: "var(--blue)", values: cur.map((d) => d.visits) },
          { key: "d", label: "Downloads", color: "var(--pink)", values: cur.map((d) => d.downloads) },
        ]} />
      </section>

      <section className="card adm-card" aria-label={`New users, last ${range} days`}>
        <div className="adm-card-h"><h2>New users</h2><small>{fmt(total(newUsers))} in {range} days</small></div>
        <BarChart days={days} values={newUsers} label="New users" color="var(--sun)" />
      </section>

      {inst && (
        <section className="card adm-card" aria-label={`Installs, last ${range} days`}>
          <div className="adm-card-h">
            <h2>Installs</h2>
            <small>{fmt(inst.total)} unique · {fmt(total(newInstalls))} new in {range} days <Change now={total(newInstalls)} before={total(newInstallsBefore)} /></small>
          </div>
          <BarChart days={days} values={newInstalls} label="New installs" color="var(--pink)" />
        </section>
      )}

      {total(activeNow) > 0 && (
        <section className="card adm-card" aria-label={`Daily active installs, last ${range} days`}>
          <div className="adm-card-h"><h2>Daily active installs</h2><small>{fmt(today)} today</small></div>
          <BarChart days={days} values={activeNow} label="Active installs" color="var(--blue)" />
        </section>
      )}

      <div className="adm-two">
        <section className="card adm-card">
          <div className="adm-card-h"><h2>Latest reports</h2><a className="adm-more" href="/admin?tab=reports">All {reports.length}</a></div>
          {reports.length === 0 ? <p className="adm-note">Nothing yet.</p> : (
            <ul className="adm-mini">
              {reports.slice(0, 3).map((r, i) => (
                <li key={`${r.at}-${i}`}><span className={`adm-kind k-${r.type}`}>{r.type}</span><p>{r.message}</p><small>{ago(r.at)}</small></li>
              ))}
            </ul>
          )}
        </section>
        <section className="card adm-card">
          <div className="adm-card-h"><h2>Top errors</h2><a className="adm-more" href="/admin?tab=errors">All {groupErrors(errors).length}</a></div>
          {groups.length === 0 ? <p className="adm-note">No errors. 🎉</p> : (
            <ul className="adm-mini">
              {groups.map((g) => (
                <li key={g.key}><span className={`adm-kind k-${g.e.kind}`}>×{g.count}</span><p>{g.e.message}</p><small>{ago(g.last)}</small></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function Kpi({ label, value, change }: { label: string; value: string; change: ReactNode }) {
  return (
    <div className="card adm-stat">
      <small>{label}</small>
      <b>{value}</b>
      <span className="adm-change">{change}</span>
    </div>
  );
}

/* ---------- Users ---------- */

const cpuName = (c?: string) => c?.replace(/\(R\)|\(TM\)|CPU|Processor|@.*$/g, "").replace(/\s+/g, " ").trim();

async function Users({ q, app }: { q: string; app: AppId }) {
  const all = (await listUsers(app)).sort((a, b) => b.at - a.at);
  const needle = q.trim().toLowerCase();
  const users = needle ? all.filter((u) => `${u.email} ${u.name ?? ""}`.toLowerCase().includes(needle)) : all;
  const unfinished = all.filter((u) => u.onboarded === false).length;
  return (
    <>
      <Head
        title={`Users · ${fmt(all.length)}`}
        note={`Accounts from the app's first-run setup, newest first.${unfinished ? ` ${fmt(unfinished)} signed in but didn't finish onboarding.` : ""}`}
      />
      <form className="adm-search" role="search">
        <input type="hidden" name="tab" value="users" />
        <input name="q" type="search" defaultValue={q} placeholder="Search name or email" aria-label="Search users" />
        <button className="adm-btn adm-btn-soft" type="submit">Search</button>
      </form>
      {users.length === 0 ? (
        <p className="adm-note adm-empty">{needle ? `No user matches “${q}”.` : "No accounts yet."}</p>
      ) : (
        <ul className="adm-grid">{users.map((u) => <UserCard key={u.email} u={u} />)}</ul>
      )}
    </>
  );
}

function UserCard({ u }: { u: AppUser }) {
  const s = u.specs;
  const chips = [cpuName(s?.cpu), s?.ramGB && `${s.ramGB} GB RAM`, s?.disk?.freeGB != null && `${s.disk.freeGB} GB free`, s?.gpu, s?.screen, s?.os ?? u.os].filter(Boolean) as string[];
  return (
    <li className="card adm-user">
      <div className="adm-user-h">
        {u.github?.avatar
          ? <img className="adm-avatar" src={u.github.avatar} alt="" width="40" height="40" />
          : <span className="adm-avatar" aria-hidden="true">{(u.name || u.email)[0].toUpperCase()}</span>}
        <div>
          <b>{u.name || "No name"}{u.onboarded === false && <span className="adm-unfinished">Didn&apos;t finish onboarding</span>}</b>
          <a href={`mailto:${u.email}`}>{u.email}</a>
          {u.github && <a href={`https://github.com/${u.github.login}`} rel="noopener noreferrer">github.com/{u.github.login}</a>}
        </div>
      </div>
      <dl className="adm-facts">
        <div><dt>Version</dt><dd>{u.version ? `v${u.version}` : "—"}</dd></div>
        <div><dt>Theme</dt><dd>{u.theme ?? "—"}</dd></div>
        <div><dt>Joined</dt><dd>{date(u.at)}</dd></div>
        <div><dt>Signed in</dt><dd>{u.github ? "GitHub" : "Email"}</dd></div>
      </dl>
      {u.github && (
        <ul className="adm-chips" aria-label="GitHub">
          {[u.github.company, u.github.location, u.github.followers != null && `${fmt(u.github.followers)} followers`, u.github.publicRepos != null && `${fmt(u.github.publicRepos)} repos`, u.github.createdAt && `on GitHub since ${u.github.createdAt.slice(0, 4)}`]
            .filter(Boolean).map((c) => <li key={String(c)}>{c}</li>)}
        </ul>
      )}
      {chips.length > 0 && <ul className="adm-chips" aria-label="PC">{chips.map((c) => <li key={c}>{c}</li>)}</ul>}
    </li>
  );
}

/* ---------- Reports ---------- */

const RTYPES = ["bug", "idea", "question", "other"];

function Reports({ reports, type, app }: { reports: Awaited<ReturnType<typeof listReports>>; type: string; app: AppId }) {
  const shown = RTYPES.includes(type) ? reports.filter((r) => r.type === type) : reports;
  const count = (t: string) => reports.filter((r) => r.type === t).length;
  return (
    <>
      <Head title={`Reports · ${fmt(reports.length)}`} note="Sent from the app's Report tab, newest first." />
      <nav className="adm-filter" aria-label="Filter reports">
        <a href="/admin?tab=reports" aria-current={!RTYPES.includes(type) ? "page" : undefined}>All {reports.length}</a>
        {RTYPES.map((t) => (
          <a key={t} href={`/admin?tab=reports&type=${t}`} aria-current={type === t ? "page" : undefined}>{t[0].toUpperCase() + t.slice(1)} {count(t)}</a>
        ))}
      </nav>
      {shown.length === 0 ? (
        <p className="adm-note adm-empty">No reports here yet.</p>
      ) : (
        <ul className="adm-feed">
          {shown.map((r, i) => (
            <li key={`${r.at}-${i}`} className="card">
              <div className="adm-feed-h">
                <span className={`adm-kind k-${r.type}`}>{r.type}</span>
                <small>{when(r.at)} · v{r.version ?? "?"}{r.name ? ` · ${r.name}` : ""}</small>
              </div>
              <Clamp text={r.message} />
              {r.email && <a className="adm-btn adm-btn-soft adm-reply" href={`mailto:${r.email}?subject=${encodeURIComponent(`Re: your ${PRODUCT[app].name} ${r.type}`)}`}>Reply to {r.email}</a>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// Long messages: first lines, the rest behind "Show more" (no script needed).
function Clamp({ text }: { text: string }) {
  if (text.length <= 420) return <p className="adm-msg">{text}</p>;
  return (
    <details className="adm-clamp">
      <summary><p className="adm-msg">{text.slice(0, 380)}…</p><span>Show more</span></summary>
      <p className="adm-msg">{text}</p>
    </details>
  );
}

/* ---------- Conversations ---------- */

// What users asked the app and what they got back (shared only by users who turned it on). This is the training data:
// the failed and slow ones show what the app should learn next, and the export feeds evals / fine-tuning.
const SHOWS = [
  { id: "", label: "All", test: () => true },
  { id: "failed", label: "Failed", test: (c: AppChat) => !c.ok },
  { id: "slow", label: "Slow (10s+)", test: (c: AppChat) => (c.ms ?? 0) >= 10_000 },
  { id: "ai", label: "Used AI", test: (c: AppChat) => (c.modelCalls ?? 0) > 0 },
  { id: "instant", label: "No AI", test: (c: AppChat) => c.modelCalls === 0 },
] as const;
const secs = (ms?: number) => (ms == null ? "?" : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const pct = (n: number, of: number) => `${of ? Math.round((n / of) * 100) : 0}%`;

async function Chats({ show, q, confirm }: { show: string; q: string; confirm: boolean }) {
  const all = await listChats();
  const pick = SHOWS.find((s) => s.id === show) ?? SHOWS[0];
  const needle = q.trim().toLowerCase();
  const shown = all.filter((c) => pick.test(c) && (!needle || `${c.ask} ${c.answer ?? ""} ${c.action ?? ""}`.toLowerCase().includes(needle)));
  const timed = all.filter((c) => c.ms != null);
  const avg = timed.length ? Math.round(timed.reduce((t, c) => t + (c.ms ?? 0), 0) / timed.length) : 0;
  // the same question from many users = one row: the top ones are what to make fast and reliable first
  const groups = new Map<string, { ask: string; n: number; failed: number; ms: number; action?: string }>();
  for (const c of all) {
    const k = c.ask.toLowerCase().replace(/\s+/g, " ").trim();
    const g = groups.get(k) ?? { ask: c.ask, n: 0, failed: 0, ms: 0, action: c.action };
    g.n++; if (!c.ok) g.failed++; g.ms += c.ms ?? 0;
    groups.set(k, g);
  }
  const top = [...groups.values()].sort((a, b) => b.failed - a.failed || b.n - a.n).slice(0, 15);
  const href = (o: Record<string, string>) => `/admin?${new URLSearchParams({ tab: "chats", ...(q && { q }), ...o })}`;
  return (
    <>
      <Head title={`Conversations · ${fmt(all.length)}`} note="What users asked and what the app answered, newest first. Only from users who turned on sharing; their folders and user names are removed before sending.">
        <div className="adm-confirm">
          <a className="adm-btn adm-btn-soft" href="/admin/chats" download>Export JSONL</a>
          <a className="adm-btn adm-btn-soft" href="/admin/chats?only=failed" download>Failed only</a>
          {all.length > 0 && (confirm ? (
            <form action={clearAppChats} className="adm-confirm">
              <span>Delete all {all.length}?</span>
              <button className="adm-btn adm-btn-danger" type="submit">Yes, clear</button>
              <a className="adm-btn adm-btn-soft" href="/admin?tab=chats">Cancel</a>
            </form>
          ) : <a className="adm-btn adm-btn-soft" href="/admin?tab=chats&confirm=1">Clear all</a>)}
        </div>
      </Head>
      <div className="adm-kpis">
        <section className="card adm-card"><small>Conversations</small><b className="adm-chat-kpi">{fmt(all.length)}</b></section>
        <section className="card adm-card"><small>Worked</small><b className="adm-chat-kpi">{pct(all.filter((c) => c.ok).length, all.length)}</b></section>
        <section className="card adm-card"><small>Average time</small><b className="adm-chat-kpi">{secs(avg)}</b></section>
        <section className="card adm-card"><small>Answered with no AI</small><b className="adm-chat-kpi">{pct(all.filter((c) => c.modelCalls === 0).length, all.length)}</b></section>
      </div>
      {top.length > 0 && (
        <section className="card adm-card">
          <div className="adm-card-h"><h2>Most asked</h2><small>failures first: teach the app these next</small></div>
          <div className="adm-table-w">
            <table className="adm-table">
              <thead><tr><th>Question</th><th>Times</th><th>Failed</th><th>Avg time</th><th>Tool</th></tr></thead>
              <tbody>{top.map((g) => <tr key={g.ask}><td>{g.ask}</td><td>{g.n}</td><td>{g.failed}</td><td>{secs(Math.round(g.ms / g.n))}</td><td>{g.action ?? "AI"}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}
      <form className="adm-filter" action="/admin" role="search">
        <input type="hidden" name="tab" value="chats" />
        {show && <input type="hidden" name="show" value={show} />}
        {SHOWS.map((s) => <a key={s.id} href={href(s.id ? { show: s.id } : {})} aria-current={pick.id === s.id ? "page" : undefined}>{s.label} {all.filter(s.test).length}</a>)}
        <input name="q" defaultValue={q} placeholder="Search questions…" aria-label="Search questions" className="adm-chat-q" />
      </form>
      {shown.length === 0 ? (
        <p className="adm-note adm-empty">{all.length ? "Nothing matches." : "No conversations yet. They appear when users turn on Settings → Share conversations."}</p>
      ) : (
        <ul className="adm-feed">
          {shown.slice(0, 300).map((c, i) => (
            <li key={`${c.at}-${i}`} className="card">
              <div className="adm-feed-h">
                <span className={`adm-kind ${c.ok ? "k-idea" : "k-bug"}`}>{c.ok ? "worked" : "failed"}</span>
                <small>{when(c.at)} · {secs(c.ms)} · {c.modelCalls ?? "?"} AI calls · {c.route ?? "?"}{c.action ? ` → ${c.action}` : ""} · v{c.version ?? "?"}</small>
              </div>
              <p className="adm-msg"><b>Asked:</b> {c.ask}</p>
              {c.answer && <Clamp text={c.answer} />}
              {c.params && <details><summary>Tool params</summary><pre>{c.params}</pre></details>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ---------- Errors ---------- */

// The same bug from many users or many times becomes one row with a count.
function groupErrors(errors: AppError[]) {
  const m = new Map<string, { key: string; e: AppError; count: number; first: number; last: number; versions: Set<string> }>();
  for (const e of errors) {
    const key = `${e.kind}|${e.message}`;
    const g = m.get(key) ?? { key, e, count: 0, first: e.at, last: e.at, versions: new Set<string>() };
    g.count++; g.first = Math.min(g.first, e.at); g.last = Math.max(g.last, e.at);
    if (e.version) g.versions.add(e.version);
    if (!g.e.stack && e.stack) g.e = e;
    m.set(key, g);
  }
  return [...m.values()].sort((a, b) => b.last - a.last);
}

function Errors({ errors, confirm, app }: { errors: AppError[]; confirm: boolean; app: AppId }) {
  const groups = groupErrors(errors);
  return (
    <>
      <Head title={`Errors · ${fmt(groups.length)}`} note={`${fmt(errors.length)} reports from users with error reports on, grouped by message. User folders are removed before sending.`}>
        {errors.length > 0 && (confirm ? (
          <form action={clearAppErrors} className="adm-confirm">
            <input type="hidden" name="app" value={app} />
            <span>Delete all {errors.length}?</span>
            <button className="adm-btn adm-btn-danger" type="submit">Yes, clear</button>
            <a className="adm-btn adm-btn-soft" href="/admin?tab=errors">Cancel</a>
          </form>
        ) : <a className="adm-btn adm-btn-soft" href="/admin?tab=errors&confirm=1">Clear all</a>)}
      </Head>
      {groups.length === 0 ? (
        <p className="adm-note adm-empty">No errors reported. 🎉</p>
      ) : (
        <ul className="adm-feed">
          {groups.map((g) => (
            <li key={g.key} className="card">
              <div className="adm-feed-h">
                <span className={`adm-kind k-${g.e.kind}`}>{g.e.kind}</span>
                <b className="adm-count">×{g.count}</b>
                <small>last {ago(g.last)}{g.count > 1 ? ` · first ${date(g.first)}` : ""}{g.versions.size ? ` · v${[...g.versions].slice(0, 4).join(", v")}` : ""}</small>
              </div>
              <p className="adm-msg">{g.e.message}</p>
              {g.e.stack && <details><summary>Stack trace</summary><pre>{g.e.stack}</pre></details>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/* ---------- Releases ---------- */

async function Releases({ saved, error, auto, app }: { saved: boolean; error: boolean; auto: boolean; app: AppId }) {
  const site = app === "genisys"; // only the Genisys site has a manual download link
  const [list, gh] = await Promise.all([site ? releases(20) : [], githubReleases(PRODUCT[app].repo).catch(() => null)]);
  const override = list[0];
  const [newest, ...older] = gh ?? [];
  return (
    <>
      <Head title="Releases" note={site ? "The site's Download button always serves the newest GitHub release, unless a manual link is set below." : `${PRODUCT[app].name} releases on GitHub, with installer download counts.`} />
      {auto && <p className="adm-ok" role="status">Back on automatic: the homepage uses the newest GitHub release.</p>}
      {saved && <p className="adm-ok" role="status">Saved. The homepage now downloads this release instead of the automatic one.</p>}

      {gh === null ? (
        <p className="card adm-card adm-err">Couldn&apos;t reach GitHub right now. {site && <>Downloads still work through the <a href={LATEST_EXE}>always-latest link</a>.</>}</p>
      ) : !newest ? (
        <p className="card adm-card adm-note">No releases on GitHub yet. Publish one with <code>npm run release</code> in the app.</p>
      ) : (
        <section className="card adm-card adm-hero">
          <div className="adm-card-h">
            <h2>{newest.tag} {!override && <span className="adm-live">Live on site</span>}</h2>
            <small>{date(Date.parse(newest.at))}</small>
          </div>
          <p className="adm-big">{fmt(newest.downloads)} <small>installer downloads on GitHub</small></p>
          <div className="adm-links">
            {newest.exe && <a className="adm-btn" href={newest.exe} rel="noopener noreferrer">Installer</a>}
            <a className="adm-btn adm-btn-soft" href={newest.url} rel="noopener noreferrer">Release page</a>
          </div>
        </section>
      )}

      {older.length > 0 && (
        <section className="card adm-card">
          <div className="adm-card-h"><h2>Older versions</h2></div>
          <ul className="adm-rel">
            {older.map((r) => (
              <li key={r.tag}>
                <a href={r.url} rel="noopener noreferrer"><b>{r.tag}</b></a>
                <small>{date(Date.parse(r.at))}</small>
                <small>{fmt(r.downloads)} downloads</small>
              </li>
            ))}
          </ul>
        </section>
      )}

      {override && (
        <section className="card adm-card adm-override">
          <div className="adm-card-h"><h2>Manual link in use: {override.version} <span className="adm-live">Live on site</span></h2></div>
          <div className="adm-links">
            <a className="adm-btn adm-btn-soft" href={override.exe} rel="noopener noreferrer">Installer</a>
            {override.zip && <a className="adm-btn adm-btn-soft" href={override.zip} rel="noopener noreferrer">Portable</a>}
          </div>
          <form action={switchToGithub}><button className="adm-btn" type="submit">Go back to automatic GitHub releases</button></form>
        </section>
      )}

      {site && <details className="card adm-card adm-adv" open={error}>
        <summary>Use a different link (advanced)</summary>
        <form action={addRelease} className="adm-form">
          <p className="adm-note">A link here replaces the automatic one on the homepage until you switch back. GitHub links only.</p>
          <label>Version<input name="version" placeholder="v1.2.0" required maxLength={40} /></label>
          <label>Installer link (.exe)<input name="exe" type="url" placeholder="https://github.com/…/Genisys-Setup.exe" required /></label>
          <label>Portable link (.zip, optional)<input name="zip" type="url" placeholder="https://github.com/…/Genisys.zip" /></label>
          {error && <p className="adm-err" role="alert">Add a version, and use links that start with https://github.com/.</p>}
          <button className="adm-btn" type="submit">Use this link</button>
        </form>
      </details>}
    </>
  );
}
