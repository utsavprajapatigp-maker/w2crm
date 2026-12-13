import { putStmt } from "../../../lib/store.js";
import { json, needCust, checkPassword, hashPassword, makeCustCookie, readJson } from "../../../lib/portal.js";

// POST /api/portal/password { current, next }
export async function onRequestPost({ request, env }) {
  let c, b; try { c = await needCust(request, env); b = await readJson(request, 4096); } catch (r) { return r; }
  const cur = String(b.current || ""), nx = String(b.next || "");
  if (nx.length < 8) return json({ error: "Use at least 8 characters for the new password." }, 400);
  if (!(await checkPassword(cur, c.doc.pw))) { await new Promise((r) => setTimeout(r, 900)); return json({ error: "Your current password is not right." }, 401); }
  const ver = (c.doc.ver || 1) + 1;
  await putStmt(env.DB, "customers", c.id, { ...c.doc, pw: await hashPassword(nx), ver, pwChangedAt: new Date().toISOString() }, "portal").run();
  return json({ ok: true }, 200, { "Set-Cookie": await makeCustCookie(env, c.id, ver) });
}
