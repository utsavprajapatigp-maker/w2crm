import { json } from "../../../../lib/auth.js";
import { getDoc, putStmt, deleteDoc } from "../../../../lib/store.js";
import { hashPassword, newPassword } from "../../../../lib/portal.js";

// POST /api/staff/customers/CUST-0142 { action: "reset" } -> new password, shown once (admin only)
export async function onRequestPost({ request, env, params, data }) {
  if (data.role !== "admin") return json({ error: "Only the admin can manage customer logins." }, 403);
  let b = {}; try { b = await request.json(); } catch {}
  const id = String(params.id || "").toUpperCase(), cur = await getDoc(env.DB, "customers", id);
  if (!cur) return json({ error: "Login not found." }, 404);
  if (b.action !== "reset") return json({ error: "Unknown action." }, 400);
  const password = newPassword();
  await putStmt(env.DB, "customers", id, { ...cur, pw: await hashPassword(password), ver: (cur.ver || 1) + 1, pwResetAt: new Date().toISOString(), pwResetBy: data.user || "" }, data.user).run();
  return json({ ok: true, password });
}

// DELETE /api/staff/customers/CUST-0142 -> remove the login (their calls stay in the CRM)
export async function onRequestDelete({ env, params, data }) {
  if (data.role !== "admin") return json({ error: "Only the admin can manage customer logins." }, 403);
  await deleteDoc(env.DB, "customers", String(params.id || "").toUpperCase());
  return json({ ok: true });
}
