// Connects the CRM page to this site's own API (Cloudflare Pages Functions + D1).
// It gives the page the small "claude.use(...)" interface it was written against:
// db (collections of documents), user (who is logged in) and downloads.
(function () {
  "use strict";
  async function req(method, url, body) {
    let r;
    try {
      r = await fetch(url, {
        method,
        credentials: "same-origin",
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw { code: "unavailable", message: "Can't reach the server." };
    }
    if (r.status === 401) {
      location.href = "/login.html";
      throw { code: "unauthenticated", message: "Please log in again." };
    }
    if (r.status === 404 && method === "GET") return null;
    if (!r.ok) {
      let m = "";
      try { m = (await r.json()).error; } catch (e) {}
      throw { code: r.status >= 500 ? "unavailable" : "invalid_argument", message: m || "HTTP " + r.status };
    }
    return r.json();
  }

  // ---- collections with polling "snapshots" ----
  const subs = {}, timers = {};
  async function refresh(col) {
    const list = subs[col];
    if (!list || !list.length) return;
    const rows = (await req("GET", "/api/" + col)) || [];
    const snap = {
      docs: rows.map((x) => ({ id: x.id, exists: true, data: () => x.data, metadata: { fromCache: false, hasPendingWrites: false } })),
      size: rows.length,
      empty: rows.length === 0,
      metadata: { fromCache: false, hasPendingWrites: false },
      docChanges: () => [],
    };
    list.forEach((s) => { try { s.next(snap); } catch (e) { console.error(e); } });
  }
  const refreshSoon = (col) => { clearTimeout(timers[col]); timers[col] = setTimeout(() => refresh(col).catch(() => {}), 150); };
  const refreshAll = () => Object.keys(subs).forEach((c) => refresh(c).catch(() => {}));
  setInterval(() => { if (document.visibilityState === "visible") refreshAll(); }, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshAll(); });

  const newId = () =>
    (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/[^A-Za-z0-9_-]/g, "");

  function docRef(col, id) {
    const url = "/api/" + col + "/" + encodeURIComponent(id);
    return {
      id,
      path: col + "/" + id,
      async get() {
        const r = await req("GET", url);
        return { id, exists: !!r, data: () => (r ? r.data : undefined), metadata: { fromCache: false, hasPendingWrites: false } };
      },
      async set(data) { await req("PUT", url, data); refreshSoon(col); },
      async update(data) { await req("PATCH", url, data); refreshSoon(col); },
      async delete() { await req("DELETE", url); refreshSoon(col); },
      collection() { throw new Error("Sub-collections are not supported here."); },
    };
  }
  function colRef(col) {
    return {
      path: col,
      doc: (id) => docRef(col, id || newId()),
      async add(data) { const d = docRef(col, newId()); await d.set(data); return d; },
      async bulkSet(docs) {
        for (let i = 0; i < docs.length; i += 100) await req("POST", "/api/" + col, { docs: docs.slice(i, i + 100) });
        refreshSoon(col);
      },
      where() { return this; }, orderBy() { return this; }, limit() { return this; },
      async get() { await refresh(col); },
      onSnapshot(next, error) {
        const sub = { next, error };
        (subs[col] = subs[col] || []).push(sub);
        refresh(col).catch((e) => { if (e.code !== "unauthenticated" && error) error(e); });
        return () => { subs[col] = (subs[col] || []).filter((s) => s !== sub); };
      },
    };
  }
  const db = {
    collection: colRef,
    doc(path) { const [col, id] = String(path).split("/"); return docRef(col, id); },
  };

  // ---- the logged-in person (name typed at login) ----
  // role: "admin" (master admin, changes everything) or "team" (views, adds follow-ups)
  let meP = null;
  const whoAmI = () => (meP = meP || req("GET", "/api/me").then((r) => r || { name: "Team", role: "team" }).catch(() => ({ name: "Team", role: "team" })));
  const myName = async () => (await whoAmI()).name;
  const isAdmin = async () => (await whoAmI()).role === "admin";
  const user = {
    id: myName, me: async () => ({ id: await myName(), name: await myName() }),
    role: async () => (await whoAmI()).role,
    can: async (what) => (what === "data.write" ? isAdmin() : true), canEdit: isAdmin, isOwner: isAdmin,
    profiles: async (ids) => Object.fromEntries((ids || []).map((i) => [i, { id: i, name: i }])),
  };

  // ---- file downloads ----
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      return { status: "saved" };
    },
  };

  const caps = { db, user, downloads };
  window.claude = { use: async (name) => caps[name] || null };

  // ---- header: who's logged in + log out ----
  document.addEventListener("DOMContentLoaded", async () => {
    const btn = document.getElementById("logoutBtn"), who = document.getElementById("whoAmI");
    if (who) { const m = await whoAmI(); who.textContent = m.name + (m.role === "admin" ? " · Admin" : ""); }
    if (btn) btn.addEventListener("click", async () => {
      try { await fetch("/api/logout", { method: "POST", credentials: "same-origin" }); } catch (e) {}
      location.href = "/login.html";
    });
  });
})();
