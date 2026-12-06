import { json } from "../../lib/auth.js";

export async function onRequestGet({ data }) {
  return json({ name: data.user || "Team", role: data.role || "team" });
}
