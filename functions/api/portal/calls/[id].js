import { getDoc, putStmt } from "../../../../lib/store.js";
import { json, needCust, readJson, clip, cleanPhoto, MAX_PHOTOS_PER_CALL } from "../../../../lib/portal.js";

async function own(request, env, id) {
  const c = await needCust(request, env);
  const call = /^C-\d{4}-\d{3,}$/.test(id || "") ? await getDoc(env.DB, "calls", id) : null;
  if (!call || call.customerId !== c.id) throw json({ error: "Call not found." }, 404);
  return { c, call };
}
const view = (id, x) => ({ id, sid: x.sid, product: x.product, problem: x.problem, urgency: x.urgency, text: x.text, status: x.status, engineer: x.engineer || "",
  visitDate: x.visitDate || "", contactName: x.contactName, phone: x.phone, visitTime: x.visitTime, photos: x.photos || [], createdAt: x.createdAt, updatedAt: x.updatedAt,
  updates: (x.updates || []).map((u) => ({ at: u.at, from: u.from, name: u.from === "w2" ? "W2 Support" : u.name, text: u.text, photos: u.photos || [] })) });

// GET /api/portal/calls/C-2612-001
export async function onRequestGet({ request, env, params }) {
  let o; try { o = await own(request, env, params.id); } catch (r) { return r; }
  return json(view(params.id, o.call));
}

// POST /api/portal/calls/C-2612-001 { text, photos } -> add a note and/or photos
export async function onRequestPost({ request, env, params }) {
  let o, b; try { o = await own(request, env, params.id); b = await readJson(request); } catch (r) { return r; }
  const { c, call } = o;
  if (call.status === "Closed") return json({ error: "This call is closed. Please register a new call." }, 400);
  const text = clip(b.text, 2000);
  let photos; try { photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, 5).map(cleanPhoto); } catch (r) { return r; }
  if (!text && !photos.length) return json({ error: "Write a note or add a photo." }, 400);
  const have = (call.photos || []).length;
  if (have + photos.length > MAX_PHOTOS_PER_CALL) return json({ error: `A call can have up to ${MAX_PHOTOS_PER_CALL} photos.` }, 400);
  const now = new Date().toISOString(), pids = photos.map((_, i) => `${params.id}-p${have + i + 1}`);
  const next = { ...call, photos: [...(call.photos || []), ...pids], updatedAt: now, seenByW2: false,
    updates: [...(call.updates || []), { at: now, from: "customer", name: call.contactName || c.doc.name || "", text: text || `Added ${pids.length} photo${pids.length > 1 ? "s" : ""}.`, photos: pids }] };
  const stmts = [putStmt(env.DB, "calls", params.id, next, "portal:" + c.id)];
  photos.forEach((p, i) => stmts.push(putStmt(env.DB, "callphotos", pids[i], { callId: params.id, customerId: c.id, mime: p.mime, b64: p.b64, at: now }, "portal:" + c.id)));
  await env.DB.batch(stmts);
  return json({ ok: true });
}
