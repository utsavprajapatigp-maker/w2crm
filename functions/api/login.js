import { makeSessionCookie, safeEqual, json } from "../../lib/auth.js";

export async function onRequestPost({ request, env }) {
  if (!env.TEAM_PASSWORD) return json({ error: "TEAM_PASSWORD is not set in Cloudflare yet." }, 503);
  let body = {};
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 400); }
  const name = String(body.name || "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) return json({ error: "Please enter your name." }, 400);
  if (!(await safeEqual(body.password || "", env.TEAM_PASSWORD))) {
    await new Promise((r) => setTimeout(r, 800)); // slow down guessing
    return json({ error: "Wrong team password." }, 401);
  }
  return json({ ok: true, name }, 200, { "Set-Cookie": await makeSessionCookie(env, name) });
}
