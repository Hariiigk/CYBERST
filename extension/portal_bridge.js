window.addEventListener("message", (event) => {
  if (event.source !== window || !event.data) return;
  const { type, token, username, email } = event.data;

  if ((type === "CYBER_STEALTH_UNLOCK" || type === "AUTH_SUCCESS") && token) {
    chrome.runtime.sendMessage({
      type: "AUTH_SUCCESS",
      token,
      username: username || "",
      email: email || "",
    });
  } else if (type === "CYBER_STEALTH_LOCK" || type === "AUTH_LOGOUT") {
    chrome.runtime.sendMessage({ type: "AUTH_LOGOUT" });
  }
});
