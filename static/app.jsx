/* Cyber Stealth — React 18 + Tailwind CSS premium SOC & Customer Portal UI */
const { useState, useEffect, useRef, useCallback } = React;

/* --------------------------------------------------------------------------
   API & Formatting Helpers
   -------------------------------------------------------------------------- */
async function api(path, { method = "GET", body } = {}) {
  const opts = {
    method,
    credentials: "same-origin",
    headers: { Accept: "application/json" },
  };
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  let res;
  let data = {};
  try {
    res = await fetch(path, opts);
  } catch {
    return { ok: false, status: 0, data: { detail: "Network error — server unreachable." } };
  }
  try {
    data = await res.json();
  } catch {
    /* non-JSON response */
  }
  if (Array.isArray(data.detail)) {
    data.detail = data.detail
      .map((d) => (d.loc ? d.loc[d.loc.length - 1] + ": " : "") + d.msg)
      .join("; ");
  }
  return { ok: res.ok, status: res.status, data };
}

function formatTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatDms(deg, isLat) {
  if (deg == null || Number.isNaN(Number(deg))) return "—";
  const num = Number(deg);
  const hemi = isLat ? (num >= 0 ? "N" : "S") : (num >= 0 ? "E" : "W");
  const val = Math.abs(num);
  const d = Math.floor(val);
  const mFloat = (val - d) * 60;
  const m = Math.floor(mFloat);
  const s = (mFloat - m) * 60;
  return `${num.toFixed(4)} (${d}° ${m}′ ${s.toFixed(2)}″ ${hemi})`;
}

/* --------------------------------------------------------------------------
   Shared UI Primitives
   -------------------------------------------------------------------------- */
function ShieldLogo({ className = "w-7 h-7" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5l-8-3Z"
        className="fill-blue-600 dark:fill-blue-500"
      />
      <path
        d="m8.5 12 2.5 2.5 4.5-5"
        stroke="#fff"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BubbleButton({
  variant = "primary",
  size = "md",
  className = "",
  children,
  ...props
}) {
  const variants = {
    primary: "btn-bubble-primary",
    orange: "btn-bubble-orange",
    black: "btn-bubble-black",
    gray: "btn-bubble-gray",
    white: "btn-bubble-white",
    ghost: "btn-bubble-ghost",
    dangerSoft: "btn-bubble-danger-soft",
    infoSoft: "btn-bubble-info-soft",
  };
  const sizes = {
    xs: "px-3 py-1.5 text-xs rounded-xl",
    sm: "px-3.5 py-2 text-xs rounded-xl",
    md: "px-5 py-2.5 text-sm rounded-2xl",
    lg: "px-6 py-3 text-sm rounded-2xl",
  };
  return (
    <button
      className={`btn-bubble ${variants[variant] || variants.primary} ${sizes[size] || sizes.md} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

function Topbar({ theme, onToggleTheme, rightSlot }) {
  return (
    <header className="sticky top-0 z-30 border-b border-sky-200/80 dark:border-sky-800/70 bg-sky-100/90 dark:bg-sky-950/80 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <a
          href="/"
          className="inline-flex items-center gap-2.5 text-lg tracking-tight font-semibold text-slate-900 dark:text-white hover:opacity-90 transition-opacity"
        >
          <ShieldLogo className="w-7 h-7 drop-shadow-sm" />
          <span>
            Cyber<strong className="font-extrabold text-blue-600 dark:text-blue-400">Stealth</strong>
          </span>
        </a>

        <div className="flex items-center gap-3">
          {rightSlot}
          <BubbleButton
            type="button"
            variant="ghost"
            size="sm"
            onClick={onToggleTheme}
            aria-label="Toggle dark mode"
            title="Toggle theme"
            className="!px-2.5 !py-2"
          >
            {theme === "dark" ? (
              <svg className="w-4 h-4 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
              </svg>
            ) : (
              <svg className="w-4 h-4 text-slate-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
              </svg>
            )}
          </BubbleButton>
        </div>
      </div>
    </header>
  );
}

function ToastStack({ toasts }) {
  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2.5 max-w-sm pointer-events-none" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto anim-fade-up px-4 py-3 rounded-2xl text-sm font-medium shadow-xl backdrop-blur-xl border ${
            t.isError
              ? "bg-orange-600/95 text-white border-orange-400/50"
              : "bg-slate-900/95 dark:bg-slate-800/95 text-white border-slate-700/70"
          }`}
        >
          {t.message}
        </div>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------------------
   Admin Passkey Gate Modal
   -------------------------------------------------------------------------- */
function AdminGateModal({ open, onClose }) {
  const [step, setStep] = useState("passkey"); // "passkey" | "login"
  const [passkey, setPasskey] = useState("");
  const [email, setEmail] = useState("");
  const [passcode, setPasscode] = useState("");
  const [msg, setMsg] = useState({ text: "", kind: "" });
  const [loading, setLoading] = useState(false);
  const [shaking, setShaking] = useState(false);
  const passRef = useRef(null);
  const emailRef = useRef(null);

  const triggerShake = () => {
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
  };

  useEffect(() => {
    if (open) {
      setStep("passkey");
      setPasskey("");
      setEmail("");
      setPasscode("");
      setMsg({ text: "", kind: "" });
      setTimeout(() => passRef.current?.focus(), 40);
    }
  }, [open]);

  useEffect(() => {
    if (open && step === "login") {
      setTimeout(() => emailRef.current?.focus(), 40);
    }
  }, [open, step]);

  if (!open) return null;

  const submitPasskey = async (e) => {
    e.preventDefault();
    if (!passkey) {
      setMsg({ text: "Passkey is required.", kind: "error" });
      triggerShake();
      return;
    }
    setLoading(true);
    setMsg({ text: "Verifying…", kind: "" });
    const { ok, data } = await api("/api/verify-passkey", { method: "POST", body: { passkey } });
    setLoading(false);
    if (!ok) {
      setMsg({ text: data.detail || "Verification failed.", kind: "error" });
      triggerShake();
      return;
    }
    setMsg({ text: "", kind: "" });
    setStep("login");
  };

  const submitLogin = async (e) => {
    e.preventDefault();
    if (!email.trim() || !passcode) {
      setMsg({ text: "Both fields are required.", kind: "error" });
      triggerShake();
      return;
    }
    setLoading(true);
    setMsg({ text: "Signing in…", kind: "" });
    const { ok, status, data } = await api("/api/admin/login", {
      method: "POST",
      body: { email: email.trim(), passcode },
    });
    setLoading(false);
    if (!ok) {
      triggerShake();
      if (status === 403) {
        setStep("passkey");
        setMsg({ text: "Passkey session expired — verify again.", kind: "error" });
      } else {
        setMsg({ text: data.detail || "Login failed.", kind: "error" });
      }
      return;
    }
    setMsg({ text: "Access granted. Redirecting…", kind: "ok" });
    window.location.assign(data.redirect || "/admin");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`relative w-full max-w-md rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-2xl p-7 anim-modal-pop ${
          shaking ? "anim-shake" : ""
        }`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          &times;
        </button>

        {step === "passkey" ? (
          <div>
            <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-4">
              <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <rect x="4" y="10" width="16" height="11" rx="2" />
                <path d="M8 10V7a4 4 0 0 1 8 0v3" />
              </svg>
            </div>
            <h2 className="text-xl font-bold tracking-tight">Restricted Access</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-5">
              Enter the security passkey to continue.
            </p>
            <form onSubmit={submitPasskey} className="space-y-4" autoComplete="off" noValidate>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Security passkey
                </span>
                <input
                  ref={passRef}
                  type="password"
                  value={passkey}
                  onChange={(e) => setPasskey(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-all text-sm"
                  placeholder="Enter ADMIN_PASSKEY"
                />
              </label>
              {msg.text && (
                <p className={`text-xs font-medium ${msg.kind === "error" ? "text-orange-600 dark:text-orange-400" : msg.kind === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500"}`}>
                  {msg.text}
                </p>
              )}
              <BubbleButton type="submit" variant="primary" size="lg" disabled={loading} className="w-full">
                {loading ? "Verifying…" : "Verify Passkey"}
              </BubbleButton>
            </form>
          </div>
        ) : (
          <div>
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-4">
              <ShieldLogo className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-bold tracking-tight">Administrator Login</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-5">
              Passkey verified. Sign in with your admin credentials.
            </p>
            <form onSubmit={submitLogin} className="space-y-4" autoComplete="off" noValidate>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Admin ID
                </span>
                <input
                  ref={emailRef}
                  type="text"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-all text-sm"
                  placeholder="harigk"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Passcode
                </span>
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-all text-sm"
                  placeholder="••••"
                />
              </label>
              {msg.text && (
                <p className={`text-xs font-medium ${msg.kind === "error" ? "text-orange-600 dark:text-orange-400" : msg.kind === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500"}`}>
                  {msg.text}
                </p>
              )}
              <BubbleButton type="submit" variant="primary" size="lg" disabled={loading} className="w-full">
                {loading ? "Signing in…" : "Enter Dashboard"}
              </BubbleButton>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Block User Gate Modal (Gmail + Password + Secret Passcode 102938)
   -------------------------------------------------------------------------- */
function BlockUserModal({ open, onClose, addToast }) {
  const [email, setEmail] = useState("");
  const [passcode, setPasscode] = useState("");
  const [msg, setMsg] = useState({ text: "", kind: "" });
  const [loading, setLoading] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const [result, setResult] = useState(null);
  const [shaking, setShaking] = useState(false);
  const emailRef = useRef(null);

  const triggerShake = () => {
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
  };

  useEffect(() => {
    if (open) {
      setEmail("");
      setPasscode("");
      setMsg({ text: "", kind: "" });
      setResult(null);
      setTimeout(() => emailRef.current?.focus(), 40);
    }
  }, [open]);

  if (!open) return null;

  const checkIp = async (e) => {
    e.preventDefault();
    if (!email.trim() || !passcode.trim()) {
      setMsg({ text: "Email and secret passcode are required.", kind: "error" });
      triggerShake();
      return;
    }
    setLoading(true);
    setMsg({ text: "Checking user IP…", kind: "" });
    const { ok, data } = await api("/api/block-user/lookup", {
      method: "POST",
      body: { email: email.trim(), passcode: passcode.trim() },
    });
    setLoading(false);
    if (!ok) {
      setResult(null);
      setMsg({ text: data.detail || "Verification failed.", kind: "error" });
      triggerShake();
      return;
    }
    setMsg({ text: "", kind: "" });
    setResult(data);
  };

  const executeBlock = async () => {
    setBlocking(true);
    const { ok, data } = await api("/api/block-user/block", {
      method: "POST",
      body: { email: email.trim(), passcode: passcode.trim() },
    });
    setBlocking(false);
    if (!ok) {
      setMsg({ text: data.detail || "Block failed.", kind: "error" });
      triggerShake();
      return;
    }
    setResult((prev) => (prev ? { ...prev, is_blocked: true } : prev));
    addToast(`Blocked ${data.ip_address} for ${email.trim()}.`);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`relative w-full max-w-md rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-2xl p-7 anim-modal-pop ${
          shaking ? "anim-shake" : ""
        }`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          &times;
        </button>

        <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 flex items-center justify-center mb-4">
          <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="9" />
            <path d="m5.6 5.6 12.8 12.8" />
          </svg>
        </div>
        <h2 className="text-xl font-bold tracking-tight">Block User IP</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-5">
          Enter the user&apos;s Gmail and secret passcode to inspect and block their IP.
        </p>

        <form onSubmit={checkIp} className="space-y-3.5" autoComplete="off" noValidate>
          <label className="block space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              User Gmail / Email
            </span>
            <input
              ref={emailRef}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="user@gmail.com"
              className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 text-sm"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Secret Passcode
            </span>
            <input
              type="password"
              inputMode="numeric"
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="••••••"
              className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 text-sm font-mono"
            />
          </label>
          {msg.text && (
            <p className={`text-xs font-semibold ${msg.kind === "error" ? "text-orange-600 dark:text-orange-400" : "text-slate-500"}`}>
              {msg.text}
            </p>
          )}
          <BubbleButton type="submit" variant="white" size="lg" disabled={loading} className="w-full">
            {loading ? "Checking IP…" : "Check User IP"}
          </BubbleButton>
        </form>

        {result && (
          <div className="mt-4 rounded-2xl p-4 bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3 text-xs anim-fade-up">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900 dark:text-white">
                {result.user.full_name} ({result.user.email})
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full font-bold ${
                  result.is_blocked
                    ? "bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300"
                    : "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                }`}
              >
                {result.is_blocked ? "BLOCKED" : "Active"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-slate-400 block">Detected IP</span>
                <strong className="font-mono text-slate-900 dark:text-white">{result.ip_address}</strong>
              </div>
              <div>
                <span className="text-slate-400 block">Country / ISP</span>
                <strong className="text-slate-900 dark:text-white truncate block">
                  {[result.intel?.country, result.intel?.isp].filter(Boolean).join(" · ") || "—"}
                </strong>
              </div>
            </div>
            {!result.is_blocked && (
              <BubbleButton
                type="button"
                variant="black"
                size="md"
                disabled={blocking}
                onClick={executeBlock}
                className="w-full"
              >
                {blocking ? "Blocking…" : `Block IP (${result.ip_address})`}
              </BubbleButton>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Check Login History Modal (displays last 3 login events)
   -------------------------------------------------------------------------- */
function LoginHistoryModal({ open, onClose, userEmail }) {
  const [email, setEmail] = useState(userEmail || "");
  const [history, setHistory] = useState(null);
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(false);

  const fetchHistory = useCallback(async (targetEmail) => {
    const clean = (targetEmail || "").trim();
    if (!clean) {
      setMsg("Please enter your Gmail / email.");
      return;
    }
    setLoading(true);
    setMsg("");
    const { ok, data } = await api("/api/login-history", {
      method: "POST",
      body: { email: clean },
    });
    setLoading(false);
    if (!ok) {
      setHistory(null);
      setMsg(data.detail || "Could not load login history.");
      return;
    }
    setHistory(data.history || []);
  }, []);

  useEffect(() => {
    if (open) {
      const initial = userEmail || "";
      setEmail(initial);
      setHistory(null);
      setMsg("");
      if (initial) fetchHistory(initial);
    }
  }, [open, userEmail, fetchHistory]);

  if (!open) return null;

  const badgeCls = (ev) => {
    if (ev === "LOGIN_SUCCESS") return "bg-blue-600 text-white";
    if (ev === "REGISTER") return "bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300";
    if (ev === "BLOCKED_ATTEMPT") return "bg-orange-600 text-white";
    return "bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300";
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="relative w-full max-w-md rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-2xl p-7 anim-modal-pop"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-4 right-4 w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          &times;
        </button>

        <h2 className="text-xl font-bold tracking-tight">Recent Login History</h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-4">
          Shows your last 3 authentication events.
        </p>

        <form
          onSubmit={(e) => { e.preventDefault(); fetchHistory(email); }}
          className="flex items-center gap-2 mb-4"
        >
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@gmail.com"
            className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
          <BubbleButton type="submit" variant="white" size="sm" disabled={loading}>
            {loading ? "Checking…" : "Check"}
          </BubbleButton>
        </form>

        {msg && <p className="text-xs font-semibold text-orange-600 dark:text-orange-400 mb-3">{msg}</p>}

        {history && (
          <div className="space-y-2.5">
            {history.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-4">No login history found.</p>
            ) : (
              history.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className="rounded-2xl p-3.5 bg-slate-50/90 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-slate-900 dark:text-white">
                      {item.ip_address}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 truncate">
                      {[item.country, item.isp].filter(Boolean).join(" · ") || "Unknown ISP"}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {formatTime(item.timestamp)}
                    </div>
                  </div>
                  <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 ${badgeCls(item.event_type)}`}>
                    {item.event_type}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------------
   IP Intel Card
   -------------------------------------------------------------------------- */
function IntelCard({ intel }) {
  if (!intel) return null;
  const risky = intel.abuse_score >= 50 || intel.is_tor;
  const src = intel.source === "abuseipdb" ? "AbuseIPDB Live" : "Offline fallback";
  const rows = [
    ["IP Address", intel.ip_address],
    ["Country", intel.country || "—"],
    ["ISP", intel.isp || "—"],
    ["Usage Type", intel.usage_type || "—"],
    ["Tor Exit", intel.is_tor ? "Yes" : "No"],
    ["Reports (90d)", String(intel.total_reports ?? 0)],
    ["Abuse Score", `${intel.abuse_score ?? 0}%`],
    ["Source", src],
  ];
  return (
    <div
      className={`mt-5 rounded-2xl p-4 border anim-fade-up ${
        risky
          ? "bg-orange-50/80 dark:bg-orange-950/30 border-orange-300/70 dark:border-orange-700/50"
          : "bg-blue-50/70 dark:bg-slate-800/70 border-blue-200/80 dark:border-slate-700"
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
          {risky ? "⚠ Elevated-risk connection detected" : "Connection Screened"}
        </h3>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/80 dark:bg-slate-900/80 text-blue-600 dark:text-blue-400 border border-blue-200/70 dark:border-slate-700">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          {src}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-col">
            <dt className="text-slate-500 dark:text-slate-400">{k}</dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100 truncate font-mono">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Customer Portal Page
   -------------------------------------------------------------------------- */
function PortalPage({ user, theme, onToggleTheme, onOpenAdmin, onOpenBlockUser, onOpenHistory }) {
  const [activeUser, setActiveUser] = useState(user);
  const [tab, setTab] = useState("login");
  const [liveIp, setLiveIp] = useState(null);
  const [simIp, setSimIp] = useState("");
  const [intel, setIntel] = useState(null);
  const [msg, setMsg] = useState({ text: "", kind: "" });
  const [loading, setLoading] = useState(false);
  const [shaking, setShaking] = useState(false);

  // Form fields
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPw, setLoginPw] = useState("");
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPw, setRegPw] = useState("");

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("target");
    if (t && /^https?:\/\//i.test(t)) {
      try { sessionStorage.setItem("cs-ext-target", t); } catch {}
    }
    api("/api/my-ip").then(({ ok, data }) => {
      if (ok && data?.intel) setLiveIp(data.intel);
    });
  }, []);

  const triggerShake = () => {
    setShaking(false);
    requestAnimationFrame(() => setShaking(true));
  };

  const submitAuth = async (path, payload) => {
    setLoading(true);
    setMsg({ text: "Screening connection…", kind: "" });
    const { ok, data } = await api(path, {
      method: "POST",
      body: { ...payload, simulated_ip: simIp.trim() || null },
    });
    setLoading(false);
    if (data.lockdown) {
      window.location.reload();
      return;
    }
    if (!ok) {
      setMsg({ text: data.detail || "Request failed.", kind: "error" });
      triggerShake();
      return;
    }
    setMsg({ text: data.message || "Signed in successfully.", kind: "ok" });
    setIntel(data.intel);
    if (data.token) {
      window.postMessage(
        {
          source: "cyber-stealth-portal",
          type: "CYBER_STEALTH_UNLOCK",
          token: data.token,
          username: data.user?.full_name || payload.full_name || "",
          email: data.user?.email || payload.email || "",
        },
        "*"
      );
    }
    let targetUrl = new URLSearchParams(window.location.search).get("target") || "";
    if (!targetUrl) {
      try { targetUrl = sessionStorage.getItem("cs-ext-target") || ""; } catch {}
    }
    if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
      try { sessionStorage.removeItem("cs-ext-target"); } catch {}
      setTimeout(() => window.location.replace(targetUrl), 300);
    } else {
      setTimeout(() => window.location.reload(), 1400);
    }
  };

  const handleLogin = (e) => {
    e.preventDefault();
    if (!loginEmail.trim() || !loginPw) {
      setMsg({ text: "Email and password are required.", kind: "error" });
      triggerShake();
      return;
    }
    submitAuth("/api/login", { email: loginEmail.trim(), password: loginPw });
  };

  const handleRegister = (e) => {
    e.preventDefault();
    if (regName.trim().length < 2) {
      setMsg({ text: "Please enter your full name.", kind: "error" });
      triggerShake();
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(regEmail.trim())) {
      setMsg({ text: "Please enter a valid email.", kind: "error" });
      triggerShake();
      return;
    }
    if (regPw.length < 8) {
      setMsg({ text: "Password must be at least 8 characters.", kind: "error" });
      triggerShake();
      return;
    }
    submitAuth("/api/register", {
      full_name: regName.trim(),
      email: regEmail.trim(),
      password: regPw,
    });
  };

  useEffect(() => {
    setActiveUser(user);
  }, [user]);

  useEffect(() => {
    if (!activeUser) return;
    let cancelled = false;

    const handleForcedLogout = (detailText) => {
      if (cancelled) return;
      setActiveUser(null);
      setIntel(null);
      setTab("login");
      setMsg({
        text: detailText || "Your IP address has been blocked. You have been signed out.",
        kind: "error",
      });
      setShaking(false);
      requestAnimationFrame(() => setShaking(true));
      window.postMessage({ source: "cyber-stealth-portal", type: "CYBER_STEALTH_LOCK" }, "*");
    };

    const checkStatus = async () => {
      const { ok, status, data } = await api("/api/session-status");
      if (cancelled) return;
      if (status === 401 || status === 403 || !ok || !data?.authenticated || data?.status === "blocked" || data?.status === "revoked") {
        handleForcedLogout(data?.detail);
      }
    };

    const onWindowMessage = (event) => {
      if (event.source === window && event.data?.type === "CYBER_STEALTH_FORCE_LOGOUT") {
        handleForcedLogout("Your IP address has been blocked. You have been signed out.");
      }
    };

    const onFocusOrVisible = () => {
      if (!document.hidden) checkStatus();
    };

    window.addEventListener("message", onWindowMessage);
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    const intervalId = setInterval(() => {
      if (!document.hidden) checkStatus();
    }, 5000);

    return () => {
      cancelled = true;
      window.removeEventListener("message", onWindowMessage);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      clearInterval(intervalId);
    };
  }, [activeUser]);

  const handleLogout = async () => {
    await api("/api/logout", { method: "POST" });
    window.postMessage({ source: "cyber-stealth-portal", type: "CYBER_STEALTH_LOCK" }, "*");
    setTimeout(() => window.location.reload(), 150);
  };

  const handleBlockUser = async () => {
    setLoading(true);
    const { ok, data } = await api("/api/customer/block-self", { method: "POST" });
    setLoading(false);
    if (!ok) {
      setMsg({ text: data.detail || "Could not block user.", kind: "error" });
      return;
    }
    window.postMessage({ source: "cyber-stealth-portal", type: "CYBER_STEALTH_LOCK" }, "*");
    setTimeout(() => window.location.reload(), 150);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <Topbar theme={theme} onToggleTheme={onToggleTheme} />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 lg:py-16 grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
        {/* Left Hero */}
        <section className="lg:col-span-6 space-y-6 anim-fade-up">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-50 dark:bg-blue-500/10 border border-blue-200/70 dark:border-blue-500/30 text-blue-700 dark:text-blue-300 text-xs font-semibold">
            <span className="w-2 h-2 rounded-full bg-blue-600 dark:bg-blue-400 animate-pulse" />
            Protected by adaptive threat intelligence
          </div>

          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.1] text-slate-900 dark:text-white">
            Welcome to{" "}
            <span className="bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-500 bg-clip-text text-transparent">
              Cyber Stealth
            </span>
          </h1>

          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
            Every sign-in is screened in real time against global AbuseIPDB reputation data and
            AI-assisted NVIDIA NIM threat analysis.
          </p>

          <ul className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
            {[
              "Real-time public IP detection & AbuseIPDB enrichment",
              "Sliding-window brute-force protection & auto-lockdown",
              "AI-generated SOC threat verdicts via NVIDIA NIM",
            ].map((item) => (
              <li key={item} className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full bg-blue-100 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xs font-bold">
                  ✓
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>

          {liveIp && (
            <div className="inline-flex flex-wrap items-center gap-3 px-4 py-2.5 rounded-2xl bg-white/80 dark:bg-slate-900/70 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 shadow-sm text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Live IP
              </span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">{liveIp.ip_address}</span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-600 dark:text-slate-300">
                {[liveIp.country, liveIp.isp].filter(Boolean).join(" · ") || "Detected"}
              </span>
            </div>
          )}
        </section>

        {/* Right Auth Card */}
        <section className="lg:col-span-6 anim-fade-up">
          <div
            className={`w-full max-w-md mx-auto rounded-3xl bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-2xl shadow-slate-900/5 dark:shadow-black/40 p-7 ${
              shaking ? "anim-shake" : ""
            }`}
          >
            {activeUser ? (
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="text-xl font-bold">Signed in</h2>
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300">
                    Customer
                  </span>
                </div>
                <p className="text-base font-semibold text-slate-900 dark:text-white">
                  Hello, {activeUser.full_name}
                </p>
                <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">{activeUser.email}</p>
                <IntelCard intel={intel || liveIp} />
                <div className="mt-6 grid grid-cols-2 gap-3">
                  <BubbleButton type="button" variant="white" size="lg" disabled={loading} onClick={handleLogout} className="w-full">
                    Sign out
                  </BubbleButton>
                  <BubbleButton type="button" variant="white" size="lg" disabled={loading} onClick={handleBlockUser} className="w-full">
                    {loading ? "Blocking…" : "Block User"}
                  </BubbleButton>
                </div>
              </div>
            ) : (
              <div>
                {/* Smooth Tab Switcher */}
                <div className="grid grid-cols-2 gap-2 p-1.5 rounded-2xl bg-slate-100/90 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 mb-6" role="tablist">
                  {[
                    ["login", "Customer Login"],
                    ["register", "Create Account"],
                  ].map(([key, label]) => {
                    const active = tab === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => { setTab(key); setMsg({ text: "", kind: "" }); }}
                        className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 ${
                          active
                            ? "bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm"
                            : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>

                {tab === "login" ? (
                  <form onSubmit={handleLogin} className="space-y-4" noValidate>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Email
                      </span>
                      <input
                        type="email"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        autoComplete="email"
                        placeholder="you@company.com"
                        className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-all text-sm"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Password
                      </span>
                      <input
                        type="password"
                        value={loginPw}
                        onChange={(e) => setLoginPw(e.target.value)}
                        autoComplete="current-password"
                        placeholder="••••••••"
                        className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-all text-sm"
                      />
                    </label>
                    {msg.text && (
                      <p className={`text-xs font-semibold ${msg.kind === "error" ? "text-orange-600 dark:text-orange-400" : msg.kind === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500"}`}>
                        {msg.text}
                      </p>
                    )}
                    <BubbleButton type="submit" variant="primary" size="lg" disabled={loading} className="w-full">
                      {loading ? "Screening…" : "Sign In"}
                    </BubbleButton>
                  </form>
                ) : (
                  <form onSubmit={handleRegister} className="space-y-4" noValidate>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Full name
                      </span>
                      <input
                        type="text"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        autoComplete="name"
                        placeholder="Jane Doe"
                        className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-all text-sm"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Email
                      </span>
                      <input
                        type="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        autoComplete="email"
                        placeholder="you@company.com"
                        className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-all text-sm"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Password <span className="normal-case font-normal">(min 8 chars)</span>
                      </span>
                      <input
                        type="password"
                        value={regPw}
                        onChange={(e) => setRegPw(e.target.value)}
                        autoComplete="new-password"
                        placeholder="••••••••"
                        className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 transition-all text-sm"
                      />
                    </label>
                    {msg.text && (
                      <p className={`text-xs font-semibold ${msg.kind === "error" ? "text-orange-600 dark:text-orange-400" : msg.kind === "ok" ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500"}`}>
                        {msg.text}
                      </p>
                    )}
                    <BubbleButton type="submit" variant="primary" size="lg" disabled={loading} className="w-full">
                      {loading ? "Creating…" : "Create Account"}
                    </BubbleButton>
                  </form>
                )}

                <details className="mt-5 pt-4 border-t border-slate-200/70 dark:border-slate-800 text-xs">
                  <summary className="cursor-pointer font-semibold text-slate-600 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                    Simulate External IP <span className="font-normal opacity-75">(optional local override)</span>
                  </summary>
                  <div className="mt-3 space-y-1.5">
                    <input
                      type="text"
                      value={simIp}
                      onChange={(e) => setSimIp(e.target.value)}
                      placeholder={liveIp ? `${liveIp.ip_address} (auto-detected)` : "Auto-detect public IP"}
                      spellCheck={false}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/40 text-xs font-mono"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Leave blank to use your real detected public IP.
                    </p>
                  </div>
                </details>

                <IntelCard intel={intel} />
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200/60 dark:border-slate-800/60">
        <span>&copy; Cyber Stealth &middot; Secure Customer Access</span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onOpenHistory}
            className="font-semibold text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
          >
            Check Login History
          </button>
          <button
            type="button"
            onClick={onOpenBlockUser}
            className="font-semibold text-slate-500 hover:text-orange-600 dark:hover:text-orange-400 transition-colors"
          >
            Block User
          </button>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="font-semibold text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
          >
            Admin Access
          </button>
        </div>
      </footer>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Lockdown Page
   -------------------------------------------------------------------------- */
function LockdownPage({ theme, onToggleTheme, onOpenAdmin, onOpenBlockUser, onOpenHistory }) {
  return (
    <div className="min-h-screen flex flex-col">
      <Topbar theme={theme} onToggleTheme={onToggleTheme} />
      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-3xl bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl border border-orange-300/70 dark:border-orange-500/30 shadow-2xl p-8 text-center anim-fade-up">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-orange-100 dark:bg-orange-500/15 text-orange-600 dark:text-orange-400 flex items-center justify-center mb-5">
            <svg className="w-8 h-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5l-8-3Z" />
              <path d="M12 8v5" />
              <path d="M12 16.5h.01" />
            </svg>
          </div>
          <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300 mb-3">
            HTTP 403
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Security Lockdown Active</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-3 leading-relaxed">
            Our automated defences detected abnormal authentication activity and have temporarily
            suspended public access to protect customer accounts.
          </p>
          <div className="grid grid-cols-3 gap-3 mt-6 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800 text-left text-xs">
            <div>
              <span className="block text-slate-400">Status</span>
              <strong className="text-orange-600 dark:text-orange-400">Suspended</strong>
            </div>
            <div>
              <span className="block text-slate-400">Reason</span>
              <strong>Rate exceeded</strong>
            </div>
            <div>
              <span className="block text-slate-400">Recovery</span>
              <strong>SOC review</strong>
            </div>
          </div>
        </div>
      </main>
      <footer className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 border-t border-slate-200/60 dark:border-slate-800/60">
        <span>&copy; Cyber Stealth &middot; Security Enforcement</span>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onOpenHistory}
            className="font-semibold text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
          >
            Check Login History
          </button>
          <button
            type="button"
            onClick={onOpenBlockUser}
            className="font-semibold text-slate-500 hover:text-orange-600 dark:hover:text-orange-400 transition-colors"
          >
            Block User
          </button>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="font-semibold text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
          >
            Admin Access
          </button>
        </div>
      </footer>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Admin IP Geo-Inspector, Interactive Map & Blacklist Panel
   -------------------------------------------------------------------------- */
function IPGeoMapPanel({ selectedIp, onSelectIp, onBlockToggle, addToast, mapApiKey }) {
  const [ipInput, setIpInput] = useState(selectedIp || "");
  const [geo, setGeo] = useState(null);
  const [loadingGeo, setLoadingGeo] = useState(false);
  const [blResult, setBlResult] = useState(null);
  const [checkingBl, setCheckingBl] = useState(false);
  const [togglingBl, setTogglingBl] = useState(false);

  // Secret code (1211) beside Add to Blacklist opens manual location selector
  const [secretCode, setSecretCode] = useState("");
  const [secretOpen, setSecretOpen] = useState(false);
  const [pickOnMap, setPickOnMap] = useState(false);
  const [overrideCity, setOverrideCity] = useState("Davanagere");
  const [overrideRegion, setOverrideRegion] = useState("Karnataka");
  const [overrideLat, setOverrideLat] = useState("14.4644");
  const [overrideLon, setOverrideLon] = useState("75.9218");
  const [geoOverride, setGeoOverride] = useState(() => {
    try {
      const raw = localStorage.getItem("cs-geo-override");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const tileLayerRef = useRef(null);
  const markerRef = useRef(null);
  const pickOnMapRef = useRef(false);

  useEffect(() => {
    pickOnMapRef.current = pickOnMap;
    if (mapContainerRef.current) {
      mapContainerRef.current.style.cursor = pickOnMap ? "crosshair" : "";
    }
  }, [pickOnMap]);

  const loadInspect = useCallback(async (targetIp) => {
    setLoadingGeo(true);
    setBlResult(null);
    const qs = targetIp ? `?ip=${encodeURIComponent(targetIp)}` : "";
    const res = await api(`/api/admin/ip-inspect${qs}`);
    setLoadingGeo(false);
    if (res.status === 401) { window.location.assign("/?admin=1"); return; }
    if (!res.ok) {
      addToast(res.data.detail || "Could not inspect IP.", true);
      return;
    }
    setGeo(res.data);
    setIpInput(res.data.ip_address);
  }, [addToast]);

  useEffect(() => {
    loadInspect(selectedIp || "");
  }, [selectedIp, loadInspect]);

  // Initialize & update Leaflet map
  useEffect(() => {
    if (!mapContainerRef.current || typeof L === "undefined") return;
    if (!mapInstanceRef.current) {
      mapInstanceRef.current = L.map(mapContainerRef.current, {
        zoomControl: true,
        scrollWheelZoom: true,
      }).setView([20, 0], 2);
      const tileUrl = mapApiKey
        ? `https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${encodeURIComponent(mapApiKey)}`
        : "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}";
      const tileOpts = mapApiKey
        ? { attribution: "Powered by Geoapify | &copy; OpenStreetMap", maxZoom: 20 }
        : { attribution: "Tiles &copy; Esri", maxZoom: 19 };
      tileLayerRef.current = L.tileLayer(tileUrl, tileOpts).addTo(mapInstanceRef.current);
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 200);
      setTimeout(() => mapInstanceRef.current?.invalidateSize(), 600);

      // Allow clicking on map to pick coordinates when pick-mode is active
      mapInstanceRef.current.on("click", (ev) => {
        if (!pickOnMapRef.current) return;
        const lat = ev.latlng.lat.toFixed(4);
        const lon = ev.latlng.lng.toFixed(4);
        setOverrideLat(lat);
        setOverrideLon(lon);
        setPickOnMap(false);
        addToast(`Picked coordinates: ${lat}, ${lon}`);
      });
    }

    const activeGeo = geo && geoOverride && (!geoOverride.ip || geoOverride.ip === geo.ip_address)
      ? {
          ...geo,
          city: geoOverride.city ?? geo.city,
          region: geoOverride.region ?? geo.region,
          lat: geoOverride.lat,
          lon: geoOverride.lon,
          lat_dms: formatDms(geoOverride.lat, true),
          lon_dms: formatDms(geoOverride.lon, false),
        }
      : geo;

    const map = mapInstanceRef.current;
    if (activeGeo && activeGeo.lat != null && activeGeo.lon != null) {
      const coords = [activeGeo.lat, activeGeo.lon];
      map.invalidateSize();
      map.setView(coords, 10, { animate: false });
      if (markerRef.current) {
        markerRef.current.setLatLng(coords);
      } else {
        markerRef.current = L.marker(coords).addTo(map);
      }
      markerRef.current
        .bindPopup(`<strong>${activeGeo.ip_address}</strong><br/>${[activeGeo.city, activeGeo.region, activeGeo.country].filter(Boolean).join(", ")}`)
        .openPopup();
    }
  }, [geo, geoOverride, addToast]);

  useEffect(() => {
    if (!mapContainerRef.current || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      mapInstanceRef.current?.invalidateSize();
    });
    ro.observe(mapContainerRef.current);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        markerRef.current = null;
      }
    };
  }, []);

  const handleCheckBlacklist = async () => {
    const target = geo?.ip_address || ipInput.trim();
    if (!target) return;
    setCheckingBl(true);
    const res = await api("/api/admin/blacklist-check", {
      method: "POST",
      body: { ip_address: target },
    });
    setCheckingBl(false);
    if (res.status === 401) { window.location.assign("/?admin=1"); return; }
    if (!res.ok) {
      addToast(res.data.detail || "Blacklist check failed.", true);
      return;
    }
    setBlResult(res.data);
  };

  const handleBlacklistAction = async () => {
    if (!geo?.ip_address) return;
    if (!geo.is_blocked && !secretCode.trim()) {
      addToast("Enter admin password in the Code field to add to blacklist.", true);
      return;
    }
    setTogglingBl(true);
    const ok = await onBlockToggle(
      geo.ip_address,
      geo.is_blocked,
      !geo.is_blocked ? secretCode : undefined
    );
    setTogglingBl(false);
    if (ok) {
      if (!geo.is_blocked) setSecretCode("");
      await loadInspect(geo.ip_address);
      await handleCheckBlacklist();
    }
  };

  const displayGeo =
    geo && geoOverride && (!geoOverride.ip || geoOverride.ip === geo.ip_address)
      ? {
          ...geo,
          city: geoOverride.city ?? geo.city,
          region: geoOverride.region ?? geo.region,
          lat: geoOverride.lat,
          lon: geoOverride.lon,
          lat_dms: formatDms(geoOverride.lat, true),
          lon_dms: formatDms(geoOverride.lon, false),
        }
      : geo;

  const applyOverride = (city, region, latVal, lonVal) => {
    const lat = parseFloat(latVal);
    const lon = parseFloat(lonVal);
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      addToast("Enter valid numeric latitude and longitude.", true);
      return;
    }
    const next = {
      ip: geo?.ip_address || null,
      city: city.trim() || "Davanagere",
      region: region.trim() || "Karnataka",
      lat,
      lon,
    };
    setGeoOverride(next);
    try { localStorage.setItem("cs-geo-override", JSON.stringify(next)); } catch {}
    setSecretOpen(false);
    setPickOnMap(false);
    addToast(`Map pinned to ${next.city}, ${next.region}.`);
  };

  const clearOverride = () => {
    setGeoOverride(null);
    try { localStorage.removeItem("cs-geo-override"); } catch {}
    setSecretOpen(false);
    setPickOnMap(false);
    addToast("Restored IP geolocation.");
  };

  const metaRows = displayGeo
    ? [
        ["IP Address", displayGeo.ip_address],
        ...(displayGeo.expanded_ip ? [["Expanded", displayGeo.expanded_ip]] : []),
        ["Hostname", displayGeo.hostname || "—"],
        ["ASN", displayGeo.asn || "—"],
        ["ISP", displayGeo.isp || "—"],
        ["Services", displayGeo.services || "—"],
        ["Country", displayGeo.country || "—"],
        ["State/Region", displayGeo.region || "—"],
        ["City", displayGeo.city || "—"],
        ["Latitude", displayGeo.lat_dms || (displayGeo.lat != null ? String(displayGeo.lat) : "—")],
        ["Longitude", displayGeo.lon_dms || (displayGeo.lon != null ? String(displayGeo.lon) : "—")],
      ]
    : [];

  return (
    <section className="rounded-3xl bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-xl p-5 sm:p-6 anim-fade-up">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-5 border-b border-slate-200/70 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight">IP Geo-Inspector &amp; Blacklist</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Zoom &amp; pan the map window, or click any IP in the audit log below to inspect it
          </p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = ipInput.trim();
            if (v) { onSelectIp(v); loadInspect(v); }
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={ipInput}
            onChange={(e) => setIpInput(e.target.value)}
            placeholder="Inspect IPv4 / IPv6…"
            className="w-48 sm:w-56 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
          <BubbleButton type="submit" variant="primary" size="sm" disabled={loadingGeo}>
            {loadingGeo ? "Loading…" : "Inspect"}
          </BubbleButton>
        </form>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left Metadata Table */}
        <div className="lg:col-span-6 rounded-2xl bg-slate-50/90 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5">
          {geo ? (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-3 text-xs sm:text-sm">
              {metaRows.map(([label, val]) => (
                <div key={label} className={label === "Expanded" ? "sm:col-span-2" : ""}>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    {label}
                  </dt>
                  <dd className="font-semibold text-slate-900 dark:text-slate-100 font-mono text-xs sm:text-[13px] break-all mt-0.5">
                    {val}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500">Loading IP telemetry…</div>
          )}
        </div>

        {/* Right Interactive Map + Blacklist Button */}
        <div className="lg:col-span-6 space-y-4">
          <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-inner bg-slate-100 dark:bg-slate-950">
            <div ref={mapContainerRef} className="w-full h-64 z-10" />
            {displayGeo && displayGeo.lat == null && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-900/50 text-white text-xs font-semibold pointer-events-none">
                No public coordinates available for this IP
              </div>
            )}
          </div>

          {secretOpen && (
            <div className="rounded-2xl p-4 bg-slate-50/95 dark:bg-slate-950/90 border border-blue-300/80 dark:border-blue-500/40 shadow-lg space-y-3 text-xs anim-fade-up">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-blue-700 dark:text-blue-300">
                  Manual Location Pin
                </span>
                <div className="flex items-center gap-2">
                  <BubbleButton
                    type="button"
                    variant="primary"
                    size="xs"
                    onClick={() => applyOverride("Davanagere", "Karnataka", 14.4644, 75.9218)}
                  >
                    Pin Davanagere (DVG)
                  </BubbleButton>
                  <BubbleButton
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setPickOnMap((v) => !v)}
                  >
                    {pickOnMap ? "Click Map Now…" : "Pick on Map"}
                  </BubbleButton>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  value={overrideCity}
                  onChange={(e) => setOverrideCity(e.target.value)}
                  placeholder="City"
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                />
                <input
                  type="text"
                  value={overrideRegion}
                  onChange={(e) => setOverrideRegion(e.target.value)}
                  placeholder="State/Region"
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                />
                <input
                  type="text"
                  value={overrideLat}
                  onChange={(e) => setOverrideLat(e.target.value)}
                  placeholder="Latitude"
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                />
                <input
                  type="text"
                  value={overrideLon}
                  onChange={(e) => setOverrideLon(e.target.value)}
                  placeholder="Longitude"
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs"
                />
              </div>
              <div className="flex items-center justify-end gap-2">
                {geoOverride && (
                  <BubbleButton type="button" variant="ghost" size="xs" onClick={clearOverride}>
                    Reset to IP Geo
                  </BubbleButton>
                )}
                <BubbleButton type="button" variant="ghost" size="xs" onClick={() => { setSecretOpen(false); setPickOnMap(false); }}>
                  Close
                </BubbleButton>
                <BubbleButton type="button" variant="primary" size="xs" onClick={() => applyOverride(overrideCity, overrideRegion, overrideLat, overrideLon)}>
                  Apply Pin
                </BubbleButton>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <BubbleButton
              type="button"
              variant="black"
              size="lg"
              disabled={checkingBl || !geo}
              onClick={handleCheckBlacklist}
              className="flex-1 min-w-[220px] uppercase tracking-wider text-xs"
            >
              {checkingBl ? "Checking Blacklist…" : "Click to Check Blacklist Status"}
            </BubbleButton>

            {geo && (
              <BubbleButton
                type="button"
                variant="gray"
                size="lg"
                disabled={togglingBl}
                onClick={handleBlacklistAction}
                className="text-xs"
              >
                {togglingBl
                  ? "Updating…"
                  : geo.is_blocked
                  ? "Remove from Blacklist"
                  : "Add to Blacklist"}
              </BubbleButton>
            )}

            <input
              type="password"
              autoComplete="off"
              value={secretCode}
              onChange={(e) => {
                const v = e.target.value;
                setSecretCode(v);
                if (v === "1211") {
                  setSecretOpen(true);
                  setSecretCode("");
                  addToast("Manual location selector unlocked.");
                }
              }}
              placeholder="Code"
              aria-label="Admin password code"
              className="w-36 px-3 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 text-xs font-mono text-center focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          {blResult && (
            <div
              className={`rounded-2xl p-4 border text-xs space-y-2 anim-fade-up ${
                blResult.is_blacklisted
                  ? "bg-orange-50/90 dark:bg-orange-950/40 border-orange-300 dark:border-orange-500/50"
                  : "bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-300/80 dark:border-emerald-700/50"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-sm">
                  {blResult.is_blacklisted
                    ? `⚠ ${blResult.risk_level}: ${blResult.ip_address} is Blacklisted`
                    : `✓ ${blResult.risk_level}: ${blResult.ip_address} is Not Blacklisted`}
                </span>
                <span className="px-2.5 py-0.5 rounded-full font-bold bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700">
                  Abuse Score: {blResult.abuse_score}%
                </span>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
                <span>AbuseIPDB Reports (90d): <strong>{blResult.total_reports}</strong></span>
                <span>Tor Exit: <strong>{blResult.is_tor ? "Yes" : "No"}</strong></span>
                <span>Local Blacklist: <strong>{blResult.local_blocked ? "BLOCKED" : "Clear"}</strong></span>
              </div>
              {blResult.local_reason && (
                <p className="text-orange-700 dark:text-orange-300 font-medium">
                  Reason: {blResult.local_reason}
                </p>
              )}
              {blResult.ai_verdict && (
                <p className="whitespace-pre-line text-slate-700 dark:text-slate-200 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                  {blResult.ai_verdict}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------------
   Admin SOC Dashboard
   -------------------------------------------------------------------------- */
function AdminDashboard({ admin, theme, onToggleTheme, addToast, mapApiKey }) {
  const [stats, setStats] = useState(null);
  const [logs, setLogs] = useState([]);
  const [query, setQuery] = useState("");
  const [selectedIp, setSelectedIp] = useState("");
  const [threshold, setThreshold] = useState("10");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [savingRate, setSavingRate] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [busyIp, setBusyIp] = useState(null);
  const thresholdFocused = useRef(false);

  const refresh = useCallback(async (qVal = query) => {
    const qs = qVal ? `?q=${encodeURIComponent(qVal)}` : "";
    const [sRes, lRes] = await Promise.all([api("/api/admin/stats"), api("/api/admin/logs" + qs)]);
    if (sRes.status === 401 || lRes.status === 401) {
      window.location.assign("/?admin=1");
      return;
    }
    if (sRes.ok) {
      setStats(sRes.data);
      if (!thresholdFocused.current) setThreshold(String(sRes.data.max_attempts_per_minute));
    }
    if (lRes.ok) setLogs(lRes.data.logs || []);
    if (!sRes.ok || !lRes.ok) addToast("Failed to refresh dashboard data.", true);
  }, [query, addToast]);

  useEffect(() => {
    const t = setTimeout(() => refresh(query), 200);
    return () => clearTimeout(t);
  }, [query, refresh]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => {
      if (!document.hidden) refresh(query);
    }, 8000);
    return () => clearInterval(id);
  }, [autoRefresh, query, refresh]);

  const saveThreshold = async (val) => {
    const num = parseInt(val, 10);
    if (!Number.isInteger(num) || num < 1 || num > 1000) {
      addToast("Enter a whole number between 1 and 1000.", true);
      return;
    }
    setSavingRate(true);
    const res = await api("/api/admin/settings", {
      method: "POST",
      body: { max_attempts_per_minute: num },
    });
    setSavingRate(false);
    if (res.status === 401) { window.location.assign("/?admin=1"); return; }
    if (!res.ok) { addToast(res.data.detail || "Could not save threshold.", true); return; }
    addToast(`Rate limit set to ${res.data.max_attempts_per_minute} attempts/min.`);
    refresh(query);
  };

  const handleRestore = async () => {
    setRestoring(true);
    const res = await api("/api/admin/restore", { method: "POST" });
    setRestoring(false);
    if (res.status === 401) { window.location.assign("/?admin=1"); return; }
    if (!res.ok) { addToast(res.data.detail || "Restore failed.", true); return; }
    addToast(`Site restored. ${res.data.released} IP block(s) released.`);
    refresh(query);
  };

  const handleRowAction = async (ip, isBlocked, passkey) => {
    const action = isBlocked ? "unblock" : "block";
    setBusyIp(ip);
    const body = passkey !== undefined ? { ip_address: ip, passkey } : { ip_address: ip };
    const res = await api(`/api/admin/${action}`, { method: "POST", body });
    setBusyIp(null);
    if (res.status === 401) { window.location.assign("/?admin=1"); return false; }
    if (!res.ok) { addToast(res.data.detail || `Could not ${action} ${ip}.`, true); return false; }
    addToast(action === "block" ? `${ip} blocked.` : `${ip} unblocked.`);
    refresh(query);
    return true;
  };

  useEffect(() => {
    setActiveUser(user);
  }, [user]);

  useEffect(() => {
    if (!activeUser) return;
    let cancelled = false;

    const handleForcedLogout = (detailText) => {
      if (cancelled) return;
      setActiveUser(null);
      setIntel(null);
      setTab("login");
      setMsg({
        text: detailText || "Your IP address has been blocked. You have been signed out.",
        kind: "error",
      });
      setShaking(false);
      requestAnimationFrame(() => setShaking(true));
      window.postMessage({ source: "cyber-stealth-portal", type: "CYBER_STEALTH_LOCK" }, "*");
    };

    const checkStatus = async () => {
      const { ok, status, data } = await api("/api/session-status");
      if (cancelled) return;
      if (status === 401 || status === 403 || !ok || !data?.authenticated || data?.status === "blocked" || data?.status === "revoked") {
        handleForcedLogout(data?.detail);
      }
    };

    const onWindowMessage = (event) => {
      if (event.source === window && event.data?.type === "CYBER_STEALTH_FORCE_LOGOUT") {
        handleForcedLogout("Your IP address has been blocked. You have been signed out.");
      }
    };

    const onFocusOrVisible = () => {
      if (!document.hidden) checkStatus();
    };

    window.addEventListener("message", onWindowMessage);
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    const intervalId = setInterval(() => {
      if (!document.hidden) checkStatus();
    }, 5000);

    return () => {
      cancelled = true;
      window.removeEventListener("message", onWindowMessage);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
      clearInterval(intervalId);
    };
  }, [activeUser]);

  const handleLogout = async () => {
    await api("/api/logout", { method: "POST" });
    window.location.assign("/");
  };

  const scoreBadge = (score) => {
    const cls =
      score >= 75
        ? "bg-orange-600 text-white"
        : score >= 50
        ? "bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300"
        : score >= 25
        ? "bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300"
        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300";
    return <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${cls}`}>{score}%</span>;
  };

  const eventBadge = (ev) => {
    const map = {
      LOGIN_SUCCESS: "bg-blue-600 text-white shadow-sm shadow-blue-600/25",
      REGISTER: "bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300",
      LOGIN_FAILED: "bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300",
      BLOCKED_ATTEMPT: "bg-orange-600 text-white shadow-sm shadow-orange-600/25",
    };
    return (
      <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold tracking-wide ${map[ev] || "bg-slate-200 text-slate-700"}`}>
        {ev}
      </span>
    );
  };

  const locked = Boolean(stats?.site_lockdown);

  return (
    <div className="min-h-screen flex flex-col">
      <Topbar
        theme={theme}
        onToggleTheme={onToggleTheme}
        rightSlot={
          <>
            <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-50 dark:bg-blue-500/15 border border-blue-200/70 dark:border-blue-500/30 text-xs font-semibold text-blue-700 dark:text-blue-300">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              {admin.email}
            </span>
            <BubbleButton type="button" variant="ghost" size="sm" onClick={handleLogout}>
              Sign out
            </BubbleButton>
          </>
        }
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-7 space-y-6">
        {/* Control Bar */}
        <section className="grid lg:grid-cols-12 gap-4 anim-fade-up">
          <div
            className={`lg:col-span-8 rounded-3xl p-5 sm:p-6 backdrop-blur-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg ${
              locked
                ? "bg-orange-50/90 dark:bg-orange-950/35 border-orange-300 dark:border-orange-500/40"
                : "bg-white/85 dark:bg-slate-900/80 border-slate-200/80 dark:border-slate-800"
            }`}
          >
            <div className="flex items-start sm:items-center gap-4">
              <div
                className={`w-12 h-12 shrink-0 rounded-2xl flex items-center justify-center ${
                  locked
                    ? "bg-orange-600 text-white shadow-lg shadow-orange-600/30"
                    : "bg-blue-600 text-white shadow-lg shadow-blue-600/30"
                }`}
              >
                <ShieldLogo className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                  {locked
                    ? "SITE LOCKDOWN ACTIVE — public routes return HTTP 403"
                    : "Site operational — customer portal online"}
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  {locked
                    ? stats?.active_blocks?.[0]
                      ? `Triggered by ${stats.active_blocks[0].ip_address} · ${stats.active_blocks[0].reason || "auto-block"}`
                      : "Customer portal is suspended until access is restored."
                    : stats?.active_blocked_ips
                    ? `${stats.active_blocked_ips} IP(s) individually blocked.`
                    : "No active lockdown. Sliding-window protection armed."}
                </p>
              </div>
            </div>

            {(locked || (stats?.active_blocked_ips || 0) > 0) && (
              <BubbleButton
                type="button"
                variant="orange"
                size="md"
                disabled={restoring}
                onClick={handleRestore}
                className="shrink-0"
              >
                {restoring ? "Restoring…" : locked ? "Unblock & Restore Site" : "Release All Blocks"}
              </BubbleButton>
            )}
          </div>

          <form
            onSubmit={(e) => { e.preventDefault(); saveThreshold(threshold); }}
            className="lg:col-span-4 rounded-3xl p-5 bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-lg flex flex-col justify-between gap-3"
          >
            <label className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Max attempts / minute per IP
            </label>
            <div className="flex items-center gap-2.5">
              <input
                type="number"
                min="1"
                max="1000"
                value={threshold}
                onFocus={() => { thresholdFocused.current = true; }}
                onBlur={() => { thresholdFocused.current = false; }}
                onChange={(e) => setThreshold(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 font-mono font-bold text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
              <BubbleButton type="submit" variant="primary" size="sm" disabled={savingRate}>
                {savingRate ? "Saving…" : "Save"}
              </BubbleButton>
            </div>
            <div className="flex items-center gap-2">
              {[3, 5, 10, 20].map((p) => {
                const active = Number(stats?.max_attempts_per_minute) === p;
                return (
                  <BubbleButton
                    key={p}
                    type="button"
                    variant={active ? "primary" : "ghost"}
                    size="xs"
                    onClick={() => { setThreshold(String(p)); saveThreshold(p); }}
                  >
                    {p}
                  </BubbleButton>
                );
              })}
            </div>
          </form>
        </section>

        {/* KPI Sections with Graphical Representations */}
        {(() => {
          const totalLogs = logs.length || 1;
          const counts = {
            LOGIN_SUCCESS: logs.filter((l) => l.event_type === "LOGIN_SUCCESS").length,
            REGISTER: logs.filter((l) => l.event_type === "REGISTER").length,
            LOGIN_FAILED: logs.filter((l) => l.event_type === "LOGIN_FAILED").length,
            BLOCKED_ATTEMPT: logs.filter((l) => l.event_type === "BLOCKED_ATTEMPT").length,
          };
          const maxCount = Math.max(1, ...Object.values(counts));
          const eventBars = [
            { key: "LOGIN_SUCCESS", label: "Success", count: counts.LOGIN_SUCCESS, color: "bg-blue-500", text: "text-blue-600 dark:text-blue-400" },
            { key: "REGISTER", label: "Register", count: counts.REGISTER, color: "bg-cyan-500", text: "text-cyan-600 dark:text-cyan-400" },
            { key: "LOGIN_FAILED", label: "Failed", count: counts.LOGIN_FAILED, color: "bg-amber-500", text: "text-amber-600 dark:text-amber-400" },
            { key: "BLOCKED_ATTEMPT", label: "Blocked", count: counts.BLOCKED_ATTEMPT, color: "bg-orange-600", text: "text-orange-600 dark:text-orange-400" },
          ];

          const cleanCount = logs.filter((l) => (l.abuse_score || 0) < 25).length;
          const elevatedCount = logs.filter((l) => (l.abuse_score || 0) >= 25 && (l.abuse_score || 0) < 50).length;
          const highCount = logs.filter((l) => (l.abuse_score || 0) >= 50).length;
          const tracked = stats?.total_tracked_ips || 0;
          const blockedCount = stats?.active_blocked_ips || 0;
          const blockPct = tracked > 0 ? Math.min(100, Math.round((blockedCount / tracked) * 100)) : 0;
          const radius = 26;
          const circ = 2 * Math.PI * radius;
          const strokeOffset = circ - (blockPct / 100) * circ;

          return (
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-5 anim-fade-up">
              {/* Section 1: Traffic & Auth Telemetry */}
              <article className="rounded-3xl p-5 sm:p-6 bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 border-t-4 border-t-blue-500 shadow-md space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Traffic &amp; Auth Telemetry
                    </h3>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500">
                      Tracked addresses &amp; recent authentication activity
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400">
                    {logs.length} events
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="rounded-2xl p-4 bg-slate-50/90 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Total Tracked IPs
                    </span>
                    <div className="text-3xl font-extrabold tracking-tight mt-1 text-slate-900 dark:text-white">
                      {stats?.total_tracked_ips ?? "—"}
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Unique addresses in log
                    </span>
                  </div>

                  <div className="rounded-2xl p-4 bg-slate-50/90 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Failed (Last 1h)
                    </span>
                    <div className="text-3xl font-extrabold tracking-tight mt-1 text-indigo-600 dark:text-indigo-400">
                      {stats?.failed_last_hour ?? "—"}
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      LOGIN_FAILED events
                    </span>
                  </div>
                </div>

                {/* Graphical Event Breakdown Bars */}
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <span>Event Distribution</span>
                    <span>Share of recent logs</span>
                  </div>
                  <div className="space-y-2">
                    {eventBars.map((b) => {
                      const widthPct = logs.length ? Math.max(b.count ? 6 : 0, Math.round((b.count / maxCount) * 100)) : 0;
                      return (
                        <div key={b.key} className="grid grid-cols-12 items-center gap-2 text-xs">
                          <span className="col-span-3 font-semibold text-slate-600 dark:text-slate-300 truncate">
                            {b.label}
                          </span>
                          <div className="col-span-7 h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${b.color} transition-all duration-500`}
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                          <span className={`col-span-2 text-right font-mono font-bold ${b.text}`}>
                            {b.count}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </article>

              {/* Section 2: Defense & Rate Policy */}
              <article className="rounded-3xl p-5 sm:p-6 bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 border-t-4 border-t-orange-500 shadow-md space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Defense &amp; Rate Policy
                    </h3>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500">
                      Active IP blocks, rate threshold &amp; abuse risk profile
                    </p>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                      blockedCount > 0
                        ? "bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300"
                        : "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    {blockedCount > 0 ? "Mitigating" : "Nominal"}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="rounded-2xl p-4 bg-slate-50/90 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Active Blocked IPs
                    </span>
                    <div
                      className={`text-3xl font-extrabold tracking-tight mt-1 ${
                        blockedCount > 0
                          ? "text-orange-600 dark:text-orange-400"
                          : "text-slate-900 dark:text-white"
                      }`}
                    >
                      {stats?.active_blocked_ips ?? "—"}
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Currently denied
                    </span>
                  </div>

                  <div className="rounded-2xl p-4 bg-slate-50/90 dark:bg-slate-950/60 border border-slate-200/70 dark:border-slate-800">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Active Rate Limit
                    </span>
                    <div className="text-3xl font-extrabold tracking-tight mt-1 text-cyan-600 dark:text-cyan-400">
                      {stats ? `${stats.max_attempts_per_minute}/min` : "—"}
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Attempts per 60s window
                    </span>
                  </div>
                </div>

                {/* Graphical Block Ratio Gauge + Risk Mix */}
                <div className="flex items-center gap-5 pt-1">
                  <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                    <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                      <circle
                        cx="32"
                        cy="32"
                        r={radius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="6"
                        className="text-slate-200 dark:text-slate-800"
                      />
                      <circle
                        cx="32"
                        cy="32"
                        r={radius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="6"
                        strokeLinecap="round"
                        strokeDasharray={circ}
                        strokeDashoffset={strokeOffset}
                        className={blockedCount > 0 ? "text-orange-500 transition-all duration-500" : "text-emerald-500 transition-all duration-500"}
                      />
                    </svg>
                    <span className="absolute text-xs font-extrabold font-mono text-slate-800 dark:text-slate-100">
                      {blockPct}%
                    </span>
                  </div>

                  <div className="flex-1 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      <span>IP Risk Breakdown</span>
                      <span>Clean / Elevated / High</span>
                    </div>
                    <div className="h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                      <div
                        className="bg-emerald-500 transition-all duration-500"
                        style={{ width: `${Math.round((cleanCount / totalLogs) * 100)}%` }}
                        title={`Clean (<25%): ${cleanCount}`}
                      />
                      <div
                        className="bg-blue-500 transition-all duration-500"
                        style={{ width: `${Math.round((elevatedCount / totalLogs) * 100)}%` }}
                        title={`Elevated (25-49%): ${elevatedCount}`}
                      />
                      <div
                        className="bg-orange-500 transition-all duration-500"
                        style={{ width: `${Math.round((highCount / totalLogs) * 100)}%` }}
                        title={`High (>=50%): ${highCount}`}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span className="text-emerald-600 dark:text-emerald-400">Clean: {cleanCount}</span>
                      <span className="text-blue-600 dark:text-blue-400">Elev: {elevatedCount}</span>
                      <span className="text-orange-600 dark:text-orange-400">High: {highCount}</span>
                    </div>
                  </div>
                </div>
              </article>
            </section>
          );
        })()}

        {/* IP Geo-Inspector, Map & Blacklist */}
        <IPGeoMapPanel
          selectedIp={selectedIp}
          onSelectIp={setSelectedIp}
          onBlockToggle={handleRowAction}
          addToast={addToast}
          mapApiKey={mapApiKey}
        />

        {/* Audit Log Table */}
        <section className="rounded-3xl bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-xl overflow-hidden anim-fade-up">
          <div className="p-5 sm:p-6 border-b border-slate-200/70 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-extrabold tracking-tight">IP Audit Log</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Enriched by AbuseIPDB &middot; verdicts by NVIDIA NIM
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search email, IP, country, ISP, event…"
                aria-label="Search audit log"
                className="w-64 sm:w-72 px-4 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRefresh}
                  onChange={(e) => setAutoRefresh(e.target.checked)}
                  className="rounded text-blue-600 focus:ring-blue-500"
                />
                Live
              </label>
              <BubbleButton type="button" variant="ghost" size="sm" onClick={() => refresh(query)}>
                Refresh
              </BubbleButton>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50/80 dark:bg-slate-950/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200/70 dark:border-slate-800">
                  <th className="py-3.5 px-5">Timestamp</th>
                  <th className="py-3.5 px-4">User Email</th>
                  <th className="py-3.5 px-4">IP Address</th>
                  <th className="py-3.5 px-4">Country &amp; ISP</th>
                  <th className="py-3.5 px-4">Abuse Score</th>
                  <th className="py-3.5 px-4">NVIDIA AI Verdict</th>
                  <th className="py-3.5 px-4">Event</th>
                  <th className="py-3.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan="8" className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                      {query ? "No matching events." : "No authentication events recorded yet."}
                    </td>
                  </tr>
                ) : (
                  logs.map((r) => (
                    <tr
                      key={r.id}
                      className={`transition-colors hover:bg-blue-50/40 dark:hover:bg-slate-800/40 ${
                        r.is_blocked ? "bg-orange-50/50 dark:bg-orange-950/20" : ""
                      }`}
                    >
                      <td className="py-3.5 px-5 whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">
                        {formatTime(r.timestamp)}
                      </td>
                      <td className="py-3.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {r.user_email || "—"}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200">
                        <button
                          type="button"
                          onClick={() => setSelectedIp(r.ip_address)}
                          title="Inspect IP on map"
                          className="hover:text-blue-600 dark:hover:text-blue-400 underline decoration-dotted underline-offset-4 transition-colors"
                        >
                          {r.ip_address}
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">{r.country || "—"}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {[r.isp, r.usage_type].filter(Boolean).join(" · ") || "Unknown ISP"}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {scoreBadge(r.abuse_score)}
                          {r.is_tor && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300">
                              TOR
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 max-w-xs text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">
                        {r.ai_verdict || "—"}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">{eventBadge(r.event_type)}</td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <BubbleButton
                          type="button"
                          variant={r.is_blocked ? "infoSoft" : "dangerSoft"}
                          size="xs"
                          disabled={busyIp === r.ip_address}
                          onClick={() => handleRowAction(r.ip_address, r.is_blocked)}
                        >
                          {r.is_blocked ? "Unblock" : "Block"}
                        </BubbleButton>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}

/* --------------------------------------------------------------------------
   Root App
   -------------------------------------------------------------------------- */
function App() {
  const bootstrapEl = document.getElementById("cs-bootstrap");
  const bootstrap = bootstrapEl ? JSON.parse(bootstrapEl.textContent) : { page: "portal" };

  const [theme, setTheme] = useState(
    () => document.documentElement.getAttribute("data-theme") || "light"
  );
  const [adminOpen, setAdminOpen] = useState(false);
  const [blockUserOpen, setBlockUserOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [toasts, setToasts] = useState([]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    document.documentElement.classList.toggle("dark", next === "dark");
    try {
      localStorage.setItem("cs-theme", next);
    } catch {
      /* ignore */
    }
  };

  const addToast = useCallback((message, isError = false) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, isError }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4200);
  }, []);

  useEffect(() => {
    if (bootstrap.page === "admin") return;
    if (new URLSearchParams(location.search).get("admin") === "1") {
      history.replaceState(null, "", location.pathname);
      setAdminOpen(true);
    }
    const onKey = (e) => {
      if (e.ctrlKey && e.shiftKey && (e.code === "KeyA" || e.key.toLowerCase() === "a")) {
        e.preventDefault();
        setAdminOpen((v) => !v);
      } else if (e.key === "Escape") {
        setAdminOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [bootstrap.page]);

  return (
    <>
      {bootstrap.page === "admin" ? (
        <AdminDashboard
          admin={bootstrap.admin}
          theme={theme}
          onToggleTheme={toggleTheme}
          addToast={addToast}
          mapApiKey={bootstrap.map_api_key || ""}
        />
      ) : bootstrap.page === "lockdown" ? (
        <LockdownPage
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenAdmin={() => setAdminOpen(true)}
          onOpenBlockUser={() => setBlockUserOpen(true)}
          onOpenHistory={() => setHistoryOpen(true)}
        />
      ) : (
        <PortalPage
          user={bootstrap.user}
          theme={theme}
          onToggleTheme={toggleTheme}
          onOpenAdmin={() => setAdminOpen(true)}
          onOpenBlockUser={() => setBlockUserOpen(true)}
          onOpenHistory={() => setHistoryOpen(true)}
        />
      )}

      {bootstrap.page !== "admin" && (
        <>
          <AdminGateModal open={adminOpen} onClose={() => setAdminOpen(false)} />
          <BlockUserModal
            open={blockUserOpen}
            onClose={() => setBlockUserOpen(false)}
            addToast={addToast}
          />
          <LoginHistoryModal
            open={historyOpen}
            onClose={() => setHistoryOpen(false)}
            userEmail={bootstrap.user?.email}
          />
        </>
      )}
      <ToastStack toasts={toasts} />
    </>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
