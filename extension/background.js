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

  const stillValid = await verifySessionWithBackend(stored.token);
  if (!stillValid) {
    await chrome.storage.session.set({ isAuthenticated: false, token: null });
    await redirectToPortal(details.tabId, details.url);
  }
});
