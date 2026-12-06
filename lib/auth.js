// Shared-password sessions. The cookie is signed with a key derived from TEAM_PASSWORD,
// so changing the team password in Cloudflare logs everyone out automatically.
const enc = new TextEncoder();
const COOKIE = "w2crm_session";
const DAYS = 30;

const b64url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", key, enc.encode(text));
}
const sessionKey = (env) => `${env.TEAM_PASSWORD || ""}|w2crm-session-v1`;

// constant-time comparison of two strings (compares their HMACs)
export async function safeEqual(a, b) {
  const k = "w2crm-compare";
  const [x, y] = await Promise.all([hmac(k, String(a)), hmac(k, String(b))]);
  const ax = new Uint8Array(x), ay = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < ax.length; i++) diff |= ax[i] ^ ay[i];
  return diff === 0;
}

export async function makeSessionCookie(env, name) {
  const payload = b64url(enc.encode(JSON.stringify({ n: name, exp: Date.now() + DAYS * 864e5 })));
  const sig = b64url(await hmac(sessionKey(env), payload));
  return `${COOKIE}=${payload}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}`;
}
export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

export async function readSession(request, env) {
  if (!env.TEAM_PASSWORD) return null;
  const raw = (request.headers.get("Cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!raw) return null;
  const [payload, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!payload || !sig) return null;
  const good = b64url(await hmac(sessionKey(env), payload));
  if (!(await safeEqual(good, sig))) return null;
  try {
    const s = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (!s.exp || s.exp < Date.now()) return null;
    return { name: String(s.n || "Team") };
  } catch {
    return null;
  }
}

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
