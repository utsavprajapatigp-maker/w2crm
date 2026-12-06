import { readSession, json } from "../lib/auth.js";

// Everything needs the team login except the login page itself and the wallpaper feed
// (which has its own secret key).
const OPEN = new Set(["/login.html", "/login", "/api/login", "/api/wallpaper", "/favicon.ico", "/robots.txt"]);

export async function onRequest(ctx) {
  const url = new URL(ctx.request.url);
  if (OPEN.has(url.pathname)) return ctx.next();
  if (!ctx.env.TEAM_PASSWORD) {
    return new Response("W2 CRM is not set up yet: add a TEAM_PASSWORD variable in Cloudflare Pages > Settings > Variables and secrets, then redeploy.", { status: 503 });
  }
  const session = await readSession(ctx.request, ctx.env);
  if (!session) {
    if (url.pathname.startsWith("/api/")) return json({ error: "Please log in again." }, 401);
    return Response.redirect(new URL("/login.html", url).toString(), 302);
  }
  ctx.data.user = session.name;
  const res = await ctx.next();
  // keep logged-in pages out of shared caches
  const out = new Response(res.body, res);
  out.headers.set("Cache-Control", "private, no-store");
  out.headers.set("X-Frame-Options", "DENY");
  out.headers.set("Referrer-Policy", "same-origin");
  return out;
}
