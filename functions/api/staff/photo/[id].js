import { getDoc } from "../../../../lib/store.js";
import { json, photoResponse } from "../../../../lib/portal.js";

// GET /api/staff/photo/C-2612-001-p1 (team login)
export async function onRequestGet({ env, params }) {
  const p = /^C-\d{4}-\d{3,}-p\d{1,2}$/.test(params.id || "") ? await getDoc(env.DB, "callphotos", params.id) : null;
  return p ? photoResponse(p) : json({ error: "Not found." }, 404);
}
