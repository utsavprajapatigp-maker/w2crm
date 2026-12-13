import { putStmt } from "../../../../lib/store.js";
import { json, needCust, readJson, clip, cleanPhoto, nextCallId, callsOf, customerSystems, PROBLEMS, URGENCY, MAX_PHOTOS_PER_CALL } from "../../../../lib/portal.js";

const strip = (c) => ({ id: c.id, sid: c.sid, product: c.product, problem: c.problem, urgency: c.urgency, text: c.text, status: c.status, engineer: c.engineer || "",
  visitDate: c.visitDate || "", photos: (c.photos || []).length, createdAt: c.createdAt, updatedAt: c.updatedAt, lastFromW2: c.lastFromW2 || "" });

// GET /api/portal/calls -> this customer's calls, newest first
export async function onRequestGet({ request, env }) {
  let c; try { c = await needCust(request, env); } catch (r) { return r; }
  const L = (await callsOf(env, c.id)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return json(L.map(strip));
}

// POST /api/portal/calls { sidId, problem, urgency, text, contactName, phone, visitTime, photos:[{mime,b64}] }
export async function onRequestPost({ request, env }) {
  let c, b; try { c = await needCust(request, env); b = await readJson(request); } catch (r) { return r; }
  const systems = await customerSystems(env, c.doc);
  const sys = systems.find((s) => s.id === b.sidId);
  if (!sys) return json({ error: "Please choose one of your systems." }, 400);
  const text = clip(b.text, 3000);
  if (text.length < 5) return json({ error: "Please describe the problem in a few words." }, 400);
  const contactName = clip(b.contactName, 80), phone = clip(b.phone, 30);
  if (!contactName || phone.replace(/\D/g, "").length < 6) return json({ error: "Please give a contact name and a phone number." }, 400);
  if ((b.photos || []).length > 5) return json({ error: "Up to 5 photos when you register a call. You can add more later." }, 400);
  let photos;
  try { photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, MAX_PHOTOS_PER_CALL).map(cleanPhoto); } catch (r) { return r; }
  const now = new Date().toISOString(), next = await nextCallId(env);
  let id = next();
  const pids = photos.map((_, i) => `${id}-p${i + 1}`);
  const call = {
    customerId: c.id, customerName: c.doc.name || "", accKey: c.doc.accKey || "", sidId: sys.id, sid: sys.sid, product: sys.product,
    support: { kind: sys.kind, until: sys.until, active: sys.active },
    problem: PROBLEMS.includes(b.problem) ? b.problem : "Other", urgency: URGENCY.includes(b.urgency) ? b.urgency : "Normal",
    text, contactName, phone, visitTime: clip(b.visitTime, 40) || "Any time",
    status: "Received", engineer: "", visitDate: "", photos: pids, seenByW2: false,
    updates: [{ at: now, from: "customer", name: contactName, text: "Call registered" + (pids.length ? ` with ${pids.length} photo${pids.length > 1 ? "s" : ""}` : "") + ".", photos: pids }],
    createdAt: now, updatedAt: now,
  };
  const stmts = [putStmt(env.DB, "calls", id, call, "portal:" + c.id)];
  photos.forEach((p, i) => stmts.push(putStmt(env.DB, "callphotos", pids[i], { callId: id, customerId: c.id, mime: p.mime, b64: p.b64, at: now }, "portal:" + c.id)));
  await env.DB.batch(stmts);
  return json({ ok: true, id });
}
