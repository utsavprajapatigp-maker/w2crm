import { json } from "../../../../lib/auth.js";
import { listDocs } from "../../../../lib/store.js";

// GET /api/staff/calls -> every customer call (photos are fetched one by one)
export async function onRequestGet({ env }) {
  const L = await listDocs(env.DB, "calls");
  return json(L.map((d) => ({ id: d.id, ...d.data })).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))));
}
