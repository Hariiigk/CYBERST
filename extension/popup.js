const API_BASE = "https://cyberst.onrender.com";

const statusBadge = document.getElementById("statusBadge");
const statusDetail = document.getElementById("statusDetail");
const actionBtn = document.getElementById("actionBtn");

async function renderStatus() {
  const stored = await chrome.storage.session.get(["isAuthenticated", "token", "username", "email"]);
  if (!stored.isAuthenticated || !stored.token) {
    setLockedUI("Browser is locked. Any external site will prompt for Cyber Stealth login.");
    return;
  }

  try {
    const res = await fetch(`${API_BASE}/api/ext/verify`, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${stored.token}`,
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.valid || data.lockdown) {
      await chrome.storage.session.set({ isAuthenticated: false, token: null });
      setLockedUI(data.lockdown ? "Security lockdown active. Browser is locked." : "Session expired. Browser is locked.");
      return;
    }

    statusBadge.textContent = "Unlocked";
    statusBadge.className = "status-badge unlocked";
    statusDetail.innerHTML = "";
    const strong = document.createElement("strong");
    strong.textContent = data.username || stored.username || "Authenticated User";
    statusDetail.append("Signed in as ", strong, ` (${data.email || stored.email}).`);
    actionBtn.textContent = "Lock Browser";
    actionBtn.className = "btn-bubble btn-bubble-black";
    actionBtn.dataset.mode = "lock";
  } catch {
    setLockedUI("Backend unreachable (https://cyberst.onrender.com). Navigation is locked.");
  }
}

function setLockedUI(message) {
  statusBadge.textContent = "Locked";
  statusBadge.className = "status-badge locked";
  statusDetail.textContent = message;
  actionBtn.textContent = "Unlock Now";
  actionBtn.className = "btn-bubble btn-bubble-primary";
  actionBtn.dataset.mode = "unlock";
}

actionBtn.addEventListener("click", async () => {
  if (actionBtn.dataset.mode === "unlock") {
    await chrome.tabs.create({ url: `${API_BASE}/` });
    window.close();
    return;
  }

  actionBtn.disabled = true;
  const stored = await chrome.storage.session.get(["token"]);
  try {
    await fetch(`${API_BASE}/api/ext/logout`, {
      method: "POST",
      headers: stored.token ? { Authorization: `Bearer ${stored.token}` } : {},
    });
  } catch {
    /* clear local state even if offline */
  }
  await chrome.storage.session.set({ isAuthenticated: false, token: null, username: null, email: null });
  actionBtn.disabled = false;
  setLockedUI("Browser locked. Next navigation will require authentication.");
});

renderStatus();
