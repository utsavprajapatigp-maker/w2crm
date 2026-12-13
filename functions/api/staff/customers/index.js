import { json } from "../../../../lib/auth.js";
import { getDoc, listDocs, putStmt } from "../../../../lib/store.js";
import { clip, hashPassword, newPassword, readJson } from "../../../../lib/portal.js";

const ID_OK = /^[A-Z0-9][A-Z0-9_\-.]{2,40}$/;
const pub = (id, d) => ({ id, name: d.name || "", accKey: d.accKey || "", contact: d.contact || "", email: d.email || "", phone: d.phone || "",
  sids: d.sids || [], active: d.active !== false, lastLogin: d.lastLogin || "", createdAt: d.createdAt || "", createdBy: d.createdBy || "" });

// GET /api/staff/customers -> portal logins (never the password hashes)
export async function onRequestGet({ env }) {
  return json((await listDocs(env.DB, "customers")).map((d) => pub(d.id, d.data)));
}

// POST /api/staff/customers { id, name, accKey, contact, email, phone, sids, active }  (admin only)
// Creates the login if it is new and returns its first password once; otherwise updates it.
export async function onRequestPost({ request, env, data }) {
  if (data.role !== "admin") return json({ error: "Only the admin can manage customer logins." }, 403);
  let b; try { b = await readJson(request, 50000); } catch (r) { return r; }
  const id = clip(b.id, 41).toUpperCase();
  if (!ID_OK.test(id)) return json({ error: "Login ID: 3 to 41 letters or digits (dashes allowed), no spaces." }, 400);
  const name = clip(b.name, 120);
  if (!name) return json({ error: "Customer name is missing." }, 400);
  const sids = [...new Set((Array.isArray(b.sids) ? b.sids : []).map((s) => String(s)).filter((s) => /^[A-Za-z0-9_\-.~:@+]{1,200}$/.test(s)))].slice(0, 200);
  if (!sids.length) return json({ error: "Tick at least one SID for this login." }, 400);
  const email = clip(b.email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "That email doesn't look right." }, 400);
  if (email) {
    const clash = (await listDocs(env.DB, "customers")).find((c) => c.id !== id && String(c.data.email || "").toLowerCase() === email.toLowerCase());
    if (clash) return json({ error: `That email is already used by login ${clash.id}.` }, 409);
  }
  const cur = await getDoc(env.DB, "customers", id);
  if (cur && b.create) return json({ error: `Login ID ${id} is already taken. Choose another.` }, 409);
  const now = new Date().toISOString();
  const doc = { ...(cur || {}), name, accKey: clip(b.accKey, 200), contact: clip(b.contact, 80), email, phone: clip(b.phone, 30), sids,
    active: b.active !== false, updatedAt: now, updatedBy: data.user || "" };
  let password = null;
  if (!cur) { password = newPassword(); doc.pw = await hashPassword(password); doc.ver = 1; doc.createdAt = now; doc.createdBy = data.user || ""; }
  if (cur && cur.active !== false && doc.active === false) doc.ver = (cur.ver || 1) + 1; // switching off signs them out
  await putStmt(env.DB, "customers", id, doc, data.user).run();
  return json({ ok: true, login: pub(id, doc), password });
}
