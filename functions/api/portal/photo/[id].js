import { getDoc } from "../../../../lib/store.js";
import { json, needCust, photoResponse } from "../../../../lib/portal.js";

// GET /api/portal/photo/C-2612-001-p1 -> the image, only for the customer who owns the call
export async function onRequestGet({ request, env, params }) {
  let c; try { c = await needCust(request, env); } catch (r) { return r; }
  const p = /^C-\d{4}-\d{3,}-p\d{1,2}$/.test(params.id || "") ? await getDoc(env.DB, "callphotos", params.id) : null;
  if (!p || p.customerId !== c.id) return json({ error: "Not found." }, 404);
  return photoResponse(p);
}
