(function () {
  const codeEl = document.getElementById("code");
  const linkEl = document.getElementById("open-link");
  const statusEl = document.getElementById("status");

  function setStatus(text, kind) {
    statusEl.textContent = text;
    statusEl.className = kind || "";
  }

  // Waits for the next poll, or less if the user comes back to this tab first.
  function waitForNextPoll(ms) {
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", onVisible);
        resolve();
      };
      const onVisible = () => {
        if (!document.hidden) {
          finish();
        }
      };
      const timer = setTimeout(finish, ms);
      document.addEventListener("visibilitychange", onVisible);
    });
  }

  function showDone() {
    codeEl.textContent = "Connected";
    linkEl.style.display = "none";
    setStatus("Done. You can close this tab.", "ok");
  }

  async function run() {
    const start = await browserApi.runtime.sendMessage({ type: "AUTH_PIN_START" });
    if (!start?.ok) {
      throw new Error(start?.error || "Could not get a sign-in code from SIMKL.");
    }
    if (start.status === "connected") {
      showDone();
      return;
    }

    codeEl.textContent = start.pin.userCode;
    linkEl.href = start.pin.verificationUrl;
    setStatus("Approve the code on SIMKL, then come back to this tab.");

    let lastError = "";
    while (true) {
      await waitForNextPoll(start.pin.interval * 1000);

      let response;
      try {
        response = await browserApi.runtime.sendMessage({ type: "AUTH_PIN_CHECK" });
      } catch (error) {
        // The background worker may be restarting; keep polling.
        continue;
      }

      if (response?.status === "connected") {
        showDone();
        return;
      }
      if (response?.status === "expired" || response?.status === "none") {
        throw new Error(
          lastError || "This code is no longer valid. Reload this page to get a new one."
        );
      }
      if (response && !response.ok) {
        // Temporary network errors recover on the next poll. A rejected token ends as "none".
        lastError = response.error;
        setStatus(lastError, "error");
      } else {
        lastError = "";
      }
    }
  }

  run().catch((error) => setStatus(error.message || "Sign-in failed.", "error"));
})();
