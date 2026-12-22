const API_BASE = "https://cyberst.onrender.com";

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
    if (parsed.hostname === "cyberst.onrender.com") {
      return true;
    }
  } catch {
    return true;
  }
  return false;
}

async function redirectToPortal(tabId, targetUrl) {
  if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
    await chrome.storage.session.set({ pendingTargetUrl: targetUrl });
  }
  try {
    await chrome.tabs.update(tabId, { url: API_BASE });
  } catch {
    /* tab may have closed */
  }
}

async function verifySessionWithBackend(token) {
  try {
    const res = await fetch(`${API_BASE}/api/session-status`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
    });
    if (res.status === 401 || res.status === 403) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, status: data.status || "blocked" };
    }
    if (!res.ok) return { ok: true };
    const data = await res.json();
    if (!data || !data.authenticated || data.status === "blocked" || data.status === "revoked" || data.status === "lockdown") {
      return { ok: false, status: data.status || "blocked" };
    }
    return { ok: true };
  } catch {
    return { ok: true };
  }
}

async function forceSignOutAndRedirect(reasonStatus = "blocked", preferredTabId = null) {
  await chrome.storage.session.set({
    isAuthenticated: false,
    token: null,
    username: null,
    email: null,
    pendingTargetUrl: null,
  });

  try {
    const portalTabs = await chrome.tabs.query({ url: `${API_BASE}/*` });
    for (const tab of portalTabs) {
      if (tab.id != null) {
        chrome.tabs.sendMessage(tab.id, { type: "FORCE_LOGOUT", status: reasonStatus }).catch(() => {});
      }
    }
  } catch {
    /* ignore */
  }

  try {
    if (preferredTabId != null) {
      const tab = await chrome.tabs.get(preferredTabId);
      if (tab && !isExemptUrl(tab.url)) {
        await chrome.tabs.update(preferredTabId, { url: API_BASE });
      }
      return;
    }
    const [activeTab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (activeTab && activeTab.id != null && !isExemptUrl(activeTab.url)) {
      await chrome.tabs.update(activeTab.id, { url: API_BASE });
    }
  } catch {
    /* tab may have closed */
  }
}

async function pollSessionStatus(preferredTabId = null) {
  const stored = await chrome.storage.session.get(["isAuthenticated", "token"]);
  if (!stored.isAuthenticated || !stored.token) return;
  const check = await verifySessionWithBackend(stored.token);
  if (!check.ok) {
    await forceSignOutAndRedirect(check.status, preferredTabId);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message) return;
  if (message.type === "AUTH_SUCCESS" && message.token) {
    (async () => {
      const { pendingTargetUrl } = await chrome.storage.session.get(["pendingTargetUrl"]);
      await chrome.storage.session.set({
        isAuthenticated: true,
        token: message.token,
        username: message.username || "",
        email: message.email || "",
        pendingTargetUrl: null,
      });

      if (
        pendingTargetUrl &&
        /^https?:\/\//i.test(pendingTargetUrl) &&
        sender &&
        sender.tab &&
        sender.tab.id != null
      ) {
        try {
          await chrome.tabs.update(sender.tab.id, { url: pendingTargetUrl });
        } catch {
          /* tab may have closed */
        }
      }
      sendResponse({ ok: true });
    })();
    return true;
  }
  if (message.type === "AUTH_LOGOUT") {
    chrome.storage.session
      .set({
        isAuthenticated: false,
        token: null,
        username: null,
        email: null,
        pendingTargetUrl: null,
      })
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

  const check = await verifySessionWithBackend(stored.token);
  if (!check.ok) {
    await forceSignOutAndRedirect(check.status, details.tabId);
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  pollSessionStatus(tabId);
});

chrome.alarms.create("cs-session-poll", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "cs-session-poll") {
    pollSessionStatus();
  }
});

setInterval(() => {
  pollSessionStatus();
}, 5000);
