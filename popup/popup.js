(function () {
  const elements = {
    connectionText: document.getElementById("connection-text"),
    connectionBadge: document.getElementById("connection-badge"),
    signedOut: document.getElementById("signed-out"),
    signedIn: document.getElementById("signed-in"),
    loginButton: document.getElementById("login-button"),
    tokenInput: document.getElementById("token-input"),
    tokenSaveButton: document.getElementById("token-save-button"),
    syncButton: document.getElementById("sync-button"),
    signoutButton: document.getElementById("signout-button"),
    exportButton: document.getElementById("export-button"),
    username: document.getElementById("username"),
    avatarImage: document.getElementById("avatar-image"),
    avatarFallback: document.getElementById("avatar-fallback"),
    lastSynced: document.getElementById("last-synced"),
    syncStatus: document.getElementById("sync-status"),
    enabledToggle: document.getElementById("enabled-toggle"),
    badgeToggle: document.getElementById("badge-toggle"),
    opacitySlider: document.getElementById("opacity-slider"),
    opacityValue: document.getElementById("opacity-value"),
    modeSelect: document.getElementById("mode-select"),
    statusBoxes: Array.from(document.querySelectorAll("[data-status]")),
    ignoredRow: document.getElementById("ignored-row"),
    ignoredText: document.getElementById("ignored-text"),
    ignoredClear: document.getElementById("ignored-clear"),
    libraryStats: document.getElementById("library-stats"),
    pageStats: document.getElementById("page-stats"),
    errorMessage: document.getElementById("error-message"),
    debugMessage: document.getElementById("debug-message")
  };

  function setError(message) {
    elements.errorMessage.textContent = message || "";
    elements.errorMessage.classList.toggle("hidden", !message);
  }

  function setDebug(message) {
    elements.debugMessage.textContent = message || "";
    elements.debugMessage.classList.toggle("hidden", !message);
  }

  function formatTimestamp(value) {
    if (!value) {
      return "Never";
    }

    return new Date(value).toLocaleString();
  }

  function describeLibrary(watchedData) {
    const items = Array.isArray(watchedData?.items) ? watchedData.items : [];
    if (!items.length) {
      return "";
    }

    const counts = {};
    items.forEach((item) => {
      const status = item.status || "completed";
      counts[status] = (counts[status] || 0) + 1;
    });

    const parts = [
      ["completed", "completed"],
      ["watching", "watching"],
      ["plantowatch", "planned"],
      ["hold", "on hold"],
      ["dropped", "dropped"]
    ]
      .filter(([key]) => counts[key])
      .map(([key, label]) => `${counts[key]} ${label}`);

    return `${items.length} titles in library: ${parts.join(", ")}`;
  }

  async function refreshPageStats() {
    try {
      const [tab] = await browserApi.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !/netflix\.com|hotstar\.com|hoichoi\.tv|primevideo\.com|amazon\.(in|com)\/gp\/video/.test(tab.url || "")) {
        return;
      }
      const stats = await browserApi.tabs.sendMessage(tab.id, { type: "GET_PAGE_STATS" });
      if (stats) {
        elements.pageStats.textContent = `This page: ${stats.matched} matched, ${stats.dimmed} dimmed`;
        elements.pageStats.classList.remove("hidden");
      }
    } catch (error) {
      // Content script not loaded on this tab yet.
    }
  }

  function setBusyState(syncing) {
    elements.syncButton.disabled = syncing;
    elements.loginButton.disabled = syncing;
    elements.syncButton.textContent = syncing ? "Syncing..." : "Sync Now";
  }

  function render(state) {
    const isSignedIn = Boolean(state?.auth?.accessToken);
    const profile = state?.profile || {};
    const syncState = state?.syncState || {};
    const settings = storageApi.mergeSettings(state?.settings);

    elements.signedOut.classList.toggle("hidden", isSignedIn);
    elements.signedIn.classList.toggle("hidden", !isSignedIn);
    elements.connectionText.textContent = isSignedIn
      ? `Connected${profile.username ? ` as ${profile.username}` : ""}`
      : "Not connected";
    elements.connectionBadge.textContent = isSignedIn ? "Connected" : "Not connected";
    elements.connectionBadge.classList.toggle("connected", isSignedIn);
    elements.connectionBadge.classList.toggle("disconnected", !isSignedIn);
    setDebug(isSignedIn ? "Token saved in extension storage." : "No SIMKL token stored yet.");

    elements.username.textContent = profile.username || "SIMKL user";
    elements.lastSynced.textContent = formatTimestamp(syncState.lastSyncedAt);
    elements.syncStatus.textContent = syncState.status || "idle";
    elements.enabledToggle.checked = Boolean(settings.enabled);
    elements.badgeToggle.checked = Boolean(settings.showBadge);
    elements.opacitySlider.value = String(settings.opacity);
    elements.opacityValue.textContent = `${Math.round(settings.opacity * 100)}%`;

    elements.modeSelect.value = settings.displayMode;
    elements.statusBoxes.forEach((box) => {
      box.checked = Boolean(settings.dimStatuses[box.dataset.status]);
    });
    const ignoredCount = settings.ignoredTitles.length;
    elements.ignoredRow.classList.toggle("hidden", ignoredCount === 0);
    elements.ignoredText.textContent = `${ignoredCount} ignored title${ignoredCount === 1 ? "" : "s"}`;
    elements.libraryStats.textContent = describeLibrary(state?.watchedData);

    const avatarUrl = profile.avatarUrl || "";
    const initial = (profile.username || "S").slice(0, 1).toUpperCase();
    elements.avatarFallback.textContent = initial;

    if (avatarUrl) {
      elements.avatarImage.src = avatarUrl;
      elements.avatarImage.classList.remove("hidden");
      elements.avatarFallback.classList.add("hidden");
    } else {
      elements.avatarImage.classList.add("hidden");
      elements.avatarFallback.classList.remove("hidden");
    }

    setBusyState(syncState.status === "syncing");
    setError(syncState.error || "");
  }

  async function refreshState() {
    let response;
    try {
      response = await Promise.race([
        browserApi.runtime.sendMessage({ type: "GET_STATE" }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("The background script did not respond.")), 5000)
        )
      ]);
    } catch (error) {
      elements.connectionText.textContent = "Extension background not responding";
      elements.connectionBadge.textContent = "Error";
      setError(`${error.message || "Failed to reach the background script."} Try disabling and re-enabling the extension.`);
      return;
    }

    if (!response?.ok) {
      setError(response?.error || "Failed to load extension state.");
      return;
    }

    render(response.state);
  }

  async function updateSettings(patch) {
    const response = await browserApi.runtime.sendMessage({
      type: "UPDATE_SETTINGS",
      settings: patch
    });

    if (!response?.ok) {
      setError(response?.error || "Failed to update settings.");
      return;
    }

    setError("");
    await refreshState();
  }

  elements.loginButton.addEventListener("click", async () => {
    setError("");
    setBusyState(true);

    // Safari has no identity.launchWebAuthFlow, so use the SIMKL PIN sign-in page instead.
    if (!browserApi.identity?.launchWebAuthFlow) {
      const tabsApi = (globalThis.browser || globalThis.chrome).tabs;
      await tabsApi.create({ url: browserApi.runtime.getURL("auth/signin.html") });
      setBusyState(false);
      window.close();
      return;
    }

    try {
      const response = await browserApi.runtime.sendMessage({ type: "AUTH_START" });
      if (!response?.ok) {
        throw new Error(response?.error || "Sign-in failed.");
      }

      await refreshState();
    } catch (error) {
      setError(error.message || "Sign-in failed.");
    } finally {
      setBusyState(false);
    }
  });

  elements.syncButton.addEventListener("click", async () => {
    setError("");
    setBusyState(true);

    try {
      const response = await browserApi.runtime.sendMessage({ type: "SYNC_NOW" });
      if (!response?.ok) {
        throw new Error(response?.error || "Sync failed.");
      }

      await refreshState();
    } catch (error) {
      await refreshState();
      setError(error.message || "Sync failed.");
    } finally {
      setBusyState(false);
    }
  });

  elements.tokenSaveButton.addEventListener("click", async () => {
    const accessToken = elements.tokenInput.value.trim();
    if (!accessToken) {
      setError("Paste a SIMKL access token first.");
      return;
    }

    setError("");
    setBusyState(true);

    try {
      const response = await browserApi.runtime.sendMessage({
        type: "AUTH_SET_TOKEN",
        accessToken
      });

      if (!response?.ok) {
        throw new Error(response?.error || "Failed to use access token.");
      }

      elements.tokenInput.value = "";
      await refreshState();
    } catch (error) {
      await refreshState();
      setError(error.message || "Failed to use access token.");
    } finally {
      setBusyState(false);
    }
  });

  elements.signoutButton.addEventListener("click", async () => {
    const response = await browserApi.runtime.sendMessage({ type: "AUTH_SIGN_OUT" });
    if (!response?.ok) {
      setError(response?.error || "Sign out failed.");
      return;
    }

    await refreshState();
  });

  elements.exportButton.addEventListener("click", async () => {
    setError("");

    try {
      const response = await browserApi.runtime.sendMessage({ type: "GET_STATE" });
      if (!response?.ok) {
        throw new Error(response?.error || "Failed to load data to export.");
      }

      const payload = {
        exportedAt: new Date().toISOString(),
        ...response.state
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `watched-grayer-export-${Date.now()}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setError(error.message || "Export failed.");
    }
  });

  elements.enabledToggle.addEventListener("change", async (event) => {
    await updateSettings({ enabled: event.target.checked });
  });

  elements.badgeToggle.addEventListener("change", async (event) => {
    await updateSettings({ showBadge: event.target.checked });
  });

  let opacityTimer = null;
  elements.opacitySlider.addEventListener("input", (event) => {
    const opacity = Number(event.target.value);
    elements.opacityValue.textContent = `${Math.round(opacity * 100)}%`;
    clearTimeout(opacityTimer);
    opacityTimer = setTimeout(() => updateSettings({ opacity }), 150);
  });

  elements.modeSelect.addEventListener("change", async (event) => {
    await updateSettings({ displayMode: event.target.value });
  });

  elements.statusBoxes.forEach((box) => {
    box.addEventListener("change", async () => {
      await updateSettings({ dimStatuses: { [box.dataset.status]: box.checked } });
      refreshPageStats();
    });
  });

  elements.ignoredClear.addEventListener("click", async () => {
    await updateSettings({ ignoredTitles: [] });
  });

  // Finishes a PIN sign-in that was approved after its tab was closed or paused.
  async function finishPendingPin() {
    try {
      if (!(await storageApi.getPendingPin())) {
        return;
      }
      setDebug("Checking whether SIMKL approved your sign-in code...");
      await browserApi.runtime.sendMessage({ type: "AUTH_PIN_CHECK" });
    } catch (error) {
      // Offline or background asleep. The next popup open tries again.
    }
    await refreshState();
  }

  refreshState().then(finishPendingPin);
  refreshPageStats();
})();
