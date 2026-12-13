import { json } from "../../../lib/auth.js";
import { getDoc, putStmt, listDocs } from "../../../lib/store.js";
import { checkPassword, makeCustCookie } from "../../../lib/portal.js";

// POST /api/portal/login { id, password }  (id = login ID or the email on the login)
export async function onRequestPost({ request, env }) {
  if (!env.TEAM_PASSWORD) return json({ error: "The portal is not set up yet." }, 503);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "Bad request." }, 400); }
  const who = String(b.id || "").trim().slice(0, 120), pw = String(b.password || "");
  if (!who || !pw) return json({ error: "Enter your customer ID and password." }, 400);
  let id = who.toUpperCase(), doc = /^[A-Za-z0-9_\-.]{1,60}$/.test(who) ? await getDoc(env.DB, "customers", id) : null;
  if (!doc && who.includes("@")) {
    const hit = (await listDocs(env.DB, "customers")).find((c) => String(c.data.email || "").toLowerCase() === who.toLowerCase());
    if (hit) { id = hit.id; doc = hit.data; }
  }
  const ok = doc && doc.active !== false && (await checkPassword(pw, doc.pw));
  if (!ok) {
    await new Promise((r) => setTimeout(r, 900));
    return json({ error: doc && doc.active === false ? "This login is switched off. Please contact W2." : "Wrong customer ID or password." }, 401);
  }
  await putStmt(env.DB, "customers", id, { ...doc, lastLogin: new Date().toISOString() }, "portal").run();
  return json({ ok: true, name: doc.name }, 200, { "Set-Cookie": await makeCustCookie(env, id, doc.ver || 1) });
}
