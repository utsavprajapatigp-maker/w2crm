import { json } from "../../../lib/auth.js";
import { COLLECTIONS, ID_RE, MAX_BYTES, getDoc, putStmt, deleteDoc, isPlainObject } from "../../../lib/store.js";

// GET/PUT/PATCH/DELETE /api/sids/S0001-12345
function check(params) {
  if (!COLLECTIONS.has(params.col) || !ID_RE.test(params.id || "")) return json({ error: "Not found." }, 404);
  return null;
}
async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_BYTES) throw json({ error: "Too large." }, 413);
  let body;
  try { body = JSON.parse(text); } catch { throw json({ error: "Bad JSON." }, 400); }
  if (!isPlainObject(body)) throw json({ error: "Send a JSON object." }, 400);
  return body;
}

export async function onRequestGet({ params, env }) {
  const bad = check(params); if (bad) return bad;
  const doc = await getDoc(env.DB, params.col, params.id);
  return doc ? json({ id: params.id, data: doc }) : json({ error: "Not found." }, 404);
}

export async function onRequestPut({ params, env, request, data }) {
  const bad = check(params); if (bad) return bad;
  let body; try { body = await readBody(request); } catch (r) { return r; }
  await putStmt(env.DB, params.col, params.id, body, data.user).run();
  return json({ ok: true });
}

// shallow merge into an existing document; a field set to null is removed
export async function onRequestPatch({ params, env, request, data }) {
  const bad = check(params); if (bad) return bad;
  let body; try { body = await readBody(request); } catch (r) { return r; }
  const cur = await getDoc(env.DB, params.col, params.id);
  if (!cur) return json({ error: "Not found." }, 404);
  const next = { ...cur };
  for (const [k, v] of Object.entries(body)) { if (v === null) delete next[k]; else next[k] = v; }
  await putStmt(env.DB, params.col, params.id, next, data.user).run();
  return json({ ok: true });
}

export async function onRequestDelete({ params, env }) {
  const bad = check(params); if (bad) return bad;
  await deleteDoc(env.DB, params.col, params.id);
  return json({ ok: true });
}
