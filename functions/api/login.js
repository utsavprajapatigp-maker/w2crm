import { makeSessionCookie, safeEqual, json } from "../../lib/auth.js";

export async function onRequestPost({ request, env }) {
  if (!env.TEAM_PASSWORD) return json({ error: "TEAM_PASSWORD is not set in Cloudflare yet." }, 503);
  let body = {};
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 400); }
  const name = String(body.name || "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!name) return json({ error: "Please enter your name." }, 400);
  const pw = String(body.password || "");
  let role = null;
  if (env.ADMIN_PASSWORD && (await safeEqual(pw, env.ADMIN_PASSWORD))) role = "admin";
  else if (await safeEqual(pw, env.TEAM_PASSWORD)) role = "team";
  if (!role) {
    await new Promise((r) => setTimeout(r, 800)); // slow down guessing
    return json({ error: "Wrong password." }, 401);
  }
  return json({ ok: true, name, role }, 200, { "Set-Cookie": await makeSessionCookie(env, name, role) });
}
