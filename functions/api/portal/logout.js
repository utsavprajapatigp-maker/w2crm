import { json } from "../../../lib/auth.js";
import { clearCustCookie } from "../../../lib/portal.js";

export async function onRequestPost() {
  return json({ ok: true }, 200, { "Set-Cookie": clearCustCookie() });
}
