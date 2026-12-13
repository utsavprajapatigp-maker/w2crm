// Customer support portal: customer logins, service calls and photos.
// Customers sign in with their own login ID and password (created by the W2 admin in the CRM).
// Their cookie is separate from the team's, and it only opens /support and /api/portal/*.
import { safeEqual, json } from "./auth.js";
import { getDoc, listDocs } from "./store.js";

const enc = new TextEncoder();
const COOKIE = "w2cust_session";
const DAYS = 60;
const ITER = 100000; // the most PBKDF2 rounds Cloudflare Workers allow

const b64url = (buf) => {
  const u = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", key, enc.encode(text));
}
const custKey = (env) => `${env.PORTAL_SECRET || ""}|${env.TEAM_PASSWORD || ""}|${env.ADMIN_PASSWORD || ""}|w2cust-v1`;

/* ---------- passwords ---------- */
export async function hashPassword(pw, saltB64) {
  const salt = saltB64 ? fromB64url(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const k = await crypto.subtle.importKey("raw", enc.encode(String(pw)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITER }, k, 256);
  return { salt: b64url(salt), hash: b64url(bits), iter: ITER };
}
export async function checkPassword(pw, rec) {
  if (!rec || !rec.hash || !rec.salt) return false;
  const h = await hashPassword(pw, rec.salt);
  return safeEqual(h.hash, rec.hash);
}
// easy to read out on a phone call: no 0/O, 1/l/I
export function newPassword() {
  const A = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const r = crypto.getRandomValues(new Uint8Array(10));
  const s = [...r].map((b) => A[b % A.length]).join("");
  return s.slice(0, 5) + "-" + s.slice(5);
}

/* ---------- customer session ---------- */
export async function makeCustCookie(env, id, ver) {
  const payload = b64url(enc.encode(JSON.stringify({ c: id, v: ver || 1, exp: Date.now() + DAYS * 864e5 })));
  const sig = b64url(await hmac(custKey(env), payload));
  return `${COOKIE}=${payload}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}`;
}
export const clearCustCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

// returns { id, doc } for a signed-in, active customer, else null
export async function readCust(request, env) {
  if (!env.TEAM_PASSWORD) return null;
  const raw = (request.headers.get("Cookie") || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!raw) return null;
  const [payload, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!payload || !sig) return null;
  const good = b64url(await hmac(custKey(env), payload));
  if (!(await safeEqual(good, sig))) return null;
  let s;
  try { s = JSON.parse(new TextDecoder().decode(fromB64url(payload))); } catch { return null; }
  if (!s.exp || s.exp < Date.now() || !s.c) return null;
  const doc = await getDoc(env.DB, "customers", s.c);
  // a disabled login, or a password reset, ends every open session at once
  if (!doc || doc.active === false || (doc.ver || 1) !== (s.v || 1)) return null;
  return { id: s.c, doc };
}
export async function needCust(request, env) {
  const c = await readCust(request, env);
  if (!c) throw json({ error: "Please sign in again." }, 401);
  return c;
}

/* ---------- what a customer may see about their systems ---------- */
const todayMs = () => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return Date.parse(p + "T00:00:00Z");
};
export const expiryOf = (r) => (/^WAR/.test(r.segment || "") ? r.warrantyEnd || r.amcEnd : r.amcEnd || r.warrantyEnd);
export function supportOf(r) {
  const seg = r.segment || "", e = expiryOf(r) || "";
  const ok = /^\d{4}-\d{2}-\d{2}/.test(e) && Date.parse(e.slice(0, 10) + "T00:00:00Z") >= todayMs();
  if (/^WAR/.test(seg)) return { kind: "Warranty", until: e.slice(0, 10) || null, active: ok && seg === "WAR" };
  if (/^AMC/.test(seg) && seg !== "AMC Past Contract") return { kind: "AMC", until: e.slice(0, 10) || null, active: ok };
  return { kind: seg === "AMC Past Contract" ? "AMC" : "Support", until: e.slice(0, 10) || null, active: false };
}
export function systemView(id, r) {
  return {
    id, sid: r.sid || "", product: r.product || "", location: [r.location, r.site].filter(Boolean).join(" · "),
    ...supportOf(r),
  };
}
export async function customerSystems(env, doc) {
  const ids = Array.isArray(doc.sids) ? doc.sids : [];
  const out = [];
  for (const id of ids) {
    const r = await getDoc(env.DB, "sids", id);
    if (r) out.push(systemView(id, r));
  }
  return out;
}

/* ---------- calls & photos ---------- */
export const STATUSES = ["Received", "Engineer assigned", "Visit planned", "Waiting for parts", "Closed"];
export const PROBLEMS = ["Hardware fault", "Not powering on", "Software / application", "Slow / performance", "Network / connectivity", "Installation / shifting", "Other"];
export const URGENCY = ["Can wait", "Normal", "System down"];
export const MAX_PHOTOS_PER_CALL = 12;
export const MAX_PHOTO_B64 = 880 * 1024;

const clip = (v, n) => String(v ?? "").trim().slice(0, n);
export { clip };

// photo from the browser: { mime, b64 } of an already shrunk JPEG/PNG/WebP
export function cleanPhoto(p) {
  const mime = String(p?.mime || "");
  const b64 = String(p?.b64 || "").replace(/^data:[^,]*,/, "");
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) throw json({ error: "Photos must be JPG, PNG or WebP." }, 400);
  if (!b64 || b64.length > MAX_PHOTO_B64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) throw json({ error: "One photo is too large or damaged. Try again." }, 413);
  return { mime, b64 };
}

// C-2612-007: year+month, then a running number for that month
export async function nextCallId(env) {
  const d = new Date(Date.now() + 5.5 * 3600e3);
  const pre = `C-${String(d.getUTCFullYear() % 100).padStart(2, "0")}${String(d.getUTCMonth() + 1).padStart(2, "0")}-`;
  const { results } = await env.DB.prepare("SELECT id FROM docs WHERE col = 'calls' AND id LIKE ?1").bind(pre + "%").all();
  let n = results.reduce((m, r) => Math.max(m, parseInt(r.id.slice(pre.length), 10) || 0), 0);
  return () => pre + String(++n).padStart(3, "0");
}

export async function callsOf(env, customerId) {
  const { results } = await env.DB.prepare("SELECT id, data FROM docs WHERE col = 'calls' AND json_extract(data, '$.customerId') = ?1").bind(customerId).all();
  return results.map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
}

export function photoResponse(doc) {
  const bin = Uint8Array.from(atob(doc.b64), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { "Content-Type": doc.mime || "image/jpeg", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}

export async function readJson(request, max = 8 * 1024 * 1024) {
  const t = await request.text();
  if (t.length > max) throw json({ error: "Too much at once. Send fewer photos." }, 413);
  try {
    const b = JSON.parse(t);
    if (b && typeof b === "object" && !Array.isArray(b)) return b;
  } catch {}
  throw json({ error: "Bad request." }, 400);
}

export { listDocs, getDoc, json };
