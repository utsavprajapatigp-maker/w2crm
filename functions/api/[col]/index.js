import { json } from "../../../lib/auth.js";
import { COLLECTIONS, ID_RE, MAX_BYTES, listDocs, putStmt, isPlainObject } from "../../../lib/store.js";

// GET  /api/sids            -> every document in the collection
// POST /api/sids            -> bulk upsert: { docs: [{ id, data }, ...] } (up to 100 per call)
export async function onRequestGet({ params, env }) {
  if (!COLLECTIONS.has(params.col)) return json({ error: "Not found." }, 404);
  return json(await listDocs(env.DB, params.col));
}

export async function onRequestPost({ params, env, request, data }) {
  if (!COLLECTIONS.has(params.col)) return json({ error: "Not found." }, 404);
  const text = await request.text();
  if (text.length > 8 * 1024 * 1024) return json({ error: "Too much at once." }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: "Bad JSON." }, 400); }
  const docs = Array.isArray(body?.docs) ? body.docs : null;
  if (!docs || docs.length === 0 || docs.length > 100) return json({ error: "Send 1 to 100 docs." }, 400);
  for (const d of docs) {
    if (!ID_RE.test(String(d?.id || "")) || !isPlainObject(d.data)) return json({ error: `Bad doc: ${String(d?.id).slice(0, 60)}` }, 400);
    if (JSON.stringify(d.data).length > MAX_BYTES) return json({ error: `Doc too large: ${d.id}` }, 413);
  }
  await env.DB.batch(docs.map((d) => putStmt(env.DB, params.col, d.id, d.data, data.user)));
  return json({ ok: true, written: docs.length });
}
