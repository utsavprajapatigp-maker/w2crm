import { json, needCust, customerSystems, PROBLEMS, URGENCY } from "../../../lib/portal.js";

// GET /api/portal/me -> who is signed in and the systems on their login
export async function onRequestGet({ request, env }) {
  let c; try { c = await needCust(request, env); } catch (r) { return r; }
  const d = c.doc;
  return json({
    id: c.id, name: d.name || "", contact: d.contact || "", email: d.email || "", phone: d.phone || "",
    systems: await customerSystems(env, d), problems: PROBLEMS, urgency: URGENCY,
  });
}
