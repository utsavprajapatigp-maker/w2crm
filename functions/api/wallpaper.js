import { json, safeEqual } from "../../lib/auth.js";
import { listDocs } from "../../lib/store.js";

// GET /api/wallpaper?key=...   Summary numbers for the desktop wallpaper script.
// Open without the team login, protected by WALLPAPER_KEY instead.
// Money figures are only included when WALLPAPER_SHOW_MONEY = "true".

const todayIST = () => {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return Date.parse(p + "T00:00:00Z");
};
const daysTo = (iso, t0) => {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  return Math.round((Date.parse(iso.slice(0, 10) + "T00:00:00Z") - t0) / 864e5);
};
// LIVE as the tracker's Contract Status table counts it (by contract status, not the install base status column)
const LIVE_SEGS = ["AMC", "AMC Renewal", "Special Case", "Un Touched", "WAR", "WAR Expiry"];
const isLiveX = (r) => LIVE_SEGS.includes(r.segment);
const expiryOf = (r) => (/^WAR/.test(r.segment || "") ? r.warrantyEnd || r.amcEnd : r.amcEnd || r.warrantyEnd);

export async function onRequestGet({ request, env }) {
  const key = new URL(request.url).searchParams.get("key") || "";
  if (!env.WALLPAPER_KEY || !(await safeEqual(key, env.WALLPAPER_KEY))) {
    await new Promise((r) => setTimeout(r, 500));
    return json({ error: "Wrong or missing wallpaper key." }, 403);
  }
  const t0 = todayIST();
  const sids = (await listDocs(env.DB, "sids")).map((d) => d.data);
  const acts = (await listDocs(env.DB, "activities")).map((d) => d.data);

  const live = sids.filter((r) => r.ibStatus === "LIVE");
  const withDays = live
    .filter((r) => r.segment !== "Removed")
    .map((r) => ({ r, e: expiryOf(r), n: daysTo(expiryOf(r), t0) }))
    .filter((x) => x.n !== null);
  const due30 = withDays.filter((x) => x.n >= 0 && x.n <= 30).sort((a, b) => a.n - b.n);
  const due90 = withDays.filter((x) => x.n >= 0 && x.n <= 90);
  const lapsed = withDays
    .filter((x) => x.n < 0 && ["AMC", "AMC Renewal", "WAR", "WAR Expiry"].includes(x.r.segment))
    .sort((a, b) => b.n - a.n);
  const open = acts.filter((a) => !a.done).sort((a, b) => String(a.due || "9").localeCompare(String(b.due || "9")));

  // customer calls from the support portal (open ones, newest first; "new" = nobody at W2 has opened it yet)
  const calls = (await listDocs(env.DB, "calls")).map((d) => ({ id: d.id, ...d.data }))
    .filter((c) => c.status !== "Closed").sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const newCalls = calls.filter((c) => !c.seenByW2);

  const regions = {};
  for (const r of sids) {
    const g = r.region || "Other";
    regions[g] ??= { region: g, sids: 0, live: 0, due90: 0, lapsed: 0 };
    regions[g].sids++;
    if (isLiveX(r)) regions[g].live++;
  }
  for (const x of due90) regions[x.r.region || "Other"].due90++;
  for (const x of lapsed) regions[x.r.region || "Other"].lapsed++;

  const row = (x) => ({ account: x.r.account || "", sid: x.r.sid || "", region: x.r.region || "", date: x.e, days: x.n });
  const out = {
    generatedAt: new Date().toISOString(),
    totals: {
      sids: sids.length,
      live: sids.filter(isLiveX).length,
      underAmc: sids.filter((r) => r.segment === "AMC").length,
      amcRenewal: sids.filter((r) => r.segment === "AMC Renewal").length,
      due30: due30.length,
      due90: due90.length,
      lapsedLive: lapsed.length,
      openFollowUps: open.length,
      overdueFollowUps: open.filter((a) => (daysTo(a.due, t0) ?? 1) < 0).length,
      openCalls: calls.length,
      newCalls: newCalls.length,
    },
    calls: [...newCalls, ...calls.filter((c) => c.seenByW2)].slice(0, 8).map((c) => ({
      id: c.id, account: c.customerName || "", sid: c.sid || "", problem: c.problem || "", urgency: c.urgency || "",
      status: c.status || "", engineer: c.engineer || "", isNew: !c.seenByW2, days: daysTo(String(c.createdAt || "").slice(0, 10), t0),
    })),
    due30: due30.slice(0, 8).map(row),
    lapsed: lapsed.slice(0, 6).map(row),
    followUps: open.slice(0, 6).map((a) => ({ account: a.account || "", type: a.type || "", due: a.due || "", days: daysTo(a.due, t0), note: String(a.text || "").slice(0, 80) })),
    regions: Object.values(regions).sort((a, b) => a.region.localeCompare(b.region)),
  };

  if (String(env.WALLPAPER_SHOW_MONEY).toLowerCase() === "true") {
    try {
      // the admin's latest monthly upload, else the figures that shipped with the site
      let snap = {};
      if (env.ASSETS) { try { snap = (await (await env.ASSETS.fetch(new URL("/data.json", request.url))).json()) || {}; } catch { snap = {}; } }
      for (const d of await listDocs(env.DB, "figures")) if (Array.isArray(d.data?.rows)) snap[d.id] = d.data.rows;
      let T = 0, A = 0;
      for (const t of snap.targets || []) { T += t.svcTarget + t.salesTarget; A += t.svcAch + t.svcBill + t.opex + t.capex; }
      out.money = {
        receivables: (snap.ar || []).reduce((s, x) => s + (+x.outstanding || 0), 0),
        targetCr: +T.toFixed(2), achievedCr: +A.toFixed(2), pct: T ? Math.round((A / T) * 100) : 0,
        regions: (snap.targets || []).map((t) => {
          const tg = (+t.svcTarget || 0) + (+t.salesTarget || 0), ac = (+t.svcAch || 0) + (+t.svcBill || 0) + (+t.opex || 0) + (+t.capex || 0);
          return { region: t.region, pct: tg ? Math.round((ac / tg) * 100) : 0 };
        }),
      };
    } catch { /* leave money out if the snapshot can't be read */ }
  }
  return json(out);
}
