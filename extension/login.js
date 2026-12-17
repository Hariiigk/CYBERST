const API_BASE = "https://cyberst.onrender.com";

const params = new URLSearchParams(window.location.search);
const targetUrl = params.get("target") || "";

const targetBox = document.getElementById("targetBox");
const targetUrlText = document.getElementById("targetUrlText");
const form = document.getElementById("extLoginForm");
const emailInput = document.getElementById("emailInput");
const passwordInput = document.getElementById("passwordInput");
const msgBox = document.getElementById("msgBox");
const submitBtn = document.getElementById("submitBtn");

if (targetUrl) {
  targetBox.hidden = false;
  targetUrlText.textContent = targetUrl;
}

function setMsg(text, kind = "") {
  msgBox.textContent = text;
  msgBox.className = "msg" + (kind ? ` ${kind}` : "");
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = emailInput.value.trim();
  const password = passwordInput.value;

  if (!email || !password) {
    setMsg("Email and password are required.", "error");
    return;
  }

  submitBtn.disabled = true;
  setMsg("Screening connection & verifying…");

  try {
    const res = await fetch(`${API_BASE}/api/ext/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        email,
        password,
        target_url: targetUrl || null,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.authenticated) {
      submitBtn.disabled = false;
      setMsg(data.detail || "Authentication failed.", "error");
      return;
    }

    await chrome.storage.session.set({
      isAuthenticated: true,
      token: data.token,
      username: data.username || email,
      email: data.email || email,
    });

    setMsg("Authenticated. Redirecting…", "ok");
    if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
      window.location.replace(targetUrl);
    } else {
      window.location.replace("https://www.google.com");
    }
  } catch {
    submitBtn.disabled = false;
    setMsg("Cannot reach Cyber Stealth backend at https://cyberst.onrender.com.", "error");
  }
});
