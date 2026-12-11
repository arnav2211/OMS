/* Owner console: live location, trail, stay points, agent + settings setup. */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const app = $("#app");
  let TOKEN = localStorage.getItem("qp_owner") || "";
  let BASE = ""; // bootstrap info
  let agent = null, date = todayIST(), mode = "live", live = true;
  let map, trail, liveLayer, stayLayer, timer = null;

  async function api(path, opts = {}) {
    opts.headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
    if (TOKEN) opts.headers["Authorization"] = "Bearer " + TOKEN;
    if (opts.body && typeof opts.body !== "string") opts.body = JSON.stringify(opts.body);
    const r = await fetch("/api" + path, opts);
    if (r.status === 401) { localStorage.removeItem("qp_owner"); TOKEN = ""; render(); throw new Error("Session expired"); }
    if (!r.ok) { let d = {}; try { d = await r.json(); } catch (e) {} throw new Error(d.detail || "Error"); }
    return r.json();
  }
  function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.add("show"); clearTimeout(window.__t); window.__t = setTimeout(() => t.classList.remove("show"), 2600); }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function todayIST() { const n = new Date(); const i = new Date(n.getTime() + (330 + n.getTimezoneOffset()) * 60000); return i.toISOString().slice(0, 10); }
  function ago(iso) { if (!iso) return "never"; const d = (Date.now() - new Date(iso).getTime()) / 1000; if (d < 60) return Math.floor(d) + "s ago"; if (d < 3600) return Math.floor(d / 60) + "m ago"; if (d < 86400) return Math.floor(d / 3600) + "h ago"; return Math.floor(d / 86400) + "d ago"; }
  function hhmm(iso) { try { return new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } }

  async function render() {
    try { BASE = await (await fetch("/api/bootstrap")).json(); } catch (e) { app.innerHTML = "<div class='center'><div class='card'>Service unreachable.</div></div>"; return; }
    if (!TOKEN) return BASE.owner_set ? loginView() : setupView();
    dashboard();
  }

  function setupView() {
    app.innerHTML = `<div class="center"><div class="card" style="max-width:420px;width:100%">
      <h2>Set up console</h2>
      <p class="muted">Create the owner password. Only you will use this screen.</p>
      <label>New password</label><input id="pw" type="password"/>
      <label>Confirm password</label><input id="pw2" type="password"/>
      <div style="height:12px"></div><button class="btn" id="go">Create</button></div></div>`;
    $("#go").onclick = async () => {
      const p = $("#pw").value, p2 = $("#pw2").value;
      if (p.length < 6) return toast("At least 6 characters");
      if (p !== p2) return toast("Passwords don't match");
      try { const d = await api("/owner/setup", { method: "POST", body: { password: p } }); TOKEN = d.token; localStorage.setItem("qp_owner", TOKEN); render(); } catch (e) { toast(e.message); }
    };
  }

  function loginView() {
    app.innerHTML = `<div class="center"><div class="card" style="max-width:400px;width:100%">
      <h2>Console</h2><label>Password</label><input id="pw" type="password"/>
      <div style="height:12px"></div><button class="btn" id="go">Sign in</button></div></div>`;
    $("#go").onclick = async () => { try { const d = await api("/owner/login", { method: "POST", body: { password: $("#pw").value } }); TOKEN = d.token; localStorage.setItem("qp_owner", TOKEN); render(); } catch (e) { toast(e.message); } };
    $("#pw").addEventListener("keydown", e => { if (e.key === "Enter") $("#go").click(); });
  }

  async function dashboard() {
    app.innerHTML = `
      <div class="topbar2"><h1>Field Console</h1><div style="flex:1"></div>
        <button class="btn sm sec" id="cfg">Setup</button>
        <button class="btn sm sec" id="out">Sign out</button></div>
      <div class="wrap2">
        <div id="map"></div>
        <div class="panel2">
          <div class="ctl">
            <div class="seg"><button data-m="live" class="${mode==="live"?"on":""}">Live</button>
              <button data-m="day" class="${mode==="day"?"on":""}">By day</button></div>
            <input type="date" id="date" value="${date}" ${mode==="live"?"disabled":""}/>
            <span id="who" class="muted"></span>
          </div>
          <div class="stat" id="stat" style="margin-top:12px"></div>
        </div>
        <div class="panel2" id="stays"><div class="muted">Stay points load in “By day”.</div></div>
      </div>`;
    $("#out").onclick = () => { localStorage.removeItem("qp_owner"); TOKEN = ""; render(); };
    $("#cfg").onclick = setupSheet;
    app.querySelectorAll("[data-m]").forEach(b => b.onclick = () => { mode = b.dataset.m; live = mode === "live"; render2(); });
    $("#date").onchange = (e) => { date = e.target.value; load(); };

    map = L.map("map").setView([21.1458, 79.0882], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap", maxZoom: 19 }).addTo(map);
    trail = L.layerGroup().addTo(map); liveLayer = L.layerGroup().addTo(map); stayLayer = L.layerGroup().addTo(map);

    // which agent
    const ags = await api("/owner/agents");
    agent = ags[0] || null;
    $("#who").textContent = agent ? ("Tracking: " + agent.name) : "No field user set up yet — tap Setup.";
    load();
  }

  function render2() { // re-render controls without rebuilding the map
    app.querySelectorAll("[data-m]").forEach(b => b.classList.toggle("on", b.dataset.m === mode));
    $("#date").disabled = mode === "live";
    load();
  }

  async function load() {
    if (timer) { clearInterval(timer); timer = null; }
    if (!agent) { $("#stat").innerHTML = ""; return; }
    if (mode === "live") { await drawLive(); timer = setInterval(drawLive, 15000); }
    else { await drawDay(); }
  }

  async function drawLive() {
    try {
      const ags = await api("/owner/agents"); agent = ags[0] || agent;
      const f = agent && agent.last_fix;
      liveLayer.clearLayers(); trail.clearLayers(); stayLayer.clearLayers();
      $("#stays").innerHTML = `<div class="muted">Switch to “By day” to see where ${esc(agent.name)} stopped and for how long.</div>`;
      if (!f) { $("#stat").innerHTML = `<div class="b"><div class="v">—</div><div class="k">No location yet</div></div>`; return; }
      const ll = [f.lat, f.lng];
      L.circle(ll, { radius: Math.max(f.accuracy || 20, 15), color: "#0e7490", fillColor: "#0e7490", fillOpacity: .12, weight: 1 }).addTo(liveLayer);
      L.marker(ll).addTo(liveLayer).bindPopup(`<b>${esc(agent.name)}</b><br>${ago(f.ts)}<br>±${Math.round(f.accuracy||0)}m`).openPopup();
      map.setView(ll, Math.max(map.getZoom(), 15));
      $("#stat").innerHTML = `
        <div class="b"><div class="v">${ago(f.ts)}</div><div class="k">Last seen</div></div>
        <div class="b"><div class="v">±${Math.round(f.accuracy||0)}m</div><div class="k">Accuracy</div></div>
        <div class="b"><div class="v">${agent.pi_count||0}</div><div class="k">PIs made</div></div>`;
    } catch (e) { toast(e.message); }
  }

  async function drawDay() {
    try {
      liveLayer.clearLayers(); trail.clearLayers(); stayLayer.clearLayers();
      const h = await api("/owner/history/" + agent.id + "?date=" + date);
      const pts = h.points || [];
      $("#stat").innerHTML = `
        <div class="b"><div class="v">${h.distance_km} km</div><div class="k">Distance</div></div>
        <div class="b"><div class="v">${h.count}</div><div class="k">Fixes</div></div>
        <div class="b"><div class="v">${pts.length?hhmm(pts[0].ts):"—"}</div><div class="k">First</div></div>
        <div class="b"><div class="v">${pts.length?hhmm(pts[pts.length-1].ts):"—"}</div><div class="k">Last</div></div>`;
      if (pts.length) {
        const line = pts.map(p => [p.lat, p.lng]);
        L.polyline(line, { color: "#0e7490", weight: 4, opacity: .85 }).addTo(trail);
        L.circleMarker(line[0], { radius: 6, color: "#059669", fillColor: "#059669", fillOpacity: 1 }).addTo(trail).bindPopup("Start " + hhmm(pts[0].ts));
        L.circleMarker(line[line.length - 1], { radius: 7, color: "#e11d48", fillColor: "#e11d48", fillOpacity: 1 }).addTo(trail).bindPopup("Last " + hhmm(pts[pts.length - 1].ts));
        map.fitBounds(L.latLngBounds(line).pad(0.2));
      } else { $("#stays").innerHTML = `<div class="muted">No location recorded on ${date}.</div>`; return; }
      const s = await api("/owner/staypoints/" + agent.id + "?date=" + date);
      const stays = s.stay_points || [];
      stays.forEach((st, i) => {
        L.marker([st.lat, st.lng]).addTo(stayLayer).bindPopup(`<b>Stop ${i + 1}</b><br>${hhmm(st.arrival)}–${hhmm(st.departure)}<br>${st.duration_min} min`);
      });
      $("#stays").innerHTML = `<h2 style="margin:0 0 8px;color:#fff;font-size:15px">Where he stopped</h2>` + (stays.length ? stays.map((st, i) => `
        <div class="stayrow"><div style="width:22px;color:#38bdf8">${i + 1}</div>
          <div style="flex:1"><a class="plain" target="_blank" href="https://www.google.com/maps?q=${st.lat},${st.lng}">${st.lat.toFixed(5)}, ${st.lng.toFixed(5)}</a></div>
          <div class="muted">${hhmm(st.arrival)}–${hhmm(st.departure)}</div>
          <div style="width:64px;text-align:right;font-weight:700">${st.duration_min}m</div></div>`).join("")
        : `<div class="muted">No notable stops (≥5 min) on this day.</div>`);
    } catch (e) { toast(e.message); }
  }

  // ---- setup: agent login + PI settings ----
  async function setupSheet() {
    let a = {}; try { a = await api("/owner/agent"); } catch (e) {}
    let st = {}; try { st = await api("/owner/settings"); } catch (e) {}
    const b = st.bank || {}, se = st.seller || {};
    const sheet = document.createElement("div"); sheet.className = "sheet"; sheet.id = "sh";
    sheet.innerHTML = `<div class="panel" style="background:#0f172a;color:#e2e8f0">
      <h3 style="color:#fff">Field user login</h3>
      <p class="muted">Create the login, then open the PI app (this same site, without the console path) on his phone and sign in once.</p>
      <label>Name</label><input id="a_name" value="${esc(a.name||"")}" style="background:#0b1220;color:#fff;border-color:#1e293b"/>
      <div class="row"><div><label>Username</label><input id="a_user" autocapitalize="none" value="${esc(a.username||"")}" style="background:#0b1220;color:#fff;border-color:#1e293b"/></div>
        <div><label>PIN (4+ digits)</label><input id="a_pin" inputmode="numeric" placeholder="${a.username?"unchanged":""}" style="background:#0b1220;color:#fff;border-color:#1e293b"/></div></div>
      <button class="btn" id="a_save" style="margin-top:12px">Save field user</button>

      <h3 style="color:#fff;margin-top:22px">PI bank &amp; terms</h3>
      <div class="row"><div><label>Bank</label><input id="b_bank" value="${esc(b.bank_name||"")}" style="background:#0b1220;color:#fff;border-color:#1e293b"/></div>
        <div><label>A/c name</label><input id="b_an" value="${esc(b.account_name||se.name||"")}" style="background:#0b1220;color:#fff;border-color:#1e293b"/></div></div>
      <div class="row"><div><label>A/c number</label><input id="b_no" value="${esc(b.account_no||"")}" style="background:#0b1220;color:#fff;border-color:#1e293b"/></div>
        <div><label>IFSC</label><input id="b_ifsc" value="${esc(b.ifsc||"")}" style="background:#0b1220;color:#fff;border-color:#1e293b"/></div></div>
      <label>Terms (one per line)</label><textarea id="b_terms" style="background:#0b1220;color:#fff;border-color:#1e293b">${esc(st.terms||"")}</textarea>
      <button class="btn sec" id="s_save" style="margin-top:12px">Save PI settings</button>
      <button class="btn gho" id="sh_close" style="width:100%;margin-top:10px;color:#94a3b8">Close</button>
    </div>`;
    document.body.appendChild(sheet);
    sheet.onclick = (e) => { if (e.target === sheet) sheet.remove(); };
    $("#sh_close").onclick = () => sheet.remove();
    $("#a_save").onclick = async () => {
      const body = { name: $("#a_name").value.trim(), username: $("#a_user").value.trim(), pin: $("#a_pin").value.trim() };
      if (!body.pin && a.username) { toast("Enter a PIN to update"); return; }
      try { await api("/owner/agent", { method: "POST", body }); toast("Field user saved"); const ags = await api("/owner/agents"); agent = ags[0]; $("#who") && ($("#who").textContent = "Tracking: " + agent.name); } catch (e) { toast(e.message); }
    };
    $("#s_save").onclick = async () => {
      const body = { bank: { bank_name: $("#b_bank").value.trim(), account_name: $("#b_an").value.trim(), account_no: $("#b_no").value.trim(), ifsc: $("#b_ifsc").value.trim(), branch: b.branch || "" }, terms: $("#b_terms").value };
      try { await api("/owner/settings", { method: "PUT", body }); toast("Saved"); } catch (e) { toast(e.message); }
    };
  }

  render();
})();
