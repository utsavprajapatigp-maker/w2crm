// Reads the monthly figures (targets, invoices, AMC POs, AR, sales orders, service bills, team)
// out of the W2 Tracker workbook, the same way they were taken for the first version of the CRM.
// Works on SheetJS workbooks; used by the Admin page.
(function (root) {
  "use strict";
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  function val(x) {
    if (Object.prototype.toString.call(x) === "[object Date]") return isNaN(x) ? null : iso(x);
    if (typeof x === "string") {
      x = x.trim();
      if (x === "" || x === "#N/A") return null;
      const m = /^(\d{2})[./-](\d{2})[./-](\d{4})$/.exec(x);
      return m ? `${m[3]}-${m[2]}-${m[1]}` : x;
    }
    if (typeof x === "number" && !Number.isFinite(x)) return null;
    return x === undefined ? null : x;
  }
  const key = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

  // the sheets, found by name so a new date in "Invoice Repot - dd.mm.yyyy" still matches
  const SHEETS = {
    invoices: { re: /^invoice\s*rep/i, label: "Invoice Report", hrow: 2, keep: [["region","Region"],["location","Location"],["sac","SACCode"],
      ["account","Account Name"],["terms","Payment Terms"],["type","Type"],["contractNo","Contract No"],["po","PO Number"],
      ["poDate","PO Date"],["qty","SID Qty"],["remarks","Invoice Remarks"],["payRemarks","Payment Remarks"],
      ["revenue","Invoice Revenue FY 26-27"],["poRevenue","PO Based Revenue"],["from","From"],["to","To"],["net","Net Value"],["gross","Gross Value"]] },
    amcPo: { re: /^amc\s*po/i, label: "AMC PO", hrow: 1, keep: [["region","Region"],["location","Location"],["account","Account Name"],["contractNo","Contract No"],
      ["type","Type"],["qty","Qty"],["billed","Billed Amount"],["total","Total Billed Amount"],["invNo","Invoice No"],["invDate","Invoice Date"],
      ["orderNo","Order No"],["from","From"],["to","To"],["sids","Spin Lab IDs"],["products","Products"],["terms","Payment Terms"],["sac","SACCode"]] },
    ar: { re: /^ar$/i, label: "AR", hrow: 1, keep: [["cat",4],["account",5],["region",6],["city",7],["invNo",8],["invDate",9],["po",10],["brand",11],
      ["terms",12],["outstanding",14],["overdue",15],["days",16],["ageing",17],["fy",18],["note",19]] },
    sales: { re: /^sales\s*order/i, label: "Sales Orders", hrow: 1, keep: [["month",0],["invNo",1],["invDate",2],["po",3],["account",4],["sac",5],
      ["region",9],["branch",10],["product",13],["desc",14],["cat",17],["qty",19],["price",20],["net",21]] },
    serviceBill: { re: /^service\s*bill/i, label: "Service Bill", hrow: 1, keep: [["region",1],["account",2],["spec",3],["value",4],["po",5],["invNo",6]] },
    team: { re: /^team$/i, label: "Team", hrow: 1, keep: [["region",1],["location",2],["category",3],["name",4],["doj",5],["designation",6],["email",7],["mobile",8]] },
  };
  const TARGETS_RE = /region\s*wise\s*ach/i;
  const LABELS = Object.assign(Object.fromEntries(Object.entries(SHEETS).map(([k, s]) => [k, s.label])), { targets: "Region Wise Achievement (targets)" });

  // grid of a sheet from A1, so column numbers match the workbook exactly
  function grid(XLSX, ws) {
    if (!ws || !ws["!ref"]) return [];
    const rg = XLSX.utils.decode_range(ws["!ref"]);
    return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null, blankrows: true, range: { s: { r: 0, c: 0 }, e: rg.e } });
  }

  function table(aoa, name, spec) {
    const hdr = (aoa[spec.hrow - 1] || []).map(key);
    const idx = spec.keep.map(([k, col]) => {
      if (typeof col === "number") return [k, col];
      const i = hdr.indexOf(key(col));
      if (i < 0) throw new Error(`Column "${col}" not found in row ${spec.hrow} of the "${name}" sheet.`);
      return [k, i];
    });
    const out = [];
    for (const raw of aoa.slice(spec.hrow)) {
      const r = (raw || []).map(val);
      if (!r.some((x) => x !== null && x !== "")) continue;
      const o = {};
      for (const [k, i] of idx) if (i < r.length && r[i] !== null) o[k] = r[i];
      out.push(o);
    }
    return out;
  }

  function targets(aoa, name) {
    const tg = [];
    for (let r = 15; r <= 20; r++) {
      const c = Array.from({ length: 12 }, (_, k) => (aoa[r - 1] || [])[k] ?? null);
      const prev = tg[tg.length - 1];
      tg.push({ zoneGroup: c[0] || (prev && prev.zoneGroup) || null, region: c[1], svcTarget: c[2], svcAch: Math.round((+c[3] || 0) * 1e4) / 1e4,
        svcBill: c[4] || 0, salesTarget: c[5], opex: c[6] || 0, capex: c[7] || 0 });
    }
    const bad = tg.find((t) => typeof t.region !== "string" || !t.region.trim() || typeof t.svcTarget !== "number" || typeof t.salesTarget !== "number");
    if (bad) throw new Error(`The "${name}" sheet doesn't have the region targets in rows 15-20 (columns A-H) any more.`);
    return tg;
  }

  // -> { figures: {key: rows}, sheets: {key: sheetName}, missing: [labels], errors: [text], asOf }
  function parseWorkbook(XLSX, wb) {
    const res = { figures: {}, sheets: {}, missing: [], errors: [], asOf: null };
    const find = (re) => wb.SheetNames.find((n) => re.test(n.trim()));
    for (const [k, spec] of Object.entries(SHEETS)) {
      const n = find(spec.re);
      if (!n) { res.missing.push(spec.label); continue; }
      try {
        const rows = table(grid(XLSX, wb.Sheets[n]), n, spec);
        if (k === "ar") for (const a of rows) { const o = a.outstanding; if (typeof o === "string") a.outstanding = parseFloat(o.replace(/,/g, "").replace("INR", "").trim() || "0") || 0; }
        res.figures[k] = rows; res.sheets[k] = n;
      } catch (e) { res.errors.push(e.message); }
    }
    const tn = find(TARGETS_RE);
    if (!tn) res.missing.push(LABELS.targets);
    else { try { res.figures.targets = targets(grid(XLSX, wb.Sheets[tn]), tn); res.sheets.targets = tn; } catch (e) { res.errors.push(e.message); } }
    const inv = res.sheets.invoices && /(\d{2})\.(\d{2})\.(\d{4})/.exec(res.sheets.invoices);
    if (inv) res.asOf = `${inv[3]}-${inv[2]}-${inv[1]}`;
    return res;
  }

  root.W2Figures = { parseWorkbook, LABELS, KEYS: [...Object.keys(SHEETS), "targets"], _val: val, _table: table, _targets: targets, SHEETS, TARGETS_RE };
})(typeof window !== "undefined" ? window : globalThis);
