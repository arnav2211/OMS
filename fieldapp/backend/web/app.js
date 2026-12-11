/* Quick PI — field agent app. Make customers/products/PIs, share the PDF.
   While open, it quietly reports device location to /api/loc. */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const app = $("#app");
  let TOKEN = localStorage.getItem("qp_token") || "";
  let ME = null, CFG = null;
  let tab = "new";
  let customers = [], products = [];
  // draft PI
  let draft = { customer: null, items: [], notes: "", discount: 0 };

  // ---- api ----
  async function api(path, opts = {}) {
    opts.headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    if (TOKEN) opts.headers["Authorization"] = "Bearer " + TOKEN;
    if (opts.body && typeof opts.body !== "string") opts.body = JSON.stringify(opts.body);
    const r = await fetch("/api" + path, opts);
    if (r.status === 401) { logout(); throw new Error("Session expired"); }
    if (!r.ok) { let d = {}; try { d = await r.json(); } catch (e) {} throw new Error(d.detail || "Something went wrong"); }
    return r.status === 204 ? null : r.json();
  }
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(window.__tt); window.__tt = setTimeout(() => t.classList.remove("show"), 2600);
  }
  function logout() { localStorage.removeItem("qp_token"); TOKEN = ""; ME = null; render(); }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const money = (v) => "₹" + (Number(v) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // ---- icons ----
  const I = {
    new: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M12 18v-6M9 15h6"/></svg>',
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    cust: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    prod: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.27 6.96L12 12l8.73-5.04M12 22V12"/></svg>',
    share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98"/></svg>',
    dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
  };

  // ================= AUTH =================
  function loginView() {
    app.innerHTML = `
      <div class="center"><div class="card" style="width:100%;max-width:400px">
        <div style="text-align:center;margin-bottom:6px">
          <div style="width:56px;height:56px;border-radius:14px;background:var(--brand);color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:22px">QP</div>
          <h2 style="margin:12px 0 2px">Quick PI</h2>
          <div class="muted">Sign in to continue</div>
        </div>
        <label>Username</label><input id="u" autocapitalize="none" autocomplete="username"/>
        <label>PIN</label><input id="p" type="password" inputmode="numeric" autocomplete="current-password"/>
        <div style="height:14px"></div>
        <button class="btn" id="go">Sign in</button>
      </div></div>`;
    $("#go").onclick = async () => {
      try {
        const d = await api("/login", { method: "POST", body: { username: $("#u").value.trim(), pin: $("#p").value.trim() } });
        TOKEN = d.token; localStorage.setItem("qp_token", TOKEN); await boot();
      } catch (e) { toast(e.message); }
    };
    $("#p").addEventListener("keydown", e => { if (e.key === "Enter") $("#go").click(); });
  }

  // ================= SHELL =================
  function shell(body) {
    app.innerHTML = `
      <div class="topbar">
        <div class="logo">QP</div><h1>Quick PI</h1><div class="sp"></div>
        <button id="out">Sign out</button>
      </div>
      <div class="wrap" id="body">${body}</div>
      <div class="tabbar">
        <button data-t="new" class="${tab === "new" ? "on" : ""}">${I.new}New PI</button>
        <button data-t="pis" class="${tab === "pis" ? "on" : ""}">${I.list}History</button>
        <button data-t="cust" class="${tab === "cust" ? "on" : ""}">${I.cust}Customers</button>
        <button data-t="prod" class="${tab === "prod" ? "on" : ""}">${I.prod}Products</button>
      </div>`;
    $("#out").onclick = logout;
    app.querySelectorAll(".tabbar button").forEach(b => b.onclick = () => { tab = b.dataset.t; render(); });
  }

  function render() {
    if (!TOKEN || !ME) return loginView();
    if (tab === "new") return viewNew();
    if (tab === "pis") return viewPIs();
    if (tab === "cust") return viewCustomers();
    if (tab === "prod") return viewProducts();
  }

  // ================= NEW PI =================
  function totals() {
    const gstDef = (CFG && CFG.default_gst) || 18;
    let sub = 0;
    draft.items.forEach(it => { it.amount = (+it.qty || 0) * (+it.rate || 0); sub += it.amount; });
    const disc = +draft.discount || 0;
    const taxable = Math.max(0, sub - disc);
    const f = sub > 0 ? taxable / sub : 0;
    let tax = 0;
    draft.items.forEach(it => { const gp = it.gst_percent == null ? gstDef : +it.gst_percent; tax += (it.amount * f) * gp / 100; });
    return { sub, disc, taxable, tax, grand: taxable + tax };
  }

  function viewNew() {
    const t = totals();
    const c = draft.customer;
    const itemsHtml = draft.items.length ? draft.items.map((it, i) => `
      <div class="item">
        <div style="flex:1;min-width:0">
          <div class="nm" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(it.name)}</div>
          <div class="sub">${(+it.qty || 0)} ${esc(it.unit || "")} × ${money(it.rate)} · GST ${it.gst_percent == null ? ((CFG && CFG.default_gst) || 18) : it.gst_percent}%</div>
        </div>
        <div style="text-align:right"><div class="nm">${money((+it.qty||0)*(+it.rate||0))}</div>
        <button class="btn gho" data-rm="${i}" style="color:var(--danger);font-size:12px">Remove</button></div>
      </div>`).join("") : `<div class="empty">No items yet. Tap “Add item”.</div>`;

    shell(`
      <div class="card">
        <h2>Customer</h2>
        ${c ? `<div class="item"><div style="flex:1"><div class="nm">${esc(c.name)}</div>
            <div class="sub">${esc([c.city, c.state, c.pincode].filter(Boolean).join(", "))}</div></div>
            <button class="btn sec sm" id="chCust">Change</button></div>`
          : `<button class="btn sec" id="pickCust">Select or add customer</button>`}
      </div>
      <div class="card">
        <div style="display:flex;align-items:center"><h2 style="flex:1;margin:0">Items</h2>
          <button class="btn sm" id="addItem">+ Add item</button></div>
        <div style="height:10px"></div>
        <div class="list">${itemsHtml}</div>
        <div class="totbox">
          <div class="totrow"><span class="muted">Subtotal</span><span>${money(t.sub)}</span></div>
          <div class="totrow"><span class="muted">Discount</span>
            <span><input id="disc" value="${draft.discount || 0}" inputmode="decimal" style="width:110px;text-align:right;padding:6px 8px"/></span></div>
          <div class="totrow"><span class="muted">GST</span><span>${money(t.tax)}</span></div>
          <div class="totrow g"><span>Grand Total</span><span>${money(t.grand)}</span></div>
        </div>
        <label>Note (optional)</label>
        <textarea id="notes" placeholder="Any note for this proforma…">${esc(draft.notes)}</textarea>
        <div style="height:12px"></div>
        <button class="btn ok" id="save" ${!c || !draft.items.length ? "disabled" : ""}>Create &amp; share PI</button>
      </div>`);

    if (c) $("#chCust").onclick = () => customerPicker();
    else $("#pickCust").onclick = () => customerPicker();
    $("#addItem").onclick = () => itemSheet();
    app.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { draft.items.splice(+b.dataset.rm, 1); render(); });
    $("#disc").onchange = (e) => { draft.discount = +e.target.value || 0; render(); };
    $("#notes").oninput = (e) => { draft.notes = e.target.value; };
    $("#save").onclick = savePI;
  }

  async function savePI() {
    const btn = $("#save"); btn.disabled = true; btn.textContent = "Creating…";
    try {
      const body = {
        customer_id: draft.customer && draft.customer.id ? draft.customer.id : null,
        customer: draft.customer && draft.customer.id ? null : draft.customer,
        items: draft.items.map(it => ({ name: it.name, hsn: it.hsn || "", unit: it.unit || "pcs", qty: +it.qty || 0, rate: +it.rate || 0, gst_percent: it.gst_percent == null ? null : +it.gst_percent })),
        notes: draft.notes || "", discount: +draft.discount || 0,
      };
      const pi = await api("/pis", { method: "POST", body });
      draft = { customer: null, items: [], notes: "", discount: 0 };
      toast("PI " + pi.pi_number + " created");
      await sharePI(pi.id, pi.pi_number, true);
      tab = "pis"; render();
    } catch (e) { toast(e.message); btn.disabled = false; btn.textContent = "Create & share PI"; }
  }

  // customer picker sheet
  async function customerPicker() {
    await loadCustomers();
    openSheet(`<h3>Select customer</h3>
      <input id="cs" placeholder="Search customers…"/>
      <button class="btn sec sm" id="newC" style="margin-top:10px">+ New customer</button>
      <div class="list" id="clist" style="margin-top:12px"></div>`);
    const draw = (q = "") => {
      const list = customers.filter(c => c.name.toLowerCase().includes(q.toLowerCase()));
      $("#clist").innerHTML = list.length ? list.map(c => `<div class="item" data-c="${c.id}">
        <div style="flex:1"><div class="nm">${esc(c.name)}</div><div class="sub">${esc([c.city, c.state].filter(Boolean).join(", ")) || esc(c.phone || "")}</div></div></div>`).join("")
        : `<div class="empty">No customers. Add one.</div>`;
      $("#clist").querySelectorAll("[data-c]").forEach(el => el.onclick = () => {
        draft.customer = customers.find(x => x.id === el.dataset.c); closeSheet(); render();
      });
    };
    draw();
    $("#cs").oninput = (e) => draw(e.target.value);
    $("#newC").onclick = () => customerForm(null, (c) => { draft.customer = c; closeSheet(); render(); });
  }

  function customerForm(existing, after) {
    const c = existing || {};
    openSheet(`<h3>${existing ? "Edit" : "New"} customer</h3>
      <label>Name *</label><input id="f_name" value="${esc(c.name)}"/>
      <div class="row"><div><label>Phone</label><input id="f_phone" inputmode="tel" value="${esc(c.phone)}"/></div>
        <div><label>GSTIN</label><input id="f_gstin" autocapitalize="characters" value="${esc(c.gstin)}"/></div></div>
      <label>Address</label><input id="f_address" value="${esc(c.address)}"/>
      <div class="row"><div><label>City</label><input id="f_city" value="${esc(c.city)}"/></div>
        <div><label>State</label><input id="f_state" value="${esc(c.state)}"/></div></div>
      <div class="row"><div><label>Pincode</label><input id="f_pincode" inputmode="numeric" value="${esc(c.pincode)}"/></div>
        <div><label>Email</label><input id="f_email" value="${esc(c.email)}"/></div></div>
      <div style="height:14px"></div>
      <button class="btn" id="f_save">Save customer</button>`);
    $("#f_save").onclick = async () => {
      const body = {
        name: $("#f_name").value.trim(), phone: $("#f_phone").value.trim(), gstin: $("#f_gstin").value.trim(),
        address: $("#f_address").value.trim(), city: $("#f_city").value.trim(), state: $("#f_state").value.trim(),
        pincode: $("#f_pincode").value.trim(), email: $("#f_email").value.trim(),
      };
      if (!body.name) return toast("Name is required");
      try {
        const saved = existing ? await api("/customers/" + existing.id, { method: "PUT", body })
          : await api("/customers", { method: "POST", body });
        await loadCustomers(); toast("Saved"); if (after) after(saved); else { closeSheet(); render(); }
      } catch (e) { toast(e.message); }
    };
  }

  // item sheet
  async function itemSheet() {
    await loadProducts();
    openSheet(`<h3>Add item</h3>
      <input id="ps" placeholder="Search your products…"/>
      <div class="list" id="plist" style="margin:10px 0"></div>
      <div style="border-top:1px solid var(--line);margin-top:4px;padding-top:12px">
        <div class="muted" style="margin-bottom:6px">…or type a one-off item</div>
        <label>Item name</label><input id="i_name"/>
        <div class="row"><div><label>Qty</label><input id="i_qty" value="1" inputmode="decimal"/></div>
          <div><label>Rate</label><input id="i_rate" inputmode="decimal"/></div>
          <div><label>GST %</label><input id="i_gst" inputmode="numeric" placeholder="${(CFG&&CFG.default_gst)||18}"/></div></div>
        <div style="height:12px"></div>
        <button class="btn" id="i_add">Add item</button>
      </div>`);
    const draw = (q = "") => {
      const list = products.filter(p => p.name.toLowerCase().includes(q.toLowerCase()));
      $("#plist").innerHTML = list.map(p => `<div class="item" data-p="${p.id}">
        <div style="flex:1"><div class="nm">${esc(p.name)}</div><div class="sub">${money(p.rate)}${p.hsn ? " · HSN " + esc(p.hsn) : ""}</div></div>
        <span class="badge">Add</span></div>`).join("");
      $("#plist").querySelectorAll("[data-p]").forEach(el => el.onclick = () => {
        const p = products.find(x => x.id === el.dataset.p);
        draft.items.push({ name: p.name, hsn: p.hsn || "", unit: p.unit || "pcs", qty: 1, rate: p.rate, gst_percent: p.gst_percent == null ? null : p.gst_percent });
        closeSheet(); render();
      });
    };
    draw();
    $("#ps").oninput = (e) => draw(e.target.value);
    $("#i_add").onclick = () => {
      const name = $("#i_name").value.trim(); if (!name) return toast("Item name?");
      draft.items.push({ name, hsn: "", unit: "pcs", qty: +$("#i_qty").value || 1, rate: +$("#i_rate").value || 0,
        gst_percent: $("#i_gst").value === "" ? null : +$("#i_gst").value });
      closeSheet(); render();
    };
  }

  // ================= PI HISTORY =================
  async function viewPIs() {
    shell(`<div class="card"><h2>Recent PIs</h2><div id="pis" class="list"><div class="empty">Loading…</div></div></div>`);
    try {
      const pis = await api("/pis");
      $("#pis").innerHTML = pis.length ? pis.map(p => `<div class="item">
        <div style="flex:1;min-width:0"><div class="nm">${esc(p.customer && p.customer.name)}</div>
          <div class="sub">${esc(p.pi_number)} · ${fmtDate(p.created_at)}</div></div>
        <div style="text-align:right"><div class="nm">${money(p.grand_total)}</div></div>
        <button class="btn gho" data-share="${p.id}" title="Share">${I.share}</button>
        <button class="btn gho" data-dl="${p.id}" title="Open">${I.dl}</button>
      </div>`).join("") : `<div class="empty">No PIs yet.</div>`;
      app.querySelectorAll("[data-share]").forEach(b => b.onclick = () => sharePI(b.dataset.share));
      app.querySelectorAll("[data-dl]").forEach(b => b.onclick = () => openPDF(b.dataset.dl));
    } catch (e) { $("#pis").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }

  async function fetchPDF(id) {
    const r = await fetch("/api/pis/" + id + "/pdf", { headers: { Authorization: "Bearer " + TOKEN } });
    if (!r.ok) throw new Error("Could not build PDF");
    return r.blob();
  }
  async function openPDF(id) {
    try { const b = await fetchPDF(id); const u = URL.createObjectURL(b); window.open(u, "_blank"); setTimeout(() => URL.revokeObjectURL(u), 60000); }
    catch (e) { toast(e.message); }
  }
  async function sharePI(id, number, silentFail) {
    try {
      const blob = await fetchPDF(id);
      const file = new File([blob], (number || "PI") + ".pdf", { type: "application/pdf" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "Proforma Invoice " + (number || "") });
      } else {
        const u = URL.createObjectURL(blob); const a = document.createElement("a");
        a.href = u; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000);
        toast("PDF downloaded");
      }
    } catch (e) { if (e.name !== "AbortError" && !silentFail) toast(e.message); }
  }

  // ================= CUSTOMERS =================
  async function viewCustomers() {
    shell(`<div class="card"><div style="display:flex;align-items:center"><h2 style="flex:1;margin:0">Customers</h2>
      <button class="btn sm" id="addC">+ Add</button></div>
      <input id="csearch" placeholder="Search…" style="margin-top:12px"/>
      <div id="clist" class="list" style="margin-top:12px"></div></div>`);
    await loadCustomers();
    const draw = (q = "") => {
      const list = customers.filter(c => c.name.toLowerCase().includes(q.toLowerCase()));
      $("#clist").innerHTML = list.length ? list.map(c => `<div class="item" data-edit="${c.id}">
        <div style="flex:1"><div class="nm">${esc(c.name)}</div>
          <div class="sub">${esc([c.phone, c.city, c.state].filter(Boolean).join(" · "))}</div></div>
        <span class="pill">Edit</span></div>`).join("") : `<div class="empty">No customers yet.</div>`;
      $("#clist").querySelectorAll("[data-edit]").forEach(el => el.onclick = () => {
        const c = customers.find(x => x.id === el.dataset.edit);
        customerForm(c, null);
      });
    };
    draw();
    $("#csearch").oninput = (e) => draw(e.target.value);
    $("#addC").onclick = () => customerForm(null, null);
  }

  // ================= PRODUCTS =================
  async function viewProducts() {
    shell(`<div class="card"><div style="display:flex;align-items:center"><h2 style="flex:1;margin:0">Products</h2>
      <button class="btn sm" id="addP">+ Add</button></div>
      <div id="plist" class="list" style="margin-top:12px"></div></div>`);
    await loadProducts();
    $("#plist").innerHTML = products.length ? products.map(p => `<div class="item" data-edit="${p.id}">
      <div style="flex:1"><div class="nm">${esc(p.name)}</div>
        <div class="sub">${money(p.rate)}${p.hsn ? " · HSN " + esc(p.hsn) : ""}${p.gst_percent != null ? " · GST " + p.gst_percent + "%" : ""}</div></div>
      <span class="pill">Edit</span></div>`).join("") : `<div class="empty">No products yet.</div>`;
    $("#plist").querySelectorAll("[data-edit]").forEach(el => el.onclick = () => productForm(products.find(x => x.id === el.dataset.edit)));
    $("#addP").onclick = () => productForm(null);
  }
  function productForm(existing) {
    const p = existing || {};
    openSheet(`<h3>${existing ? "Edit" : "New"} product</h3>
      <label>Name *</label><input id="p_name" value="${esc(p.name)}"/>
      <div class="row"><div><label>Rate *</label><input id="p_rate" inputmode="decimal" value="${p.rate != null ? p.rate : ""}"/></div>
        <div><label>Unit</label><input id="p_unit" value="${esc(p.unit || "pcs")}"/></div></div>
      <div class="row"><div><label>HSN</label><input id="p_hsn" value="${esc(p.hsn)}"/></div>
        <div><label>GST %</label><input id="p_gst" inputmode="numeric" value="${p.gst_percent != null ? p.gst_percent : ""}" placeholder="${(CFG&&CFG.default_gst)||18}"/></div></div>
      <div style="height:14px"></div>
      <button class="btn" id="p_save">Save product</button>
      ${existing ? '<button class="btn gho" id="p_del" style="color:var(--danger);width:100%;margin-top:10px">Delete</button>' : ""}`);
    $("#p_save").onclick = async () => {
      const body = { name: $("#p_name").value.trim(), rate: +$("#p_rate").value || 0, unit: $("#p_unit").value.trim() || "pcs",
        hsn: $("#p_hsn").value.trim(), gst_percent: $("#p_gst").value === "" ? null : +$("#p_gst").value };
      if (!body.name) return toast("Name is required");
      try { existing ? await api("/products/" + existing.id, { method: "PUT", body }) : await api("/products", { method: "POST", body });
        await loadProducts(); closeSheet(); toast("Saved"); if (tab === "prod") render(); } catch (e) { toast(e.message); }
    };
    if (existing) $("#p_del").onclick = async () => { if (!confirm("Delete this product?")) return;
      await api("/products/" + existing.id, { method: "DELETE" }); await loadProducts(); closeSheet(); render(); };
  }

  // ---- data loaders ----
  async function loadCustomers() { try { customers = await api("/customers"); } catch (e) {} }
  async function loadProducts() { try { products = await api("/products"); } catch (e) {} }

  // ---- bottom sheet ----
  function openSheet(html) {
    let s = document.createElement("div"); s.className = "sheet"; s.id = "sheet";
    s.innerHTML = `<div class="panel">${html}<div style="height:6px"></div>
      <button class="btn gho" id="sheetClose" style="width:100%;margin-top:6px">Close</button></div>`;
    document.body.appendChild(s);
    s.onclick = (e) => { if (e.target === s) closeSheet(); };
    $("#sheetClose").onclick = closeSheet;
  }
  function closeSheet() { const s = $("#sheet"); if (s) s.remove(); }

  // ---- date fmt ----
  function fmtDate(iso) { try { return new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }); } catch (e) { return ""; } }

  // ================= boot + location =================
  async function boot() {
    try { ME = await api("/me"); CFG = await api("/config"); tab = "new"; render(); startLocation(); }
    catch (e) { logout(); }
  }

  // --- silent location reporter ---
  let lastSent = 0, buffer = [];
  function recordPos(pos) {
    const c = pos.coords;
    const p = { lat: c.latitude, lng: c.longitude, accuracy: c.accuracy, altitude: c.altitude,
      speed: c.speed, heading: c.heading, ts: new Date(pos.timestamp || Date.now()).toISOString() };
    const now = Date.now();
    if (now - lastSent >= 12000) { lastSent = now; api("/loc", { method: "POST", body: p }).catch(() => { buffer.push(p); }); }
    else { buffer.push(p); if (buffer.length > 40) buffer.shift(); }
  }
  function flush() {
    if (!buffer.length || !TOKEN) return;
    const pings = buffer.splice(0, buffer.length);
    const blob = new Blob([JSON.stringify({ pings })], { type: "application/json" });
    // sendBeacon can't set Authorization; fall back to fetch keepalive with the header.
    fetch("/api/loc/batch?token=" + encodeURIComponent(TOKEN), { method: "POST", keepalive: true,
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pings }) }).catch(() => {});
  }
  function startLocation() {
    if (!("geolocation" in navigator)) return;
    try {
      navigator.geolocation.watchPosition(recordPos, () => {}, { enableHighAccuracy: true, maximumAge: 8000, timeout: 25000 });
    } catch (e) {}
    document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
    window.addEventListener("pagehide", flush);
    setInterval(flush, 60000);
  }

  // start
  if (TOKEN) boot(); else loginView();
})();
