/* track.mangalamagro.in — admin console for the OMS field sales login:
   live location, day route with visits/stops, reports, visit log.
   Uses the OMS API (same JWT as the OMS; admin accounts only). */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const app = $("#app");
  let TOKEN = localStorage.getItem("track_token") || "";
  let ME = null;
  let tab = "live", team = [], sel = null, day = todayIST();
  let map = null, layer = null, timer = null, playTimer = null;
  const range = { from: shift(todayIST(), -6), to: todayIST() };

  // ── helpers ────────────────────────────────────────────────────────────
  async function api(path, opts = {}) {
    opts.headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    if (TOKEN) opts.headers.Authorization = "Bearer " + TOKEN;
    if (opts.body && typeof opts.body !== "string") opts.body = JSON.stringify(opts.body);
    const r = await fetch("/api" + path, opts);
    if (r.status === 401) { logout(); throw new Error("Please sign in again"); }
    let d = {};
    try { d = await r.json(); } catch (e) { /* empty */ }
    if (!r.ok) throw new Error(d.detail || "Something went wrong");
    return d;
  }
  function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 2800); }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function todayIST() { const n = new Date(); return new Date(n.getTime() + (330 + n.getTimezoneOffset()) * 60000).toISOString().slice(0, 10); }
  function shift(d, n) { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
  function ago(iso) { if (!iso) return "never"; const s = (Date.now() - new Date(iso).getTime()) / 1000; if (s < 60) return "just now"; if (s < 3600) return Math.floor(s / 60) + " min ago"; if (s < 86400) return Math.floor(s / 3600) + " h ago"; return Math.floor(s / 86400) + " d ago"; }
  function hm(iso) { return iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "—"; }
  function dmy(d) { return new Date(d + "T12:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }); }
  const inr = (n) => "₹" + Math.round(n || 0).toLocaleString("en-IN");
  const initials = (n) => (n || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const ocClass = (o) => ({ "Order received": "g", "Payment collected": "g", "Interested": "b", "Call back later": "a", "Not interested": "r" }[o] || "");
  const photo = (u) => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" loading="lazy" alt=""></a>`;
  function logout() { localStorage.removeItem("track_token"); TOKEN = ""; ME = null; clearInterval(timer); render(); }

  // ── login ──────────────────────────────────────────────────────────────
  function loginView() {
    app.innerHTML = `<div class="login"><form class="card" id="f">
      <h2>Field Tracking</h2><p class="muted" style="margin:0 0 14px">Sign in with your OMS admin login.</p>
      <label class="muted">Username</label><input id="u" autocomplete="username" required>
      <label class="muted">Password</label><input id="p" type="password" autocomplete="current-password" required>
      <button class="btn" id="go">Sign in</button></form></div>`;
    $("#f").onsubmit = async (e) => {
      e.preventDefault();
      $("#go").disabled = true;
      try {
        const r = await api("/auth/login", { method: "POST", body: { username: $("#u").value.trim(), password: $("#p").value } });
        if (r.user.role !== "admin") throw new Error("Admin login only");
        TOKEN = r.token; localStorage.setItem("track_token", TOKEN); render();
      } catch (err) { toast(err.message); $("#go").disabled = false; }
    };
  }

  async function render() {
    clearInterval(timer); clearInterval(playTimer);
    if (!TOKEN) return loginView();
    try { ME = await api("/auth/me"); } catch (e) { return; }
    if (ME.role !== "admin") { toast("Admin login only"); return logout(); }
    app.innerHTML = `<div class="top"><h1><span class="dot"></span>Field Tracking</h1>
      <div class="tabs">${[["live", "Live"], ["route", "Day route"], ["report", "Reports"], ["visits", "Visits"]]
        .map(([k, l]) => `<button data-t="${k}" class="${tab === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <button class="out" id="out">Sign out</button></div><div class="wrap" id="body"></div>`;
    app.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => { tab = b.dataset.t; render(); }));
    $("#out").onclick = logout;
    map = null;
    try { team = await api("/track/team"); } catch (e) { toast(e.message); team = []; }
    if (!sel && team.length) sel = (team.find((u) => u.live) || team[0]).id;
    ({ live: liveView, route: routeView, report: reportView, visits: visitsView })[tab]();
  }

  function makeMap(el) {
    map = L.map(el, { zoomControl: true }).setView([21.1458, 79.0882], 11);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  const pin = (color, text) => L.divIcon({ className: "", html: `<div class="mk" style="background:${color}">${esc(text)}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] });

  function personCard(u) {
    const f = u.last_fix;
    const st = u.live ? `<span class="pill on">Live · out since ${hm(u.first_today)}</span>`
      : u.first_today ? `<span class="pill warn">No signal since ${hm(f.ts)}</span>` : `<span class="pill off">Not seen today</span>`;
    return `<div class="person ${sel === u.id ? "sel" : ""}" data-id="${u.id}">
      <div class="av ${u.live ? "on" : ""}">${esc(initials(u.name))}</div>
      <div style="flex:1;min-width:0"><b>${esc(u.name)}</b><div>${st}</div>
      <div class="muted">Last seen ${f ? ago(f.ts) : "never"}${f && f.battery != null ? ` · 🔋${f.battery}%` : ""} · ${u.visits_today} visits · ${u.km_today} km · ${u.hours_today} h today</div></div></div>`;
  }

  // ── Live ───────────────────────────────────────────────────────────────
  function liveView() {
    $("#body").innerHTML = `<div class="grid"><div><div class="card"><h3>Field team</h3><div id="people"></div>
      <p class="muted">Refreshes every 30 seconds. Location is shared the whole time he is logged in on the company phone.</p></div></div>
      <div id="map"></div></div>`;
    makeMap($("#map"));
    let fitted = false;
    const draw = () => {
      $("#people").innerHTML = team.length ? team.map(personCard).join("") : `<div class="empty">No field logins yet. Create one in OMS → Users with role “Field Sales”.</div>`;
      $("#people").querySelectorAll(".person").forEach((el) => (el.onclick = () => {
        sel = el.dataset.id; const u = team.find((x) => x.id === sel);
        if (u && u.last_fix) map.setView([u.last_fix.lat, u.last_fix.lng], 15);
        draw();
      }));
      layer.clearLayers();
      const pts = [];
      team.forEach((u) => {
        const f = u.last_fix; if (!f) return;
        pts.push([f.lat, f.lng]);
        const m = L.marker([f.lat, f.lng], { icon: pin(u.live ? "#16a34a" : "#94a3b8", initials(u.name)) }).addTo(layer);
        m.bindPopup(`<b>${esc(u.name)}</b><br>${u.live ? "Live" : "Last seen"} · ${ago(f.ts)}<br>${f.accuracy ? "±" + Math.round(f.accuracy) + " m" : ""}${f.battery != null ? " · 🔋" + f.battery + "%" : ""}<br><a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${f.lat},${f.lng}">Open in Google Maps</a>`);
        if (f.accuracy && f.accuracy < 500) L.circle([f.lat, f.lng], { radius: f.accuracy, color: "#16a34a", weight: 1, fillOpacity: 0.08 }).addTo(layer);
      });
      if (!fitted && pts.length) { map.fitBounds(pts, { maxZoom: 15, padding: [40, 40] }); fitted = true; }
    };
    draw();
    timer = setInterval(async () => { try { team = await api("/track/team"); draw(); } catch (e) { /* keep last */ } }, 30000);
  }

  // ── Day route ──────────────────────────────────────────────────────────
  async function routeView() {
    clearInterval(playTimer);
    $("#body").innerHTML = `<div class="grid"><div><div class="card">
      <div class="ctl"><select id="who">${team.map((u) => `<option value="${u.id}" ${u.id === sel ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select>
      <button class="btn ghost" id="prev">‹</button><input type="date" id="day" value="${day}" max="${todayIST()}"><button class="btn ghost" id="next">›</button></div>
      <div id="sum" class="muted">Loading…</div></div><div class="card" style="margin-top:12px"><h3>Timeline</h3><div id="tl"></div></div></div>
      <div><div id="map"></div><div class="legend"><span><i style="background:#16a34a"></i>Start</span><span><i style="background:#dc2626"></i>End</span><span><i style="background:#0284c7"></i>Visit</span><span><i style="background:#f59e0b"></i>Stop (5+ min)</span><span><i style="background:#7c3aed"></i>At chosen time</span></div>
      <div class="card" style="margin-top:12px"><h3>Where was he at…</h3><div id="at" class="muted">Pick a day with location data.</div></div></div></div>`;
    makeMap($("#map"));
    $("#who").onchange = (e) => { sel = e.target.value; routeView(); };
    $("#day").onchange = (e) => { day = e.target.value; routeView(); };
    $("#prev").onclick = () => { day = shift(day, -1); routeView(); };
    $("#next").onclick = () => { if (day < todayIST()) { day = shift(day, 1); routeView(); } };
    if (!sel) { $("#sum").textContent = "No field logins yet."; return; }
    let d;
    try { d = await api(`/track/day/${sel}?date=${day}`); } catch (e) { $("#sum").textContent = e.message; return; }
    const hours = d.active_hours || 0;
    $("#sum").innerHTML = `<div class="stats"><div><b>${hours.toFixed(1)}</b><span>Active hours</span></div><div><b>${d.km}</b><span>Km</span></div>
      <div><b>${d.visits.length}</b><span>Visits</span></div><div><b>${d.stay_points.length}</b><span>Stops</span></div></div>
      ${d.duties.map((x) => `<div class="muted">Active ${hm(x.started_at)} → ${x.ended_at ? hm(x.ended_at) : "<b>live now</b>"}</div>`).join("") || `<div class="muted">No location received this day.</div>`}`;
    layer.clearLayers();
    // Rough network fixes (cell tower / Wi-Fi) sit 100s of m off and zig-zag the route; use GPS-grade ones.
    let good = d.points.filter((p) => p.accuracy == null || p.accuracy <= 50);
    if (good.length < 2) good = d.points.filter((p) => p.accuracy == null || p.accuracy <= 150);
    const line = good.map((p) => [p.lat, p.lng]);
    if (line.length > 1) L.polyline(line, { color: "#0f766e", weight: 4, opacity: 0.8 }).addTo(layer);
    if (line.length) {
      L.marker(line[0], { icon: pin("#16a34a", "S") }).addTo(layer).bindPopup(`Start · ${hm(d.points[0].ts)}`);
      L.marker(line[line.length - 1], { icon: pin("#dc2626", "E") }).addTo(layer).bindPopup(`Last point · ${hm(d.points[d.points.length - 1].ts)}`);
    }
    d.stay_points.forEach((s) => L.circleMarker([s.lat, s.lng], { radius: 9, color: "#f59e0b", fillColor: "#f59e0b", fillOpacity: 0.5 })
      .addTo(layer).bindPopup(`Stopped ${Math.round(s.duration_min)} min<br>${hm(s.arrival)} – ${hm(s.departure)}`));
    d.visits.forEach((v, i) => { if (!v.geo) return;
      L.marker([v.geo.lat, v.geo.lng], { icon: pin("#0284c7", i + 1) }).addTo(layer).bindPopup(visitHtml(v)); });
    const all = line.concat(d.visits.filter((v) => v.geo).map((v) => [v.geo.lat, v.geo.lng]));
    if (all.length) map.fitBounds(all, { maxZoom: 16, padding: [40, 40] });
    const events = [
      ...d.duties.map((x) => ({ t: x.started_at, h: `▶ Location on` })),
      ...d.duties.filter((x) => x.ended_at).map((x) => ({ t: x.ended_at, h: `■ No location after this` })),
      ...d.visits.map((v, i) => ({ t: v.at, h: `<b>${i + 1}. ${esc(v.customer_name)}</b> <span class="oc ${ocClass(v.outcome)}">${esc(v.outcome)}</span><div class="muted">${esc(v.purpose)}${v.notes ? " · " + esc(v.notes) : ""}${v.geo ? "" : " · no location"}</div>` })),
      ...d.stay_points.map((s) => ({ t: s.arrival, h: `<span class="muted">⏸ Stopped ${Math.round(s.duration_min)} min</span>` })),
    ].sort((a, b) => new Date(a.t) - new Date(b.t));
    atTime(good);
    $("#tl").innerHTML = events.length ? events.map((e) => `<div style="display:flex;gap:10px;padding:6px 0;border-bottom:1px solid #f1f5f9"><span class="muted" style="width:64px;flex-shrink:0">${hm(e.t)}</span><div>${e.h}</div></div>`).join("") : `<div class="empty">Nothing recorded.</div>`;
  }

  // Where was he at a chosen moment: slider, exact time box, replay, click on the route.
  function atTime(pts) {
    const box = $("#at");
    if (!pts.length) { box.textContent = "No location received this day."; return; }
    const ms = (p) => new Date(p.ts).getTime();
    const t0 = ms(pts[0]), t1 = ms(pts[pts.length - 1]);
    const hhmm = (t) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
    box.innerHTML = `<div class="ctl"><button class="btn ghost" id="play">▶ Replay</button>
      <input type="range" id="slide" min="${t0}" max="${t1}" step="60000" value="${t1}" style="flex:1;min-width:120px">
      <input type="time" id="attime" value="${hhmm(t1)}"></div><div id="atinfo" style="margin-top:6px"></div>`;
    const here = L.marker([pts[0].lat, pts[0].lng], { icon: pin("#7c3aed", "●"), zIndexOffset: 1000 }).addTo(layer);
    const ring = L.circle([pts[0].lat, pts[0].lng], { radius: 0, color: "#7c3aed", weight: 1, fillOpacity: 0.08 }).addTo(layer);
    const show = (t, pan) => {
      let i = 0;                                  // last fix at or before t
      while (i + 1 < pts.length && ms(pts[i + 1]) <= t) i++;
      const p = pts[i], next = pts[i + 1];
      here.setLatLng([p.lat, p.lng]); ring.setLatLng([p.lat, p.lng]).setRadius(p.accuracy || 0);
      if (pan) map.panTo([p.lat, p.lng]);
      const gapMin = next ? (ms(next) - ms(p)) / 60000 : (t - ms(p)) / 60000;
      const noSignal = t < t0 ? `Before his first location of the day (${hm(pts[0].ts)}).`
        : gapMin > 20 && t - ms(p) > 20 * 60000 ? `No location between ${hm(p.ts)} and ${next ? hm(next.ts) : "the end of the day"} (phone off, no signal or logged out). Last known place:` : "";
      $("#atinfo").innerHTML = `<b>${hm(new Date(t).toISOString())}</b> · ${noSignal || "he was here"}
        <div class="muted">Location from ${hm(p.ts)}${p.accuracy ? ` · ±${Math.round(p.accuracy)} m` : ""}${p.battery != null ? ` · 🔋${p.battery}%` : ""}
        · <a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${p.lat},${p.lng}">Open in Google Maps</a></div>`;
      $("#slide").value = Math.min(Math.max(t, t0), t1);
      $("#attime").value = hhmm(t);
    };
    $("#slide").oninput = (e) => { clearInterval(playTimer); show(+e.target.value, false); };
    $("#attime").onchange = (e) => { clearInterval(playTimer); if (e.target.value) show(new Date(`${day}T${e.target.value}:00+05:30`).getTime(), true); };
    $("#play").onclick = () => {
      clearInterval(playTimer);
      let t = t0;
      playTimer = setInterval(() => { show(t, true); t += 5 * 60000; if (t > t1) { show(t1, true); clearInterval(playTimer); } }, 250);
    };
    map.on("click", (e) => {                      // click near the route: when was he there?
      let best = null, bd = Infinity;
      pts.forEach((p) => { const dd = map.distance(e.latlng, [p.lat, p.lng]); if (dd < bd) { bd = dd; best = p; } });
      if (best && bd < 300) { clearInterval(playTimer); show(ms(best), false); }
    });
    show(t1, false);
  }

  function visitHtml(v) {
    return `<b>${esc(v.customer_name)}</b> <span class="oc ${ocClass(v.outcome)}">${esc(v.outcome)}</span><br>
      <span class="muted">${hm(v.at)} · ${esc(v.purpose)}</span>${v.notes ? `<br>${esc(v.notes)}` : ""}
      ${v.order_value ? `<br>${inr(v.order_value)}` : ""}${v.next_follow_up ? `<br>Follow-up ${esc(v.next_follow_up)}` : ""}
      ${v.photos && v.photos.length ? `<div>${v.photos.map(photo).join("")}</div>` : ""}`;
  }

  // ── Reports ────────────────────────────────────────────────────────────
  async function reportView() {
    $("#body").innerHTML = `<div class="card"><div class="ctl">
      <button class="btn ghost" data-r="0">Today</button><button class="btn ghost" data-r="6">Last 7 days</button><button class="btn ghost" data-r="29">Last 30 days</button>
      <input type="date" id="f" value="${range.from}"> → <input type="date" id="t" value="${range.to}">
      <select id="who"><option value="">Everyone</option>${team.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join("")}</select>
      <button class="btn" id="csv">Download CSV</button></div><div id="out" class="tbl"><div class="empty">Loading…</div></div></div>`;
    const load = async () => {
      range.from = $("#f").value; range.to = $("#t").value;
      try {
        const who = $("#who").value;
        const d = await api(`/track/summary?date_from=${range.from}&date_to=${range.to}${who ? "&user_id=" + who : ""}`);
        const rows = d.rows.filter((r) => r.duty_hours || r.visits || r.orders || r.pis || r.km).reverse();
        reportView.rows = rows;
        if (!rows.length) { $("#out").innerHTML = `<div class="empty">No field activity in this period.</div>`; return; }
        const tot = rows.reduce((a, r) => ({ h: a.h + r.duty_hours, km: a.km + r.km, v: a.v + r.visits, o: a.o + r.orders, val: a.val + r.order_value, p: a.p + r.pis }), { h: 0, km: 0, v: 0, o: 0, val: 0, p: 0 });
        $("#out").innerHTML = `<table><thead><tr><th>Date</th><th>Name</th><th>First seen</th><th>Last seen</th><th>Active h</th><th>Km</th><th>Visits</th><th>Outcomes</th><th>Orders</th><th>Order value</th><th>PIs</th></tr></thead><tbody>
          ${rows.map((r) => `<tr><td>${dmy(r.date)}</td><td>${esc(r.name)}</td><td>${hm(r.first_start)}</td><td>${r.on_duty_now ? '<span class="pill on">live</span>' : hm(r.last_end)}</td>
            <td>${r.duty_hours}</td><td>${r.km}</td><td>${r.visits}</td>
            <td>${Object.entries(r.outcomes).map(([k, n]) => `<span class="oc ${ocClass(k)}">${esc(k)} ${n}</span>`).join(" ")}</td>
            <td>${r.orders}</td><td>${inr(r.order_value)}</td><td>${r.pis}</td></tr>`).join("")}
          <tr class="tot"><td colspan="4">Total</td><td>${tot.h.toFixed(1)}</td><td>${tot.km.toFixed(1)}</td><td>${tot.v}</td><td></td><td>${tot.o}</td><td>${inr(tot.val)}</td><td>${tot.p}</td></tr></tbody></table>`;
      } catch (e) { $("#out").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    };
    $("#body").querySelectorAll("[data-r]").forEach((b) => (b.onclick = () => { $("#t").value = todayIST(); $("#f").value = shift(todayIST(), -Number(b.dataset.r)); load(); }));
    ["#f", "#t", "#who"].forEach((s) => ($(s).onchange = load));
    $("#csv").onclick = () => {
      const rows = reportView.rows || [];
      const head = ["Date", "Name", "First seen", "Last seen", "Active hours", "Km", "Visits", "Outcomes", "Orders", "Order value", "PIs"];
      const lines = [head].concat(rows.map((r) => [r.date, r.name, hm(r.first_start), r.on_duty_now ? "live" : hm(r.last_end), r.duty_hours, r.km, r.visits,
        Object.entries(r.outcomes).map(([k, n]) => `${k} ${n}`).join("; "), r.orders, r.order_value, r.pis]));
      const csv = lines.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = `field-report-${range.from}-to-${range.to}.csv`; a.click();
    };
    load();
  }

  // ── Visits ─────────────────────────────────────────────────────────────
  async function visitsView() {
    $("#body").innerHTML = `<div class="card"><div class="ctl">
      <input type="date" id="f" value="${range.from}"> → <input type="date" id="t" value="${range.to}">
      <select id="who"><option value="">Everyone</option>${team.map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join("")}</select>
      <select id="oc"><option value="">All outcomes</option>${["Order received", "Interested", "Call back later", "Payment collected", "Not interested", "Other"].map((o) => `<option>${o}</option>`).join("")}</select>
      </div><div id="out"><div class="empty">Loading…</div></div></div>`;
    const load = async () => {
      range.from = $("#f").value; range.to = $("#t").value;
      try {
        const who = $("#who").value, oc = $("#oc").value;
        let list = await api(`/track/visits?date_from=${range.from}&date_to=${range.to}${who ? "&user_id=" + who : ""}`);
        if (oc) list = list.filter((v) => v.outcome === oc);
        $("#out").innerHTML = list.length ? `<p class="muted">${list.length} visits</p>` + list.map((v) => `<div class="visit"><div class="h">
          <div><b>${esc(v.customer_name)}</b> <span class="muted">· ${esc(v.user_name)} · ${dmy(v.date)} ${hm(v.at)}</span></div><span class="oc ${ocClass(v.outcome)}">${esc(v.outcome)}</span></div>
          <div class="muted">${esc(v.purpose)}${v.contact_phone ? " · " + esc(v.contact_phone) : ""}${v.order_value ? " · " + inr(v.order_value) : ""}${v.next_follow_up ? " · follow-up " + esc(v.next_follow_up) + (v.follow_up_done ? " ✓" : "") : ""}</div>
          ${v.notes ? `<div style="margin-top:4px;white-space:pre-wrap">${esc(v.notes)}</div>` : ""}
          ${v.photos && v.photos.length ? `<div class="ph">${v.photos.map(photo).join("")}</div>` : ""}
          <div class="muted" style="margin-top:4px">${v.geo ? `📍 <a target="_blank" rel="noopener" href="https://www.google.com/maps?q=${v.geo.lat},${v.geo.lng}">Checked in here</a> (±${Math.round(v.geo.accuracy || 0)} m)` : "No location"}${v.on_duty ? "" : " · logged before location notice"}</div></div>`).join("") : `<div class="empty">No visits in this period.</div>`;
      } catch (e) { $("#out").innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
    };
    ["#f", "#t", "#who", "#oc"].forEach((s) => ($(s).onchange = load));
    load();
  }

  render();
})();
