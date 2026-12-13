import { readSession, json } from "../lib/auth.js";
import { readCust } from "../lib/portal.js";

// Two separate areas:
//  - the CRM (everything except /support): needs the team login. Only the master admin may change
//    sids, meta and figures; everyone logged in can read them and add / close follow-ups.
//  - the customer support portal (/support and /api/portal/*): needs a customer login, which never
//    opens the CRM. A team login does not open the portal either.
const ADMIN_WRITE = /^\/api\/(sids|meta|figures)(\/|$)/;

const OPEN = new Set(["/login.html", "/login", "/api/login", "/api/wallpaper", "/favicon.ico", "/robots.txt"]);
const PORTAL_OPEN = new Set(["/support/login.html", "/support/login", "/support/manifest.webmanifest", "/support/icon.svg"]);

const secure = (res) => {
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", res.headers.get("Cache-Control")?.startsWith("private, max-age") ? res.headers.get("Cache-Control") : "private, no-store");
  out.headers.set("X-Frame-Options", "DENY");
  out.headers.set("Referrer-Policy", "same-origin");
  return out;
};

export async function onRequest(ctx) {
  const url = new URL(ctx.request.url), p = url.pathname;
  if (OPEN.has(p)) return ctx.next();

  // ---- customer support portal ----
  if (p === "/support") return Response.redirect(new URL("/support/", url).toString(), 301);
  if (p.startsWith("/api/portal/")) return secure(await ctx.next()); // each portal endpoint checks the customer login itself
  if (p.startsWith("/support/")) {
    if (PORTAL_OPEN.has(p)) return ctx.next();
    if (!(await readCust(ctx.request, ctx.env))) return Response.redirect(new URL("/support/login.html", url).toString(), 302);
    return secure(await ctx.next());
  }

  // ---- the CRM ----
  if (!ctx.env.TEAM_PASSWORD) {
    return new Response("W2 CRM is not set up yet: add a TEAM_PASSWORD variable in Cloudflare Pages > Settings > Variables and secrets, then redeploy.", { status: 503 });
  }
  const session = await readSession(ctx.request, ctx.env);
  if (!session) {
    if (p.startsWith("/api/")) return json({ error: "Please log in again." }, 401);
    return Response.redirect(new URL("/login.html", url).toString(), 302);
  }
  ctx.data.user = session.name;
  ctx.data.role = session.role;
  if (ADMIN_WRITE.test(p) && ctx.request.method !== "GET" && ctx.request.method !== "HEAD" && session.role !== "admin") {
    return json({ error: "Only the admin can change this." }, 403);
  }
  // keep logged-in pages out of shared caches
  return secure(await ctx.next());
}
