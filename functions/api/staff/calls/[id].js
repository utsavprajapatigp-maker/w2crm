import { json } from "../../../../lib/auth.js";
import { getDoc, putStmt } from "../../../../lib/store.js";
import { STATUSES, clip, readJson } from "../../../../lib/portal.js";

// PATCH /api/staff/calls/C-2612-001 { status, engineer, visitDate, message, seen }
// Anything the customer should know is added to the call's updates (shown to them as "W2 Support").
export async function onRequestPatch({ request, env, params, data }) {
  let b; try { b = await readJson(request, 20000); } catch (r) { return r; }
  const call = /^C-\d{4}-\d{3,}$/.test(params.id || "") ? await getDoc(env.DB, "calls", params.id) : null;
  if (!call) return json({ error: "Call not found." }, 404);
  // "I'll take this call": only if nobody else has it yet
  if (b.take) {
    const me = String(data.user || "").trim();
    if (call.engineer && call.engineer.toLowerCase() !== me.toLowerCase()) return json({ error: `Already taken by ${call.engineer.replace(/\.+$/, "")}.`, takenBy: call.engineer }, 409);
    b.engineer = me; if (!b.status || b.status === "Received") b.status = "Engineer assigned";
  }
  // only the admin gives a call to someone else or moves it; engineers use "I'll take this call"
  if (!b.take && b.engineer !== undefined && clip(b.engineer, 60) !== (call.engineer || "") && data.role !== "admin") {
    return json({ error: "Only the admin can give a call to someone else. Use “I'll take this call” to take it yourself." }, 403);
  }
  const next = { ...call }, said = [];
  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status)) return json({ error: "Unknown status." }, 400);
    if (b.status !== call.status) { next.status = b.status; said.push(b.status === "Closed" ? "Call closed" : `Status: ${b.status}`); if (b.status === "Closed") next.closedAt = new Date().toISOString(); else delete next.closedAt; }
  }
  if (b.engineer !== undefined) { const e = clip(b.engineer, 60); if (e !== (call.engineer || "")) { next.engineer = e; if (e) said.push(`Engineer: ${e}`); } }
  if (b.visitDate !== undefined) {
    const v = clip(b.visitDate, 10);
    if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return json({ error: "Bad visit date." }, 400);
    if (v !== (call.visitDate || "")) { next.visitDate = v; if (v) said.push(`Visit on ${new Date(v + "T00:00:00Z").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" })}`); }
  }
  // a new visit date means the visit is planned: no need to change the status by hand
  if (next.visitDate && next.visitDate !== (call.visitDate || "") && ["Received", "Engineer assigned"].includes(next.status)) {
    next.status = "Visit planned"; delete next.closedAt;
    const i = said.findIndex((x) => x.startsWith("Status: "));
    if (i >= 0) said[i] = "Status: Visit planned"; else said.unshift("Status: Visit planned");
  }
  const msg = clip(b.message, 2000);
  if (b.seen) next.seenByW2 = true;
  const now = new Date().toISOString();
  if (said.length || msg) {
    const text = [said.length ? said.map((s) => s.replace(/\.+$/, "")).join(". ") + "." : "", msg].filter(Boolean).join("\n");
    next.updates = [...(call.updates || []), { at: now, from: "w2", name: data.user || "W2", text }];
    next.lastFromW2 = text; next.seenByW2 = true; next.updatedAt = now; next.updatedBy = data.user || "";
  }
  await putStmt(env.DB, "calls", params.id, next, data.user).run();
  return json({ ok: true, call: { id: params.id, ...next } });
}
