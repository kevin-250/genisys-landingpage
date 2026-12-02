"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { APP_COOKIE, COOKIE, PASSWORD, TOKEN, isAdmin } from "@/lib/admin";
import { addRelease as saveRelease, appOf, clearChats, clearErrors, clearReleases } from "@/lib/store";

export async function login(form: FormData) {
  if (form.get("password") !== PASSWORD) redirect("/admin?error=1");
  (await cookies()).set(COOKIE, TOKEN, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  redirect("/admin");
}

export async function logout() {
  (await cookies()).delete(COOKIE);
  redirect("/admin");
}

// Only GitHub links, so a bad paste can never point the site's Download button somewhere else.
const isGithub = (u: string) => /^https:\/\/github\.com\/[^\s]+$/.test(u);

export async function addRelease(form: FormData) {
  if (!(await isAdmin())) redirect("/admin");
  const version = String(form.get("version") ?? "").trim().slice(0, 40);
  const exe = String(form.get("exe") ?? "").trim();
  const zip = String(form.get("zip") ?? "").trim();
  if (!version || !isGithub(exe) || (zip && !isGithub(zip))) redirect("/admin?tab=releases&error=1");
  await saveRelease({ version, exe, ...(zip ? { zip } : {}), at: Date.now() });
  redirect("/admin?tab=releases&saved=1");
}

export async function switchToGithub() {
  if (!(await isAdmin())) redirect("/admin");
  await clearReleases();
  redirect("/admin?tab=releases&auto=1");
}

export async function clearAppErrors(form: FormData) {
  if (!(await isAdmin())) redirect("/admin");
  await clearErrors(appOf(form.get("app")));
  redirect("/admin?tab=errors");
}

export async function clearAppChats() {
  if (!(await isAdmin())) redirect("/admin");
  await clearChats();
  redirect("/admin?tab=chats");
}

/** Switches the whole admin between Genisys and Argus data. */
export async function switchApp(form: FormData) {
  if (!(await isAdmin())) redirect("/admin");
  (await cookies()).set(APP_COOKIE, appOf(form.get("app")), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/admin", maxAge: 60 * 60 * 24 * 365 });
  redirect("/admin");
}
