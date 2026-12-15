// W2 CRM: customer calls from the support portal (/support), and the customer logins for it.
// Loaded by index.html, which hands over its helpers as window.W2CRM once it has started.
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const C = { calls: [], logins: [], loaded: false, filter: "new", q: "" };
  const H = () => window.W2CRM || {};
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s || "").toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|the|co|company|india|inc)\b/g, "").replace(/[^a-z0-9]/g, "");
  const fdt = (s) => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" }); };
  const fd = (s) => (H().fd ? H().fd(s) : s || "");
  const STAT = ["Received", "Engineer assigned", "Visit planned", "Waiting for parts", "Closed"];
  const isNew = (c) => c.status !== "Closed" && !c.seenByW2;
  const portalUrl = () => location.origin + "/support";

  async function api(method, url, body) {
    const r = await fetch(url, { method, credentials: "same-origin", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { location.href = "/login.html"; throw new Error("Please log in again."); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Something went wrong (" + r.status + ").");
    return j;
  }

  /* ---------- styles ---------- */
  document.head.insertAdjacentHTML("beforeend", `<style>
  nav a .badge{margin-inline-start:auto;background:var(--bad);color:#fff;border-radius:99px;padding:0 7px;font-size:12px;line-height:20px;min-width:20px;text-align:center}
  @media(max-width:860px){nav a{position:relative;padding-inline:0!important}nav a .badge{position:absolute;top:2px;left:calc(50% + 4px);font-size:11px;line-height:17px;padding:0 5px;margin:0}nav a::after{font-size:10px!important;letter-spacing:-.2px;max-width:100%;overflow:hidden;text-overflow:ellipsis}
    .ctabs{width:100%;flex-wrap:nowrap}.ctabs button{flex:1 1 0;padding:0 4px;font-size:14px;white-space:nowrap}}
  .ctabs{display:flex;gap:4px;background:#e5e7eb;padding:4px;border-radius:10px;flex-wrap:wrap}
  .ctabs button{border:0;background:none;border-radius:8px;min-height:38px;padding:0 14px;font-weight:600;cursor:pointer;color:#374151}
  .ctabs button[aria-pressed=true]{background:#fff;color:var(--ink);box-shadow:0 1px 2px rgb(0 0 0/.08)}
  .chip.s-Received,.chip.s-Waiting{background:var(--warnSoft);color:var(--warn)}.chip.s-Engineer,.chip.s-Visit{background:var(--emSoft);color:var(--em2)}.chip.s-Closed{background:var(--goodSoft);color:var(--good)}
  .newdot{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--bad);margin-inline-end:6px;vertical-align:middle}
  .cphotos{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.cphotos a{width:96px;height:96px;border-radius:10px;overflow:hidden;border:1px solid var(--line);background:var(--soft);display:block}
  .cphotos img{width:100%;height:100%;object-fit:cover;display:block}
  .tl{display:grid;gap:12px;margin:0 0 14px}.tl .u{display:flex;gap:10px}.tl .av{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:700;flex:none;background:var(--soft)}
  .tl .av.w2{background:var(--em);color:#fff}.tl .t{white-space:pre-line;overflow-wrap:anywhere;font-size:14px}
  .creds{background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:12px 14px;margin:10px 0;display:grid;gap:8px}
  .creds pre{margin:0;white-space:pre-wrap;font:inherit;font-size:14px;background:#fff;border-radius:8px;padding:10px;border:1px solid #d1fae5}
  .sidck{display:grid;gap:6px;max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:8px 10px}
  .sidck label{display:flex!important;gap:8px;align-items:center;font-weight:500!important;font-size:14px}.sidck input{width:18px;height:18px;min-height:auto!important}
  .callnote{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:var(--pink);color:var(--pinkInk);border-radius:12px;padding:12px 16px;margin-bottom:16px;font-weight:600;text-decoration:none}
  </style>`);

  /* ---------- data ---------- */
  async function load() {
    try {
      const [calls, logins] = await Promise.all([api("GET", "/api/staff/calls"), api("GET", "/api/staff/customers")]);
      C.calls = calls; C.logins = logins; C.loaded = true;
    } catch (e) { return; }
    badge();
    const v = location.hash.slice(1);
    if (v === "calls") render();
    if (v === "dashboard" || !v) dashNote();
    if (v === "admin") adminCard();
    const S = H().S;
    if (S && S.open && S.open.call && !$("#callForm[data-dirty]")) showCall(S.open.call);
  }
  setInterval(() => { if (document.visibilityState === "visible") load(); }, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") load(); });

  function badge() {
    const n = C.calls.filter(isNew).length, b = $("#callBadge");
    if (b) { b.textContent = n; b.hidden = !n; b.setAttribute("aria-label", n + " new"); }
  }
  function dashNote() {
    const box = $("#callNote"); if (!box) return;
    const n = C.calls.filter(isNew).length, open = C.calls.filter((c) => c.status !== "Closed").length;
    box.innerHTML = n ? `<a class="callnote" href="#calls"><span>☎ ${n} new customer call${n > 1 ? "s" : ""} from the support portal</span><span style="margin-inline-start:auto">Open →</span></a>` : "";
    box.dataset.open = open;
  }

  /* ---------- inbox ---------- */
  const stChip = (s) => `<span class="chip s-${esc(String(s || "").split(" ")[0])}">${esc(s)}</span>`;
  const supChip = (c) => { const s = c.support || {}; return s.active ? `<span class="chip c-AMC">${esc(s.kind)} till ${esc(fd(s.until))}</span>` : `<span class="chip c-bad">${esc(s.until ? s.kind + " ended" : "No contract")}</span>`; };
  function render() {
    const v = $("#v-calls"); if (!v) return;
    if (!v.dataset.built) {
      v.innerHTML = `<div class="head"><div><h2>Customer calls</h2><p class="mute">Service calls customers registered on the support portal (<a href="/support" target="_blank" rel="noopener">${esc(location.host)}/support</a>). Click a call to reply, assign an engineer or close it.</p></div></div>
        <div class="filters"><div class="ctabs" role="group" aria-label="Show">${[["new", "New"], ["open", "Open"], ["closed", "Closed"], ["all", "All"]].map(([k, t]) => `<button type="button" data-cf="${k}" aria-pressed="${C.filter === k}">${t} <span data-cn="${k}"></span></button>`).join("")}</div>
        <input type="search" id="cq" placeholder="Search call, customer, SID or problem" aria-label="Search calls" style="flex:1 1 240px"></div>
        <div class="tablecard scroll"><table class="t stack" id="callTable"><thead><tr><th>Call</th><th>Customer</th><th>Problem</th><th>Photos</th><th>Support</th><th>Status</th></tr></thead><tbody></tbody></table></div>`;
      v.dataset.built = "1";
      v.addEventListener("click", (e) => { const b = e.target.closest("[data-cf]"); if (b) { C.filter = b.dataset.cf; render(); } });
      $("#cq").addEventListener("input", (e) => { C.q = e.target.value.trim().toLowerCase(); render(); });
    }
    const cnt = { new: C.calls.filter(isNew).length, open: C.calls.filter((c) => c.status !== "Closed").length, closed: C.calls.filter((c) => c.status === "Closed").length, all: C.calls.length };
    $$("[data-cn]").forEach((s) => (s.textContent = `(${cnt[s.dataset.cn]})`));
    $$("[data-cf]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.cf === C.filter)));
    const L = C.calls.filter((c) => (C.filter === "new" ? isNew(c) : C.filter === "open" ? c.status !== "Closed" : C.filter === "closed" ? c.status === "Closed" : true))
      .filter((c) => !C.q || [c.id, c.customerName, c.sid, c.problem, c.text, c.engineer, c.contactName].some((x) => String(x || "").toLowerCase().includes(C.q)));
    $("#callTable tbody").innerHTML = L.map((c) => `<tr tabindex="0" data-call="${esc(c.id)}">
      <td>${isNew(c) ? '<span class="newdot" title="New"></span>' : ""}<b>${esc(c.id)}</b><div class="mute" style="font-size:13px">${esc(fdt(c.createdAt))}</div></td>
      <td class="acc">${esc(c.customerName)}<div class="mute" style="font-size:13px;font-weight:400">SID ${esc(c.sid || "—")}${c.product ? " · " + esc(c.product) : ""}</div></td>
      <td>${c.urgency === "System down" ? '<span class="chip c-bad">System down</span> ' : ""}${esc(c.problem)}<div class="mute" style="font-size:13px">${esc(String(c.text || "").slice(0, 90))}${String(c.text || "").length > 90 ? "…" : ""}</div></td>
      <td>${(c.photos || []).length || "—"}</td><td>${supChip(c)}</td><td>${stChip(c.status)}${c.engineer ? `<div style="font-size:13px;font-weight:600;color:var(--em2)">Taken: ${esc(c.engineer)}</div>` : ""}</td></tr>`).join("")
      || `<tr><td colspan="6" class="empty">${C.loaded ? (C.filter === "new" ? "No new calls. Nice." : "No calls here.") : "Loading…"}</td></tr>`;
  }
  document.addEventListener("click", (e) => { const r = e.target.closest("tr[data-call]"); if (r) showCall(r.dataset.call); });
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("tr[data-call]")) showCall(e.target.dataset.call); });

  /* ---------- one call ---------- */
  function showCall(id) {
    const c = C.calls.find((x) => x.id === id), W = H(); if (!c || !W.S) return;
    W.S.open = { call: id, imp: 1 };
    $("#dTitle").textContent = `${c.id} · ${c.customerName}`;
    $("#dSub").innerHTML = `${stChip(c.status)} ${c.urgency === "System down" ? '<span class="chip c-bad">System down</span>' : `<span class="chip">${esc(c.urgency)}</span>`} · raised ${esc(fdt(c.createdAt))}`;
    $("#dAct").innerHTML = c.sidId && W.S.sids.has(c.sidId) ? `<button class="btn" type="button" id="cOpenSid">Open SID</button>` : "";
    const s = c.support || {}, login = C.logins.find((l) => l.id === c.customerId);
    $("#dBody").innerHTML = `
      ${s.active ? "" : `<div class="banner" style="display:block;margin-bottom:12px">This system is <b>not under ${esc(s.kind === "Warranty" ? "warranty" : "AMC")}</b>${s.until ? " (ended " + esc(fd(s.until)) + ")" : ""}. The visit may be chargeable, and it's a chance to offer an AMC renewal.</div>`}
      <dl class="dl"><dt>Customer</dt><dd>${esc(c.customerName)}${login ? ` <span class="mute">(login ${esc(login.id)})</span>` : ""}</dd>
      <dt>System</dt><dd>SID ${esc(c.sid || "—")}${c.product ? " · " + esc(c.product) : ""}</dd>
      <dt>Support</dt><dd>${esc(s.active ? `${s.kind} till ${fd(s.until)}` : s.until ? `${s.kind} ended ${fd(s.until)}` : "No active contract")}</dd>
      <dt>Problem</dt><dd>${esc(c.problem)}</dd>
      <dt>Contact</dt><dd>${esc(c.contactName)} · <a href="tel:${esc(String(c.phone || "").replace(/[^\d+]/g, ""))}">${esc(c.phone)}</a></dd>
      <dt>Best time</dt><dd>${esc(c.visitTime || "Any time")}</dd></dl>
      <div style="white-space:pre-line;overflow-wrap:anywhere;background:var(--soft);border-radius:10px;padding:12px 14px">${esc(c.text)}</div>
      ${c.status === "Closed" ? "" : c.engineer ? `<div class="creds" style="background:var(--emSoft);border-color:#bfdbfe;margin:12px 0"><b>Taken by ${esc(c.engineer)}</b></div>` : `<div style="margin:12px 0"><button class="btn pri" type="button" id="cTake" style="min-height:48px;width:100%">I'll take this call</button><span class="hint" id="takeMsg" role="status"></span></div>`}
      ${(c.photos || []).length ? `<div class="cphotos">${c.photos.map((p, i) => `<a href="/api/staff/photo/${esc(p)}" target="_blank" rel="noopener" title="Open full size"><img src="/api/staff/photo/${esc(p)}" alt="Photo ${i + 1} from the customer" loading="lazy"></a>`).join("")}</div>` : ""}
      <h4>Update the customer</h4>
      <form class="note" id="callForm" novalidate>
        <div class="row"><label style="flex:1 1 180px;display:grid;gap:4px;font-size:13.5px;font-weight:600">Status <span class="mute" style="font-weight:400">(choose Closed when the job is done)</span><select name="status">${STAT.filter((x) => x !== "Engineer assigned" || c.status === x).map((x) => `<option ${x === c.status ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        ${W.S.canWrite ? `<label style="flex:1 1 180px;display:grid;gap:4px;font-size:13.5px;font-weight:600">Engineer <span class="mute" style="font-weight:400">(admin: give or move the call)</span><input name="engineer" list="dlPeople" value="${esc(c.engineer || "")}"></label>` : ""}
        <label style="flex:1 1 150px;display:grid;gap:4px;font-size:13.5px;font-weight:600">Visit date <span class="mute" style="font-weight:400">(sets Visit planned)</span><input type="date" name="visitDate" value="${esc(c.visitDate || "")}"></label></div>
        <label style="display:grid;gap:4px;font-size:13.5px;font-weight:600">Message to the customer <span class="mute" style="font-weight:400">(they see it on the portal as "W2 Support")</span><textarea name="message" placeholder="e.g. Engineer will bring a spare power supply."></textarea></label>
        <div class="row"><button class="btn pri" type="submit">Save &amp; update customer</button><span class="hint" id="callMsg" role="status"></span></div>
      </form>
      <h4>History</h4>
      <div class="tl">${(c.updates || []).slice().reverse().map((u) => `<div class="u"><div class="av ${u.from === "w2" ? "w2" : ""}" aria-hidden="true">${u.from === "w2" ? "W2" : esc(String(u.name || "?").split(" ").map((x) => x[0]).join("").slice(0, 2).toUpperCase())}</div><div><div style="font-size:13px"><b>${esc(u.from === "w2" ? (u.name || "W2") + " (W2)" : u.name || "Customer")}</b> <span class="mute">· ${esc(fdt(u.at))}</span></div><div class="t">${esc(u.text)}</div>${u.photos && u.photos.length ? `<div class="mute" style="font-size:13px">${u.photos.length} photo${u.photos.length > 1 ? "s" : ""}</div>` : ""}</div></div>`).join("")}</div>`;
    const f = $("#callForm");
    f.addEventListener("input", () => (f.dataset.dirty = "1"));
    const send = async (extra) => {
      const msg = $("#callMsg"), body = { status: f.status.value, engineer: f.engineer ? f.engineer.value.trim() : undefined, visitDate: f.visitDate.value, message: f.message.value.trim(), seen: true, ...extra };
      if (body.status === "Engineer assigned" && !(body.engineer ?? c.engineer)) { msg.textContent = f.engineer ? "Enter the engineer's name." : "Tap “I'll take this call” first."; msg.className = "hint bad"; return; }
      msg.textContent = "Saving…"; msg.className = "hint";
      try { const r = await api("PATCH", "/api/staff/calls/" + encodeURIComponent(id), body); const i = C.calls.findIndex((x) => x.id === id); if (i >= 0) C.calls[i] = r.call; delete f.dataset.dirty; badge(); render(); showCall(id); }
      catch (e) { msg.textContent = e.message; msg.className = "hint bad"; }
    };
    f.addEventListener("submit", (e) => { e.preventDefault(); send(); });
    $("#cTake")?.addEventListener("click", async (e) => {
      const msg = $("#takeMsg"); e.target.disabled = true; msg.textContent = "Saving…"; msg.className = "hint";
      try { const r = await api("PATCH", "/api/staff/calls/" + encodeURIComponent(id), { take: true, seen: true }); const i = C.calls.findIndex((x) => x.id === id); if (i >= 0) C.calls[i] = r.call; badge(); render(); showCall(id); }
      catch (er) { msg.textContent = er.message; msg.className = "hint bad"; e.target.disabled = false; load(); }
    });
    $("#cOpenSid")?.addEventListener("click", () => W.showSid(c.sidId));
    W.openDrawer();
    if (!c.seenByW2) api("PATCH", "/api/staff/calls/" + encodeURIComponent(id), { seen: true }).then((r) => { const i = C.calls.findIndex((x) => x.id === id); if (i >= 0) C.calls[i] = { ...C.calls[i], seenByW2: true }; badge(); if (location.hash === "#calls") render(); }).catch(() => {});
  }

  /* ---------- customer logins (in the Customers drawer) ---------- */
  const loginsFor = (a) => C.logins.filter((l) => (l.accKey && l.accKey === a.key) || norm(l.name) === norm(a.name));
  const suggestId = (a) => {
    const base = (a.siteId ? String(a.siteId) : String(a.name || "").split(/\s+/)[0]).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12) || "CUST";
    let id = base, n = 1; while (C.logins.some((l) => l.id === id)) id = base + "-" + ++n; return id;
  };
  const credMsg = (id, pw, contact) => `Dear ${contact || "Sir/Madam"},\n\nYou can now register service calls with W2 Informatics online, with photos, and follow them on your phone.\n\nLink: ${portalUrl()}\nCustomer ID: ${id}\nPassword: ${pw}\n\nPlease change the password after you sign in (Account page).\n\nW2 Informatics Service`;
  function credsBox(id, pw, contact, phone) {
    const text = credMsg(id, pw, contact), digits = String(phone || "").replace(/\D/g, "");
    const wa = "https://wa.me/" + (digits.length === 10 ? "91" + digits : digits) + "?text=" + encodeURIComponent(text);
    return `<div class="creds" role="status"><b>Login ready. Send these details to the customer now — the password is shown only once.</b><pre id="credText">${esc(text)}</pre>
      <div class="row" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn pri" type="button" id="credCopy">Copy message</button><a class="btn" style="display:inline-grid;place-items:center;text-decoration:none" href="${esc(wa)}" target="_blank" rel="noopener">Send on WhatsApp</a></div></div>`;
  }
  function wireCreds() { $("#credCopy")?.addEventListener("click", async (e) => { try { await navigator.clipboard.writeText($("#credText").textContent); e.target.textContent = "Copied ✓"; } catch (er) { const r = document.createRange(); r.selectNodeContents($("#credText")); getSelection().removeAllRanges(); getSelection().addRange(r); e.target.textContent = "Selected — press Ctrl+C"; } }); }

  function accSection(a) {
    const body = $("#dBody"), W = H(); if (!body || !a) return;
    const admin = !!(W.S && W.S.canWrite), L = loginsFor(a), calls = C.calls.filter((c) => L.some((l) => l.id === c.customerId));
    const sidRows = (checked) => a.sids.map((r) => `<label><input type="checkbox" name="sids" value="${esc(r._id)}" ${checked(r) ? "checked" : ""}> ${esc(r.sid || "Not assigned")} · ${esc(r.product || "")}${r.location ? " · " + esc(r.location) : ""}</label>`).join("");
    let h = `<div id="portalBox"><h4>Support portal login</h4>`;
    if (!C.loaded) h += `<p class="mute">Loading…</p>`;
    else if (L.length) {
      for (const l of L) {
        h += `<ul class="list"><li><span>Customer ID</span><b>${esc(l.id)}</b></li><li><span>Status</span><b>${l.active ? '<span class="chip c-AMC">Active</span>' : '<span class="chip c-bad">Switched off</span>'}</b></li>
          <li><span>SIDs on this login</span><b>${l.sids.length} of ${a.sids.length}</b></li><li><span>Last sign-in</span><b>${l.lastLogin ? esc(fdt(l.lastLogin)) : "Never"}</b></li>
          ${l.contact || l.phone || l.email ? `<li><span>Contact</span><b>${esc([l.contact, l.phone, l.email].filter(Boolean).join(" · "))}</b></li>` : ""}
          <li><span>Calls from the portal</span><b>${calls.filter((c) => c.customerId === l.id).length ? `<a href="#calls">${calls.filter((c) => c.customerId === l.id).length}</a>` : "0"}</b></li></ul>`;
        if (admin) h += `<div class="row" style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0"><button class="btn" type="button" data-preset="${esc(l.id)}">Reset password</button><button class="btn" type="button" data-pedit="${esc(l.id)}">Edit details &amp; SIDs</button><button class="btn" type="button" data-ptoggle="${esc(l.id)}">${l.active ? "Switch off" : "Switch on"}</button></div><div id="pOut-${esc(l.id)}"></div>`;
      }
    } else h += admin ? `<p class="mute" style="margin:0 0 8px">No login yet. Create one so this customer can register service calls with photos at <b>${esc(location.host)}/support</b>.</p><button class="btn pri" type="button" id="pNew">Create portal login</button><div id="pOut-new"></div>`
      : `<p class="mute">No portal login yet. The admin can create one here.</p>`;
    h += `</div>`;
    const fu = $$("h4", body).find((x) => /^Follow-ups/i.test(x.textContent));
    if (fu) fu.insertAdjacentHTML("beforebegin", h); else body.insertAdjacentHTML("beforeend", h);
    if (!admin) return;
    const form = (l) => `<form class="note" id="portalForm" novalidate style="border:2px solid var(--em);border-radius:12px;padding:14px;margin:10px 0">
      <div class="row"><label style="flex:1 1 160px;display:grid;gap:4px;font-size:13.5px;font-weight:600">Customer ID (they sign in with it)<input name="id" value="${esc(l ? l.id : suggestId(a))}" ${l ? "readonly" : ""} autocapitalize="characters" spellcheck="false"></label>
      <label style="flex:1 1 160px;display:grid;gap:4px;font-size:13.5px;font-weight:600">Contact person<input name="contact" value="${esc(l ? l.contact : "")}" placeholder="e.g. Rakesh Patel"></label></div>
      <div class="row"><label style="flex:1 1 160px;display:grid;gap:4px;font-size:13.5px;font-weight:600">Mobile<input name="phone" inputmode="tel" value="${esc(l ? l.phone : "")}"></label>
      <label style="flex:1 1 200px;display:grid;gap:4px;font-size:13.5px;font-weight:600">Email (can also sign in with it)<input name="email" type="email" value="${esc(l ? l.email : "")}"></label></div>
      <div style="font-size:13.5px;font-weight:600">SIDs this customer can raise calls for</div><div class="sidck">${sidRows((r) => (l ? l.sids.includes(r._id) : r.ibStatus !== "Moved to other network" && r.segment !== "Removed"))}</div>
      <div class="row"><button class="btn pri" type="submit">${l ? "Save changes" : "Create login"}</button><button class="btn ghost" type="button" id="pCancel">Cancel</button><span class="hint" id="pMsg" role="status"></span></div></form>`;
    const wireForm = (l, out) => {
      const f = $("#portalForm"); f.addEventListener("input", () => (f.dataset.dirty = "1"));
      $("#pCancel").onclick = () => { out.innerHTML = ""; };
      f.addEventListener("submit", async (e) => {
        e.preventDefault(); const msg = $("#pMsg"), sids = $$("input[name=sids]:checked", f).map((x) => x.value);
        msg.textContent = "Saving…"; msg.className = "hint";
        try {
          const r = await api("POST", "/api/staff/customers", { id: f.id.value.trim(), name: a.name, accKey: a.key, contact: f.contact.value.trim(), phone: f.phone.value.trim(), email: f.email.value.trim(), sids, active: l ? l.active : true, create: !l });
          const i = C.logins.findIndex((x) => x.id === r.login.id); if (i >= 0) C.logins[i] = r.login; else C.logins.push(r.login);
          W.showAcc(a.key);
          if (r.password) { const o = $("#pOut-" + r.login.id); if (o) { o.innerHTML = credsBox(r.login.id, r.password, r.login.contact, r.login.phone); wireCreds(); o.scrollIntoView({ block: "nearest" }); } }
        } catch (er) { msg.textContent = er.message; msg.className = "hint bad"; }
      });
    };
    $("#pNew")?.addEventListener("click", () => { const out = $("#pOut-new"); out.innerHTML = form(null); wireForm(null, out); });
    $$("[data-pedit]").forEach((b) => b.addEventListener("click", () => { const l = C.logins.find((x) => x.id === b.dataset.pedit), out = $("#pOut-" + l.id); out.innerHTML = form(l); wireForm(l, out); }));
    $$("[data-preset]").forEach((b) => b.addEventListener("click", async () => {
      const l = C.logins.find((x) => x.id === b.dataset.preset), out = $("#pOut-" + l.id);
      if (!confirm(`Make a new password for ${l.id}? The old one stops working and they are signed out on every phone.`)) return;
      try { const r = await api("POST", "/api/staff/customers/" + encodeURIComponent(l.id), { action: "reset" }); out.innerHTML = credsBox(l.id, r.password, l.contact, l.phone); wireCreds(); }
      catch (e) { out.innerHTML = `<p class="hint bad">${esc(e.message)}</p>`; }
    }));
    $$("[data-ptoggle]").forEach((b) => b.addEventListener("click", async () => {
      const l = C.logins.find((x) => x.id === b.dataset.ptoggle);
      if (l.active && !confirm(`Switch off ${l.id}? They are signed out and can't register calls until you switch it on again.`)) return;
      try { const r = await api("POST", "/api/staff/customers", { ...l, active: !l.active }); const i = C.logins.findIndex((x) => x.id === l.id); C.logins[i] = r.login; W.showAcc(a.key); }
      catch (e) { alert(e.message); }
    }));
  }

  /* ---------- admin page card ---------- */
  function adminCard() {
    const box = $("#admPortal"); if (!box) return;
    box.innerHTML = `<p>Customers sign in at <a href="/support" target="_blank" rel="noopener"><b>${esc(location.host)}/support</b></a> to register service calls with photos. Their calls arrive in <a href="#calls">Customer calls</a>. A customer login only sees that customer's own SIDs and calls — never the CRM.</p>
      <p>To create a login: open the customer from <a href="#accounts">Customers</a> and click <b>Create portal login</b>.</p>
      ${C.logins.length ? `<div class="scroll"><table class="t stack"><thead><tr><th>Customer ID</th><th>Customer</th><th class="num">SIDs</th><th>Last sign-in</th><th>Status</th></tr></thead><tbody>${C.logins.slice().sort((x, y) => x.name.localeCompare(y.name)).map((l) => `<tr data-acc-name="${esc(l.accKey || "")}"><td><b>${esc(l.id)}</b></td><td>${esc(l.name)}</td><td class="num">${l.sids.length}</td><td>${l.lastLogin ? esc(fdt(l.lastLogin)) : '<span class="mute">Never</span>'}</td><td>${l.active ? '<span class="chip c-AMC">Active</span>' : '<span class="chip c-bad">Off</span>'}</td></tr>`).join("")}</tbody></table></div>` : `<p class="mute">No customer logins yet.</p>`}`;
  }
  document.addEventListener("click", (e) => { const r = e.target.closest("tr[data-acc-name]"); if (r && r.dataset.accName && H().showAcc) H().showAcc(r.dataset.accName); });

  window.W2Calls = { render, showCall, accSection, adminCard, dashNote, load, get data() { return C; } };
  // start once the CRM has handed over its helpers
  const start = () => (window.W2CRM ? load() : setTimeout(start, 200));
  start();
})();
