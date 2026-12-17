const API_BASE = "http://127.0.0.1:8000";

function isExemptUrl(rawUrl) {
  if (!rawUrl) return true;
  const lower = rawUrl.toLowerCase();
  if (
    lower.startsWith("chrome://") ||
    lower.startsWith("edge://") ||
    lower.startsWith("about:") ||
    lower.startsWith("devtools://") ||
    lower.startsWith("chrome-extension://") ||
    lower.startsWith("extension://") ||
    lower.startsWith("view-source:")
  ) {
    return true;
  }
  try {
    const parsed = new URL(rawUrl);
    if (
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
      (parsed.port === "8000" || parsed.port === "")
    ) {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

async function isPortalReachable() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 1500);
  try {
    const res = await fetch(`${API_BASE}/healthz`, { signal: ctrl.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function redirectToPortal(tabId, targetUrl) {
  const encoded = encodeURIComponent(targetUrl);
  const online = await isPortalReachable();
  const dest = online
    ? `${API_BASE}/?target=${encoded}`
    : chrome.runtime.getURL(`login.html?target=${encoded}`);
  try {
    await chrome.tabs.update(tabId, { url: dest });
  } catch {
    /* tab may have closed */
  }
}

async function verifySessionWithBackend(token) {
  try {
    const res = await fetch(`${API_BASE}/api/ext/verify`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data && data.valid && !data.lockdown);
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message) return;
  if (message.type === "AUTH_SUCCESS" && message.token) {
    chrome.storage.session
      .set({
        isAuthenticated: true,
        token: message.token,
        username: message.username || "",
        email: message.email || "",
      })
      .then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.type === "AUTH_LOGOUT") {
    chrome.storage.session
      .set({ isAuthenticated: false, token: null, username: null, email: null })
      .then(() => sendResponse({ ok: true }));
    return true;
  }
});

chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
  if (details.frameId !== 0) return;
  if (isExemptUrl(details.url)) return;

  const stored = await chrome.storage.session.get(["isAuthenticated", "token"]);
  if (!stored.isAuthenticated || !stored.token) {
    await redirectToPortal(details.tabId, details.url);
    return;
  }

  const stillValid = await verifySessionWithBackend(stored.token);
  if (!stillValid) {
    await chrome.storage.session.set({ isAuthenticated: false, token: null });
    await redirectToPortal(details.tabId, details.url);
  }
});
