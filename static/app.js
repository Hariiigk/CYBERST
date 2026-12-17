/* Cyber Stealth — client logic (theme, customer auth, admin gate, SOC dashboard).
   All server-provided strings are rendered with textContent (never innerHTML). */
(function () {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ------------------------------------------------------------------ */
  /* Utilities                                                           */
  /* ------------------------------------------------------------------ */
  async function api(path, { method = "GET", body } = {}) {
    const opts = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    let res, data = {};
    try {
      res = await fetch(path, opts);
    } catch (e) {
      return { ok: false, status: 0, data: { detail: "Network error — server unreachable." } };
    }
    try { data = await res.json(); } catch (e) { /* non-JSON */ }
    if (Array.isArray(data.detail)) {
      data.detail = data.detail.map((d) => (d.loc ? d.loc[d.loc.length - 1] + ": " : "") + d.msg).join("; ");
    }
    return { ok: res.ok, status: res.status, data };
  }

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === "class") node.className = v;
      else if (k === "text") node.textContent = v;
      else if (k.startsWith("data-")) node.setAttribute(k, v);
      else node[k] = v;
    }
    for (const c of children) if (c != null) node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return node;
  }

  function toast(message, isError = false) {
    const stack = $("#toastStack");
    if (!stack) return;
    const t = el("div", { class: "toast" + (isError ? " is-error" : ""), text: message });
    stack.append(t);
    setTimeout(() => t.remove(), 4200);
  }

  function setMsg(form, text, kind) {
    const msg = $(".form-msg", form);
    if (!msg) return;
    msg.textContent = text || "";
    msg.classList.toggle("is-error", kind === "error");
    msg.classList.toggle("is-ok", kind === "ok");
  }

  function busy(form, on) {
    const btn = $("button[type=submit]", form);
    if (btn) btn.disabled = on;
  }

  function shake(node) {
    node.classList.remove("shake");
    void node.offsetWidth;
    node.classList.add("shake");
  }

  function formatTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return d.toLocaleString(undefined, { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  /* ------------------------------------------------------------------ */
  /* Theme                                                               */
  /* ------------------------------------------------------------------ */
  function initTheme() {
    const btn = $("#themeToggle");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("cs-theme", next); } catch (e) { /* storage disabled */ }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Hidden admin gate (modal + Ctrl+Shift+A)                            */
  /* ------------------------------------------------------------------ */
  function initAdminGate() {
    const modal = $("#adminModal");
    if (!modal) return;
    const stepPass = $("#gateStepPasskey");
    const stepLogin = $("#gateStepLogin");
    const passForm = $("#passkeyForm");
    const loginForm = $("#adminLoginForm");

    function open() {
      modal.hidden = false;
      stepPass.hidden = false;
      stepLogin.hidden = true;
      passForm.reset(); loginForm.reset();
      setMsg(passForm, ""); setMsg(loginForm, "");
      setTimeout(() => $("#passkeyInput").focus(), 30);
    }
    function close() { modal.hidden = true; }

    $("#adminAccessLink")?.addEventListener("click", (e) => { e.preventDefault(); open(); });
    $$("[data-close-modal]", modal).forEach((b) => b.addEventListener("click", close));
    modal.addEventListener("click", (e) => { if (e.target === modal) close(); });

    document.addEventListener("keydown", (e) => {
      if (e.ctrlKey && e.shiftKey && (e.code === "KeyA" || e.key.toLowerCase() === "a")) {
        e.preventDefault();
        modal.hidden ? open() : close();
      } else if (e.key === "Escape" && !modal.hidden) {
        close();
      }
    });

    passForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const passkey = passForm.passkey.value;
      if (!passkey) { setMsg(passForm, "Passkey is required.", "error"); return; }
      busy(passForm, true); setMsg(passForm, "Verifying…");
      const { ok, data } = await api("/api/verify-passkey", { method: "POST", body: { passkey } });
      busy(passForm, false);
      if (!ok) { setMsg(passForm, data.detail || "Verification failed.", "error"); shake(modal.firstElementChild); return; }
      stepPass.hidden = true;
      stepLogin.hidden = false;
      setTimeout(() => loginForm.email.focus(), 30);
    });

    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = { email: loginForm.email.value.trim(), passcode: loginForm.passcode.value };
      if (!body.email || !body.passcode) { setMsg(loginForm, "Both fields are required.", "error"); return; }
      busy(loginForm, true); setMsg(loginForm, "Signing in…");
      const { ok, status, data } = await api("/api/admin/login", { method: "POST", body });
      busy(loginForm, false);
      if (!ok) {
        setMsg(loginForm, data.detail || "Login failed.", "error");
        shake(modal.firstElementChild);
        if (status === 403) { stepLogin.hidden = true; stepPass.hidden = false; setMsg(passForm, "Passkey session expired — verify again.", "error"); }
        return;
      }
      setMsg(loginForm, "Access granted. Redirecting…", "ok");
      window.location.assign(data.redirect || "/admin");
    });

    if (new URLSearchParams(location.search).get("admin") === "1") {
      history.replaceState(null, "", location.pathname);
      open();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Customer portal                                                     */
  /* ------------------------------------------------------------------ */
  function renderIntel(intel) {
    const box = $("#intelBox");
    if (!box || !intel) return;
    box.replaceChildren();
    const risky = intel.abuse_score >= 50 || intel.is_tor;
    box.classList.toggle("is-risky", risky);
    const src = intel.source === "abuseipdb" ? "AbuseIPDB" : "offline (no API key / lookup failed)";
    box.append(el("h3", { text: risky ? "⚠ Elevated-risk connection detected" : "Connection screened" }));
    const dl = el("dl", { class: "intel-grid" });
    const rows = [
      ["IP address", intel.ip_address],
      ["Country", intel.country || "—"],
      ["ISP", intel.isp || "—"],
      ["Usage type", intel.usage_type || "—"],
      ["Tor exit", intel.is_tor ? "Yes" : "No"],
      ["Reports (90d)", String(intel.total_reports ?? 0)],
      ["Abuse score", (intel.abuse_score ?? 0) + "%"],
      ["Source", src],
    ];
    for (const [k, v] of rows) dl.append(el("dt", { text: k }), el("dd", { text: v }));
    box.append(dl);
    box.hidden = false;
  }

  function initPortal() {
    // Tabs
    $$(".tab").forEach((tab) => tab.addEventListener("click", () => {
      $$(".tab").forEach((t) => { t.classList.toggle("is-active", t === tab); t.setAttribute("aria-selected", t === tab); });
      $$(".tab-panel").forEach((p) => { p.hidden = p.dataset.panel !== tab.dataset.tab; });
    }));

    const simIp = () => ($("#simulatedIp")?.value || "").trim() || null;

    async function submitAuth(form, path, body) {
      busy(form, true); setMsg(form, "Screening connection…");
      const { ok, data } = await api(path, { method: "POST", body: { ...body, simulated_ip: simIp() } });
      busy(form, false);
      if (data.lockdown) { window.location.reload(); return; }
      if (!ok) { setMsg(form, data.detail || "Request failed.", "error"); shake(form.closest(".card")); return; }
      setMsg(form, data.message || "Signed in successfully.", "ok");
      renderIntel(data.intel);
      setTimeout(() => window.location.reload(), 1600);
    }

    const loginForm = $("#loginForm");
    loginForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      const email = loginForm.email.value.trim(), password = loginForm.password.value;
      if (!email || !password) { setMsg(loginForm, "Email and password are required.", "error"); return; }
      submitAuth(loginForm, "/api/login", { email, password });
    });

    const regForm = $("#registerForm");
    regForm?.addEventListener("submit", (e) => {
      e.preventDefault();
      const full_name = regForm.full_name.value.trim(), email = regForm.email.value.trim(), password = regForm.password.value;
      if (full_name.length < 2) { setMsg(regForm, "Please enter your full name.", "error"); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setMsg(regForm, "Please enter a valid email.", "error"); return; }
      if (password.length < 8) { setMsg(regForm, "Password must be at least 8 characters.", "error"); return; }
      submitAuth(regForm, "/api/register", { full_name, email, password });
    });

    $("#logoutBtn")?.addEventListener("click", async () => {
      await api("/api/logout", { method: "POST" });
      window.location.reload();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Admin dashboard                                                     */
  /* ------------------------------------------------------------------ */
  function initDashboard() {
    const state = { q: "", timer: null, loading: false };

    function handleAuth(status) {
      if (status === 401) { window.location.assign("/?admin=1"); return true; }
      return false;
    }

    function renderStats(s) {
      const banner = $("#lockdownBanner");
      const restore = $("#restoreBtn");
      if (s.site_lockdown) {
        banner.dataset.state = "locked";
        $("#lockdownTitle").textContent = "SITE LOCKDOWN ACTIVE — public routes return HTTP 403";
        const b = s.active_blocks[0];
        $("#lockdownDetail").textContent = b
          ? `Triggered by ${b.ip_address} · ${b.reason || "auto-block"}`
          : "Customer portal is suspended until access is restored.";
      } else {
        banner.dataset.state = "open";
        $("#lockdownTitle").textContent = "Site operational — customer portal online";
        $("#lockdownDetail").textContent = s.active_blocked_ips
          ? `${s.active_blocked_ips} IP(s) individually blocked.`
          : "No active lockdown. Sliding-window protection armed.";
      }
      restore.hidden = !(s.site_lockdown || s.active_blocked_ips > 0);
      restore.textContent = s.site_lockdown ? "Unblock & Restore Site" : "Release All Blocks";

      $("#kpiTracked").textContent = s.total_tracked_ips;
      $("#kpiFailed").textContent = s.failed_last_hour;
      const kb = $("#kpiBlocked");
      kb.textContent = s.active_blocked_ips;
      kb.classList.toggle("is-hot", s.active_blocked_ips > 0);
      $("#kpiRate").textContent = s.max_attempts_per_minute + "/min";

      const input = $("#thresholdInput");
      if (document.activeElement !== input) input.value = s.max_attempts_per_minute;
      $$(".chip[data-preset]").forEach((c) => c.classList.toggle("is-active", Number(c.dataset.preset) === s.max_attempts_per_minute));
    }

    function scoreBadge(score) {
      const cls = score >= 75 ? "badge badge-solid-orange" : score >= 50 ? "badge badge-orange" : score >= 25 ? "badge badge-blue" : "badge badge-neutral";
      return el("span", { class: cls, text: score + "%" });
    }

    const EVENT_STYLE = {
      LOGIN_SUCCESS: "badge badge-solid-blue",
      REGISTER: "badge badge-blue",
      LOGIN_FAILED: "badge badge-orange",
      BLOCKED_ATTEMPT: "badge badge-solid-orange",
    };

    function renderLogs(logs) {
      const body = $("#logBody");
      body.replaceChildren();
      if (!logs.length) {
        body.append(el("tr", {}, el("td", { colSpan: 8, class: "empty", text: state.q ? "No matching events." : "No authentication events recorded yet." })));
        return;
      }
      const frag = document.createDocumentFragment();
      for (const r of logs) {
        const tr = el("tr", { class: r.is_blocked ? "is-blocked-row" : "" });
        const geo = el("td", { class: "geo" },
          el("strong", { text: r.country || "—" }),
          el("span", { text: [r.isp, r.usage_type].filter(Boolean).join(" · ") || "Unknown ISP" }));
        const verdict = el("td", { class: "verdict" + (r.ai_verdict ? "" : " is-empty"), text: r.ai_verdict || "—" });
        const scoreCell = el("td", {}, scoreBadge(r.abuse_score));
        if (r.is_tor) scoreCell.append(" ", el("span", { class: "badge badge-orange", text: "TOR" }));
        const btn = el("button", {
          type: "button",
          class: "btn btn-sm " + (r.is_blocked ? "btn-row-unblock" : "btn-row-block"),
          text: r.is_blocked ? "Unblock" : "Block",
          "data-ip": r.ip_address,
          "data-action": r.is_blocked ? "unblock" : "block",
        });
        tr.append(
          el("td", { class: "ts", text: formatTime(r.timestamp) }),
          el("td", { text: r.user_email || "—" }),
          el("td", { class: "mono", text: r.ip_address }),
          geo,
          scoreCell,
          verdict,
          el("td", {}, el("span", { class: EVENT_STYLE[r.event_type] || "badge badge-neutral", text: r.event_type })),
          el("td", {}, btn),
        );
        frag.append(tr);
      }
      body.append(frag);
    }

    async function refresh() {
      if (state.loading) return;
      state.loading = true;
      const qs = state.q ? "?q=" + encodeURIComponent(state.q) : "";
      const [stats, logs] = await Promise.all([api("/api/admin/stats"), api("/api/admin/logs" + qs)]);
      state.loading = false;
      if (handleAuth(stats.status) || handleAuth(logs.status)) return;
      if (stats.ok) renderStats(stats.data);
      if (logs.ok) renderLogs(logs.data.logs);
      if (!stats.ok || !logs.ok) toast("Failed to refresh dashboard data.", true);
    }

    function schedule() {
      clearInterval(state.timer);
      if ($("#autoRefresh").checked) {
        state.timer = setInterval(() => { if (!document.hidden) refresh(); }, 8000);
      }
    }

    // Threshold
    const tForm = $("#thresholdForm");
    tForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const value = parseInt($("#thresholdInput").value, 10);
      if (!Number.isInteger(value) || value < 1 || value > 1000) { toast("Enter a whole number between 1 and 1000.", true); return; }
      busy(tForm, true);
      const res = await api("/api/admin/settings", { method: "POST", body: { max_attempts_per_minute: value } });
      busy(tForm, false);
      if (handleAuth(res.status)) return;
      if (!res.ok) { toast(res.data.detail || "Could not save threshold.", true); return; }
      toast(`Rate limit set to ${res.data.max_attempts_per_minute} attempts/min.`);
      $("#thresholdInput").blur();
      refresh();
    });
    $$(".chip[data-preset]").forEach((c) => c.addEventListener("click", () => {
      $("#thresholdInput").value = c.dataset.preset;
      tForm.requestSubmit();
    }));

    // Restore
    $("#restoreBtn").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      const res = await api("/api/admin/restore", { method: "POST" });
      btn.disabled = false;
      if (handleAuth(res.status)) return;
      if (!res.ok) { toast(res.data.detail || "Restore failed.", true); return; }
      toast(`Site restored. ${res.data.released} IP block(s) released.`);
      refresh();
    });

    // Row block / unblock (event delegation)
    $("#logBody").addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-action]");
      if (!btn) return;
      const ip = btn.dataset.ip, action = btn.dataset.action;
      btn.disabled = true;
      const res = await api(`/api/admin/${action}`, { method: "POST", body: { ip_address: ip } });
      if (handleAuth(res.status)) return;
      if (!res.ok) { btn.disabled = false; toast(res.data.detail || `Could not ${action} ${ip}.`, true); return; }
      toast(action === "block" ? `${ip} blocked.` : `${ip} unblocked.`);
      refresh();
    });

    // Search (debounced, server-side)
    let debounce;
    $("#logSearch").addEventListener("input", (e) => {
      clearTimeout(debounce);
      debounce = setTimeout(() => { state.q = e.target.value.trim(); refresh(); }, 250);
    });
    $("#refreshBtn").addEventListener("click", refresh);
    $("#autoRefresh").addEventListener("change", schedule);

    $("#adminLogoutBtn").addEventListener("click", async () => {
      await api("/api/logout", { method: "POST" });
      window.location.assign("/");
    });

    refresh();
    schedule();
  }

  /* ------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    initAdminGate();
    const page = document.body.dataset.page;
    if (page === "portal") initPortal();
    if (page === "admin") initDashboard();
  });
})();
